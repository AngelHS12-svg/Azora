import { test } from 'node:test';
import assert from 'node:assert/strict';
import { privatePath, secretKinds } from '../scripts/security-rules.mjs';

test('nube: se excluyen credenciales locales de proveedores y se detectan claves de Supabase sin confundir las públicas', () => {
  for (const file of ['.vercel/auth.json', 'supabase/.temp/pooler-url', 'supabase/.branches/main', '.supabase/access-token']) assert.equal(privatePath(file), true);
  for (const file of ['vercel.json', 'supabase/config.toml', 'supabase/migrations/202612010001_schema.sql']) assert.equal(privatePath(file), false);
  assert(secretKinds('sb_secret_' + 'A'.repeat(40)).includes('Clave secreta de Supabase'));
  assert(secretKinds('sbp_' + 'B'.repeat(40)).includes('Token de administración de Supabase'));
  const jwt = role => Buffer.from(JSON.stringify({ alg: 'HS256' })).toString('base64url') + '.' + Buffer.from(JSON.stringify({ role })).toString('base64url') + '.' + 'C'.repeat(43);
  assert(secretKinds(jwt('service_role')).includes('Clave service_role de Supabase'));
  assert.deepEqual(secretKinds(jwt('anon')), []);
  assert.deepEqual(secretKinds('sb_publishable_' + 'D'.repeat(40)), []);
});
