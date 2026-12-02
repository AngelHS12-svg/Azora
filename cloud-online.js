import { randomUUID } from 'node:crypto';
import { cloudTransaction } from './cloud-database.js';
import { cloudFailure } from './cloud-auth.js';
import { lockCompany } from './cloud-state.js';
import { validateBookingConfig } from './online-server.js';
import { tokenHash } from './integrations.js';
import { zonedParts,addDays,toInstant } from './time.js';

const fail=(...args)=>{throw cloudFailure(...args);};
const minute=value=>Number(value.slice(0,2))*60+Number(value.slice(3));
const clock=value=>String(Math.floor(value/60)).padStart(2,'0')+':'+String(value%60).padStart(2,'0');
const uuid=value=>typeof value==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(value);
export function createCloudOnline(pool,auth,state,integrations,now=Date.now) {
  const bookingTx=task=>cloudTransaction(pool,'azora_booking','',task);
  const publicRow=(row,config)=>({id:row.id,service:row.service_name,date:row.date,time:row.time,duration:row.duration,priceCents:row.price_cents,depositCents:row.deposit_cents,status:row.status,paymentStatus:row.payment_status,paidCents:row.paid_cents,paymentMode:row.payment_mode,version:row.version,timeZone:config?.timeZone});
  const status=()=>({...integrations.status(),payments:false,subscriptions:false,billingSupported:false,pushTest:true});
  async function company(client,slug,requireReady=true) {
    if(typeof slug!=='string'||!/^[a-z0-9-]{1,70}$/.test(slug))fail('Selecciona una consulta válida.',404);
    const row=(await client.query("SELECT a.id,a.business_name,a.slug,b.config FROM azora_private.accounts a JOIN azora_private.booking_settings b ON b.account_id=a.id WHERE a.slug=$1 AND a.role='business'",[slug])).rows[0];
    if(!row)fail('Esta consulta todavía no tiene una agenda pública.',404);
    if(requireReady&&(!row.config.enabled||!status().protectedContacts||(status().internet&&!status().antiSpam)))fail('La reserva de esta consulta todavía no está disponible.',503);
    return row;
  }
  async function slots(client,clinic,date,serviceId) {
    const config=clinic.config,service=config.services.find(s=>s.id===serviceId),today=zonedParts(Date.now(),config.timeZone).date;
    if(!service||!/^\d{4}-\d{2}-\d{2}$/.test(date||'')||date<today||date>addDays(today,60))fail('Elige un servicio y una fecha dentro de los próximos 60 días.');
    if(!config.weekdays.includes(new Date(date+'T12:00:00Z').getUTCDay()))return [];
    const busy=(await client.query("SELECT b.time,b.duration FROM azora_private.busy_slots b WHERE b.account_id=$1 AND b.date=$2 AND NOT EXISTS(SELECT 1 FROM azora_private.reservations r WHERE r.id::text=b.id AND r.account_id=b.account_id AND r.status='cancelled') UNION ALL SELECT time,duration FROM azora_private.reservations WHERE account_id=$1 AND date=$2 AND status<>'cancelled'",[clinic.id,date])).rows;
    const available=[];
    for(let start=minute(config.start);start+service.duration<=minute(config.end);start+=15) {
      const time=clock(start);
      if(Date.parse(toInstant(date,time,config.timeZone))<=Date.now()+config.leadHours*3600000||busy.some(b=>start<minute(b.time)+b.duration&&start+service.duration>minute(b.time)))continue;
      available.push(time);
    }
    return available;
  }
  async function reservationFor(client,clinic,body) {
    if(!uuid(body?.id)||!/^[a-f0-9]{64}$/.test(body?.token||''))fail('No se encontró la reserva con esta clave.',404);
    const row=(await client.query('SELECT * FROM azora_private.reservations WHERE account_id=$1 AND id=$2',[clinic.id,body.id])).rows[0];
    if(!row||row.manage_hash!==tokenHash(body.token))fail('No se encontró la reserva con esta clave.',404);return row;
  }
  async function route(url,req,res,reply,readJson,context) {
    const path=url.pathname;
    const isPublic=path.startsWith('/api/public/'),isClient=path.startsWith('/api/client/');
    if(!isPublic&&!isClient&&!path.startsWith('/api/online/')&&!path.startsWith('/api/push/'))return false;
    if(!isPublic)auth.authorize(req,context);
    if(isClient&&context.account.role!=='client')fail('Este apartado corresponde a cuentas de cliente.',403);
    if(!isPublic&&!isClient&&context.account.role!=='business')fail('Este apartado corresponde a una cuenta de empresa.',403);
    if(isClient) {
      if(req.method!=='GET')fail('Método no permitido.',405);
      if(path==='/api/client/companies') {
        const rows=await bookingTx(async client=>(await client.query("SELECT a.slug,b.config FROM azora_private.accounts a JOIN azora_private.booking_settings b ON b.account_id=a.id WHERE a.role='business' AND b.config->>'enabled'='true' ORDER BY a.created_at LIMIT 100")).rows);
        reply(200,{companies:(status().internet&&!status().antiSpam?[]:rows).map(row=>({name:row.config.practice,slug:row.slug,timeZone:row.config.timeZone,services:row.config.services.map(({id,name,duration,priceCents})=>({id,name,duration,priceCents}))}))});return true;
      }
      if(path==='/api/client/reservations') {
        const rows=await bookingTx(async client=>(await client.query('SELECT r.*,a.slug,b.config FROM azora_private.reservations r JOIN azora_private.accounts a ON a.id=r.account_id JOIN azora_private.booking_settings b ON b.account_id=a.id WHERE r.client_id=$1 ORDER BY r.created_at DESC LIMIT 200',[context.account.id])).rows);
        reply(200,{reservations:rows.map(row=>({...publicRow(row,row.config),company:row.config.practice,slug:row.slug,manageUrl:'/reservar?consulta='+encodeURIComponent(row.slug)+'#reserva='+row.id+'&clave='+integrations.reveal(row.client_token,'client-token/'+context.account.id).token}))});return true;
      }
      fail('Recurso no encontrado.',404);
    }
    if(path==='/api/online/status'&&req.method==='GET') {
      const result=await state.withAccount(req,context,async client=>({booking:(await client.query('SELECT config FROM azora_private.booking_settings WHERE account_id=$1',[context.account.id])).rows[0]?.config||null,pushDevices:(await client.query('SELECT count(*)::int AS count FROM azora_private.push_subscriptions WHERE account_id=$1',[context.account.id])).rows[0].count}));
      reply(200,{...status(),bookingPath:'/reservar?consulta='+encodeURIComponent(context.account.slug),...result,bookingVersion:result.booking?tokenHash(JSON.stringify(result.booking)):null,billing:null});return true;
    }
    if(path==='/api/online/reservations'&&req.method==='GET') {
      const result=await state.withAccount(req,context,async client=>({rows:(await client.query('SELECT * FROM azora_private.reservations WHERE account_id=$1 AND version>synced_version ORDER BY created_at LIMIT 100',[context.account.id])).rows,config:(await client.query('SELECT config FROM azora_private.booking_settings WHERE account_id=$1',[context.account.id])).rows[0]?.config}));
      reply(200,{reservations:result.rows.map(row=>({...publicRow(row,result.config),contact:integrations.reveal(row.contact,'booking-contact/'+context.account.id),createdAt:row.created_at}))});return true;
    }
    if(isPublic&&req.method==='GET') {
      const result=await bookingTx(async client=>{
        const clinic=await company(client,url.searchParams.get('consulta'));
        if(path==='/api/public/booking')return {...clinic.config,configVersion:tokenHash(JSON.stringify(clinic.config)),paymentsAvailable:false,paymentsMode:'test',turnstileSiteKey:status().turnstileSiteKey,today:zonedParts(Date.now(),clinic.config.timeZone).date};
        if(path==='/api/public/slots')return {times:await slots(client,clinic,url.searchParams.get('date'),url.searchParams.get('service'))};
        fail('Recurso no encontrado.',404);
      });reply(200,result);return true;
    }
    if(req.method!=='POST')fail('Método no permitido.',405);
    const body=await readJson(path.endsWith('/availability')?3900000:262144);
    if(path==='/api/online/booking') {
      auth.requireRecent(context);const {configRevision,...config}=body;validateBookingConfig(config);
      await state.withAccount(req,context,async(client,locked)=>{auth.requireRecent(locked);const previous=(await client.query('SELECT config FROM azora_private.booking_settings WHERE account_id=$1',[context.account.id])).rows[0]?.config;if(previous&&configRevision!==tokenHash(JSON.stringify(previous)))fail('Los servicios cambiaron en otra sesión. Recarga antes de guardar.',409);await client.query('INSERT INTO azora_private.booking_settings(account_id,config) VALUES($1,$2) ON CONFLICT(account_id) DO UPDATE SET config=excluded.config',[context.account.id,JSON.stringify(config)]);});reply(200,{ok:true});return true;
    }
    if(path==='/api/online/availability') {await state.withAccount(req,context,client=>state.publishAvailability(client,context.account.id,{availability:body.appointments,reminderMinutes:body.reminderMinutes,timeZone:body.timeZone}));reply(200,{ok:true});return true;}
    if(path==='/api/online/acknowledge') {
      if(!uuid(body.id)||!Number.isInteger(body.version))fail('La reserva no es válida.');
      await state.withAccount(req,context,async client=>{if(!(await client.query('UPDATE azora_private.reservations SET synced_version=version WHERE account_id=$1 AND id=$2 AND version=$3',[context.account.id,body.id,body.version])).rowCount)fail('La reserva cambió. Vuelve a consultar la bandeja.',409);});reply(200,{ok:true});return true;
    }
    if(path==='/api/online/subscribe'||path==='/api/online/billing-portal'||path==='/api/public/checkout')fail('Los pagos en línea por consulta todavía no están conectados. Puedes registrar cobros y abonos desde tu agenda.',503);
    if(path==='/api/push/test') {
      if(!status().push)fail('El servicio de avisos todavía no está preparado.',503);
      auth.requireRecent(context);await auth.rateLimit('push-test/'+context.account.id,2,60000);
      await state.withAccount(req,context,async(client,locked)=>{
        auth.requireRecent(locked);
        if(!(await client.query('SELECT 1 FROM azora_private.push_subscriptions WHERE account_id=$1 LIMIT 1',[context.account.id])).rowCount)fail('Activa primero los avisos en este dispositivo.');
        await client.query('INSERT INTO azora_private.reminder_jobs(account_id,id,due_at,starts_at) VALUES($1,$2,$3,$4)',[context.account.id,'test-'+randomUUID(),now(),now()+10*60000]);
      });reply(200,{queued:true});return true;
    }
    if(path==='/api/push/subscribe') {
      if(!status().push)fail('Los avisos con la aplicación cerrada todavía no están conectados.',503);
      const subscription=body.subscription;let endpoint;try{endpoint=new URL(subscription.endpoint);}catch{fail('La suscripción de avisos no es válida.');}
      if(endpoint.protocol!=='https:'||endpoint.username||endpoint.password||(endpoint.port&&endpoint.port!=='443')||!(/^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9.-]+\.push\.apple\.com|[a-z0-9.-]+\.notify\.windows\.com)$/i.test(endpoint.hostname))||endpoint.href.length>4096||!/^[A-Za-z0-9_=-]{20,200}$/.test(subscription.keys?.p256dh||'')||!/^[A-Za-z0-9_=-]{16,100}$/.test(subscription.keys?.auth||''))fail('El destino de avisos no pertenece a un servicio Push admitido.');
      await state.withAccount(req,context,async client=>{const devices=(await client.query('SELECT id FROM azora_private.push_subscriptions WHERE account_id=$1',[context.account.id])).rows;const id=tokenHash(endpoint.href);if(devices.length>=10&&!devices.some(r=>r.id===id))fail('Ya hay diez dispositivos con avisos. Desactiva uno antes de agregar otro.');await client.query('INSERT INTO azora_private.push_subscriptions(account_id,id,payload) VALUES($1,$2,$3) ON CONFLICT(account_id,id) DO UPDATE SET payload=excluded.payload',[context.account.id,id,integrations.protect(subscription,'push/'+context.account.id)]);});reply(200,{ok:true});return true;
    }
    if(path==='/api/push/unsubscribe') {await state.withAccount(req,context,client=>client.query('DELETE FROM azora_private.push_subscriptions WHERE account_id=$1 AND id=$2',[context.account.id,tokenHash(body.endpoint||'')]));reply(200,{ok:true});return true;}
    if(!isPublic)fail('Recurso no encontrado.',404);
    if(path==='/api/public/reserve') {
      if(!uuid(body.requestId)||!/^[a-f0-9]{64}$/.test(body.token||'')||typeof body.name!=='string'||!body.name.trim()||body.name.length>120||typeof body.phone!=='string'||body.phone.length<7||body.phone.length>40||typeof body.email!=='string'||body.email.length>150||(body.email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email))||body.privacyAccepted!==true||body.website)fail('Completa tus datos de contacto y confirma el aviso de privacidad.');
      await integrations.verifyChallenge(body.challengeToken);
      const result=await bookingTx(async client=>{
        const clinic=await company(client,url.searchParams.get('consulta'));await lockCompany(client,clinic.id);
        const latest=await company(client,clinic.slug);
        const previous=(await client.query('SELECT * FROM azora_private.reservations WHERE account_id=$1 AND request_id=$2',[clinic.id,body.requestId])).rows[0];
        if(previous){if(previous.manage_hash!==tokenHash(body.token))fail('La solicitud ya se utilizó.',409);return {reservation:publicRow(previous,latest.config),duplicate:true};}
        if(body.configVersion!==tokenHash(JSON.stringify(latest.config)))fail('Los servicios o precios cambiaron. Recarga la agenda antes de reservar.',409);
        const service=latest.config.services.find(s=>s.id===body.serviceId);
        if(!service||!(await slots(client,latest,body.date,body.serviceId)).includes(body.time))fail('Ese horario acaba de ocuparse. Elige otro disponible.',409);
        const clientId=context?.account.role==='client'?context.account.id:null;
        const row=(await client.query("INSERT INTO azora_private.reservations(id,account_id,client_id,request_id,service_id,service_name,date,time,duration,price_cents,deposit_cents,status,contact,manage_hash,client_token) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'reserved',$12,$13,$14) RETURNING *",[randomUUID(),clinic.id,clientId,body.requestId,service.id,service.name,body.date,body.time,service.duration,service.priceCents,service.depositCents,integrations.protect({name:body.name.trim(),phone:body.phone.trim(),email:body.email.trim().toLowerCase(),privacyAcceptedAt:new Date().toISOString()},'booking-contact/'+clinic.id),tokenHash(body.token),clientId?integrations.protect({token:body.token},'client-token/'+clientId):null])).rows[0];
        return {reservation:publicRow(row,latest.config),emailSent:false};
      });reply(result.duplicate?200:201,result);return true;
    }
    if(['/api/public/reservation','/api/public/cancel'].includes(path)) {
      const result=await bookingTx(async client=>{
        const clinic=await company(client,url.searchParams.get('consulta'),false);await lockCompany(client,clinic.id);
        let row=await reservationFor(client,clinic,body);
        if(path.endsWith('/cancel')) {
          if(row.status!=='cancelled'&&Date.parse(toInstant(row.date,row.time,clinic.config.timeZone))-Date.now()<clinic.config.cancelHours*3600000)fail('La cancelación por Internet ya no está disponible. Contacta directamente a la consulta.',409);
          row=(await client.query("UPDATE azora_private.reservations SET status='cancelled',version=version+CASE WHEN status='cancelled' THEN 0 ELSE 1 END WHERE id=$1 AND account_id=$2 RETURNING *",[row.id,clinic.id])).rows[0];
          await client.query("SELECT set_config('azora.account_id',$1,true)",[clinic.id]);
          await client.query('DELETE FROM azora_private.reminder_jobs WHERE account_id=$1 AND id=$2',[clinic.id,row.id]);
        }
        return {reservation:publicRow(row,clinic.config),...(path.endsWith('/cancel')?{refundAutomatic:false}:{})};
      });reply(200,result);return true;
    }
    fail('Recurso no encontrado.',404);
  }
  return {route};
}
