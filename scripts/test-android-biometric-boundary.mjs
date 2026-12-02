// An unrelated localhost client must never be allowed to trigger or consume
// biometrics, even with a valid password session. Only the native WebView has
// the per-process HttpOnly capability issued by its initial native loadUrl.
import assert from 'node:assert/strict';
import http from 'node:http';
async function request(path, body) {
  return new Promise((resolve,reject) => {
    const encoded = body === undefined ? undefined : JSON.stringify(body);
    const req = http.request('http://127.0.0.1:54187' + path, { method: encoded ? 'POST' : 'GET', headers: { Host: '127.0.0.1:4187', Origin: 'http://127.0.0.1:4187', ...(encoded ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(encoded) } : {}) } }, res => {
      const chunks=[]; res.on('data', data=>chunks.push(data)); res.on('end',()=>resolve({ status:res.statusCode,headers:res.headers,body:Buffer.concat(chunks).toString() }));
    }); req.on('error',reject); req.end(encoded);
  });
}
const page=await request('/'); assert.equal(page.status,200);
assert.equal(page.headers['set-cookie'],undefined,'La página pública no debe entregar la capacidad nativa.');
assert(!page.body.includes('azora_app='));
for (const [path,body] of [['last',undefined],['hint',{email:'ficticio@example.test'}],['login',{email:'ficticio@example.test'}],['result',{operation:'0'.repeat(64)}],['enable',{currentPassword:'Ficticia'}],['disable',{currentPassword:'Ficticia'}],['status',undefined]]) {
  const result=await request('/api/device/biometric/'+path,body);
  assert.equal(result.status,403,path);
}
assert.equal((await request('/api/auth/register',{email:'qa@example.test',name:'QA ficticia',role:'business',businessName:'Consulta ficticia',password:'Frase de pruebas suficientemente extensa',enableBiometrics:true})).status,403);
assert.equal((await request('/api/auth/login',{email:'qa@example.test',password:'Frase de pruebas suficientemente extensa',enableBiometrics:true})).status,403);
console.log('Biometría: otros clientes locales no pueden activar el diálogo, consumir una operación ni obtener la capacidad del WebView.');
