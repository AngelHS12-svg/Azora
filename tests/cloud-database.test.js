import { test } from 'node:test';
import assert from 'node:assert/strict';
import { X509Certificate } from 'node:crypto';
import { cloudPoolOptions } from '../cloud-database.js';

test('PostgreSQL: parámetros de URL no desactivan la verificación TLS ni cambian las opciones del servidor',()=>{
  const options=cloudPoolOptions({AZORA_DATABASE_URL:'postgresql://azora_runtime.proyectoficticio:ficticio@aws-2-us-east-1.pooler.supabase.com:6543/postgres?sslmode=disable&ssl=false&sslrootcert=otra&application_name=otro'});
  assert.equal(new URL(options.connectionString).search,'');assert.equal(options.ssl.rejectUnauthorized,true);assert.equal(options.ssl.minVersion,'TLSv1.2');
  const cert=new X509Certificate(options.ssl.ca);assert.equal(cert.ca,true);assert.match(cert.subject,/Supabase Root 2021 CA/);
  assert.equal(options.max,3);assert.throws(()=>cloudPoolOptions({SUPABASE_POSTGRES_URL:'postgresql://ficticio:ficticio@otro.example.test/postgres'}),/Supabase/);
});
