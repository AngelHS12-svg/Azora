import pg from 'pg';
import { readFileSync } from 'node:fs';

const supabaseCA = readFileSync(new URL('./cloud/certificates/supabase-ca-2021.crt', import.meta.url), 'utf8');

export function cloudPoolOptions(env = process.env) {
  const value = env.AZORA_DATABASE_URL || env.SUPABASE_POSTGRES_URL;
  if (!value) throw new Error('Falta la conexión PostgreSQL de producción.');
  const url = new URL(value);
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || !url.username || !url.password || !/\.(?:supabase\.com|supabase\.co)$/.test(url.hostname)) {
    throw new Error('La conexión debe corresponder a un servidor PostgreSQL de Supabase.');
  }
  // pg reemplaza el objeto ssl si estos parámetros aparecen en la URL.
  url.search='';
  return {
    connectionString: url.toString(), ssl: { ca: supabaseCA, rejectUnauthorized: true, minVersion: 'TLSv1.2' },
    max: 3, connectionTimeoutMillis: 10000, idleTimeoutMillis: 10000,
    statement_timeout: 15000, query_timeout: 20000,
    application_name: 'azora-cloud', allowExitOnIdle: true,
  };
}

export function createCloudPool(env = process.env) {
  const pool = new pg.Pool(cloudPoolOptions(env));
  // Un error de una conexión ociosa no debe imprimir URL, parámetros ni claves.
  pool.on('error', () => { console.error('Azora: se cerró una conexión de base de datos; se reconectará en la siguiente solicitud.'); });
  return pool;
}

// Todo el contexto de RLS pertenece a una transacción, incluso con Supavisor.
export async function cloudTransaction(pool, role, accountId, task) {
  if (!['azora_auth', 'azora_app', 'azora_booking', 'azora_jobs'].includes(role)) throw new Error('Rol de base de datos inválido.');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SET LOCAL ROLE ' + role);
    await client.query("SELECT set_config('azora.account_id', $1, true)", [accountId || '']);
    const result = await task(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally { client.release(); }
}
