// Cola de cargas cifradas. No guarda contraseñas ni claves de descifrado.
(() => {
  let opening;
  const database=()=>opening||=new Promise((resolve,reject)=>{
    const request=indexedDB.open('azora-background-sync',1);
    request.onupgradeneeded=()=>{request.result.createObjectStore('pending',{keyPath:'accountId'});request.result.createObjectStore('receipts',{keyPath:'accountId'});};
    request.onsuccess=()=>resolve(request.result);request.onerror=()=>{opening=null;reject(request.error);};
  });
  async function transact(mode,task) {
    const db=await database();
    return new Promise((resolve,reject)=>{
      const tx=db.transaction(['pending','receipts'],mode);let value;
      tx.oncomplete=()=>resolve(value);tx.onerror=tx.onabort=()=>reject(tx.error||new Error('No se pudo guardar el envío pendiente.'));
      try{task(tx,result=>{value=result;});}catch(error){tx.abort();reject(error);}
    });
  }
  const get=(store,key,callback)=>{const request=store.get(key);request.onsuccess=()=>callback(request.result);};
  async function put(entry) {
    if(!entry?.accountId||!entry.generation||entry.body?.data?.accountId!==entry.accountId||entry.body.data.format!=='azora-aes-gcm-v1')throw new Error('El envío no corresponde a la cuenta abierta.');
    return transact('readwrite',(tx,done)=>{
      get(tx.objectStore('receipts'),entry.accountId,receipt=>{
        const next=structuredClone(entry);
        if(receipt&&receipt.revision>next.body.revision)next.body.revision=receipt.revision;
        tx.objectStore('pending').put({...next,queuedAt:Date.now()});done(true);
      });
    });
  }
  const list=()=>transact('readonly',(tx,done)=>{const request=tx.objectStore('pending').getAll();request.onsuccess=()=>done(request.result);});
  const receipt=accountId=>transact('readonly',(tx,done)=>get(tx.objectStore('receipts'),accountId,done));
  const clearReceipt=(accountId,revision)=>transact('readwrite',(tx,done)=>get(tx.objectStore('receipts'),accountId,value=>{if(value?.revision===revision)tx.objectStore('receipts').delete(accountId);done(true);}));
  const remove=accountId=>transact('readwrite',(tx,done)=>{tx.objectStore('pending').delete(accountId);tx.objectStore('receipts').delete(accountId);done(true);});
  async function complete(entry,result) {
    return transact('readwrite',(tx,done)=>{
      const pending=tx.objectStore('pending'),receipts=tx.objectStore('receipts');
      get(pending,entry.accountId,current=>{
        if(current?.generation===entry.generation)pending.delete(entry.accountId);
        else if(current&&current.body.revision<result.revision)pending.put({...current,body:{...current.body,revision:result.revision}});
        get(receipts,entry.accountId,previous=>{if(!previous||previous.revision<=result.revision)receipts.put({accountId:entry.accountId,generation:entry.generation,revision:result.revision,updatedAt:result.updatedAt});done(true);});
      });
    });
  }
  async function schedule() {
    if(typeof navigator==='undefined'||!navigator.serviceWorker)return false;
    const registration=await navigator.serviceWorker.getRegistration();
    if(!registration?.sync)return false;
    await registration.sync.register('azora-outbox');return true;
  }
  async function flush({request=fetch,notify=()=>{}}={}) {
    const task=async()=>{
      const entries=await list();if(!entries.length)return;
      const sessionResponse=await request('/api/auth/session',{credentials:'same-origin',cache:'no-store'});
      if(!sessionResponse.ok)return;
      const session=await sessionResponse.json();
      for(const entry of entries) {
        if(entry.accountId!==session.account?.id||session.account.cloud!==true)continue;
        const send=async(path,options)=>{
          const response=await request(path,{...options,credentials:'same-origin',cache:'no-store',headers:{...options.headers,'X-CSRF-Token':session.csrf}});
          const packet=await response.json();
          if(!response.ok)throw Object.assign(new Error(packet.error||'El envío sigue pendiente.'),{status:response.status,code:packet.code});
          return packet;
        };
        try{const result=await globalThis.AzoraStateTransport.send(entry.body,send);await complete(entry,result);notify({type:'background-sync-complete',accountId:entry.accountId});}
        catch(error){if([401,403,409].includes(error.status))return;throw error;}
      }
    };
    if(typeof navigator!=='undefined'&&navigator.locks)return navigator.locks.request('ronda-server-sync',task);
    return task();
  }
  globalThis.AzoraSyncQueue=Object.freeze({put,list,receipt,clearReceipt,remove,complete,schedule,flush});
})();
