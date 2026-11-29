import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { createVault } from '../vault.js';

test('Preparación HTTPS: instalación protegida, cookie Secure, origen y rutas privadas', { timeout: 30000 }, async () => {
  const parent = path.resolve(os.tmpdir()), dir = await mkdtemp(path.join(parent, 'azora-deploy-test-'));
  const token = randomBytes(32).toString('base64url'), origin = 'https://azora.example.test';
  const child = fork(new URL('../server.js', import.meta.url), [], {
    env: { ...process.env, PORT: '0', AZORA_MULTI_ACCOUNT: '0', AZORA_DATA_DIR: dir, AZORA_BIND_HOST: '127.0.0.1', PUBLIC_ORIGIN: origin, AZORA_SETUP_TOKEN: token, AZORA_INTEGRATION_KEY: randomBytes(32).toString('base64'), AZORA_BACKUP_DIR: '', STRIPE_SECRET_KEY: '', STRIPE_WEBHOOK_SECRET: '', RESEND_API_KEY: '', VAPID_PUBLIC_KEY: '', VAPID_PRIVATE_KEY: '', VAPID_SUBJECT: '', TURNSTILE_SITE_KEY: '', TURNSTILE_SECRET_KEY: '' },
    windowsHide: true, stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
  });
  try {
    const { port } = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('No inició el servidor aislado.')), 10000);
      child.once('message', message => { clearTimeout(timer); resolve(message); });
      child.once('error', error => { clearTimeout(timer); reject(error); });
      child.once('exit', code => { clearTimeout(timer); reject(new Error('Servidor terminó: ' + code)); });
    });
    const base = 'http://127.0.0.1:' + port;
    const request = (route, options = {}) => fetch(base + route, { redirect: 'manual', signal: AbortSignal.timeout(7000), ...options, headers: { 'X-Forwarded-Proto': 'https', ...options.headers } });
    const redirect = await fetch(base + '/', { redirect: 'manual' });
    assert.equal(redirect.status, 308); assert.equal(redirect.headers.get('location'), origin + '/');
    assert.equal((await request('/health')).status, 200);
    const status = await request('/api/auth/status');
    assert.match(status.headers.get('strict-transport-security'), /max-age=/);
    assert.deepEqual(await status.json(), { configured: false, setupTokenRequired: true, requiresTotp: false, remote: true });
    const password = ['Frase', 'ficticia', 'de', 'instalación', 'aislada'].join(' '), vault = (await createVault(password)).config;
    const registration = { email: 'qa@example.test', name: 'Propietaria ficticia', password, vault };
    const post = (value, requestOrigin = origin) => request('/api/auth/register', { method: 'POST', headers: { Origin: requestOrigin, 'Content-Type': 'application/json' }, body: JSON.stringify(value) });
    assert.equal((await post(registration)).status, 403);
    assert.equal((await post({ ...registration, setupToken: token }, 'https://otro.example.test')).status, 403);
    const created = await post({ ...registration, setupToken: token });
    assert.equal(created.status, 200);
    const cookie = created.headers.get('set-cookie');
    assert.match(cookie, /^__Host-azora_session=/); assert.match(cookie, /; Secure/); assert.match(cookie, /HttpOnly/); assert.match(cookie, /SameSite=Strict/); assert.doesNotMatch(cookie, /Domain=/);
    assert.equal((await request('/api/state')).status, 401);
    for (const route of ['/.env.local', '/package-lock.json', '/auth-server.js', '/online-server.js', '/data/ronda.sqlite', '/scripts/preview-qa.mjs', '/.git/config', '/artifacts/azora-1.4/01-jornada.jpg']) assert.equal((await request(route)).status, 404, route);
    assert.equal((await request('/api/public/booking')).status, 503);
  } finally {
    if (child.exitCode === null && child.signalCode === null) { const ended = once(child, 'exit'); child.kill(); await ended; }
    const target = path.resolve(dir);
    if (path.dirname(target) !== parent || !path.basename(target).startsWith('azora-deploy-test-')) throw new Error('Directorio de prueba inesperado.');
    await rm(target, { recursive: true, force: true });
  }
});
