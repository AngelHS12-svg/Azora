// Se comparte entre la página y el service worker clásico. Nunca recibe una contraseña.
(() => {
  const chunkSize=3000000;
  async function send(body,request) {
    const json=JSON.stringify(body);
    const options=value=>({method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(value)});
    if(new TextEncoder().encode(json).length<=chunkSize)return request('/api/state',{...options(body),method:'PUT'});
    const ciphertext=body.data?.ciphertext;
    if(typeof ciphertext!=='string')throw new Error('Falta el contenido cifrado del respaldo.');
    const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(ciphertext)));
    const digest=[...bytes].map(n=>n.toString(16).padStart(2,'0')).join('');
    const metadata={...body,data:{...body.data}};delete metadata.data.ciphertext;
    if(new TextEncoder().encode(JSON.stringify(metadata)).length>2900000)throw new Error('La disponibilidad supera el tamaño admitido. Conservamos la copia local.');
    const upload=await request('/api/state/uploads',options({metadata,digest,totalSize:ciphertext.length}));
    for(let part=0;part<Math.ceil(ciphertext.length/chunkSize);part++)await request('/api/state/uploads/'+encodeURIComponent(upload.uploadId)+'/'+part,{...options({content:ciphertext.slice(part*chunkSize,(part+1)*chunkSize)}),method:'PUT'});
    return request('/api/state/uploads/'+encodeURIComponent(upload.uploadId)+'/complete',options({}));
  }
  globalThis.AzoraStateTransport=Object.freeze({send});
})();
