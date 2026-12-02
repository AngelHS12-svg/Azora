import { resolveListenHost } from './hosting-config.js';
import { servePublicPage } from './public-pages.js';
import http from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { validateSealed } from './vault.js';
import { createPlatform } from './platform-store.js';

const root = path.dirname(fileURLToPath(import.meta.url));
const dataDir = process.env.AZORA_DATA_DIR || process.env.RONDA_DATA_DIR || path.join(root, 'data');
const port = Number(process.env.PORT || 4187);
const publicOrigin = process.env.PUBLIC_ORIGIN?.replace(/\/$/, '') || '';
const listenHost = resolveListenHost(process.env, publicOrigin);
if (publicOrigin) { const configured = new URL(publicOrigin); if (configured.protocol !== 'https:' || configured.username || configured.password || configured.pathname !== '/' || configured.search || configured.hash) throw new Error('PUBLIC_ORIGIN debe ser un origen HTTPS sin rutas ni credenciales.'); if (!process.env.AZORA_SETUP_TOKEN || process.env.AZORA_SETUP_TOKEN.length < 32) throw new Error('Configura AZORA_SETUP_TOKEN con al menos 32 caracteres antes de exponer el servidor.'); }
if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('PORT debe ser un puerto entre 0 y 65535.');
await mkdir(dataDir, { recursive: true });
const platform = createPlatform({ directory: dataDir, env: { ...process.env, PUBLIC_ORIGIN: publicOrigin }, cookieName: () => publicOrigin ? '__Host-azora_session' : 'azora_session_' + (server.address()?.port || port) });
const allowed = new Map([['/', ['index.html', 'text/html']], ['/index.html', ['index.html', 'text/html']], ['/reservar', ['reservar.html', 'text/html']], ['/reservar.html', ['reservar.html', 'text/html']], ...['biometric-flow.js', 'device.js', 'access-view.js', 'client-ui.js', 'app.js', 'db.js', 'domain.js', 'workspace.js', 'vault.js', 'auth-client.js', 'security-ui.js', 'privacy-ui.js', 'online-ui.js', 'time.js', 'reservar.js'].map(f => ['/' + f, [f, 'text/javascript']]), ...['client.css', 'ronda.css', 'auth.css', 'security.css', 'reservar.css'].map(f => ['/' + f, [f, 'text/css']]), ['/manifest.webmanifest', ['manifest.webmanifest', 'application/manifest+json']], ['/sw.js', ['sw.js', 'text/javascript']], ...['icon.svg', 'icon-maskable.svg', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png'].map(f => ['/icons/' + f, ['icons/' + f, f.endsWith('.svg') ? 'image/svg+xml' : 'image/png']])]);
const securityHeaders = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY', 'Permissions-Policy': 'camera=(), microphone=(), geolocation=()', 'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'", 'Cache-Control': 'no-cache' };
if (publicOrigin) securityHeaders['Strict-Transport-Security'] = 'max-age=31536000';
if (process.env.TURNSTILE_SITE_KEY) securityHeaders['Content-Security-Policy'] = "default-src 'self'; script-src 'self' https://challenges.cloudflare.com; style-src 'self'; img-src 'self' data:; connect-src 'self' https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'";
const buckets = new Map();
allowed.set('/manifest.json', ['manifest.webmanifest', 'application/manifest+json']);
allowed.set('/guide.css', ['guide.css', 'text/css']);
allowed.set('/state-transport.js',['state-transport.js','text/javascript']);
allowed.set('/sync-queue.js',['sync-queue.js','text/javascript']);
function rateLimited(req, pathname) {
  const group = pathname.startsWith('/api/auth/') ? 'auth' : ['GET', 'HEAD'].includes(req.method) ? 'read' : 'write';
  const key = req.socket.remoteAddress + ':' + group, now = Date.now();
  if (buckets.size > 2000) for (const [id, entry] of buckets) if (entry.until <= now) buckets.delete(id);
  const current = buckets.get(key);
  if (!current || current.until <= now) { buckets.set(key, { count: 1, until: now + 60000 }); return false; }
  current.count++; return current.count > (group === 'auth' ? 60 : group === 'read' ? 600 : 120);
}
const server = http.createServer(async (req, res) => {
  const reply = (status, body) => { res.writeHead(status, { ...securityHeaders, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(body)); };
  async function readJson(limit = 8 * 1024 * 1024) {
    if (!req.headers['content-type']?.startsWith('application/json')) { const error = new Error('Se requiere JSON.'); error.status = 415; throw error; }
    const chunks = []; let bytes = 0;
    for await (const chunk of req) {
      bytes += chunk.length;
      if (bytes > limit) { const error = new Error('El contenido supera el límite permitido.'); error.status = 413; throw error; }
      chunks.push(chunk);
    }
    try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw new Error('El contenido JSON no es válido.'); }
  }
  try {
    const boundPort = server.address().port;
    const hosts = ['localhost:' + boundPort, '127.0.0.1:' + boundPort, ...(publicOrigin ? [new URL(publicOrigin).host] : [])];
    if (!hosts.includes(req.headers.host)) return reply(403, { error: 'Host no permitido.' });
    const url = new URL(req.url, 'http://' + req.headers.host);
    if (url.pathname === '/health' && req.method === 'GET') return reply(200, { status: 'ok', app: 'Azora' });
    if (publicOrigin && req.headers['x-forwarded-proto'] !== 'https') { res.writeHead(308, { ...securityHeaders, Location: publicOrigin + url.pathname + url.search }); res.end(); return; }
    if (url.pathname.startsWith('/api/')) {
      if (url.pathname === '/api/stripe/webhook' && req.method === 'POST') {
        const chunks = []; let size = 0;
        for await (const chunk of req) { size += chunk.length; if (size > 1024 * 1024) return reply(413, { error: 'El evento supera el límite permitido.' }); chunks.push(chunk); }
        try { return reply(200, platform.webhook(Buffer.concat(chunks), req.headers['stripe-signature'])); }
        catch { return reply(400, { error: 'No se pudo verificar o procesar el evento de pago.' }); }
      }
      if (rateLimited(req, url.pathname)) { res.setHeader('Retry-After', '60'); return reply(429, { error: 'Hay demasiadas solicitudes. Espera un minuto antes de continuar.' }); }
      const sameOrigin = publicOrigin || 'http://' + req.headers.host;
      if ((req.headers.origin && req.headers.origin !== sameOrigin) || req.headers['sec-fetch-site'] === 'cross-site' || (!['GET', 'HEAD'].includes(req.method) && req.headers.origin !== sameOrigin)) return reply(403, { error: 'Origen no permitido.' });
      if (await platform.authentication(url, req, res, reply, readJson)) return;
      const user = platform.current(req);
      if (await platform.clientRoute(url, req, res, reply, readJson, user)) return;
      const isPublic = url.pathname.startsWith('/api/public/');
      if (!isPublic && !user) return reply(401, { error: 'Inicia sesión para continuar.' });
      if (!isPublic && user.row.role !== 'business') return reply(403, { error: 'Esta función corresponde a una cuenta de empresa o profesional.' });
      const context = isPublic ? platform.company(url.searchParams.get('consulta')) : user;
      const { db, auth, online, backupService, legacyRows, readState, isSealed } = context;
      let parsedBody;
      const readBody = async limit => parsedBody ??= await readJson(limit);
      const publicReply = (status, result) => {
        if (isPublic && url.pathname === '/api/public/reserve' && [200, 201].includes(status)) platform.linkBooking(user, context, parsedBody, result);
        reply(status, result);
      };
      if (await online.route(url, req, res, publicReply, readBody)) return;
      if (!auth.authorize(req, reply)) return;
      if (url.pathname === '/api/backups/status' && req.method === 'GET') return reply(200, backupService.status());
      if (url.pathname === '/api/backups/run' && req.method === 'POST') {
        if (!auth.requireRecent(req, reply)) return;
        return reply(200, await backupService.run(true));
      }
      if (url.pathname === '/api/migration' && req.method === 'GET') return reply(200, { records: legacyRows(), finishRequired: db.prepare("SELECT value FROM maintenance WHERE key='encryption-finished'").get()?.value !== '1' });
      if (url.pathname === '/api/migration/finish' && req.method === 'POST') {
        if (legacyRows().length) return reply(409, { error: 'Todavía hay registros pendientes de cifrar. No se borró información.' });
        if (db.prepare("SELECT value FROM maintenance WHERE key='encryption-finished'").get()?.value === '1') return reply(200, { ok: true });
        db.exec('PRAGMA wal_checkpoint(TRUNCATE); VACUUM; PRAGMA wal_checkpoint(TRUNCATE)');
        db.prepare("INSERT INTO maintenance VALUES ('encryption-finished','1') ON CONFLICT(key) DO UPDATE SET value='1'").run();
        auth.audit('legacy_encrypted'); return reply(200, { ok: true });
      }
      const migration = url.pathname.match(/^\/api\/migration\/(current|history)\/(\d+)$/);
      if (migration) {
        const table = migration[1] === 'current' ? 'workspace' : 'history';
        const revision = Number(migration[2]);
        const row = db.prepare('SELECT payload FROM ' + table + ' WHERE revision=?').get(revision);
        if (!row || isSealed(row.payload)) return reply(409, { error: 'Este registro ya cambió. Vuelve a iniciar la migración.' });
        if (req.method === 'GET') return reply(200, { data: JSON.parse(row.payload) });
        if (req.method !== 'PUT') return reply(405, { error: 'Método no permitido.' });
        const body = await readJson();
        if (!auth.authorize(req, reply)) return;
        validateSealed(body.data, auth.owner());
        const current = db.prepare('SELECT payload FROM ' + table + ' WHERE revision=?').get(revision);
        if (current?.payload !== row.payload) return reply(409, { error: 'El registro cambió durante el cifrado.' });
        db.prepare('UPDATE ' + table + ' SET payload=? WHERE revision=?').run(JSON.stringify(body.data), revision);
        return reply(200, { ok: true });
      }
      if (url.pathname !== '/api/state') return reply(404, { error: 'Recurso no encontrado.' });
      if (legacyRows().length) return reply(409, { error: 'Protege los registros anteriores antes de abrir este espacio.', code: 'MIGRATION_REQUIRED' });
      if (req.method === 'GET') return reply(200, readState());
      if (req.method !== 'PUT') return reply(405, { error: 'Método no permitido.' });
      const body = await readJson();
      // La sesión pudo revocarse mientras llegaba el cuerpo de la petición.
      if (!auth.authorize(req, reply)) return;
      if (!body || !Number.isSafeInteger(body.revision) || body.revision < 0) return reply(400, { error: 'La revisión del respaldo no es válida.' });
      validateSealed(body.data, auth.owner());
      db.exec('BEGIN IMMEDIATE');
      try {
        const current = readState();
        if (body.revision !== current.revision) { db.exec('ROLLBACK'); return reply(409, { error: 'Otro navegador guardó cambios. Conservamos tus datos locales.', revision: current.revision }); }
        if (body.availability) online.publishAvailability(body.availability, body.reminderMinutes, body.timeZone, true);
        const now = new Date().toISOString();
        if (current.data) db.prepare('INSERT OR REPLACE INTO history VALUES (?,?,?)').run(current.revision, JSON.stringify(current.data), current.updatedAt);
        db.prepare('INSERT INTO workspace VALUES (1,?,?,?) ON CONFLICT(id) DO UPDATE SET revision=excluded.revision,payload=excluded.payload,updated_at=excluded.updated_at').run(current.revision + 1, JSON.stringify(body.data), now);
        db.prepare('DELETE FROM history WHERE revision < ?').run(Math.max(0, current.revision - 19));
        db.exec('COMMIT'); return reply(200, { revision: current.revision + 1, updatedAt: now });
      } catch (error) { if (db.isTransaction) db.exec('ROLLBACK'); throw error; }
    }
    if (servePublicPage(url, req, res, securityHeaders, { remote: !!publicOrigin })) return;
    if (!['GET', 'HEAD'].includes(req.method)) return reply(405, { error: 'Método no permitido.' });
    const file = allowed.get(url.pathname);
    if (!file) return reply(404, { error: 'Recurso no encontrado.' });
    const buffer = await readFile(path.join(root, file[0]));
    res.writeHead(200, { ...securityHeaders, 'Content-Type': file[1] + '; charset=utf-8' });
    res.end(req.method === 'HEAD' ? undefined : buffer);
  } catch (error) { reply(error.code === 'ENOENT' ? 404 : error.status || 400, { error: error.code === 'ENOENT' ? 'Recurso no encontrado.' : error.message, ...(error.code === 'BOOKING_CONFLICT' ? { code: error.code } : {}) }); }
});
server.requestTimeout = 15000;
server.headersTimeout = 10000;
server.listen(port, listenHost, () => { console.log('Azora: ' + (publicOrigin || 'http://127.0.0.1:' + server.address().port) + '/\nAcceso protegido disponible.'); if (process.send) process.send({ port: server.address().port }); });
server.on('error', error => { console.error(error.message); platform.close(); process.exitCode = 1; });
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { server.close(() => { platform.close(); process.exit(0); }); });
