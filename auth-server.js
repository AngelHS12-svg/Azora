import { randomBytes, scrypt as scryptCallback, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { validateVault, unlockVault } from './vault.js';

const scrypt = promisify(scryptCallback);
const hash = text => createHash('sha256').update(text).digest('hex');
const random = () => randomBytes(32).toString('hex');
const equal = (a, b) => { const left = Buffer.from(a), right = Buffer.from(b); return left.length === right.length && timingSafeEqual(left, right); };
const passwordHash = (password, salt) => scrypt(password, salt, 64, { N: 131072, r: 8, p: 1, maxmem: 256 * 1024 * 1024 });
export function passwordValid(password) {
  return typeof password === 'string' && [...password].length >= 15 && password.length <= 128 && !/^(.)\1+$/u.test(password) && !['passwordpassword', '123456789012345', 'contraseñacontraseña'].includes(password.toLowerCase());
}
export function createAuthentication(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS owner (id INTEGER PRIMARY KEY CHECK(id=1), account_id TEXT NOT NULL, email TEXT NOT NULL, name TEXT NOT NULL, salt TEXT NOT NULL, verifier TEXT NOT NULL, vault TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, csrf TEXT NOT NULL, created_at INTEGER NOT NULL, touched_at INTEGER NOT NULL, expires_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS login_limit (id INTEGER PRIMARY KEY CHECK(id=1), failures INTEGER NOT NULL, blocked_until INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS security_events (id INTEGER PRIMARY KEY, event TEXT NOT NULL, created_at TEXT NOT NULL);`);
  let hashing = false;
  const owner = () => db.prepare('SELECT * FROM owner WHERE id=1').get();
  const publicOwner = row => ({ id: row.account_id, email: row.email, name: row.name, vault: JSON.parse(row.vault) });
  const audit = event => { db.prepare('INSERT INTO security_events (event,created_at) VALUES (?,?)').run(event, new Date().toISOString()); db.exec('DELETE FROM security_events WHERE id < (SELECT MAX(id)-199 FROM security_events)'); };
  const cookie = (token, maxAge = 28800) => `azora_session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}`;
  const tokenOf = req => (req.headers.cookie || '').split(';').map(s => s.trim()).find(s => s.startsWith('azora_session='))?.slice(14) || '';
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
    db.prepare('INSERT INTO sessions VALUES (?,?,?,?,?)').run(hash(token), csrf, now, now, now + 8 * 3600000);
    res.setHeader('Set-Cookie', cookie(token));
    return { account: publicOwner(row), csrf, expiresAt: now + 8 * 3600000 };
  };
  async function route(pathname, req, res, reply, readJson) {
    if (pathname === '/api/auth/status' && req.method === 'GET') { reply(200, { configured: !!owner() }); return true; }
    if (pathname === '/api/auth/session' && req.method === 'GET') {
      const current = session(req), row = owner();
      reply(current && row ? 200 : 401, current && row ? { account: publicOwner(row), csrf: current.csrf, expiresAt: current.expires_at } : { error: 'Inicia sesión para continuar.' }); return true;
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
        if (!passwordValid(password) || typeof body.name !== 'string' || !body.name.trim() || body.name.length > 120) { reply(400, { error: 'Escribe tu nombre y una frase de contraseña de 15 a 128 caracteres.' }); return true; }
        validateVault(body.vault);
        await unlockVault(password, body.vault);
        const salt = random(), verifier = (await passwordHash(password, salt)).toString('hex');
        db.prepare('INSERT INTO owner VALUES (1,?,?,?,?,?,?)').run(body.vault.id, email, body.name.trim(), salt, verifier, JSON.stringify(body.vault));
        row = owner(); audit('owner_created');
      } else {
        const verifier = row ? await passwordHash(password, row.salt) : await passwordHash(password, 'azora-unconfigured-account');
        if (!row || !equal(email, row.email) || !equal(verifier.toString('hex'), row.verifier)) {
          const failures = (limit?.failures || 0) + 1;
          db.prepare('INSERT INTO login_limit VALUES (1,?,?) ON CONFLICT(id) DO UPDATE SET failures=excluded.failures,blocked_until=excluded.blocked_until').run(failures, failures >= 5 ? Date.now() + 60000 : 0);
          audit('login_rejected'); reply(401, { error: 'El correo o la contraseña no coinciden.' }); return true;
        }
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
  return { route, authorize, owner: () => owner()?.account_id, audit };
}
