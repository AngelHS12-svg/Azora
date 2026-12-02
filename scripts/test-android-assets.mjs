// Check the installed APK's AssetManager over its real loopback HTTP server.
// PC 54187 must forward to port 4187 of the disposable AzoraQA emulator.
import assert from 'node:assert/strict';
import http from 'node:http';

const origin = 'http://127.0.0.1:4187';
const visited = new Set();
function read(path, method = 'GET') {
  return new Promise((resolve, reject) => {
    const request = http.request('http://127.0.0.1:54187' + path, { method, headers: { Host: '127.0.0.1:4187', Origin: origin } }, response => {
      const parts = []; response.on('data', part => parts.push(part));
      response.on('end', () => resolve({ status: response.statusCode, type: response.headers['content-type'], text: Buffer.concat(parts).toString('utf8') }));
    });
    request.setTimeout(15000, () => request.destroy(new Error('No respondió el servidor Android.')));
    request.on('error', reject); request.end();
  });
}
async function visit(url) {
  const resource = new URL(url, origin), path = resource.pathname + resource.search;
  if (visited.has(path)) return;
  visited.add(path);
  const response = await read(path);
  assert.equal(response.status, 200, 'No se puede abrir el recurso de la APK: ' + path + ' · ' + response.text.slice(0, 100));
  if (resource.pathname === '/' || resource.pathname.endsWith('.html')) {
    assert.match(response.type, /^text\/html/);
    assert.match(response.text, /<!doctype html>/i);
    assert.match(response.text, /name="azora-edition" content="android-local"/);
    assert.match(response.text, /id="auth-screen"/);
    for (const match of response.text.matchAll(/(?:href|src)="([^"#]+\.(?:css|js|png|svg|webmanifest)(?:\?[^" ]*)?)"/g)) await visit(new URL(match[1], resource));
  } else if (resource.pathname.endsWith('.js')) {
    assert.match(response.type, /^text\/javascript/);
    for (const match of response.text.matchAll(/from\s+['"](\.\/[^'"]+)['"]/g)) await visit(new URL(match[1], resource));
  } else if (resource.pathname.endsWith('.css')) assert.match(response.type, /^text\/css/);
}
await visit('/');
await visit('/index.html');
assert(visited.has('/auth-client.js'));
assert(visited.has('/access-view.js'));
assert(visited.has('/device.js'));
assert.equal((await read('/', 'HEAD')).status, 200);
assert.equal((await read('/azora-local.sqlite')).status, 404);
assert.equal((await read('/../data/azora-local.sqlite')).status, 404);
const status = await read('/api/auth/status');
assert.equal(status.status, 200);
assert.equal(JSON.parse(status.text).device, true);
console.log('Apertura real de la APK: HTML de acceso y ' + visited.size + ' recursos/dependencias disponibles; rutas privadas bloqueadas.');
