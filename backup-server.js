import { mkdir, writeFile, rename } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { SEALED_FORMAT } from './vault.js';

export function createBackupService(db, auth, directory = '') {
  db.exec('CREATE TABLE IF NOT EXISTS maintenance (key TEXT PRIMARY KEY,value TEXT NOT NULL)');
  let busy = false, lastError = null;
  const previous = () => { try { return JSON.parse(db.prepare("SELECT value FROM maintenance WHERE key='last-external-backup'").get()?.value || 'null'); } catch { return null; } };
  const status = () => ({ configured: !!directory, destination: directory ? path.basename(path.resolve(directory)) : '', lastBackup: previous(), busy, lastError });
  async function run(force = false) {
    if (!directory) throw new Error('Configura AZORA_BACKUP_DIR con una carpeta privada de respaldo antes de continuar.');
    if (busy) throw new Error('Ya hay un respaldo en proceso.');
    const row = db.prepare('SELECT revision,payload FROM workspace WHERE id=1').get(), account = auth.account();
    if (!row || !account) throw new Error('Guarda primero una copia cifrada del espacio.');
    const payload = JSON.parse(row.payload);
    if (payload.format !== SEALED_FORMAT) throw new Error('Termina el cifrado de los registros anteriores antes de respaldar.');
    if (!force && previous()?.revision === row.revision) return status();
    busy = true;
    try {
      const exportedAt = new Date().toISOString();
      const filename = 'azora-respaldo-' + exportedAt.replace(/[:.]/g, '-') + '-r' + row.revision + '-' + randomUUID().slice(0, 8) + '.json';
      const target = path.join(path.resolve(directory), filename), temporary = target + '.tmp';
      const backup = { format: 'azora-encrypted-backup', version: 2, exportedAt, account, revision: row.revision, payload };
      await mkdir(directory, { recursive: true });
      await writeFile(temporary, JSON.stringify(backup), { encoding: 'utf8', mode: 0o600, flag: 'wx' });
      await rename(temporary, target);
      const saved = { at: exportedAt, revision: row.revision, filename };
      db.prepare("INSERT INTO maintenance VALUES ('last-external-backup',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(JSON.stringify(saved));
      lastError = null; auth.audit('external_backup_created'); return status();
    } catch (error) { lastError = { at: new Date().toISOString(), message: 'No se pudo guardar la copia en el destino configurado. Revisa su disponibilidad y permisos.' }; throw error; }
    finally { busy = false; }
  }
  const interval = directory ? setInterval(() => { void run().catch(() => {}); }, 30 * 60000) : null;
  interval?.unref();
  return { status, run, close: () => clearInterval(interval) };
}
