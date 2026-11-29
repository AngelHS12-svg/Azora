import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { sampleData } from '../domain.js';
import { createVault, seal, unseal, SEALED_FORMAT } from '../vault.js';

test('API protegida: migración cifrada, sesión, CSRF, persistencia y archivos privados', { timeout: 45000 }, async () => {
  const trace = value => { if (process.env.AZORA_TEST_TRACE) console.error('auth-test: ' + value); };
  trace('inicio');
  const dir = await mkdtemp(path.join(os.tmpdir(), 'azora-auth-api-'));
  const cwd = fileURLToPath(new URL('..', import.meta.url));
  const legacy = sampleData(); legacy.patients[0].name = 'Begoña MarcadorPrivadoPrueba';
  const filename = path.join(dir, 'ronda.sqlite');
  const initialDB = new DatabaseSync(filename);
  initialDB.exec('CREATE TABLE workspace (id INTEGER PRIMARY KEY, revision INTEGER NOT NULL, payload TEXT NOT NULL, updated_at TEXT NOT NULL); CREATE TABLE history (revision INTEGER PRIMARY KEY, payload TEXT NOT NULL, updated_at TEXT NOT NULL)');
  initialDB.prepare('INSERT INTO workspace VALUES (1,3,?,?)').run(JSON.stringify(legacy), new Date().toISOString());
  initialDB.prepare('INSERT INTO history VALUES (2,?,?)').run(JSON.stringify(legacy), new Date().toISOString()); initialDB.close();
  let base, child, cookie = '', csrf = '';
  const password = ['Prueba', 'aislada', 'del', 'espacio', '2026'].join(' ');
  const { config, key } = await createVault(password);
  trace('clave lista');
  const start = async () => {
    child = spawn(process.execPath, ['server.js'], { cwd, env: { ...process.env, PORT: '0', AZORA_DATA_DIR: dir, AZORA_MULTI_ACCOUNT: '0' }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('No inició el servidor temporal.')), 10000);
      child.stdout.on('data', chunk => { output += chunk; const match = output.match(/Azora: (http:\/\/127\.0\.0\.1:\d+)\//); if (match) { base = match[1]; clearTimeout(timeout); resolve(); } });
      child.once('error', error => { clearTimeout(timeout); reject(error); });
      child.once('exit', code => { clearTimeout(timeout); reject(new Error('Servidor terminó: ' + code)); });
    });
  };
  const stop = async () => { if (child && child.exitCode === null && child.signalCode === null) { const ended = once(child, 'exit'); child.kill(); await ended; } };
  const request = (route, method = 'GET', body, extra = {}) => fetch(base + route, { signal: AbortSignal.timeout(7000), method, headers: { ...(cookie ? { Cookie: cookie } : {}), ...(method !== 'GET' ? { Origin: base, 'Content-Type': 'application/json', 'X-CSRF-Token': csrf } : {}), ...extra }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
  const login = async () => {
    const response = await request('/api/auth/login', 'POST', { email: 'pruebas@example.test', password });
    assert.equal(response.status, 200); cookie = response.headers.get('set-cookie').split(';')[0]; csrf = (await response.json()).csrf;
  };
  const rejectRevokedUpload = async (endpoint, payload) => {
    // Se retiene parte del cuerpo hasta demostrar que la API ya validó la sesión.
    // Solo se consulta y modifica la base temporal de esta prueba.
    const probe = new DatabaseSync(filename);
    const marker = Date.now() - 5000;
    probe.prepare('UPDATE sessions SET touched_at=?').run(marker);
    const body = JSON.stringify(payload);
    let upload;
    const response = new Promise((resolve, reject) => {
      upload = http.request(base + endpoint, { method: 'PUT', agent: false, headers: { Cookie: cookie, Origin: base, 'Content-Type': 'application/json', 'X-CSRF-Token': csrf, 'Content-Length': Buffer.byteLength(body) } }, result => { result.resume(); resolve(result.statusCode); });
      upload.setTimeout(7000, () => upload.destroy(new Error('La subida temporal no terminó.')));
      upload.on('error', reject);
      upload.write(body.slice(0, 1));
    });
    void response.catch(() => {});
    try {
      const deadline = Date.now() + 5000;
      while ((probe.prepare('SELECT MAX(touched_at) touched FROM sessions').get().touched || 0) <= marker) {
        if (Date.now() > deadline) throw new Error('La API no recibió la subida temporal.');
        await delay(10);
      }
      assert.equal((await request('/api/auth/logout', 'POST', {})).status, 200);
      upload.end(body.slice(1));
      assert.equal(await response, 401, 'Una subida iniciada antes de cerrar sesión no debe guardar después del cierre.');
      await login();
    } finally { upload.destroy(); probe.close(); }
  };
  try {
    await start();
    trace('servidor listo');
    assert.equal((await request('/api/state')).status, 401);
    assert.equal((await request('/api/migration')).status, 401);
    assert.equal((await (await request('/api/auth/status')).json()).configured, false);
    const registered = await request('/api/auth/register', 'POST', { email: 'pruebas@example.test', name: 'Profesional de pruebas', password, vault: config });
    assert.equal(registered.status, 200);
    trace('cuenta creada');
    assert.match(registered.headers.get('set-cookie'), /HttpOnly; SameSite=Strict/);
    cookie = registered.headers.get('set-cookie').split(';')[0]; csrf = (await registered.json()).csrf;
    assert.equal((await request('/api/auth/register', 'POST', { email: 'pruebas@example.test', name: 'Pruebas', password, vault: config })).status, 409);
    assert.equal((await request('/api/state', 'PUT', { revision: 3, data: {} }, { 'X-CSRF-Token': '' })).status, 403);
    assert.equal((await request('/api/auth/session')).status, 200);
    assert.equal((await request('/api/state')).status, 409);
    const migration = await (await request('/api/migration')).json(); assert.equal(migration.records.length, 2);
    for (const row of migration.records) {
      const endpoint = '/api/migration/' + row.kind + '/' + row.revision;
      const data = (await (await request(endpoint)).json()).data;
      const payload = { data: await seal(data, key, config.id, 'server-data') };
      await rejectRevokedUpload(endpoint, payload);
      assert.equal((await request(endpoint, 'PUT', payload)).status, 200);
    }
    assert.equal((await request('/api/migration/finish', 'POST', {})).status, 200);
    trace('migración terminada');
    const restored = await (await request('/api/state')).json();
    assert.equal(restored.data.format, SEALED_FORMAT);
    assert.equal((await unseal(restored.data, key, config.id, 'server-data')).patients[0].name, legacy.patients[0].name);
    const encrypted = await seal(legacy, key, config.id, 'server-data');
    assert.equal((await request('/api/state', 'PUT', { revision: 3, data: encrypted })).status, 200);
    await rejectRevokedUpload('/api/state', { revision: 4, data: encrypted });
    assert.equal((await request('/api/state', 'PUT', { revision: 3, data: encrypted })).status, 409);
    assert.equal((await request('/api/state', 'PUT', { revision: 4, data: legacy })).status, 400);
    assert.equal((await request('/api/state', 'PUT', { revision: 4, data: { ...encrypted, accountId: 'otro-espacio' } })).status, 400);
    assert.equal((await request('/api/state', 'PUT', { revision: -1, data: encrypted })).status, 400);
    assert.equal((await request('/api/state', 'GET', undefined, { Origin: 'https://evil.example' })).status, 403);
    assert.equal((await request('/api/state', 'GET', undefined, { 'Sec-Fetch-Site': 'cross-site' })).status, 403);
    const oversized = await fetch(base + '/api/state', { signal: AbortSignal.timeout(7000), method: 'PUT', headers: { Cookie: cookie, Origin: base, 'Content-Type': 'application/json', 'X-CSRF-Token': csrf }, body: ' '.repeat(8 * 1024 * 1024 + 1) });
    assert.equal(oversized.status, 413);
    trace('límite comprobado');
    for (const file of ['/data/ronda.sqlite', '/package.json', '/prototipo-original.zip', '/.env', '/.git/config', '/auth-server.js', '/Configuracion_entorno_desarrollo_Ronda_PWA.docx']) assert.equal((await request(file)).status, 404);
    assert.equal((await request('/workspace.js')).status, 200);
    assert.equal((await request('/vault.js')).status, 200);
    const shell = await request('/'); assert.ok(shell.headers.get('Content-Security-Policy').includes("frame-ancestors 'none'"));
    assert.equal((await request('/api/auth/logout', 'POST', {})).status, 200);
    assert.equal((await request('/api/state')).status, 401);
    assert.equal((await request('/api/auth/login', 'POST', { email: 'pruebas@example.test', password: 'incorrecta' })).status, 401);
    await login(); await stop(); await start(); await login();
    trace('reinicio comprobado');
    const saved = await (await request('/api/state')).json(); assert.equal(saved.revision, 4);
    assert.equal((await unseal(saved.data, key, config.id, 'server-data')).patients.length, 4);
    await stop();
    const stored = new DatabaseSync(filename);
    assert.ok(stored.prepare('SELECT payload FROM workspace').get().payload.includes(SEALED_FORMAT));
    assert.ok(stored.prepare('SELECT payload FROM history').all().every(row => JSON.parse(row.payload).format === SEALED_FORMAT));
    assert.equal(stored.prepare('SELECT verifier FROM owner').get().verifier.includes(password), false);
    assert.ok(stored.prepare('SELECT token_hash FROM sessions').all().every(row => row.token_hash !== cookie.split('=')[1])); stored.close();
    const bytes = await readFile(filename); assert.equal(bytes.includes(Buffer.from(legacy.patients[0].name)), false); assert.equal(bytes.includes(Buffer.from(password)), false);
  } finally { trace('cerrando'); await stop(); trace('retirando temporal'); await rm(dir, { recursive: true, force: true }); trace('fin'); }
});
