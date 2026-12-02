// Pruebas reales contra la base configurada. Crea cuentas example.test propias
// y elimina exclusivamente esos UUID al terminar; no lee ninguna cuenta real.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import * as OTPAuth from 'otpauth';
import { createCloudPool, cloudTransaction } from '../cloud-database.js';
import { createCloudAPI } from '../cloud-api.js';
import { createVault, seal, unseal, rewrapVault } from '../vault.js';
import { sampleData } from '../domain.js';
import { createIntegrations } from '../integrations.js';
import { createCloudJobs } from '../cloud-jobs.js';
import { addDays,zonedParts } from '../time.js';
import '../state-transport.js';

const pool=createCloudPool(),accounts=[];
const qaEnv={...process.env,PUBLIC_ORIGIN:'',VERCEL:'',AZORA_REGISTRATION_OPEN:'1'};
let deliveredPush=0;
const integrations=createIntegrations(qaEnv,{sendPush:async(subscription,payload)=>{assert.ok(subscription.endpoint.includes('/qa-'));assert.doesNotMatch(payload,/Persona ficticia|Marcador clínico|expediente/i);deliveredPush++;return {statusCode:201};}});
const api=createCloudAPI({pool,env:qaEnv,integrations,clock:()=>Date.now()+11*60000});
const base='http://127.0.0.1:41999';
const password='Acceso ficticio aislado para pruebas de Azora';
async function call(route,{user,body,method=body===undefined?'GET':'POST',origin=base,csrf=user?.csrf}={}) {
  const request=new Request(base+route,{method,headers:{...(user?.cookie?{Cookie:user.cookie}:{}),...(csrf?{'X-CSRF-Token':csrf}:{}),...(method!=='GET'?{Origin:origin,'Content-Type':'application/json'}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});
  const response=await api.fetch(request),data=await response.json();
  return {...data,status:response.status,cookie:response.headers.get('set-cookie')?.split(';')[0]};
}
async function register(role) {
  const email='azora-qa-'+randomUUID()+'@example.test';
  const vault=await createVault(password);
  const result=await call('/api/auth/register',{body:{name:'Persona ficticia de QA',email,password,role,businessName:'Consulta de prueba aislada',vault:vault.config}});
  assert.equal(result.status,200,JSON.stringify(result));accounts.push(result.account.userId);
  return {...result,key:vault.key,recoveryCode:vault.recoveryCode,email};
}
let stage='inicio';
try {
  stage='registro';const a=await register('business'),b=await register('business'),client=await register('client');
  assert.notEqual(a.account.companySlug,b.account.companySlug);
  stage='permisos';assert.equal((await call('/api/state')).status,401);assert.equal((await call('/api/state',{user:client})).status,403);
  const data=sampleData();data.patients[0].name='Marcador clínico ficticio de QA';
  const encrypted=await seal(data,a.key,a.account.id,'server-data');
  stage='persistencia';let result=await call('/api/state',{method:'PUT',user:a,body:{revision:0,data:encrypted,availability:[],reminderMinutes:15,timeZone:'UTC'}});
  assert.equal(result.status,200,JSON.stringify(result));assert.equal(result.revision,1);
  assert.equal((await call('/api/state',{user:b})).data,null);
  assert.equal((await call('/api/state',{method:'PUT',user:b,body:{revision:0,data:encrypted}})).status,400);
  assert.equal((await call('/api/state',{method:'PUT',user:a,body:{revision:0,data:encrypted}})).status,409);
  assert.equal((await call('/api/state',{method:'PUT',user:a,csrf:'invalido',body:{revision:1,data:encrypted}})).status,403);
  assert.equal((await call('/api/state',{method:'PUT',user:a,origin:'https://otro.example.test',body:{revision:1,data:encrypted}})).status,403);
  assert.equal((await unseal((await call('/api/state',{user:a})).data,a.key,a.account.id,'server-data')).patients[0].name,data.patients[0].name);
  stage='reservas';console.log('QA: acceso y cifrado verificados; comprobando reservas y cargas grandes.');
  const config={enabled:true,practice:'Consulta ficticia para QA',start:'08:30',end:'18:00',weekdays:[0,1,2,3,4,5,6],leadHours:1,cancelHours:2,timeZone:'UTC',privacyNotice:'Aviso ficticio exclusivamente para comprobar las reservas de Azora sin datos reales.',services:[{id:'valoracion',name:'Valoración ficticia',duration:45,priceCents:82550,depositCents:0}]};
  for(const user of [a,b])assert.equal((await call('/api/online/booking',{user,body:config})).status,200);
  const slug=a.account.companySlug,published=await call('/api/public/booking?consulta='+slug),bookingDate=addDays(zonedParts(Date.now(),'UTC').date,3);
  assert.equal(published.status,200);const attempts=[0,1].map(()=>({serviceId:'valoracion',date:bookingDate,time:'10:00',name:'Persona ficticia',phone:'5550000028',email:client.email,privacyAccepted:true,requestId:randomUUID(),token:randomUUID().replaceAll('-','')+randomUUID().replaceAll('-',''),configVersion:published.configVersion}));
  const concurrent=await Promise.all(attempts.map(body=>call('/api/public/reserve?consulta='+slug,{user:client,body})));
  assert.deepEqual(concurrent.map(r=>r.status).sort(),[201,409]);const winning=concurrent.findIndex(r=>r.status===201),booked=concurrent[winning].reservation;
  assert.equal((await call('/api/public/reserve?consulta='+slug,{user:client,body:attempts[winning]})).duplicate,true);
  assert.equal((await call('/api/client/reservations',{user:client})).reservations.length,1);
  assert.equal((await call('/api/client/reservations',{user:a})).status,403);
  assert.equal((await call('/api/online/reservations',{user:b})).reservations.length,0);
  assert.equal((await call('/api/online/reservations',{user:a})).reservations[0].contact.name,'Persona ficticia');
  assert.equal((await call('/api/public/reservation?consulta='+b.account.companySlug,{body:{id:booked.id,token:attempts[winning].token}})).status,404);
  assert.equal((await call('/api/online/availability',{user:a,body:{appointments:[{id:booked.id,date:bookingDate,time:'10:00',duration:45,status:'scheduled'}],reminderMinutes:15,timeZone:'UTC'}})).status,200);
  assert.equal((await call('/api/public/cancel?consulta='+slug,{body:{id:booked.id,token:attempts[winning].token}})).status,200);
  const oversized=await seal({marker:'carga ficticia',value:'A'.repeat(3800000)},a.key,a.account.id,'server-data');
  const send=async(path,options)=>{const packet=await call(path,{user:a,method:options.method,body:JSON.parse(options.body)});if(packet.status>=400)throw new Error(packet.status+': '+packet.error);return packet;};
  const uploaded=await globalThis.AzoraStateTransport.send({revision:1,data:oversized},send);assert.equal(uploaded.revision,2);
  assert.equal((await unseal((await call('/api/state',{user:a})).data,a.key,a.account.id,'server-data')).value.length,3800000);
  assert.equal((await call('/api/state',{user:a,method:'PUT',body:{revision:2,data:encrypted}})).revision,3);
  stage='recordatorios';assert.equal((await call('/api/jobs/reminders')).status,401);
  assert.equal((await call('/api/push/test',{user:a,body:{}})).status,400);
  assert.equal((await call('/api/push/subscribe',{user:a,body:{subscription:{endpoint:'https://fcm.googleapis.com/fcm/send/qa-'+randomUUID(),keys:{p256dh:'ficticio'.repeat(10),auth:'ficticio'.repeat(3)}}}})).status,200);
  assert.equal((await call('/api/push/test',{user:a,body:{}})).queued,true);
  assert.equal((await call('/api/online/availability',{user:a,body:{appointments:[],reminderMinutes:15,timeZone:'UTC'}})).status,200);
  await cloudTransaction(pool,'azora_app',b.account.userId,db=>db.query('INSERT INTO azora_private.reminder_jobs(account_id,id,due_at,starts_at) VALUES($1,$2,$3,$4)',[b.account.userId,'qa-'+randomUUID(),Date.now()+11*60000,Date.now()+21*60000]));
  const jobs=createCloudJobs(pool,integrations,qaEnv,()=>Date.now()+12*60000),sent=await jobs.run({accountId:a.account.userId});assert.equal(sent.delivered,1);assert.equal(deliveredPush,1);
  assert.equal((await jobs.run({accountId:a.account.userId})).delivered,0);assert.equal(deliveredPush,1);
  assert.equal((await jobs.run({accountId:b.account.userId})).processed,0);
  stage='MFA';const setup=await call('/api/auth/mfa/start',{user:a,body:{currentPassword:password}});assert.equal(setup.status,200,JSON.stringify(setup));
  const totp=new OTPAuth.TOTP({issuer:'Azora',label:a.email,algorithm:'SHA1',digits:6,period:30,secret:OTPAuth.Secret.fromBase32(setup.secret)});
  const code=totp.generate();const mfa=await call('/api/auth/mfa/confirm',{user:a,body:{code}});assert.equal(mfa.status,200,JSON.stringify(mfa));assert.equal(mfa.account.mfaEnabled,true);
  assert.equal((await call('/api/auth/session',{user:a})).status,401);
  assert.equal((await call('/api/auth/login',{body:{email:a.email,password}})).code,'MFA_REQUIRED');
  assert.equal((await call('/api/auth/login',{body:{email:a.email,password,totp:code}})).status,401);
  stage='contraseña';const nextPassword='Otra frase ficticia privada para verificar conservación';
  const changed=await rewrapVault(password,a.account.vault,nextPassword);
  const changedSession=await call('/api/auth/password',{user:mfa,body:{currentPassword:password,newPassword:nextPassword,vault:changed.config}});
  assert.equal(changedSession.status,200,JSON.stringify(changedSession));assert.equal((await call('/api/auth/session',{user:mfa})).status,401);
  assert.equal((await unseal((await call('/api/state',{user:changedSession})).data,changed.key,a.account.id,'server-data')).patients[0].name,data.patients[0].name);
  stage='recuperación';const recovery=await call('/api/auth/recovery/start',{body:{email:a.email,code:a.recoveryCode}});assert.equal(recovery.status,200,JSON.stringify(recovery));
  const recoveredPassword='Acceso ficticio recuperado con una frase distinta';
  const recovered=await rewrapVault(a.recoveryCode,changed.config,recoveredPassword,{recovery:true,renewRecovery:true});
  const finalSession=await call('/api/auth/recovery/finish',{body:{ticket:recovery.ticket,newPassword:recoveredPassword,vault:recovered.config}});
  assert.equal(finalSession.status,200,JSON.stringify(finalSession));assert.equal(finalSession.account.mfaEnabled,false);
  assert.equal((await call('/api/auth/recovery/finish',{body:{ticket:recovery.ticket,newPassword:recoveredPassword,vault:recovered.config}})).status,401);
  assert.equal((await call('/api/auth/session',{user:changedSession})).status,401);
  stage='revocación';const login=await call('/api/auth/login',{body:{email:a.email,password:recoveredPassword}});assert.equal(login.status,200,JSON.stringify(login));
  assert.equal((await call('/api/auth/revoke-others',{user:login,body:{}})).status,200);
  assert.equal((await call('/api/auth/session',{user:finalSession})).status,401);
  assert.equal((await call('/api/auth/logout',{user:login,body:{}})).status,200);
  assert.equal((await call('/api/auth/session',{user:login})).status,401);
  console.log('PASS: cuentas y aislamiento; cifrado y cargas grandes; reservas concurrentes, idempotencia y cancelación; recordatorios con proveedor simulado; MFA, cambio de contraseña, recuperación y revocación.');
} catch(error) {
  console.error('FAIL: '+stage+'; '+error.message);process.exitCode=1;
} finally {
  await cloudTransaction(pool,'azora_auth','',client=>client.query("DELETE FROM azora_private.accounts WHERE id=ANY($1::uuid[]) AND email LIKE 'azora-qa-%@example.test'",[accounts]));
  await pool.end();console.log('Cuentas ficticias propias retiradas; la instalación local no se abrió.');
}
