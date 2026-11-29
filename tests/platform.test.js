import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { createVault, seal, unseal } from '../vault.js';
import { sampleData } from '../domain.js';
import { addDays, zonedParts } from '../time.js';

test('plataforma: registro por tipo, datos separados, permisos y reservas propias', { timeout: 60000 }, async () => {
  const parent = path.resolve(os.tmpdir()), directory = await mkdtemp(path.join(parent, 'azora-platform-test-'));
  const child = fork(new URL('../server.js', import.meta.url), [], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe', 'ipc'], env: { ...process.env, PORT: '0', AZORA_BIND_HOST: '127.0.0.1', AZORA_MULTI_ACCOUNT: '1', AZORA_DATA_DIR: directory, PUBLIC_ORIGIN: '', AZORA_BACKUP_DIR: '', AZORA_INTEGRATION_KEY: randomBytes(32).toString('base64'), AZORA_REGISTRATION_OPEN: '1', STRIPE_SECRET_KEY: '', STRIPE_WEBHOOK_SECRET: '', RESEND_API_KEY: '', VAPID_SUBJECT: '', TURNSTILE_SITE_KEY: '', TURNSTILE_SECRET_KEY: '' } });
  let diagnostic = ''; child.stderr.on('data', value => { diagnostic += value; });
  try {
    const { port } = await new Promise((resolve, reject) => { const timeout = setTimeout(() => reject(new Error('Servidor no disponible: ' + diagnostic)), 10000); child.once('message', value => { clearTimeout(timeout); resolve(value); }); child.once('exit', () => { clearTimeout(timeout); reject(new Error(diagnostic)); }); child.once('error', reject); });
    const base = 'http://127.0.0.1:' + port;
    const call = async (route, { body, user, method = body === undefined ? 'GET' : 'POST' } = {}) => {
      const response = await fetch(base + route, { method, signal: AbortSignal.timeout(10000), headers: { ...(user?.cookie ? { Cookie: user.cookie, 'X-CSRF-Token': user.csrf } : {}), ...(method !== 'GET' ? { Origin: base, 'Content-Type': 'application/json' } : {}) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
      const value = await response.json(); return { status: response.status, ...value, cookie: response.headers.get('set-cookie')?.split(';')[0] };
    };
    const password = ['Una', 'frase', 'ficticia', 'por', 'cuenta', 'independiente'].join(' ');
    async function register(email, role, businessName = '') {
      const vault = await createVault(password), result = await call('/api/auth/register', { body: { name: 'Persona de prueba', email, password, role, businessName, vault: vault.config } });
      assert.equal(result.status, 200, JSON.stringify(result)); assert.equal(result.account.role, role);
      return { ...result, key: vault.key, email };
    }
    assert.equal((await call('/api/auth/status')).platform, true);
    assert.equal((await call('/api/client/reservations')).status, 401);
    const businessA = await register('empresa-a@example.test', 'business', 'Consulta de ejemplo A');
    const businessB = await register('empresa-b@example.test', 'business', 'Consulta de ejemplo B');
    const clientA = await register('cliente-a@example.test', 'client');
    const clientB = await register('cliente-b@example.test', 'client');
    assert.notEqual(businessA.account.companySlug, businessB.account.companySlug);
    const data = sampleData(); data.patients[0].name = 'Marcador privado de la consulta A';
    const encrypted = await seal(data, businessA.key, businessA.account.id, 'server-data');
    assert.equal((await call('/api/migration/finish', { body: {}, user: businessA })).status, 200);
    assert.equal((await call('/api/state', { method: 'PUT', body: { revision: 0, data: encrypted }, user: businessA })).status, 200);
    assert.equal((await call('/api/state', { user: businessB })).data, null);
    const own = await call('/api/state', { user: businessA });
    assert.equal((await unseal(own.data, businessA.key, businessA.account.id, 'server-data')).patients[0].name, data.patients[0].name);
    assert.equal((await call('/api/state', { method: 'PUT', body: { revision: 0, data: encrypted }, user: businessB })).status, 400);
    for (const endpoint of ['/api/state', '/api/migration', '/api/online/status', '/api/backups/status']) assert.equal((await call(endpoint, { user: clientA })).status, 403, endpoint);
    assert.equal((await call('/api/client/reservations', { user: businessA })).status, 403);
    const today = zonedParts(Date.now(), 'UTC').date, bookingDate = addDays(today, 3);
    const config = { enabled: true, practice: 'Consulta pública A', start: '08:30', end: '18:00', weekdays: [0, 1, 2, 3, 4, 5, 6], leadHours: 1, cancelHours: 2, timeZone: 'UTC', privacyNotice: 'Aviso de privacidad ficticio para comprobar la separación de consultas.', services: [{ id: 'valoracion', name: 'Valoración de prueba', duration: 45, priceCents: 82550, depositCents: 0 }] };
    assert.equal((await call('/api/online/booking', { body: config, user: businessA })).status, 200);
    const slug = businessA.account.companySlug;
    const publicConfig = await call('/api/public/booking?consulta=' + slug);
    const token = randomBytes(32).toString('hex');
    const reserved = await call('/api/public/reserve?consulta=' + slug, { user: clientA, body: { serviceId: 'valoracion', date: bookingDate, time: '10:00', name: 'Cliente ficticio', phone: '5550000028', email: clientA.email, privacyAccepted: true, requestId: crypto.randomUUID(), token, configVersion: publicConfig.configVersion } });
    assert.equal(reserved.status, 201);
    const mine = await call('/api/client/reservations', { user: clientA }); assert.equal(mine.reservations.length, 1); assert.equal(mine.reservations[0].id, reserved.reservation.id);
    assert.ok(mine.reservations[0].manageUrl.includes('consulta=' + slug));
    assert.equal((await call('/api/client/reservations?accountId=' + clientA.account.id, { user: clientB })).reservations.length, 0);
    assert.equal((await call('/api/online/reservations', { user: businessB })).reservations.length, 0);
    assert.equal((await call('/api/online/reservations', { user: businessA })).reservations.length, 1);
    assert.equal((await call('/api/client/companies', { user: clientB })).companies[0].slug, slug);
    assert.equal((await call('/api/public/reservation?consulta=' + businessB.account.companySlug, { body: { id: reserved.reservation.id, token } })).status, 404);
    assert.equal((await call('/api/auth/logout', { body: {}, user: clientA })).status, 200);
    assert.equal((await call('/api/client/reservations', { user: clientA })).status, 401);
    const login = await call('/api/auth/login', { body: { email: businessA.email, password } }); assert.equal(login.status, 200); assert.equal(login.account.role, 'business');
    assert.equal((await call('/api/auth/register', { body: { name: 'Duplicada', email: businessA.email, password, role: 'client', vault: (await createVault(password)).config } })).status, 409);
  } finally {
    if (child.exitCode === null && child.signalCode === null) { const ended = once(child, 'exit'); child.kill(); await ended; }
    const target = path.resolve(directory); if (path.dirname(target) !== parent || !path.basename(target).startsWith('azora-platform-test-')) throw new Error('Ruta temporal inesperada.');
    await rm(target, { recursive: true, force: true });
  }
});
