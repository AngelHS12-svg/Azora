import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { createAuthentication, passwordValid } from './auth-server.js';
import { validateVault, unlockVault, SEALED_FORMAT } from './vault.js';
import { createIntegrations, tokenHash } from './integrations.js';
import { createOnlineServices } from './online-server.js';
import { createBackupService } from './backup-server.js';

const fail = (message, status = 400) => { const error = new Error(message); error.status = status; throw error; };
const emailOf = value => typeof value === 'string' ? value.trim().toLowerCase() : '';
const safeRole = role => ['business', 'client'].includes(role);
export function createPlatform({ directory, env = process.env, cookieName }) {
  mkdirSync(path.join(directory, 'accounts'), { recursive: true });
  const registry = new DatabaseSync(path.join(directory, 'platform.sqlite'));
  registry.exec(`PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY,vault_id TEXT UNIQUE NOT NULL,email TEXT UNIQUE NOT NULL,role TEXT NOT NULL,name TEXT NOT NULL,business_name TEXT NOT NULL,slug TEXT UNIQUE,legacy INTEGER NOT NULL DEFAULT 0,status TEXT NOT NULL DEFAULT 'pending',created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS session_routes (token_hash TEXT PRIMARY KEY,user_id TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS recovery_routes (token_hash TEXT PRIMARY KEY,user_id TEXT NOT NULL,expires_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS client_bookings (account_id TEXT NOT NULL,company_id TEXT NOT NULL,reservation_id TEXT NOT NULL,payload TEXT NOT NULL,created_at TEXT NOT NULL,PRIMARY KEY(account_id,company_id,reservation_id));`);
  const integrations = createIntegrations(env);
  const unknownAccount = createAuthentication(registry, { cookieName, secure: !!env.PUBLIC_ORIGIN });
  const stores = new Map();
  let accessBusy = false;
  const userById = id => registry.prepare("SELECT * FROM users WHERE id=? AND status='active'").get(id);
  const publicIdentity = row => ({ role: row.role, businessName: row.business_name, companySlug: row.slug, userId: row.id, legacy: !!row.legacy });
  function storeFor(row) {
    if (stores.has(row.id)) return stores.get(row.id);
    // Las rutas de disco siempre derivan de UUID generados por el servidor.
    if (!/^[a-f0-9-]{36}$/.test(row.id)) throw new Error('Identificador interno inválido.');
    const db = new DatabaseSync(row.legacy ? path.join(directory, 'ronda.sqlite') : path.join(directory, 'accounts', row.id + '.sqlite'));
    db.exec('PRAGMA journal_mode=WAL; PRAGMA secure_delete=ON; CREATE TABLE IF NOT EXISTS workspace (id INTEGER PRIMARY KEY CHECK(id=1),revision INTEGER NOT NULL,payload TEXT NOT NULL,updated_at TEXT NOT NULL); CREATE TABLE IF NOT EXISTS history (revision INTEGER PRIMARY KEY,payload TEXT NOT NULL,updated_at TEXT NOT NULL)');
    // Una empresa nueva no puede cobrar con la cuenta Stripe de otra consulta.
    const companyEnv = row.legacy ? env : { ...env, STRIPE_SECRET_KEY: '', STRIPE_WEBHOOK_SECRET: '', STRIPE_PRICE_ID: '' };
    const services = createIntegrations({ ...companyEnv, AZORA_COMPANY_SLUG: row.slug || '', AZORA_COMPANY_ID: row.id });
    const auth = createAuthentication(db, {
      cookieName, secure: !!env.PUBLIC_ORIGIN, identity: () => publicIdentity(row),
      mfaAvailable: integrations.status().protectedContacts, protectMfa: integrations.protect, revealMfa: integrations.reveal,
      onSession: hash => registry.prepare('INSERT OR REPLACE INTO session_routes VALUES (?,?)').run(hash, row.id),
      onRecovery: hash => registry.prepare('INSERT OR REPLACE INTO recovery_routes VALUES (?,?,?)').run(hash, row.id, Date.now() + 5 * 60000),
    });
    const backupService = createBackupService(db, auth, row.role === 'business' && env.AZORA_BACKUP_DIR ? path.join(env.AZORA_BACKUP_DIR, row.id) : '');
    const online = row.role === 'business' ? createOnlineServices(db, auth, services) : null;
    const isSealed = value => { try { return JSON.parse(value).format === SEALED_FORMAT; } catch { return false; } };
    const legacyRows = () => [...db.prepare('SELECT revision,payload FROM workspace').all().filter(r => !isSealed(r.payload)).map(r => ({ kind: 'current', revision: r.revision })), ...db.prepare('SELECT revision,payload FROM history').all().filter(r => !isSealed(r.payload)).map(r => ({ kind: 'history', revision: r.revision }))];
    if (legacyRows().length) db.prepare("INSERT INTO maintenance VALUES ('encryption-finished','0') ON CONFLICT(key) DO UPDATE SET value='0'").run();
    const readState = () => { const value = db.prepare('SELECT * FROM workspace WHERE id=1').get(); return value ? { revision: value.revision, data: JSON.parse(value.payload), updatedAt: value.updated_at } : { revision: 0, data: null }; };
    const store = { row, db, auth, online, services, backupService, isSealed, legacyRows, readState };
    stores.set(row.id, store);
    return store;
  }
  const legacyDB = new DatabaseSync(path.join(directory, 'ronda.sqlite'));
  const hasOwner = legacyDB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='owner'").get();
  const oldOwner = hasOwner && legacyDB.prepare('SELECT account_id,email,name FROM owner WHERE id=1').get();
  if (oldOwner && !registry.prepare('SELECT id FROM users WHERE vault_id=?').get(oldOwner.account_id)) {
    const id = randomUUID();
    registry.prepare("INSERT INTO users VALUES (?,?,?,?,?,?,?,1,'active',?)").run(id, oldOwner.account_id, oldOwner.email, 'business', oldOwner.name, oldOwner.name, 'consulta-principal', new Date().toISOString());
    const hasSessions = legacyDB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='sessions'").get();
    if (hasSessions) for (const entry of legacyDB.prepare('SELECT token_hash FROM sessions').all()) registry.prepare('INSERT OR IGNORE INTO session_routes VALUES (?,?)').run(entry.token_hash, id);
  }
  legacyDB.close();
  // Reanuda trabajos de las empresas aunque sus navegadores estén cerrados.
  for (const row of registry.prepare("SELECT * FROM users WHERE role='business' AND status='active'").all()) storeFor(row);
  const tokenFrom = req => { const name = typeof cookieName === 'function' ? cookieName() : cookieName; return (req.headers.cookie || '').split(';').map(s => s.trim()).find(s => s.startsWith(name + '='))?.slice(name.length + 1) || ''; };
  function current(req) {
    const token = tokenFrom(req); if (!/^[a-f0-9]{64}$/.test(token)) return null;
    const route = registry.prepare('SELECT user_id FROM session_routes WHERE token_hash=?').get(tokenHash(token));
    const row = route && userById(route.user_id); if (!row) return null;
    const store = storeFor(row);
    if (!store.auth.session(req)) { registry.prepare('DELETE FROM session_routes WHERE token_hash=?').run(tokenHash(token)); return null; }
    return store;
  }
  function company(slug) {
    const row = slug ? registry.prepare("SELECT * FROM users WHERE slug=? AND role='business' AND status='active'").get(slug) : registry.prepare("SELECT * FROM users WHERE legacy=1 AND status='active'").get();
    if (!row) fail('Selecciona una consulta válida para abrir su agenda.', 404);
    return storeFor(row);
  }
  async function authentication(url, req, res, reply, readJson) {
    const pathname = url.pathname;
    if (!pathname.startsWith('/api/auth/')) return false;
    if (pathname === '/api/auth/status' && req.method === 'GET') {
      reply(200, { platform: true, configured: !!registry.prepare("SELECT 1 FROM users WHERE status='active' LIMIT 1").get(), registrationOpen: env.AZORA_REGISTRATION_OPEN !== '0', remote: !!env.PUBLIC_ORIGIN, requiresTotp: false, turnstileSiteKey: integrations.status().turnstileSiteKey }); return true;
    }
    if (req.method === 'POST' && pathname !== '/api/auth/logout' && accessBusy) { reply(429, { error: 'Hay otro acceso en proceso. Vuelve a intentar en unos segundos.' }); return true; }
    const body = req.method === 'POST' && pathname !== '/api/auth/logout' ? await readJson(65536) : null;
    if (pathname === '/api/auth/register') {
      if (req.method !== 'POST') { reply(405, { error: 'Método no permitido.' }); return true; }
      if (env.AZORA_REGISTRATION_OPEN === '0') { reply(403, { error: 'El registro de cuentas está cerrado por el administrador.' }); return true; }
      if (!safeRole(body?.role) || !passwordValid(body.password) || typeof body.name !== 'string' || !body.name.trim() || body.name.length > 120 || (body.role === 'business' && (typeof body.businessName !== 'string' || !body.businessName.trim() || body.businessName.length > 100))) fail('Elige tu tipo de cuenta y completa tu nombre, correo y contraseña.');
      const email = emailOf(body.email); if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 150) fail('Escribe un correo válido.');
      validateVault(body.vault);
      if (registry.prepare('SELECT 1 FROM users WHERE email=? OR vault_id=?').get(email, body.vault.id)) fail('Ese correo no está disponible para un registro nuevo. Inicia sesión o recupera tu acceso.', 409);
      await integrations.verifyChallenge(body.challengeToken, 'registration');
      if (accessBusy) { reply(429, { error: 'Espera a que termine el acceso anterior.' }); return true; }
      accessBusy = true;
      const id = randomUUID(), business = body.role === 'business' ? body.businessName.trim() : '';
      const prefix = business.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'consulta';
      const row = { id, vault_id: body.vault.id, email, role: body.role, name: body.name.trim(), business_name: business, slug: body.role === 'business' ? prefix + '-' + id.slice(0, 8) : null, legacy: 0, status: 'pending' };
      try {
        await unlockVault(body.password, body.vault);
        if (registry.prepare('SELECT 1 FROM users WHERE email=? OR vault_id=?').get(email, body.vault.id)) fail('Ese correo no está disponible para un registro nuevo. Inicia sesión o recupera tu acceso.', 409);
        registry.prepare("INSERT INTO users VALUES (?,?,?,?,?,?,?,0,'pending',?)").run(id, row.vault_id, email, row.role, row.name, business, row.slug, new Date().toISOString());
        const store = storeFor(row); let result;
        await store.auth.route(pathname, req, res, (status, packet) => { result = { status, packet }; }, async () => ({ ...body, email }));
        if (result?.status === 200) { registry.prepare("UPDATE users SET status='active' WHERE id=?").run(id); row.status = 'active'; }
        else registry.prepare('DELETE FROM users WHERE id=?').run(id);
        reply(result?.status || 400, result?.packet || { error: 'No se pudo crear la cuenta.' });
      } catch (error) { registry.prepare("DELETE FROM users WHERE id=? AND status='pending'").run(id); if (row.status !== 'active') { const pending = stores.get(id); pending?.backupService.close(); pending?.online?.close(); pending?.db.close(); stores.delete(id); } throw error; }
      finally { accessBusy = false; }
      return true;
    }
    let store;
    if (['/api/auth/login', '/api/auth/recovery/start'].includes(pathname)) {
      const row = registry.prepare("SELECT * FROM users WHERE email=? AND status='active'").get(emailOf(body?.email));
      if (row) store = storeFor(row);
      else {
        accessBusy = true;
        try { await unknownAccount.route(pathname, req, res, reply, async () => body); }
        finally { accessBusy = false; }
        return true;
      }
    } else if (pathname === '/api/auth/recovery/finish') {
      registry.prepare('DELETE FROM recovery_routes WHERE expires_at<=?').run(Date.now());
      const route = registry.prepare('SELECT user_id FROM recovery_routes WHERE token_hash=?').get(tokenHash(body?.ticket || ''));
      const row = route && userById(route.user_id); if (row) store = storeFor(row);
    } else store = current(req);
    if (!store) {
      if (pathname === '/api/auth/logout') { res.setHeader('Set-Cookie', `${typeof cookieName === 'function' ? cookieName() : cookieName}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${env.PUBLIC_ORIGIN ? '; Secure' : ''}`); reply(200, { ok: true }); }
      else reply(401, { error: 'Inicia sesión para continuar.' });
      return true;
    }
    if (body && accessBusy) { reply(429, { error: 'Espera a que termine el acceso anterior.' }); return true; }
    if (body) accessBusy = true;
    try { if (!(await store.auth.route(pathname, req, res, reply, async () => body))) reply(404, { error: 'Recurso no encontrado.' }); }
    finally { if (body) accessBusy = false; }
    return true;
  }
  function linkBooking(client, clinic, body, result) {
    if (client?.row.role !== 'client' || !result?.reservation?.id || !/^[a-f0-9]{64}$/.test(body?.token || '')) return;
    registry.prepare('INSERT OR IGNORE INTO client_bookings VALUES (?,?,?,?,?)').run(client.row.id, clinic.row.id, result.reservation.id, integrations.protect({ token: body.token }, 'client-booking/' + client.row.id), new Date().toISOString());
  }
  async function clientRoute(url, req, res, reply, readJson, store) {
    if (!url.pathname.startsWith('/api/client/')) return false;
    if (!store) { reply(401, { error: 'Inicia sesión para continuar.' }); return true; }
    if (!store.auth.authorize(req, reply)) return true;
    if (store.row.role !== 'client') { reply(403, { error: 'Este apartado corresponde a cuentas de cliente.' }); return true; }
    if (url.pathname === '/api/client/companies' && req.method === 'GET') {
      const companies = [];
      for (const row of registry.prepare("SELECT * FROM users WHERE role='business' AND status='active' LIMIT 100").all()) {
        const clinic = storeFor(row), config = clinic.db.prepare('SELECT payload FROM booking_config WHERE id=1').get();
        if (!config) continue; const data = JSON.parse(config.payload);
        const connection = clinic.services.status();
        if (data.enabled && connection.protectedContacts && (!connection.internet || connection.antiSpam)) companies.push({ name: data.practice, slug: row.slug, timeZone: data.timeZone, services: data.services.map(({ id, name, duration, priceCents }) => ({ id, name, duration, priceCents })) });
      }
      reply(200, { companies }); return true;
    }
    if (url.pathname === '/api/client/reservations' && req.method === 'GET') {
      const reservations = [];
      for (const link of registry.prepare('SELECT * FROM client_bookings WHERE account_id=? ORDER BY created_at DESC LIMIT 200').all(store.row.id)) {
        const row = userById(link.company_id); if (!row) continue;
        const clinic = storeFor(row), reservation = clinic.db.prepare('SELECT * FROM reservations WHERE id=?').get(link.reservation_id); if (!reservation) continue;
        const token = integrations.reveal(link.payload, 'client-booking/' + store.row.id).token;
        const config = JSON.parse(clinic.db.prepare('SELECT payload FROM booking_config WHERE id=1').get()?.payload || '{}');
        reservations.push({ id: reservation.id, company: config.practice || row.business_name, slug: row.slug, service: reservation.service_name, date: reservation.date, time: reservation.time, duration: reservation.duration, status: reservation.status, priceCents: reservation.price_cents, paidCents: reservation.paid_cents, paymentMode: reservation.payment_mode, timeZone: config.timeZone, manageUrl: '/reservar?consulta=' + encodeURIComponent(row.slug) + '#reserva=' + reservation.id + '&clave=' + token });
      }
      reply(200, { reservations }); return true;
    }
    reply(404, { error: 'Recurso no encontrado.' }); return true;
  }
  function webhook(raw, signature) {
    const event = integrations.webhook(raw, signature), object = event.data?.object;
    const accountId = object?.metadata?.azoraOwner;
    const row = accountId ? registry.prepare("SELECT * FROM users WHERE vault_id=? AND role='business' AND status='active'").get(accountId) : registry.prepare("SELECT * FROM users WHERE legacy=1 AND status='active'").get();
    if (!row) fail('No se encontró la consulta del evento.');
    return storeFor(row).online.acceptWebhook(event);
  }
  return { authentication, current, company, clientRoute, linkBooking, webhook, close() { for (const store of stores.values()) { store.backupService.close(); store.online?.close(); store.db.close(); } registry.close(); } };
}
