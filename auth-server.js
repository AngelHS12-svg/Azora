import { randomBytes, scrypt as scryptCallback, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { validateVault, unlockVault, unseal, recoveryVerifier } from './vault.js';
import * as OTPAuth from 'otpauth';
import QRCode from 'qrcode';

const scrypt = promisify(scryptCallback);
const hash = text => createHash('sha256').update(text).digest('hex');
const random = () => randomBytes(32).toString('hex');
const equal = (a, b) => { const left = Buffer.from(a), right = Buffer.from(b); return left.length === right.length && timingSafeEqual(left, right); };
export const passwordHash = (password, salt) => scrypt(password, salt, 64, { N: 131072, r: 8, p: 1, maxmem: 256 * 1024 * 1024 });
export function passwordValid(password) {
  if (typeof password !== 'string' || [...password].length < 15 || password.length > 128) return false;
  const compact = password.toLowerCase().normalize('NFKC').replace(/[^a-z0-9áéíóúñ]/g, '');
  return compact.length >= 10 && !/^(.)\1+$/u.test(compact) && !/^(?:password|contraseña|1234567890?|qwerty|azora|admin)+\d*$/u.test(compact) && !/^(?:1234567890?)+\d*$/.test(compact) && !['correcthorsebatterystaple', 'unadosytrescontraseña'].includes(compact);
}
export function createAuthentication(db, options = {}) {
  db.exec(`CREATE TABLE IF NOT EXISTS owner (id INTEGER PRIMARY KEY CHECK(id=1), account_id TEXT NOT NULL, email TEXT NOT NULL, name TEXT NOT NULL, salt TEXT NOT NULL, verifier TEXT NOT NULL, vault TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, csrf TEXT NOT NULL, created_at INTEGER NOT NULL, touched_at INTEGER NOT NULL, expires_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS login_limit (id INTEGER PRIMARY KEY CHECK(id=1), failures INTEGER NOT NULL, blocked_until INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS security_events (id INTEGER PRIMARY KEY, event TEXT NOT NULL, created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS recovery_tickets (token_hash TEXT PRIMARY KEY, vault_digest TEXT NOT NULL, expires_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS mfa_pending (session_hash TEXT PRIMARY KEY,payload TEXT NOT NULL,expires_at INTEGER NOT NULL);`);
  const columns = db.prepare('PRAGMA table_info(sessions)').all().map(row => row.name);
  if (!columns.includes('reauth_until')) db.exec('ALTER TABLE sessions ADD COLUMN reauth_until INTEGER NOT NULL DEFAULT 0');
  if (!columns.includes('agent')) db.exec("ALTER TABLE sessions ADD COLUMN agent TEXT NOT NULL DEFAULT ''");
  const ownerColumns = db.prepare('PRAGMA table_info(owner)').all().map(row => row.name);
  if (!ownerColumns.includes('mfa_secret')) db.exec('ALTER TABLE owner ADD COLUMN mfa_secret TEXT');
  if (!ownerColumns.includes('mfa_last_step')) db.exec('ALTER TABLE owner ADD COLUMN mfa_last_step INTEGER NOT NULL DEFAULT -1');
  let hashing = false;
  const owner = () => db.prepare('SELECT * FROM owner WHERE id=1').get();
  const publicOwner = row => ({ id: row.account_id, email: row.email, name: row.name, vault: JSON.parse(row.vault), mfaEnabled: !!row.mfa_secret, mfaAvailable: !!options.mfaAvailable, remote: !!options.secure, ...(options.identity ? options.identity() : {}) });
  const audit = event => { db.prepare('INSERT INTO security_events (event,created_at) VALUES (?,?)').run(event, new Date().toISOString()); db.exec('DELETE FROM security_events WHERE id < (SELECT MAX(id)-1999 FROM security_events)'); };
  const cookieName = () => typeof options.cookieName === 'function' ? options.cookieName() : options.cookieName || 'azora_session';
  const cookie = (token, maxAge = 28800) => `${cookieName()}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}${options.secure ? '; Secure' : ''}`;
  const tokenOf = req => { const prefix = cookieName() + '='; return (req.headers.cookie || '').split(';').map(s => s.trim()).find(s => s.startsWith(prefix))?.slice(prefix.length) || ''; };
  const session = req => {
    const token = tokenOf(req);
    if (!/^[a-f0-9]{64}$/.test(token)) return null;
    const now = Date.now();
    db.prepare('DELETE FROM sessions WHERE expires_at<=? OR touched_at<?').run(now, now - 30 * 60000);
    const row = db.prepare('SELECT * FROM sessions WHERE token_hash=?').get(hash(token));
    if (row) db.prepare('UPDATE sessions SET touched_at=? WHERE token_hash=?').run(now, row.token_hash);
    return row || null;
  };
  const issue = (req, res, row) => {
    const old = tokenOf(req); if (old) db.prepare('DELETE FROM sessions WHERE token_hash=?').run(hash(old));
    const token = random(), csrf = random(), now = Date.now();
    db.prepare('DELETE FROM sessions WHERE expires_at<=?').run(now);
    db.prepare('INSERT INTO sessions (token_hash,csrf,created_at,touched_at,expires_at,reauth_until,agent) VALUES (?,?,?,?,?,?,?)').run(hash(token), csrf, now, now, now + 8 * 3600000, now + 5 * 60000, String(req.headers['user-agent'] || 'Navegador local').slice(0, 180));
    res.setHeader('Set-Cookie', cookie(token));
    options.onSession?.(hash(token), row.account_id);
    return { account: publicOwner(row), csrf, expiresAt: now + 8 * 3600000, freshUntil: now + 5 * 60000 };
  };
  const rejectAttempt = reply => {
    const limit = db.prepare('SELECT failures FROM login_limit WHERE id=1').get();
    const failures = (limit?.failures || 0) + 1;
    db.prepare('INSERT INTO login_limit VALUES (1,?,?) ON CONFLICT(id) DO UPDATE SET failures=excluded.failures,blocked_until=excluded.blocked_until').run(failures, failures >= 5 ? Date.now() + 60000 : 0);
    audit('login_rejected'); reply(401, { error: 'Los datos de acceso no coinciden.' });
  };
  const limited = (res, reply) => {
    const limit = db.prepare('SELECT * FROM login_limit WHERE id=1').get();
    if (limit?.blocked_until > Date.now()) { res.setHeader('Retry-After', String(Math.ceil((limit.blocked_until - Date.now()) / 1000))); reply(429, { error: 'Demasiados intentos. Espera un minuto antes de volver a intentar.' }); return true; }
    return false;
  };
  const requireRecent = (req, reply) => {
    const current = session(req);
    if (!current) { reply(401, { error: 'Inicia sesión para continuar.' }); return null; }
    if (current.reauth_until < Date.now()) { reply(403, { error: 'Confirma tu contraseña para realizar esta acción.', code: 'REAUTH_REQUIRED' }); return null; }
    return current;
  };
  const totp = (secret, email) => new OTPAuth.TOTP({ issuer: 'Azora', label: email, algorithm: 'SHA1', digits: 6, period: 30, secret: OTPAuth.Secret.fromBase32(secret) });
  function verifyTotp(row, code, consume = true) {
    if (!row.mfa_secret) return true;
    if (!options.revealMfa || !/^[0-9]{6}$/.test(code || '')) return false;
    const secret = options.revealMfa(row.mfa_secret, 'totp-secret').secret;
    const delta = totp(secret, row.email).validate({ token: code, window: 1 });
    const step = Math.floor(Date.now() / 30000) + (delta ?? 0);
    if (delta === null || step <= row.mfa_last_step) return false;
    if (consume) db.prepare('UPDATE owner SET mfa_last_step=? WHERE id=1').run(step);
    return true;
  }
  async function securityRoute(pathname, req, res, reply, readJson) {
    const recoveryStart = pathname === '/api/auth/recovery/start', recoveryFinish = pathname === '/api/auth/recovery/finish';
    const known = ['/api/auth/sessions', '/api/auth/events', '/api/auth/reauth', '/api/auth/revoke', '/api/auth/revoke-others', '/api/auth/password', '/api/auth/recovery-key', '/api/auth/mfa/start', '/api/auth/mfa/confirm', '/api/auth/mfa/disable'];
    if (!recoveryStart && !recoveryFinish && !known.includes(pathname)) return false;
    if (!recoveryStart && !recoveryFinish && !authorize(req, reply)) return true;
    if (req.method === 'GET' && pathname === '/api/auth/sessions') {
      const active = session(req);
      reply(200, { sessions: db.prepare('SELECT token_hash,created_at,touched_at,expires_at,agent FROM sessions ORDER BY created_at DESC').all().map(row => ({ id: row.token_hash, current: row.token_hash === active.token_hash, createdAt: row.created_at, lastActiveAt: row.touched_at, expiresAt: row.expires_at, device: row.agent })) }); return true;
    }
    if (req.method === 'GET' && pathname === '/api/auth/events') { reply(200, { events: db.prepare('SELECT id,event,created_at FROM security_events ORDER BY id DESC LIMIT 100').all() }); return true; }
    if (req.method !== 'POST') { reply(405, { error: 'Método no permitido.' }); return true; }
    const body = await readJson(65536);
    if (!recoveryStart && !recoveryFinish && !authorize(req, reply)) return true;
    if (pathname === '/api/auth/revoke' || pathname === '/api/auth/revoke-others') {
      const current = requireRecent(req, reply); if (!current) return true;
      if (pathname.endsWith('revoke-others')) db.prepare('DELETE FROM sessions WHERE token_hash<>?').run(current.token_hash);
      else {
        if (!/^[a-f0-9]{64}$/.test(body?.sessionId || '') || body.sessionId === current.token_hash) { reply(400, { error: 'Para cerrar esta sesión usa el candado de la cabecera.' }); return true; }
        db.prepare('DELETE FROM sessions WHERE token_hash=?').run(body.sessionId);
      }
      audit('sessions_revoked'); reply(200, { ok: true }); return true;
    }
    if (hashing) { reply(429, { error: 'Hay otro acceso en proceso. Espera unos segundos.' }); return true; }
    if (limited(res, reply)) return true;
    hashing = true;
    try {
      const row = owner();
      if (recoveryFinish) {
        const ticket = /^[a-f0-9]{64}$/.test(body?.ticket || '') && db.prepare('SELECT * FROM recovery_tickets WHERE token_hash=?').get(hash(body.ticket));
        if (!row || !ticket || ticket.expires_at <= Date.now() || ticket.vault_digest !== hash(row.vault)) { reply(401, { error: 'La solicitud de recuperación terminó. Vuelve a comenzar.' }); return true; }
      }
      if (recoveryStart) {
        let validCode = false;
        try { validCode = row && equal(await recoveryVerifier(body?.code), JSON.parse(row.vault).recovery?.verifier || ''); } catch { /* Mismo rechazo para todos los datos incorrectos. */ }
        if (!validCode || String(body?.email || '').trim().toLowerCase() !== row.email) { rejectAttempt(reply); return true; }
        const token = random();
        db.prepare('DELETE FROM recovery_tickets WHERE expires_at<=?').run(Date.now());
        db.prepare('INSERT INTO recovery_tickets VALUES (?,?,?)').run(hash(token), hash(row.vault), Date.now() + 5 * 60000);
        options.onRecovery?.(hash(token), row.account_id);
        db.exec('DELETE FROM login_limit'); audit('recovery_started');
        reply(200, { ticket: token, account: publicOwner(row) }); return true;
      }
      if (pathname === '/api/auth/mfa/confirm') {
        const current = requireRecent(req, reply); if (!current) return true;
        const pending = db.prepare('SELECT * FROM mfa_pending WHERE session_hash=?').get(current.token_hash);
        if (!pending || pending.expires_at <= Date.now()) { reply(400, { error: 'La configuración terminó. Genera otro QR.' }); return true; }
        const secret = options.revealMfa(pending.payload, 'totp-secret').secret;
        const delta = totp(secret, row.email).validate({ token: String(body.code || ''), window: 1 });
        if (delta === null) { rejectAttempt(reply); return true; }
        db.prepare('UPDATE owner SET mfa_secret=?,mfa_last_step=? WHERE id=1').run(pending.payload, Math.floor(Date.now() / 30000) + delta);
        db.exec('DELETE FROM mfa_pending; DELETE FROM sessions; DELETE FROM login_limit'); audit('mfa_enabled'); reply(200, issue(req, res, owner())); return true;
      }
      const password = recoveryFinish ? body?.newPassword : body?.currentPassword;
      if (typeof password !== 'string' || password.length > 128 || !row) { rejectAttempt(reply); return true; }
      if (!recoveryFinish && !equal((await passwordHash(password, row.salt)).toString('hex'), row.verifier)) { rejectAttempt(reply); return true; }
      if (!recoveryFinish && !authorize(req, reply)) return true;
      if (['/api/auth/reauth', '/api/auth/password', '/api/auth/recovery-key'].includes(pathname) && row.mfa_secret && session(req).reauth_until < Date.now() && !verifyTotp(row, body.totp)) { rejectAttempt((status, packet) => reply(status, { ...packet, error: 'Escribe un código vigente de tu aplicación autenticadora.', code: 'MFA_REQUIRED' })); return true; }
      if (pathname === '/api/auth/mfa/start') {
        if (!options.mfaAvailable || !options.protectMfa || JSON.parse(row.vault).version !== 2) { reply(400, { error: 'Configura primero la recuperación y la protección de integraciones del servidor.' }); return true; }
        const current = requireRecent(req, reply); if (!current) return true;
        const secret = new OTPAuth.Secret({ size: 20 }).base32, uri = totp(secret, row.email).toString();
        db.prepare('INSERT INTO mfa_pending VALUES (?,?,?) ON CONFLICT(session_hash) DO UPDATE SET payload=excluded.payload,expires_at=excluded.expires_at').run(current.token_hash, options.protectMfa({ secret }, 'totp-secret'), Date.now() + 5 * 60000);
        reply(200, { secret, uri, qr: await QRCode.toDataURL(uri, { width: 260, margin: 2, errorCorrectionLevel: 'M' }) }); return true;
      }
      if (pathname === '/api/auth/mfa/disable') {
        if (!verifyTotp(row, body.totp)) { rejectAttempt(reply); return true; }
        db.exec('UPDATE owner SET mfa_secret=NULL,mfa_last_step=-1; DELETE FROM sessions; DELETE FROM mfa_pending'); audit('mfa_disabled'); reply(200, issue(req, res, owner())); return true;
      }
      if (pathname === '/api/auth/reauth') {
        const current = session(req), until = Date.now() + 5 * 60000;
        db.prepare('UPDATE sessions SET reauth_until=? WHERE token_hash=?').run(until, current.token_hash);
        db.exec('DELETE FROM login_limit'); audit('identity_confirmed'); reply(200, { freshUntil: until }); return true;
      }
      const nextPassword = pathname === '/api/auth/recovery-key' ? password : body.newPassword;
      if (!passwordValid(nextPassword)) { reply(400, { error: 'Usa una frase de 15 a 128 caracteres que no sea una contraseña común.' }); return true; }
      validateVault(body.vault);
      if (body.vault.version !== 2 || body.vault.id !== row.account_id) throw new Error('La nueva protección no corresponde a este espacio.');
      const nextKey = await unlockVault(nextPassword, body.vault);
      // La envoltura puede cambiar, pero debe conservar exactamente la clave de los registros.
      await unseal(JSON.parse(row.vault).check, nextKey, row.account_id, 'check');
      if (owner().vault !== row.vault) { reply(409, { error: 'El acceso cambió en otra sesión. Vuelve a iniciar sesión.' }); return true; }
      if (recoveryFinish) {
        const ticket = /^[a-f0-9]{64}$/.test(body.ticket || '') && db.prepare('SELECT * FROM recovery_tickets WHERE token_hash=?').get(hash(body.ticket));
        if (!ticket || ticket.expires_at <= Date.now() || ticket.vault_digest !== hash(row.vault)) { reply(401, { error: 'La solicitud de recuperación terminó. Vuelve a comenzar.' }); return true; }
      } else if (!authorize(req, reply)) return true;
      const salt = random(), verifier = (await passwordHash(nextPassword, salt)).toString('hex');
      // Revalidación tras los cálculos costosos; no acepta una sesión revocada durante ellos.
      if (!recoveryFinish && !authorize(req, reply)) return true;
      if (owner().vault !== row.vault) { reply(409, { error: 'El acceso cambió en otra sesión.' }); return true; }
      db.exec('BEGIN IMMEDIATE');
      try {
        if (recoveryFinish) {
          const consumed = db.prepare('DELETE FROM recovery_tickets WHERE token_hash=? AND expires_at>? AND vault_digest=?').run(hash(body.ticket), Date.now(), hash(row.vault));
          if (consumed.changes !== 1) throw new Error('La solicitud de recuperación terminó.');
        }
        db.prepare('UPDATE owner SET salt=?,verifier=?,vault=? WHERE id=1').run(salt, verifier, JSON.stringify(body.vault));
        if (recoveryFinish) db.exec('UPDATE owner SET mfa_secret=NULL,mfa_last_step=-1; DELETE FROM mfa_pending');
        db.exec('DELETE FROM sessions; DELETE FROM recovery_tickets; DELETE FROM login_limit; COMMIT');
      } catch (error) { if (db.isTransaction) db.exec('ROLLBACK'); throw error; }
      audit(recoveryFinish ? 'access_recovered' : pathname.endsWith('recovery-key') ? 'recovery_configured' : 'password_changed');
      reply(200, issue(req, res, owner())); return true;
    } finally { hashing = false; }
  }
  async function route(pathname, req, res, reply, readJson) {
    if (await securityRoute(pathname, req, res, reply, readJson)) return true;
    if (pathname === '/api/auth/status' && req.method === 'GET') { const row = owner(); reply(200, { configured: !!row, setupTokenRequired: !row && !!options.setupToken, requiresTotp: !!row?.mfa_secret, remote: !!options.secure }); return true; }
    if (pathname === '/api/auth/session' && req.method === 'GET') {
      const current = session(req), row = owner();
      reply(current && row ? 200 : 401, current && row ? { account: publicOwner(row), csrf: current.csrf, expiresAt: current.expires_at, freshUntil: current.reauth_until } : { error: 'Inicia sesión para continuar.' }); return true;
    }
    if (!['/api/auth/register', '/api/auth/login', '/api/auth/logout'].includes(pathname)) return false;
    if (req.method !== 'POST') { reply(405, { error: 'Método no permitido.' }); return true; }
    if (pathname === '/api/auth/logout') {
      const current = session(req);
      if (current && !equal(req.headers['x-csrf-token'] || '', current.csrf)) { reply(403, { error: 'Solicitud de sesión no válida.' }); return true; }
      if (current) db.prepare('DELETE FROM sessions WHERE token_hash=?').run(current.token_hash);
      res.setHeader('Set-Cookie', cookie('', 0)); audit('session_closed'); reply(200, { ok: true }); return true;
    }
    if (hashing) { reply(429, { error: 'Hay otro acceso en proceso. Espera unos segundos.' }); return true; }
    const body = await readJson(65536);
    if (hashing) { reply(429, { error: 'Hay otro acceso en proceso. Espera unos segundos.' }); return true; }
    const limit = db.prepare('SELECT * FROM login_limit WHERE id=1').get();
    if (limit?.blocked_until > Date.now()) { res.setHeader('Retry-After', String(Math.ceil((limit.blocked_until - Date.now()) / 1000))); reply(429, { error: 'Demasiados intentos. Espera un minuto antes de volver a intentar.' }); return true; }
    const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
    const password = body?.password;
    if (!email || email.length > 150 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || typeof password !== 'string' || password.length > 128) { reply(400, { error: 'Revisa el correo y la contraseña.' }); return true; }
    hashing = true;
    try {
      let row = owner();
      if (pathname.endsWith('/register')) {
        if (row) { reply(409, { error: 'Este equipo ya tiene una cuenta propietaria. Inicia sesión.' }); return true; }
        if (options.setupToken && !equal(String(body.setupToken || ''), options.setupToken)) { reply(403, { error: 'Escribe la clave de instalación configurada por el propietario del servidor.' }); return true; }
        if (!passwordValid(password) || typeof body.name !== 'string' || !body.name.trim() || body.name.length > 120) { reply(400, { error: 'Escribe tu nombre y una frase de contraseña de 15 a 128 caracteres.' }); return true; }
        validateVault(body.vault);
        await unlockVault(password, body.vault);
        const salt = random(), verifier = (await passwordHash(password, salt)).toString('hex');
        db.prepare('INSERT INTO owner (id,account_id,email,name,salt,verifier,vault) VALUES (1,?,?,?,?,?,?)').run(body.vault.id, email, body.name.trim(), salt, verifier, JSON.stringify(body.vault));
        row = owner(); audit('owner_created');
      } else {
        const verifier = row ? await passwordHash(password, row.salt) : await passwordHash(password, 'azora-unconfigured-account');
        if (!row || !equal(email, row.email) || !equal(verifier.toString('hex'), row.verifier)) {
          const failures = (limit?.failures || 0) + 1;
          db.prepare('INSERT INTO login_limit VALUES (1,?,?) ON CONFLICT(id) DO UPDATE SET failures=excluded.failures,blocked_until=excluded.blocked_until').run(failures, failures >= 5 ? Date.now() + 60000 : 0);
          audit('login_rejected'); reply(401, { error: 'El correo o la contraseña no coinciden.' }); return true;
        }
        if (row.mfa_secret && !verifyTotp(row, body.totp)) { rejectAttempt((status, packet) => reply(status, { ...packet, error: 'El código de la aplicación autenticadora no coincide o ya fue utilizado.', code: 'MFA_REQUIRED' })); return true; }
        db.exec('DELETE FROM login_limit'); audit('login_accepted');
      }
      reply(200, issue(req, res, row)); return true;
    } finally { hashing = false; }
  }
  function authorize(req, reply) {
    const current = session(req);
    if (!current) { reply(401, { error: 'Inicia sesión para acceder a los datos.' }); return false; }
    if (!['GET', 'HEAD'].includes(req.method) && !equal(req.headers['x-csrf-token'] || '', current.csrf)) { reply(403, { error: 'La solicitud no tiene una protección de sesión válida.' }); return false; }
    return true;
  }
  return { route, authorize, requireRecent, session, owner: () => owner()?.account_id, account: () => owner() && publicOwner(owner()), audit };
}
