import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveListenHost } from '../hosting-config.js';
test('hosting: IP del proveedor con HTTPS, acceso local restringido y precedencia explícita', () => {
  assert.equal(resolveListenHost({}, ''), '127.0.0.1');
  assert.equal(resolveListenHost({ IP: '10.0.0.8' }, ''), '127.0.0.1');
  assert.equal(resolveListenHost({ IP: '10.0.0.8' }, 'https://azora.example.test'), '10.0.0.8');
  assert.equal(resolveListenHost({ IP: '::' }, 'https://azora.example.test'), '::');
  assert.equal(resolveListenHost({ AZORA_BIND_HOST: '127.0.0.1', IP: '10.0.0.8' }, 'https://azora.example.test'), '127.0.0.1');
  assert.throws(() => resolveListenHost({ AZORA_BIND_HOST: '0.0.0.0' }, ''), /HTTPS/);
  assert.throws(() => resolveListenHost({ IP: 'untrusted.invalid' }, 'https://azora.example.test'), /IP válida/);
});
