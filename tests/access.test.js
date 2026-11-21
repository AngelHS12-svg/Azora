import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import * as OTPAuth from 'otpauth';
import { createIntegrations } from '../integrations.js';
import { randomBytes } from 'node:crypto';
import { createAuthentication } from '../auth-server.js';
import { createVault, rewrapVault, unlockVault, seal, unseal, base64, deriveVaultKey, VAULT_ITERATIONS } from '../vault.js';

const originalPassword = 'Pruebas aisladas con frase privada inicial';
async function legacyVault() {
  const config = { version: 1, id: crypto.randomUUID(), salt: base64(crypto.getRandomValues(new Uint8Array(32))), iterations: VAULT_ITERATIONS };
  const key = await deriveVaultKey(originalPassword, config);
  config.check = await seal({ accountId: config.id, purpose: 'unlock' }, key, config.id, 'check');
  return { config, key };
}
test('actualizar un espacio legado conserva registros; contraseña y recuperación abren la misma clave', async () => {
  const old = await legacyVault();
  const record = await seal({ patient: 'Ficticio', note: 'Prueba de conservación' }, old.key, old.config.id, 'server-data');
  const changed = await rewrapVault(originalPassword, old.config, 'Otra frase ficticia para el nuevo acceso');
  assert.equal(changed.config.version, 2); assert.ok(changed.recoveryCode.startsWith('AZR-'));
  const key = await unlockVault('Otra frase ficticia para el nuevo acceso', changed.config);
  assert.equal((await unseal(record, key, old.config.id, 'server-data')).patient, 'Ficticio');
  await assert.rejects(unlockVault(originalPassword, changed.config));
  const recovered = await rewrapVault(changed.recoveryCode, changed.config, 'Acceso ficticio recuperado con otra frase', { recovery: true, renewRecovery: true });
  assert.notEqual(recovered.recoveryCode, changed.recoveryCode);
  assert.equal((await unseal(record, recovered.key, old.config.id, 'server-data')).note, 'Prueba de conservación');
  await assert.rejects(rewrapVault(changed.recoveryCode, recovered.config, originalPassword, { recovery: true }));
  assert.equal(recovered.key.extractable, false);
});

test('sesiones, reautenticación, cambio de contraseña y recuperación de un solo uso', { timeout: 30000 }, async () => {
  const db = new DatabaseSync(':memory:');
  const auth = createAuthentication(db);
  const created = await createVault(originalPassword);
  let cookie = '', csrf = '', result;
  const call = async (route, body, overrideCookie = cookie) => {
    let issuedCookie;
    const req = { method: body === undefined ? 'GET' : 'POST', headers: { cookie: overrideCookie, 'x-csrf-token': csrf, 'user-agent': 'Azora prueba aislada' } };
    const res = { setHeader(name, value) { if (name === 'Set-Cookie') issuedCookie = value.split(';')[0]; } };
    result = null;
    try { await auth.route(route, req, res, (status, packet) => { result = { status, ...packet }; }, async () => body); }
    catch (error) { result = { status: error.status || 400, error: error.message }; }
    if (issuedCookie) cookie = issuedCookie;
    if (result?.csrf) csrf = result.csrf;
    return result;
  };
  try {
    assert.equal((await call('/api/auth/sessions', undefined, '')).status, 401);
    assert.equal((await call('/api/auth/register', { name: 'Cuenta ficticia', email: 'access@example.test', password: originalPassword, vault: created.config })).status, 200);
    const firstCookie = cookie;
    assert.equal((await call('/api/auth/login', { email: 'access@example.test', password: originalPassword }, '')).status, 200);
    const secondCookie = cookie;
    assert.equal((await call('/api/auth/sessions')).sessions.length, 2);
    db.exec('UPDATE sessions SET reauth_until=0');
    assert.equal((await call('/api/auth/revoke-others', {})).code, 'REAUTH_REQUIRED');
    assert.equal((await call('/api/auth/reauth', { currentPassword: originalPassword })).status, 200);
    assert.equal((await call('/api/auth/revoke-others', {})).status, 200);
    assert.equal((await call('/api/auth/session', undefined, firstCookie)).status, 401);
    assert.equal((await call('/api/auth/session', undefined, secondCookie)).status, 200);
    const nextPassword = 'Segunda frase ficticia de acceso actualizado';
    const changed = await rewrapVault(originalPassword, created.config, nextPassword);
    assert.equal((await call('/api/auth/password', { currentPassword: originalPassword, newPassword: nextPassword, vault: changed.config })).status, 200);
    assert.equal((await call('/api/auth/session', undefined, secondCookie)).status, 401);
    assert.equal((await call('/api/auth/login', { email: 'access@example.test', password: originalPassword }, '')).status, 401);
    const started = await call('/api/auth/recovery/start', { email: 'access@example.test', code: created.recoveryCode }, '');
    assert.equal(started.status, 200); assert.ok(started.ticket);
    const recoveryPassword = 'Tercera frase ficticia después de recuperar';
    const recovered = await rewrapVault(created.recoveryCode, changed.config, recoveryPassword, { recovery: true, renewRecovery: true });
    const payload = { ticket: started.ticket, newPassword: recoveryPassword, vault: recovered.config };
    assert.equal((await call('/api/auth/recovery/finish', payload, '')).status, 200);
    assert.equal((await call('/api/auth/recovery/finish', payload, '')).status, 401);
    assert.equal((await call('/api/auth/login', { email: 'access@example.test', password: recoveryPassword }, '')).status, 200);
    assert.equal((await call('/api/auth/recovery/start', { email: 'access@example.test', code: created.recoveryCode }, '')).status, 401);
    assert.ok((await call('/api/auth/events')).events.some(row => row.event === 'access_recovered'));
    assert.equal(JSON.stringify(db.prepare('SELECT * FROM owner').get()).includes(recoveryPassword), false);
  } finally { db.close(); }
});

test('segundo factor: QR local, código exigido, secreto cifrado y rechazo de repetición', async () => {
  const db = new DatabaseSync(':memory:'), realNow = Date.now;
  let now = Math.floor(realNow() / 30000) * 30000 + 1000; Date.now = () => now;
  const integrations = createIntegrations({ AZORA_INTEGRATION_KEY: randomBytes(32).toString('base64') });
  const auth = createAuthentication(db, { mfaAvailable: true, protectMfa: integrations.protect, revealMfa: integrations.reveal });
  const vault = await createVault(originalPassword);
  let cookie = '', csrf = '';
  async function call(route, body) {
    let result;
    await auth.route(route, { method: 'POST', headers: { cookie, 'x-csrf-token': csrf } }, { setHeader(name, value) { if (name === 'Set-Cookie') cookie = value.split(';')[0]; } }, (status, packet) => { result = { status, ...packet }; }, async () => body);
    if (result.csrf) csrf = result.csrf; return result;
  }
  try {
    assert.equal((await call('/api/auth/register', { name: 'Cuenta ficticia MFA', email: 'mfa@example.test', password: originalPassword, vault: vault.config })).status, 200);
    const setup = await call('/api/auth/mfa/start', { currentPassword: originalPassword });
    assert.equal(setup.status, 200); assert.ok(setup.qr.startsWith('data:image/png;base64,'));
    const generator = new OTPAuth.TOTP({ issuer: 'Azora', label: 'mfa@example.test', algorithm: 'SHA1', digits: 6, period: 30, secret: OTPAuth.Secret.fromBase32(setup.secret) });
    assert.equal((await call('/api/auth/mfa/confirm', { code: generator.generate({ timestamp: now }) })).account.mfaEnabled, true);
    assert.equal(db.prepare('SELECT mfa_secret FROM owner').get().mfa_secret.includes(setup.secret), false);
    await call('/api/auth/logout', {});
    assert.equal((await call('/api/auth/login', { email: 'mfa@example.test', password: originalPassword })).code, 'MFA_REQUIRED');
    now += 30000; const code = generator.generate({ timestamp: now });
    assert.equal((await call('/api/auth/login', { email: 'mfa@example.test', password: originalPassword, totp: code })).status, 200);
    assert.equal((await call('/api/auth/login', { email: 'mfa@example.test', password: originalPassword, totp: code })).status, 401);
    now += 30000;
    assert.equal((await call('/api/auth/mfa/disable', { currentPassword: originalPassword, totp: generator.generate({ timestamp: now }) })).account.mfaEnabled, false);
  } finally { Date.now = realNow; db.close(); }
});
