import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import { randomBytes } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { createAuthentication } from '../auth-server.js';
import { createPlatform } from '../platform-store.js';
import { createVault, seal, unseal } from '../vault.js';
import { sampleData } from '../domain.js';

test('la consulta 1.4 conserva su acceso y sus registros al pasar a varias cuentas', { timeout: 15000 }, async () => {
  const parent = path.resolve(os.tmpdir()), directory = await mkdtemp(path.join(parent, 'azora-migration-test-'));
  let platform;
  try {
    const password = 'Frase privada de la consulta anterior ficticia', vault = await createVault(password), data = sampleData();
    data.patients[0].name = 'Paciente conservado de la consulta anterior';
    const db = new DatabaseSync(path.join(directory, 'ronda.sqlite')), auth = createAuthentication(db); let cookie;
    await auth.route('/api/auth/register', { method: 'POST', headers: {} }, { setHeader(key, value) { if (key === 'Set-Cookie') cookie = value.split(';')[0]; } }, () => {}, async () => ({ name: 'Propietaria anterior', email: 'anterior@example.test', password, vault: vault.config }));
    db.exec('CREATE TABLE workspace (id INTEGER PRIMARY KEY,revision INTEGER NOT NULL,payload TEXT NOT NULL,updated_at TEXT NOT NULL)');
    db.prepare('INSERT INTO workspace VALUES (1,7,?,?)').run(JSON.stringify(await seal(data, vault.key, vault.config.id, 'server-data')), new Date().toISOString()); db.close();
    const env = { AZORA_INTEGRATION_KEY: randomBytes(32).toString('base64') };
    platform = createPlatform({ directory, env, cookieName: 'azora_session' });
    const current = platform.current({ headers: { cookie } }); assert.equal(current.row.legacy, 1); assert.equal(current.row.role, 'business'); assert.equal(current.readState().revision, 7);
    assert.equal((await unseal(current.readState().data, vault.key, vault.config.id, 'server-data')).patients[0].name, data.patients[0].name);
    let result;
    await platform.authentication(new URL('http://localhost/api/auth/login'), { method: 'POST', headers: {} }, { setHeader() {} }, (status, value) => { result = { status, ...value }; }, async () => ({ email: 'anterior@example.test', password }));
    assert.equal(result.status, 200); assert.equal(result.account.legacy, true); assert.equal(result.account.id, vault.config.id);
    platform.close(); platform = createPlatform({ directory, env, cookieName: 'azora_session' });
    assert.equal(platform.company('consulta-principal').readState().revision, 7);
  } finally {
    platform?.close(); const target = path.resolve(directory);
    if (path.dirname(target) !== parent || !path.basename(target).startsWith('azora-migration-test-')) throw new Error('Ruta temporal inesperada.');
    await rm(target, { recursive: true, force: true });
  }
});
