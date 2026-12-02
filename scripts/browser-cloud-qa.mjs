// Cuenta desechable para capturas: solo datos ficticios, nunca una cuenta humana.
// Las credenciales se guardan exclusivamente dentro de secrets/, fuera de Git.
import { randomBytes,randomUUID } from 'node:crypto';
import { readFile,writeFile,unlink } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { createCloudPool,cloudTransaction } from '../cloud-database.js';
import { createCloudAPI } from '../cloud-api.js';
import { createVault,seal } from '../vault.js';
import { sampleData,validateData } from '../domain.js';
import { zonedParts } from '../time.js';

const path=new URL('../secrets/cloud/browser-qa.json',import.meta.url);
const pool=createCloudPool();
try {
  if(process.argv[2]==='cleanup'){
    const fixture=JSON.parse(await readFile(path,'utf8'));
    assert.match(fixture.email,/^azora-browser-qa-[a-f0-9-]+@example\.test$/);
    const result=await cloudTransaction(pool,'azora_auth','',client=>client.query('DELETE FROM azora_private.accounts WHERE id=$1 AND email=$2',[fixture.accountId,fixture.email]));
    assert.equal(result.rowCount,1);await unlink(path);
    console.log('Cuenta ficticia de capturas retirada junto con sus datos y sesiones.');
  } else if(process.argv[2]==='create'){
    try{await readFile(path);throw new Error('Retira primero la cuenta ficticia anterior.');}catch(error){if(error.code!=='ENOENT')throw error;}
    const password='Azora QA '+randomBytes(30).toString('base64url');
    const email='azora-browser-qa-'+randomUUID()+'@example.test';
    const vault=await createVault(password);
    const api=createCloudAPI({pool,env:{...process.env,PUBLIC_ORIGIN:'',VERCEL:'',AZORA_REGISTRATION_OPEN:'1'}});
    const base='http://127.0.0.1:41998';
    const response=await api.fetch(new Request(base+'/api/auth/register',{method:'POST',headers:{Origin:base,'Content-Type':'application/json'},body:JSON.stringify({name:'Profesional de demostración',businessName:'Consulta de Valeria · DEMOSTRACIÓN',role:'business',email,password,vault:vault.config})}));
    assert.equal(response.status,200);const user=await response.json();
    await writeFile(path,JSON.stringify({email,password,accountId:user.account.userId,vaultId:user.account.id}),{flag:'wx',mode:0o600});
    const data=sampleData();data.settings.practice='Consulta de Valeria · DEMOSTRACIÓN';data.settings.timeZone='America/Mexico_City';
    for(const row of data.appointments)row.date=zonedParts(Date.now(),'America/Mexico_City').date;
    for(const row of data.patients)row.background='Persona ficticia utilizada exclusivamente para comprobar Azora.';
    validateData(data);
    const saved=await api.fetch(new Request(base+'/api/state',{method:'PUT',headers:{Origin:base,'Content-Type':'application/json',Cookie:response.headers.get('set-cookie').split(';')[0],'X-CSRF-Token':user.csrf},body:JSON.stringify({revision:0,data:await seal(data,vault.key,user.account.id,'server-data'),availability:data.appointments.map(({id,date,time,duration,status})=>({id,date,time,duration,status})),reminderMinutes:15,timeZone:'America/Mexico_City'})}));
    assert.equal(saved.status,200);
    console.log('Consulta ficticia creada para capturas; credenciales privadas guardadas sin imprimirlas.');
  } else throw new Error('Usa create o cleanup.');
} catch(error){console.error('QA de navegador: '+error.message);process.exitCode=1;}
finally{await pool.end();}
