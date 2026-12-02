// Operación explícita de despliegue. No carga .env.local ni abre SQLite.
import { createHash, randomBytes } from 'node:crypto';
import { readdir, readFile, appendFile } from 'node:fs/promises';
import { createCloudPool } from '../cloud-database.js';

const expected = process.env.AZORA_EXPECTED_PROJECT_REF;
const source = new URL(process.env.SUPABASE_POSTGRES_URL || 'invalid:');
if (!/^[a-z]{20}$/.test(expected || '') || !decodeURIComponent(source.username).endsWith('.' + expected)) throw new Error('Indica AZORA_EXPECTED_PROJECT_REF y comprueba el proyecto antes de migrar.');
const pool = createCloudPool({ SUPABASE_POSTGRES_URL: source.toString() });
const client = await pool.connect();
let runtimeURL;
try {
  await client.query('BEGIN');
  await client.query("SELECT pg_advisory_xact_lock(hashtextextended('azora-schema-migrations',0))");
  await client.query('CREATE SCHEMA IF NOT EXISTS azora_private');
  await client.query('REVOKE ALL ON SCHEMA azora_private FROM PUBLIC,anon,authenticated');
  await client.query('CREATE TABLE IF NOT EXISTS azora_private.schema_versions(version text primary key,checksum text not null,applied_at timestamptz not null default now())');
  await client.query('ALTER TABLE azora_private.schema_versions ENABLE ROW LEVEL SECURITY');
  const files = (await readdir(new URL('../supabase/migrations/', import.meta.url))).filter(name => /^\d{14}_azora_[a-z_]+\.sql$/.test(name)).sort();
  if (!files.length) throw new Error('No hay migraciones para aplicar.');
  for (const name of files) {
    const sql = (await readFile(new URL('../supabase/migrations/' + name, import.meta.url), 'utf8')).replace(/\r\n/g,'\n');
    const checksum = createHash('sha256').update(sql).digest('hex');
    const existing = (await client.query('SELECT checksum FROM azora_private.schema_versions WHERE version=$1', [name])).rows[0];
    if (existing && existing.checksum !== checksum) throw new Error('Cambió una migración aplicada: ' + name);
    if (existing) continue;
    await client.query(sql);
    await client.query('INSERT INTO azora_private.schema_versions(version,checksum) VALUES($1,$2)', [name, checksum]);
    console.log('Migración preparada: ' + name);
  }
  if ((await client.query("SELECT 1 FROM pg_roles WHERE rolname='azora_runtime'")).rowCount) {
    if (!process.env.AZORA_DATABASE_URL || decodeURIComponent(new URL(process.env.AZORA_DATABASE_URL).username) !== 'azora_runtime.' + expected) throw new Error('Existe el rol de ejecución pero falta su configuración privada. No se cambiará su contraseña.');
  } else {
    if (process.env.AZORA_DATABASE_URL) throw new Error('Hay una credencial de ejecución sin rol correspondiente. Revisa el resultado del despliegue anterior.');
    const password = randomBytes(48).toString('base64url');
    await client.query("SELECT set_config('azora.bootstrap_password',$1,true)", [password]);
    await client.query("DO $$ BEGIN EXECUTE format('CREATE ROLE azora_runtime LOGIN NOINHERIT NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION PASSWORD %L',current_setting('azora.bootstrap_password')); END $$");
    const next = new URL(source); next.username = 'azora_runtime.' + expected; next.password = password;
    runtimeURL = next.toString();
    // Guardar primero permite recuperar la credencial si COMMIT tiene una respuesta incierta.
    await appendFile(new URL('../secrets/cloud/.env.production', import.meta.url), '\nAZORA_DATABASE_URL=' + JSON.stringify(runtimeURL) + '\n', { mode: 0o600 });
  }
  await client.query('GRANT azora_auth,azora_app,azora_booking,azora_jobs TO azora_runtime');
  await client.query('COMMIT');
  console.log(runtimeURL?'Esquema aplicado. Rol limitado creado; credencial guardada en la configuración privada.':'Migraciones verificadas y aplicadas; se conservó el rol y su credencial de ejecución.');
} catch (error) {
  await client.query('ROLLBACK').catch(() => {});
  console.error('No se confirmó la migración. Código: ' + (/^[A-Z0-9_]+$/.test(error.code || '') ? error.code : 'MIGRATION_FAILED'));
  process.exitCode = 1;
} finally { client.release(); await pool.end(); }
