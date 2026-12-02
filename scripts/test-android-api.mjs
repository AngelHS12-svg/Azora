// Integration checks against the disposable AzoraQA emulator only.
// ADB forwards PC 54187 -> emulator 4187. Never point this at a real clinic.
import assert from 'node:assert/strict';
import { createVault, seal, unseal, rewrapVault, unlockVault } from '../vault.js';
import { emptyData } from '../domain.js';
import http from 'node:http';
import { execFileSync } from 'node:child_process';

const base = 'http://127.0.0.1:54187', origin = 'http://127.0.0.1:4187';
const password = 'Frase ficticia para probar Android local';
const suffix = crypto.randomUUID().slice(0, 8);
async function call(path, { user, body, method = body === undefined ? 'GET' : 'POST', headers = {} } = {}) {
  const encoded = body === undefined ? undefined : JSON.stringify(body);
  return new Promise((resolve, reject) => {
  const request = http.request(base + path, { method, headers: {
    Host: '127.0.0.1:4187', Origin: origin,
    ...(user ? { Cookie: user.cookie, 'X-CSRF-Token': user.csrf } : {}),
    ...(encoded === undefined ? {} : { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(encoded) }), ...headers,
  } }, response => {
    const parts = []; response.on('data', part => parts.push(part));
    response.on('end', () => { try { resolve({ status: response.statusCode, body: JSON.parse(Buffer.concat(parts).toString()), cookie: response.headers['set-cookie']?.[0]?.split(';')[0] }); } catch (error) { reject(error); } });
  });
  request.setTimeout(120000, () => request.destroy(new Error('La API Android no respondió.')));
  request.on('error', reject); request.end(encoded);
  });
}
const checked = (result, status = 200) => { assert.equal(result.status, status, result.body.error); return result.body; };
async function register(role) {
  const vault = await createVault(password), email = `${role}-${crypto.randomUUID()}@example.test`;
  const result = await call('/api/auth/register', { body: { email, password, name: 'Persona ficticia', businessName: role === 'business' ? 'Consulta de prueba ' + suffix : '', role, vault: vault.config } });
  const session = checked(result);
  return { ...session, cookie: result.cookie, email, key: vault.key, recoveryCode: vault.recoveryCode };
}
checked(await call('/api/auth/status'));
checked(await call('/api/state'), 401);
checked(await call('/api/auth/status', { headers: { Origin: 'https://example.test' } }), 403);
checked(await call('/api/auth/status', { headers: { Host: 'example.test' } }), 403);
const started = Date.now();
const business = await register('business');
console.log('Registro nativo y validación AES-GCM: correctos (' + (Date.now() - started) + ' ms).');
const other = await register('business'), client = await register('client');
checked(await call('/api/state', { user: client }), 403);
assert.equal(checked(await call('/api/state', { user: other })).data, null);
const payload = emptyData();
payload.settings.practice = 'Consulta ficticia ' + suffix;
const encrypted = await seal(payload, business.key, business.account.id, 'server-data');
checked(await call('/api/state', { user: business, method: 'PUT', body: { revision: 0, data: encrypted }, headers: { 'X-CSRF-Token': 'incorrecto' } }), 403);
checked(await call('/api/state', { user: other, method: 'PUT', body: { revision: 0, data: encrypted } }), 400);
checked(await call('/api/state', { user: business, method: 'PUT', body: { revision: 0, data: encrypted } }));
const read = checked(await call('/api/state', { user: business }));
assert.deepEqual(await unseal(read.data, business.key, business.account.id, 'server-data'), payload);
checked(await call('/api/state', { user: business, method: 'PUT', body: { revision: 0, data: encrypted } }), 409);
assert.equal(checked(await call('/api/state', { user: other })).data, null);
const newPassword = 'Segunda frase ficticia para Android local';
const rewrapped = await rewrapVault(password, business.account.vault, newPassword);
const changedResult = await call('/api/auth/password', { user: business, body: { currentPassword: password, newPassword, vault: rewrapped.config } });
let changed = { ...checked(changedResult), cookie: changedResult.cookie };
checked(await call('/api/state', { user: business }), 401);
const key = await unlockVault(newPassword, changed.account.vault);
assert.deepEqual(await unseal(checked(await call('/api/state', { user: changed })).data, key, changed.account.id, 'server-data'), payload);
checked(await call('/api/auth/reauth', { user: changed, body: { currentPassword: newPassword } }));
const sessions = checked(await call('/api/auth/sessions', { user: changed }));
assert.equal(sessions.sessions.filter(s => s.current).length, 1);
checked(await call('/api/auth/revoke-others', { user: changed, body: {} }));
const recovery = checked(await call('/api/auth/recovery/start', { body: { email: business.email, code: business.recoveryCode } }));
const recoveredVault = await rewrapVault(business.recoveryCode, recovery.account.vault, password, { recovery: true, renewRecovery: true });
const restoredResult = await call('/api/auth/recovery/finish', { body: { ticket: recovery.ticket, newPassword: password, vault: recoveredVault.config } });
const restored = { ...checked(restoredResult), cookie: restoredResult.cookie };
checked(await call('/api/auth/recovery/finish', { body: { ticket: recovery.ticket, newPassword: password, vault: recoveredVault.config } }), 401);
checked(await call('/api/state', { user: changed }), 401);
assert.deepEqual(await unseal(checked(await call('/api/state', { user: restored })).data, recoveredVault.key, restored.account.id, 'server-data'), payload);
const events = checked(await call('/api/auth/events', { user: restored })).events;
assert(events.some(e => e.event === 'access_recovered'));
checked(await call('/api/auth/logout', { user: restored, body: {} }));
checked(await call('/api/state', { user: restored }), 401);
const loginResult = await call('/api/auth/login', { body: { email: business.email, password } });
const logged = { ...checked(loginResult), cookie: loginResult.cookie };
assert.equal(checked(await call('/api/state', { user: logged })).revision, 1);
console.log('Android SQLite: separación de cuentas, CSRF, revisión concurrente, persistencia, contraseña, recuperación de un solo uso, sesiones y cifrado: correctos.');
// Keep the emulator's UI signed out. All accounts above are fictitious and stay in QA.
checked(await call('/api/auth/logout', { user: logged, body: {} }));
const adb = process.env.AZORA_QA_ADB;
if (adb) {
  const args = ['-P', '5039', '-s', '127.0.0.1:5581'];
  execFileSync(adb, [...args, 'shell', 'am', 'force-stop', 'mx.azora.local'], { windowsHide: true, stdio: 'ignore' });
  execFileSync(adb, [...args, 'shell', 'am', 'start', '-n', 'mx.azora.local/.MainActivity'], { windowsHide: true, stdio: 'ignore' });
  const deadline = Date.now() + 30000;
  while (true) {
    try { checked(await call('/api/auth/status')); break; }
    catch (error) { if (Date.now() > deadline) throw error; await new Promise(resolve => setTimeout(resolve, 500)); }
  }
  const restartedResult = await call('/api/auth/login', { body: { email: business.email, password } });
  const restarted = { ...checked(restartedResult), cookie: restartedResult.cookie };
  const persisted = checked(await call('/api/state', { user: restarted }));
  assert.equal(persisted.revision, 1);
  const persistedKey = await unlockVault(password, restarted.account.vault);
  assert.deepEqual(await unseal(persisted.data, persistedKey, restarted.account.id, 'server-data'), payload);
  checked(await call('/api/auth/logout', { user: restarted, body: {} }));
  console.log('Reinicio real de la APK: cuenta y registros cifrados conservados en SQLite.');
}
