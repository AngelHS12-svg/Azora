import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createVault } from '../vault.js';
import { emptyData } from '../domain.js';

test('copia del navegador separada por cuenta y conservación del espacio legado', async () => {
  const records = new Map();
  globalThis.indexedDB = { open() { const request = {}; queueMicrotask(() => { request.result = { transaction() { const tx = { objectStore() { return { get: key => ({ result: structuredClone(records.get(key)) }), put(value, key) { records.set(key, structuredClone(value)); return { result: key }; } }; } }; queueMicrotask(() => tx.oncomplete?.()); return tx; } }; request.onsuccess(); }); return request; } };
  const db = await import('../db.js');
  const a = await createVault('Frase ficticia de la primera consulta'), b = await createVault('Frase ficticia de la segunda consulta'), legacy = await createVault('Frase de una consulta anterior ficticia');
  const state = name => ({ data: { ...emptyData(), settings: { ...emptyData().settings, practice: name } }, revision: 0, generation: crypto.randomUUID(), dirty: true, syncedAt: null });
  db.configureEncryption(legacy.key, legacy.config.id); await db.saveWorkspace(state('Consulta anterior'));
  db.configureEncryption(a.key, a.config.id, false); assert.equal(await db.readWorkspace(), undefined); await db.saveWorkspace(state('Consulta A'));
  db.configureEncryption(b.key, b.config.id, false); assert.equal(await db.readWorkspace(), undefined); await db.saveWorkspace(state('Consulta B'));
  db.configureEncryption(a.key, a.config.id, false); assert.equal((await db.readWorkspace()).data.settings.practice, 'Consulta A');
  db.configureEncryption(legacy.key, legacy.config.id, true); assert.equal((await db.readWorkspace()).data.settings.practice, 'Consulta anterior');
  db.configureEncryption(b.key, a.config.id, false); await assert.rejects(db.readWorkspace());
  db.configureEncryption(null); delete globalThis.indexedDB;
});
