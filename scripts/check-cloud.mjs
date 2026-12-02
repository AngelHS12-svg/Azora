// Solo lectura. Se carga explícitamente la configuración privada de la nube.
import { createCloudPool } from '../cloud-database.js';
const pool = createCloudPool();
try {
  const client = await pool.connect();
  try {
    const transport = client.connection.stream;
    if (!transport.authorized) throw Object.assign(new Error('TLS no verificado.'), { code: 'TLS_NOT_VERIFIED' });
    const tls = await client.query('select ssl, version from pg_stat_ssl where pid=pg_backend_pid()');
    const tables = await client.query("select table_schema, table_name from information_schema.tables where table_schema in ('public','azora_private') order by 1,2");
    console.log(JSON.stringify({ connected: true, verifiedServerIdentity: transport.authorized === true, clientTLS: transport.getProtocol(), databaseTLS: tls.rows[0]?.ssl === true, databaseTLSVersion: tls.rows[0]?.version, tables: tables.rows }));
  } finally { client.release(); }
} catch (error) {
  console.error(JSON.stringify({ connected: false, code: /^[A-Z0-9_]+$/.test(error.code || '') ? error.code : 'CONNECTION_FAILED' }));
  process.exitCode = 1;
} finally { await pool.end(); }
