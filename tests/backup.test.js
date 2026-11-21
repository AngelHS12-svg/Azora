import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createVault, seal, unseal } from '../vault.js';
import { createBackupService } from '../backup-server.js';

test('respaldo programado: archivo cifrado y recuperable, sin duplicar revisiones sin cambios', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'azora-backup-')), db = new DatabaseSync(':memory:');
  let service;
  try {
    const { config, key } = await createVault('Prueba ficticia del respaldo separado');
    const value = { patients: [{ name: 'Marcador privado ficticio' }] };
    db.exec('CREATE TABLE workspace (id INTEGER PRIMARY KEY, revision INTEGER,payload TEXT)');
    db.prepare('INSERT INTO workspace VALUES (1,1,?)').run(JSON.stringify(await seal(value, key, config.id, 'server-data')));
    service = createBackupService(db, { account: () => ({ id: config.id, vault: config, name: 'QA' }), audit() {} }, directory);
    const saved = await service.run(), filename = path.join(directory, saved.lastBackup.filename);
    const raw = await readFile(filename, 'utf8'); assert.equal(raw.includes(value.patients[0].name), false);
    const backup = JSON.parse(raw); assert.equal(backup.version, 2);
    assert.deepEqual(await unseal(backup.payload, key, config.id, 'server-data'), value);
    await service.run(); assert.equal((await readdir(directory)).length, 1);
    await service.run(true); assert.equal((await readdir(directory)).length, 2);
  } finally { service?.close(); db.close(); await rm(directory, { recursive: true, force: true }); }
});
