import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

test('PWA: el primer precaché abre la versión del documento sin red y excluye APIs privadas', async () => {
  const origin = 'https://azora.example.test/', entries = new Map(), handlers = new Map();
  const cache = {
    async addAll(resources) { for (const value of resources) { const url = new URL(value, origin), file = url.pathname === '/' ? 'index.html' : url.pathname.slice(1); const body = await readFile(new URL('../' + file, import.meta.url), 'utf8'); entries.set(url.href, new Response(body)); } },
    async match(value) { const url = new URL(typeof value === 'string' ? value : value.url, origin); return entries.get(url.href)?.clone(); },
  };
  const self = { location: { href: origin + 'sw.js', origin: new URL(origin).origin }, skipWaiting: async () => {}, clients: { claim: async () => {} }, addEventListener: (type, callback) => handlers.set(type, callback) };
  const imports=new Map(await Promise.all(['state-transport.js','sync-queue.js'].map(async file=>['./'+file,await readFile(new URL('../'+file,import.meta.url),'utf8')])));
  const context = vm.createContext({ self, URL, Response, caches: { open: async () => cache }, importScripts:(...files)=>files.forEach(file=>vm.runInContext(imports.get(file),context)), fetch: async () => { throw new Error('Sin red'); } });
  vm.runInContext(await readFile(new URL('../sw.js', import.meta.url), 'utf8'), context);
  let installed; handlers.get('install')({ waitUntil(value) { installed = value; } }); await installed;
  const html = await (await cache.match('./index.html')).text();
  const resources = [...html.matchAll(/(?:href|src)="([^"#]+\.(?:css|js)(?:\?[^" ]*)?)"/g)].map(match => match[1]);
  assert.ok(resources.length >= 4);
  for (const value of resources) {
    let response; handlers.get('fetch')({ request: { method: 'GET', url: new URL(value, origin).href, mode: 'same-origin' }, respondWith(promise) { response = promise; } });
    assert.ok(response, value); assert.equal((await response).status, 200, value);
  }
  for (const endpoint of ['api/state', 'api/client/reservations', 'api/auth/session', 'reservar?consulta=ejemplo']) {
    let handled = false; handlers.get('fetch')({ request: { method: 'GET', url: origin + endpoint, mode: 'same-origin' }, respondWith() { handled = true; } }); assert.equal(handled, false, endpoint);
  }
  for (const [url,response] of entries) if (url.endsWith('.js')) for (const dependency of (await response.clone().text()).matchAll(/from\s+['"](\.\/[^'"]+)['"]/g)) assert.ok(await cache.match(new URL(dependency[1], url).href), dependency[1]);
});

test('Push: la pantalla bloqueada ignora nombres y texto enviados en la carga', async () => {
  const handlers=new Map(),shown=[];
  const self={location:{href:'https://azora.example.test/sw.js'},addEventListener:(type,callback)=>handlers.set(type,callback),registration:{showNotification:async(title,options)=>shown.push({title,...options})}};
  const context=vm.createContext({self,URL,importScripts:()=>{}});
  vm.runInContext(await readFile(new URL('../sw.js',import.meta.url),'utf8'),context);
  for(const kind of ['test','appointment']){
    let completed;
    handlers.get('push')({data:{json:()=>({kind,tag:'<nombre clínico>',title:'Persona identificable',body:'Nota clínica privada'})},waitUntil:value=>{completed=value;}});
    await completed;
  }
  assert.equal(shown.length,2);
  assert.match(shown[0].title,/prueba/);
  assert.match(shown[1].title,/Próxima consulta/);
  for(const message of shown){assert.equal(message.tag,'azora-reminder');assert.doesNotMatch(JSON.stringify(message),/identificable|clínic|privada/);}
});
