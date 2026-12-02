import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { IDBFactory } from 'fake-indexeddb';

async function setup() {
  const navigator={locks:{request:async(name,task)=>{assert.equal(name,'ronda-server-sync');return task();}}};
  const context=vm.createContext({indexedDB:new IDBFactory(),structuredClone,Date,TextEncoder,crypto,Response,navigator});
  for(const file of ['state-transport.js','sync-queue.js'])vm.runInContext(await readFile(new URL('../'+file,import.meta.url),'utf8'),context);
  return {queue:context.AzoraSyncQueue,transport:context.AzoraStateTransport};
}
const entry=(accountId='qa-account',generation='version-a',revision=0)=>({accountId,generation,body:{revision,data:{accountId,format:'azora-aes-gcm-v1',iv:'prueba',ciphertext:'YQ=='},availability:[]}});

test('Background Sync: una confirmación conserva la edición que llegó durante el envío y actualiza su revisión',async()=>{
  const {queue}=await setup(),first=entry();await queue.put(first);
  await queue.put(entry('qa-account','version-b'));
  await queue.complete(first,{revision:1,updatedAt:'2026-12-01T22:00:00Z'});
  const pending=await queue.list();assert.equal(pending.length,1);assert.equal(pending[0].generation,'version-b');assert.equal(pending[0].body.revision,1);
  assert.equal((await queue.receipt('qa-account')).generation,'version-a');
  await queue.put(entry('qa-account','version-c',0));assert.equal((await queue.list())[0].body.revision,1);
  const latest=(await queue.list())[0];await queue.complete(latest,{revision:2,updatedAt:'2026-12-01T22:01:00Z'});
  assert.equal((await queue.list()).length,0);assert.equal((await queue.receipt('qa-account')).revision,2);
  await queue.clearReceipt('qa-account',1);assert.ok(await queue.receipt('qa-account'));
  await queue.clearReceipt('qa-account',2);assert.equal(await queue.receipt('qa-account'),undefined);
});

test('Background Sync: sesión ajena o vencida no envía datos; los conflictos y errores conservan la cola',async()=>{
  const {queue}=await setup();await queue.put(entry());
  let writes=0;
  const request=(id,status=200)=>async(path)=>{
    if(path==='/api/auth/session')return Response.json(status===200?{account:{id,cloud:true},csrf:'ficticio'}:{error:'Sesión vencida'},{status});
    writes++;return Response.json({revision:1});
  };
  await queue.flush({request:request('otra-cuenta')});assert.equal(writes,0);
  await queue.flush({request:request('qa-account',401)});assert.equal(writes,0);assert.equal((await queue.list()).length,1);
  await queue.flush({request:async(path,options)=>{
    if(path==='/api/auth/session')return Response.json({account:{id:'qa-account',cloud:true},csrf:'nonce-nuevo'});
    assert.equal(options.headers['X-CSRF-Token'],'nonce-nuevo');return Response.json({error:'Revisión distinta'},{status:409});
  }});assert.equal((await queue.list()).length,1);
  await assert.rejects(queue.flush({request:async()=>{throw new Error('sin red');}}),/sin red/);
  assert.equal((await queue.list()).length,1);
});

test('Background Sync: envía la copia cifrada con la sesión actual y deja un recibo para la siguiente apertura',async()=>{
  const {queue}=await setup();const queued=entry();await queue.put(queued);let notified;
  await queue.flush({request:async(path,options)=>{
    if(path==='/api/auth/session')return Response.json({account:{id:'qa-account',cloud:true},csrf:'nonce-nuevo'});
    assert.equal(path,'/api/state');assert.equal(options.credentials,'same-origin');assert.equal(options.headers['X-CSRF-Token'],'nonce-nuevo');
    assert.equal(JSON.parse(options.body).data.ciphertext,queued.body.data.ciphertext);
    return Response.json({revision:1,updatedAt:'2026-12-01T22:00:00Z'});
  },notify:value=>{notified=value;}});
  assert.equal((await queue.list()).length,0);assert.equal((await queue.receipt('qa-account')).revision,1);assert.equal(notified.accountId,'qa-account');
});

test('cargas grandes: fragmentos dentro del límite, integridad SHA-256 y confirmación después de completar las partes',async()=>{
  const {transport}=await setup();const ciphertext='A'.repeat(6500000);const calls=[];let received='';
  const result=await transport.send({revision:7,data:{format:'azora-aes-gcm-v1',accountId:'qa',iv:'ficticio',ciphertext}},async(path,options)=>{
    assert.ok(new TextEncoder().encode(options.body).length<3100000);calls.push(path);const body=JSON.parse(options.body);
    if(path==='/api/state/uploads'){assert.equal(body.totalSize,ciphertext.length);assert.equal(body.metadata.data.ciphertext,undefined);const expected=[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(ciphertext)))].map(n=>n.toString(16).padStart(2,'0')).join('');assert.equal(body.digest,expected);return {uploadId:'ficticio'};}
    if(path.endsWith('/complete')){assert.equal(received,ciphertext);return {revision:8};}
    received+=body.content;return {ok:true};
  });
  assert.equal(result.revision,8);assert.equal(calls.length,5);assert.ok(calls.at(-1).endsWith('/complete'));
});
