import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createVault, unlockVault, unlockDeviceVault, deriveVaultKey, base64, seal, unseal, validateVault, fromBase64 } from '../vault.js';
import { createAuthentication, passwordValid } from '../auth-server.js';

test('biometría: importa una clave no exportable y rechaza material alterado o de otra cuenta', async () => {
  const password = 'Frase ficticia para comprobar la clave nativa';
  const vault = await createVault(password);
  const wrapping = await deriveVaultKey(password, vault.config);
  const encoded = await unseal(vault.config.wrappedKey, wrapping, vault.config.id, 'key-password');
  const nativeKey = await unlockDeviceVault(encoded, vault.config);
  assert.equal(nativeKey.extractable, false);
  const protectedRecord = await seal({ clinical: 'Ejemplo ficticio' }, vault.key, vault.config.id, 'server-data');
  assert.deepEqual(await unseal(protectedRecord, nativeKey, vault.config.id, 'server-data'), { clinical: 'Ejemplo ficticio' });
  await assert.rejects(crypto.subtle.exportKey('raw', nativeKey));
  const altered = fromBase64(encoded); altered[0] ^= 1;
  await assert.rejects(unlockDeviceVault(base64(altered), vault.config));
  await assert.rejects(unlockDeviceVault(base64(new Uint8Array(16)), vault.config));
  const other = await createVault(password);
  await assert.rejects(unlockDeviceVault(encoded, other.config));
});

test('cifrado: contraseña correcta, nonces distintos, integridad y separación de contexto', async () => {
  const password = ['Ejemplo', 'de', 'frase', 'privada', 'local'].join(' ');
  const { config, key } = await createVault(password);
  const anotherKey = await unlockVault(password, config);
  const value = { name: 'Paciente ficticio áéñ', balance: 52550 };
  const first = await seal(value, key, config.id, 'backup');
  const second = await seal(value, key, config.id, 'backup');
  assert.notEqual(first.iv, second.iv); assert.notEqual(first.ciphertext, second.ciphertext);
  assert.equal(JSON.stringify(first).includes(value.name), false);
  assert.deepEqual(await unseal(first, anotherKey, config.id, 'backup'), value);
  await assert.rejects(unseal(first, key, config.id, 'local-current'));
  await assert.rejects(unseal(first, key, 'otro-espacio', 'backup'));
  await assert.rejects(unseal({ ...first, ciphertext: (first.ciphertext[0] === 'A' ? 'B' : 'A') + first.ciphertext.slice(1) }, key, config.id, 'backup'));
  await assert.rejects(unlockVault('Una contraseña diferente', config));
  assert.equal(key.extractable, false);
  assert.throws(() => validateVault({ ...config, iterations: 1 }));
});

test('las contraseñas largas admiten espacios, pero no frases débiles o fuera de límite', () => {
  assert.equal(passwordValid('Tres palabras con espacios'), true);
  for (const password of ['', '123', 'a'.repeat(30), '123456789012345', 'a'.repeat(129)]) assert.equal(passwordValid(password), false);
});

test('un respaldo cercano al límite de 5 MiB se descifra sin desbordar la pila', async () => {
  const { config, key } = await createVault('Frase ficticia para probar archivos grandes');
  const value = { content: 'a'.repeat(5 * 1024 * 1024 - 4096) };
  const encrypted = await seal(value, key, config.id, 'backup');
  assert.ok(encrypted.ciphertext.length < 8 * 1024 * 1024);
  assert.deepEqual(await unseal(encrypted, key, config.id, 'backup'), value);
});

test('la lectura base64 rechaza caracteres, relleno y tamaños inválidos', () => {
  assert.deepEqual([...fromBase64('AA==')], [0]);
  assert.deepEqual([...fromBase64('AAA=')], [0, 0]);
  assert.deepEqual([...fromBase64('AAAA')], [0, 0, 0]);
  for (const invalid of [null, 'A', 'AAA', 'A===', '=AAA', 'AA=A', 'AAAA=', 'AA\n=', 'AA-=', 'AA_=', '!!!!']) {
    assert.throws(() => fromBase64(invalid), /no es válido/);
  }
  assert.throws(() => fromBase64('AAAA', 3), /no es válido/);
});

test('los intentos incorrectos quedan limitados también tras reiniciar el servicio de autenticación', async () => {
  const db = new DatabaseSync(':memory:');
  try {
    let auth = createAuthentication(db), result, responseCookie;
    const password = ['Prueba', 'local', 'con', 'contraseña', 'larga'].join(' ');
    const { config } = await createVault(password);
    const res = { setHeader(name, value) { if (name === 'Set-Cookie') responseCookie = value; } };
    const call = async (route, body) => {
      result = null;
      await auth.route(route, { method: 'POST', headers: {} }, res, (status, packet) => { result = { status, packet }; }, async () => body);
      return result;
    };
    assert.equal((await call('/api/auth/register', { name: 'Pruebas', email: 'test@example.test', password, vault: config })).status, 200);
    assert.ok(responseCookie.includes('HttpOnly'));
    for (let i = 0; i < 5; i++) assert.equal((await call('/api/auth/login', { email: 'test@example.test', password: 'fallo' })).status, 401);
    auth = createAuthentication(db);
    assert.equal((await call('/api/auth/login', { email: 'test@example.test', password })).status, 429);
    assert.equal(db.prepare('SELECT COUNT(*) count FROM security_events WHERE event=?').get('login_rejected').count, 5);
  } finally { db.close(); }
});
