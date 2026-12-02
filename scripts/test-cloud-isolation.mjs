// Prueba real de permisos con registros ficticios; toda la transacción se revierte.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createCloudPool } from '../cloud-database.js';
const pool = createCloudPool();
const client = await pool.connect();
try {
  const role = (await client.query('select current_user,rolsuper,rolbypassrls from pg_roles where rolname=current_user')).rows[0];
  assert.equal(role.current_user, 'azora_runtime'); assert.equal(role.rolsuper, false); assert.equal(role.rolbypassrls, false);
  await client.query('BEGIN');
  await client.query('SET LOCAL ROLE azora_auth');
  const a = randomUUID(), b = randomUUID();
  for (const id of [a,b]) await client.query("insert into azora_private.accounts(id,vault_id,email,name,role,salt,verifier,vault) values($1::uuid,$1::text,$2,'Prueba aislada','business','solo-prueba','solo-prueba','{}')", [id,id+'@example.test']);
  await client.query('SAVEPOINT deny_auth');
  await assert.rejects(client.query('select * from azora_private.workspaces'), { code:'42501' });
  await client.query('ROLLBACK TO SAVEPOINT deny_auth');
  await client.query('SET LOCAL ROLE azora_app');
  for (const id of [a,b]) {
    await client.query("select set_config('azora.account_id',$1,true)",[id]);
    await client.query("insert into azora_private.workspaces(account_id,revision,payload) values($1,1,'{\"format\":\"azora-aes-gcm-v1\",\"ciphertext\":\"solo-prueba\"}')",[id]);
  }
  await client.query("select set_config('azora.account_id',$1,true)",[a]);
  assert.equal((await client.query('select account_id from azora_private.workspaces')).rowCount,1);
  assert.equal((await client.query('select account_id from azora_private.workspaces')).rows[0].account_id,a);
  assert.equal((await client.query('update azora_private.workspaces set revision=2 where account_id=$1',[b])).rowCount,0);
  await client.query('SAVEPOINT deny_cross');
  await assert.rejects(client.query('update azora_private.workspaces set account_id=$1',[b]),{code:'42501'});
  await client.query('ROLLBACK TO SAVEPOINT deny_cross');
  await client.query("select set_config('azora.account_id','',true)");
  assert.equal((await client.query('select * from azora_private.workspaces')).rowCount,0);
  await client.query('ROLLBACK');
  console.log('PASS: rol sin privilegios de administrador; autenticación sin acceso a expedientes; lectura y escritura entre cuentas rechazadas; contexto vacío sin acceso. Registros ficticios revertidos.');
} catch (error) {
  await client.query('ROLLBACK').catch(()=>{});
  console.error('FAIL: comprobación de aislamiento. Código: '+(error.code || 'ASSERTION_FAILED'));
  process.exitCode=1;
} finally { client.release();await pool.end(); }
