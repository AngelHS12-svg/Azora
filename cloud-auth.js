import { randomBytes, randomUUID, timingSafeEqual, createHmac } from 'node:crypto';
import * as OTPAuth from 'otpauth';
import QRCode from 'qrcode';
import { passwordHash, passwordValid } from './auth-server.js';
import { validateVault, unlockVault, unseal, recoveryVerifier } from './vault.js';
import { cloudTransaction } from './cloud-database.js';
import { tokenHash } from './integrations.js';

export const cloudFailure = (message, status = 400, code = '') => Object.assign(new Error(message), { status, code });
const fail = (...args) => { throw cloudFailure(...args); };
const random = () => randomBytes(32).toString('hex');
const equal = (a,b) => { const l=Buffer.from(String(a||'')),r=Buffer.from(String(b||''));return l.length===r.length && timingSafeEqual(l,r); };
const emailOf = value => typeof value==='string' ? value.trim().toLowerCase() : '';
let expensiveOperations=0;
async function protectedCalculation(task) {
  if (expensiveOperations>=2) fail('Hay otros accesos en proceso. Intenta de nuevo en unos segundos.',429);
  expensiveOperations++;
  try { return await task(); } finally { expensiveOperations--; }
}

export function createCloudAuthentication(pool, integrations, env=process.env) {
  if(!integrations.status().protectedContacts)throw new Error('Configura la clave privada de integraciones antes de iniciar Azora en la nube.');
  const secure=!!env.PUBLIC_ORIGIN;
  const cookieName=secure?'__Host-azora_session':'azora_cloud_session';
  const authTx=task=>cloudTransaction(pool,'azora_auth','',task);
  const cookie=(token,age=28800)=>`${cookieName}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${secure?'; Secure':''}`;
  const tokenOf=req=>(req.headers.cookie||'').split(';').map(s=>s.trim()).find(s=>s.startsWith(cookieName+'='))?.slice(cookieName.length+1)||'';
  const tokenDigest=req=>/^[a-f0-9]{64}$/.test(tokenOf(req))?tokenHash(tokenOf(req)):null;
  const publicAccount=row=>({ id:row.vault_id,userId:row.id,name:row.name,email:row.email,role:row.role,businessName:row.business_name,companySlug:row.slug,legacy:false,cloud:true,remote:secure,vault:row.vault,mfaEnabled:!!row.mfa_payload,mfaAvailable:integrations.status().protectedContacts });
  const audit=(client,id,event)=>client.query('INSERT INTO azora_private.security_events(account_id,event) VALUES($1,$2)',[id,event]);
  async function rateLimit(key,maximum=60,window=60000) {
    const bucket=createHmac('sha256',env.AZORA_INTEGRATION_KEY).update(key).digest('hex');
    const now=Date.now();
    const entry=await authTx(async client=>{
      const result=await client.query('INSERT INTO azora_private.rate_limits(bucket,hits,until_at) VALUES($1,1,$2) ON CONFLICT(bucket) DO UPDATE SET hits=CASE WHEN rate_limits.until_at<=$3 THEN 1 ELSE rate_limits.hits+1 END,until_at=CASE WHEN rate_limits.until_at<=$3 THEN $2 ELSE rate_limits.until_at END RETURNING hits,until_at',[bucket,now+window,now]);
      return result.rows[0];
    });
    if(entry.hits>maximum) fail('Hay demasiados intentos. Espera antes de volver a intentar.',429,'RATE_LIMITED');
  }
  async function current(req) {
    const digest=tokenDigest(req);if(!digest)return null;
    const now=Date.now();
    return authTx(async client=>{
      const result=await client.query('UPDATE azora_private.sessions s SET touched_at=$2 FROM azora_private.accounts a WHERE s.token_hash=$1 AND a.id=s.account_id AND a.credential_version=s.credential_version AND s.expires_at>$2 AND s.touched_at>$3 RETURNING s.*,row_to_json(a) AS account',[digest,now,now-30*60000]);
      const session=result.rows[0];return session?{session,account:session.account}:null;
    });
  }
  const authorize=(req,context)=>{
    if(!context)fail('Inicia sesión para continuar.',401);
    if(!['GET','HEAD'].includes(req.method) && !equal(req.headers['x-csrf-token'],context.session.csrf))fail('La solicitud no tiene una protección de sesión válida.',403);
    return context;
  };
  const requireRecent=context=>{if(Number(context.session.fresh_until)<Date.now())fail('Confirma tu contraseña para realizar esta acción.',403,'REAUTH_REQUIRED');};
  const packet=(context)=>({account:publicAccount(context.account),csrf:context.session.csrf,expiresAt:Number(context.session.expires_at),freshUntil:Number(context.session.fresh_until)});
  async function issue(client,req,row) {
    const old=tokenDigest(req);if(old)await client.query('DELETE FROM azora_private.sessions WHERE token_hash=$1',[old]);
    const token=random(),csrf=random(),now=Date.now();
    const session=(await client.query('INSERT INTO azora_private.sessions(token_hash,account_id,csrf,credential_version,created_at,touched_at,expires_at,fresh_until,agent) VALUES($1,$2,$3,$4,$5,$5,$6,$7,$8) RETURNING *',[tokenHash(token),row.id,csrf,row.credential_version,now,now+8*3600000,now+5*60000,String(req.headers['user-agent']||'Navegador').slice(0,180)])).rows[0];
    return {cookie:cookie(token),body:packet({account:row,session})};
  }
  async function rejectAccess(account,code='') {
    if(account)await authTx(client=>audit(client,account.id,'login_rejected'));
    fail(code==='MFA_REQUIRED'?'Escribe un código vigente de tu aplicación autenticadora.':'Los datos de acceso no coinciden.',401,code);
  }
  const totp=(secret,email)=>new OTPAuth.TOTP({issuer:'Azora',label:email,algorithm:'SHA1',digits:6,period:30,secret:OTPAuth.Secret.fromBase32(secret)});
  async function consumeTotp(client,row,code) {
    if(!row.mfa_payload)return true;
    if(!/^[0-9]{6}$/.test(code||''))return false;
    const secret=integrations.reveal(row.mfa_payload,'totp/'+row.id).secret;
    const delta=totp(secret,row.email).validate({token:code,window:1});
    if(delta===null)return false;
    const step=Math.floor(Date.now()/30000)+delta;
    return (await client.query('UPDATE azora_private.accounts SET mfa_step=$2 WHERE id=$1 AND mfa_step<$2 AND mfa_payload=$3 AND credential_version=$4',[row.id,step,row.mfa_payload,row.credential_version])).rowCount===1;
  }
  async function verifyPassword(row,password) {
    if(typeof password!=='string'||password.length>128)return false;
    const hash=await protectedCalculation(()=>passwordHash(password,row?.salt||'azora-unconfigured-cloud-account'));
    return !!row&&equal(hash.toString('hex'),row.verifier);
  }
  async function lockIdentity(client,req,context) {
    const account=(await client.query('SELECT * FROM azora_private.accounts WHERE id=$1 FOR UPDATE',[context.account.id])).rows[0];
    const session=(await client.query('SELECT * FROM azora_private.sessions WHERE token_hash=$1 AND account_id=$2 AND credential_version=$3 AND expires_at>$4 AND touched_at>$5 FOR UPDATE',[tokenDigest(req),context.account.id,account?.credential_version,Date.now(),Date.now()-30*60000])).rows[0];
    if(!session||!account)fail('La sesión cambió. Vuelve a iniciar sesión.',401);
    return {session,account};
  }
  async function route(url,req,res,reply,readJson,initialContext) {
    const pathname=url.pathname;if(!pathname.startsWith('/api/auth/'))return false;
    const context=initialContext;
    if(pathname==='/api/auth/status'&&req.method==='GET') {
      const configured=await authTx(async client=>(await client.query('SELECT 1 FROM azora_private.accounts LIMIT 1')).rowCount>0);
      reply(200,{platform:true,configured,registrationOpen:env.AZORA_REGISTRATION_OPEN!=='0',remote:secure,requiresTotp:false,turnstileSiteKey:integrations.status().turnstileSiteKey});return true;
    }
    if(pathname==='/api/auth/session'&&req.method==='GET'){authorize(req,context);reply(200,packet(context));return true;}
    const publicEndpoints=['/api/auth/login','/api/auth/register','/api/auth/recovery/start','/api/auth/recovery/finish','/api/auth/logout'];
    if(!publicEndpoints.includes(pathname))authorize(req,context);
    if(pathname==='/api/auth/sessions'&&req.method==='GET') {
      const sessions=await authTx(async client=>(await client.query('SELECT * FROM azora_private.sessions WHERE account_id=$1 AND expires_at>$2 AND touched_at>$3 ORDER BY created_at DESC',[context.account.id,Date.now(),Date.now()-30*60000])).rows);
      reply(200,{sessions:sessions.map(row=>({id:row.token_hash,current:row.token_hash===context.session.token_hash,createdAt:Number(row.created_at),lastActiveAt:Number(row.touched_at),expiresAt:Number(row.expires_at),device:row.agent}))});return true;
    }
    if(pathname==='/api/auth/events'&&req.method==='GET') {
      const events=await authTx(async client=>(await client.query('SELECT id,event,created_at FROM azora_private.security_events WHERE account_id=$1 ORDER BY id DESC LIMIT 100',[context.account.id])).rows);
      reply(200,{events});return true;
    }
    if(req.method!=='POST')fail('Método no permitido.',405);
    if(pathname==='/api/auth/logout') {
      if(context) {authorize(req,context);await authTx(async client=>{await client.query('DELETE FROM azora_private.sessions WHERE token_hash=$1',[context.session.token_hash]);await audit(client,context.account.id,'session_closed');});}
      res.setHeader('Set-Cookie',cookie('',0));reply(200,{ok:true});return true;
    }
    const body=await readJson(65536);
    const send=result=>{res.setHeader('Set-Cookie',result.cookie);reply(200,result.body);};
    if(pathname==='/api/auth/register') {
      if(env.AZORA_REGISTRATION_OPEN==='0')fail('El registro está cerrado temporalmente.',403);
      const email=emailOf(body?.email),role=body?.role;
      if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>150||!['business','client'].includes(role)||!passwordValid(body?.password)||typeof body?.name!=='string'||!body.name.trim()||body.name.length>120||(role==='business'&&(typeof body.businessName!=='string'||!body.businessName.trim()||body.businessName.length>100)))fail('Completa el tipo de cuenta, tu nombre, correo y una frase de contraseña de 15 a 128 caracteres.');
      await rateLimit('register-email/'+email,3,3600000);
      try{validateVault(body.vault);}catch{fail('La configuración del espacio protegido no es válida.');}
      await integrations.verifyChallenge(body.challengeToken,'registration');
      const salt=random();
      const verifier=await protectedCalculation(async()=>{try{await unlockVault(body.password,body.vault);}catch{fail('No se pudo comprobar la protección del espacio.');}return (await passwordHash(body.password,salt)).toString('hex');});
      const id=randomUUID(),business=role==='business'?body.businessName.trim():'';
      const prefix=business.normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,40)||'consulta';
      let result;
      try {result=await authTx(async client=>{
        const row=(await client.query('INSERT INTO azora_private.accounts(id,vault_id,email,name,role,business_name,slug,salt,verifier,vault) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *',[id,body.vault.id,email,body.name.trim(),role,business,role==='business'?prefix+'-'+id.slice(0,8):null,salt,verifier,JSON.stringify(body.vault)])).rows[0];
        await audit(client,id,'account_created');return issue(client,req,row);
      });}catch(error){if(error.code==='23505')fail('Ese correo no está disponible. Inicia sesión o recupera tu acceso.',409);throw error;}
      send(result);return true;
    }
    if(pathname==='/api/auth/login'||pathname==='/api/auth/recovery/start') {
      const email=emailOf(body?.email);
      if(!email||email.length>150)fail('Revisa los datos de acceso.');
      await rateLimit('access/'+email,8,60000);
      const row=await authTx(async client=>(await client.query('SELECT * FROM azora_private.accounts WHERE email=$1',[email])).rows[0]);
      if(pathname.endsWith('/start')) {
        let valid=false;try{valid=!!row&&equal(await recoveryVerifier(body?.code),row.vault.recovery?.verifier);}catch{/* Rechazo uniforme. */}
        if(!valid)await rejectAccess(row);
        const token=random();
        await authTx(async client=>{await client.query('INSERT INTO azora_private.recovery_tickets(token_hash,account_id,vault_digest,credential_version,expires_at) VALUES($1,$2,$3,$4,$5)',[tokenHash(token),row.id,tokenHash(JSON.stringify(row.vault)),row.credential_version,Date.now()+5*60000]);await audit(client,row.id,'recovery_started');});
        reply(200,{ticket:token,account:publicAccount(row)});return true;
      }
      if(!await verifyPassword(row,body?.password))await rejectAccess(row);
      const result=await authTx(async client=>{
        const latest=(await client.query('SELECT * FROM azora_private.accounts WHERE id=$1 FOR UPDATE',[row.id])).rows[0];
        if(!latest||latest.credential_version!==row.credential_version)fail('El acceso cambió. Intenta iniciar sesión de nuevo.',401);
        if(!await consumeTotp(client,latest,body.totp))fail('Escribe un código vigente de tu aplicación autenticadora.',401,'MFA_REQUIRED');
        await audit(client,row.id,'login_accepted');return issue(client,req,latest);
      });send(result);return true;
    }
    if(pathname==='/api/auth/revoke'||pathname==='/api/auth/revoke-others') {
      requireRecent(context);
      if(pathname.endsWith('/revoke')&&(!/^[a-f0-9]{64}$/.test(body?.sessionId||'')||body.sessionId===context.session.token_hash))fail('Para cerrar esta sesión utiliza el candado de la cabecera.');
      await authTx(async client=>{
        const locked=await lockIdentity(client,req,context);requireRecent(locked);
        if(pathname.endsWith('revoke-others'))await client.query('DELETE FROM azora_private.sessions WHERE account_id=$1 AND token_hash<>$2',[context.account.id,context.session.token_hash]);
        else await client.query('DELETE FROM azora_private.sessions WHERE account_id=$1 AND token_hash=$2',[context.account.id,body.sessionId]);
        await audit(client,context.account.id,'sessions_revoked');
      });reply(200,{ok:true});return true;
    }
    const recovery=pathname==='/api/auth/recovery/finish';
    const known=['/api/auth/reauth','/api/auth/password','/api/auth/recovery-key','/api/auth/mfa/start','/api/auth/mfa/confirm','/api/auth/mfa/disable'];
    if(!recovery&&!known.includes(pathname))fail('Recurso no encontrado.',404);
    let row=context?.account,ticket;
    if(recovery) {
      if(!/^[a-f0-9]{64}$/.test(body?.ticket||''))fail('La recuperación terminó. Vuelve a comenzar.',401);
      ticket=await authTx(async client=>(await client.query('SELECT t.*,row_to_json(a) AS account FROM azora_private.recovery_tickets t JOIN azora_private.accounts a ON a.id=t.account_id WHERE t.token_hash=$1 AND t.expires_at>$2 AND t.credential_version=a.credential_version',[tokenHash(body.ticket),Date.now()])).rows[0]);
      if(!ticket)fail('La recuperación terminó. Vuelve a comenzar.',401);row=ticket.account;
    }
    await rateLimit('security/'+row.id,10,60000);
    if(pathname==='/api/auth/mfa/confirm') {
      requireRecent(context);
      const result=await authTx(async client=>{
        const locked=await lockIdentity(client,req,context);requireRecent(locked);
        const pending=(await client.query('SELECT * FROM azora_private.mfa_pending WHERE session_hash=$1 AND expires_at>$2',[context.session.token_hash,Date.now()])).rows[0];
        if(!pending)fail('La configuración terminó. Genera otro QR.');
        const secret=integrations.reveal(pending.payload,'totp/'+row.id).secret;
        const delta=/^[0-9]{6}$/.test(body.code||'')?totp(secret,row.email).validate({token:body.code,window:1}):null;
        if(delta===null)fail('El código autenticador no coincide.',401);
        const latest=(await client.query('UPDATE azora_private.accounts SET mfa_payload=$2,mfa_step=$3,credential_version=credential_version+1 WHERE id=$1 RETURNING *',[row.id,pending.payload,Math.floor(Date.now()/30000)+delta])).rows[0];
        await client.query('DELETE FROM azora_private.sessions WHERE account_id=$1',[row.id]);await audit(client,row.id,'mfa_enabled');return issue(client,req,latest);
      });send(result);return true;
    }
    if(!recovery&&!await verifyPassword(row,body?.currentPassword))await rejectAccess(row);
    if(pathname==='/api/auth/mfa/start') {
      requireRecent(context);
      if(row.mfa_payload)fail('El segundo factor ya está activo.');
      const secret=new OTPAuth.Secret({size:20}).base32,uri=totp(secret,row.email).toString();
      const qr=await QRCode.toDataURL(uri,{width:260,margin:2,errorCorrectionLevel:'M'});
      await authTx(async client=>{const locked=await lockIdentity(client,req,context);requireRecent(locked);await client.query('INSERT INTO azora_private.mfa_pending(session_hash,payload,expires_at) VALUES($1,$2,$3) ON CONFLICT(session_hash) DO UPDATE SET payload=excluded.payload,expires_at=excluded.expires_at',[context.session.token_hash,integrations.protect({secret},'totp/'+row.id),Date.now()+5*60000]);});
      reply(200,{secret,uri,qr});return true;
    }
    if(pathname==='/api/auth/reauth'||pathname==='/api/auth/mfa/disable') {
      const result=await authTx(async client=>{
        const locked=await lockIdentity(client,req,context);
        if((pathname.endsWith('/disable')||Number(locked.session.fresh_until)<Date.now())&&!await consumeTotp(client,locked.account,body.totp))fail('Escribe un código vigente de tu aplicación autenticadora.',401,'MFA_REQUIRED');
        if(pathname.endsWith('/reauth')) {const until=Date.now()+5*60000;await client.query('UPDATE azora_private.sessions SET fresh_until=$2 WHERE token_hash=$1',[context.session.token_hash,until]);await audit(client,row.id,'identity_confirmed');return {freshUntil:until};}
        const latest=(await client.query('UPDATE azora_private.accounts SET mfa_payload=NULL,mfa_step=-1,credential_version=credential_version+1 WHERE id=$1 RETURNING *',[row.id])).rows[0];
        await client.query('DELETE FROM azora_private.sessions WHERE account_id=$1',[row.id]);await audit(client,row.id,'mfa_disabled');return issue(client,req,latest);
      });if(result.cookie)send(result);else reply(200,result);return true;
    }
    const nextPassword=pathname==='/api/auth/recovery-key'?body.currentPassword:body.newPassword;
    if(!passwordValid(nextPassword))fail('Usa una frase de 15 a 128 caracteres que no sea una contraseña común.');
    try{validateVault(body.vault);}catch{fail('La configuración del espacio protegido no es válida.');}
    if(body.vault.version!==2||body.vault.id!==row.vault_id)fail('La protección no corresponde a tu espacio.');
    const salt=random();
    const verifier=await protectedCalculation(async()=>{
      try{const key=await unlockVault(nextPassword,body.vault);await unseal(row.vault.check,key,row.vault_id,'check');}catch{fail('La nueva protección debe conservar la clave de tus registros.');}
      return (await passwordHash(nextPassword,salt)).toString('hex');
    });
    const result=await authTx(async client=>{
      let latest;
      if(recovery) {
        latest=(await client.query('SELECT * FROM azora_private.accounts WHERE id=$1 FOR UPDATE',[row.id])).rows[0];
        const consumed=await client.query('DELETE FROM azora_private.recovery_tickets t USING azora_private.accounts a WHERE t.token_hash=$1 AND t.account_id=a.id AND t.expires_at>$2 AND t.credential_version=a.credential_version AND a.credential_version=$3 AND t.vault_digest=$4 RETURNING t.account_id',[tokenHash(body.ticket),Date.now(),row.credential_version,tokenHash(JSON.stringify(row.vault))]);
        if(consumed.rowCount!==1)fail('La recuperación terminó. Vuelve a comenzar.',401);
      } else {const locked=await lockIdentity(client,req,context);latest=locked.account;if(Number(locked.session.fresh_until)<Date.now()&&!await consumeTotp(client,latest,body.totp))fail('Escribe un código vigente de tu aplicación autenticadora.',401,'MFA_REQUIRED');}
      if(latest.credential_version!==row.credential_version)fail('El acceso cambió en otra sesión. Vuelve a iniciar sesión.',409);
      const updated=(await client.query('UPDATE azora_private.accounts SET salt=$2,verifier=$3,vault=$4,credential_version=credential_version+1,mfa_payload=CASE WHEN $5 THEN NULL ELSE mfa_payload END,mfa_step=CASE WHEN $5 THEN -1 ELSE mfa_step END WHERE id=$1 RETURNING *',[row.id,salt,verifier,JSON.stringify(body.vault),recovery])).rows[0];
      await client.query('DELETE FROM azora_private.sessions WHERE account_id=$1',[row.id]);await client.query('DELETE FROM azora_private.recovery_tickets WHERE account_id=$1',[row.id]);
      await audit(client,row.id,recovery?'access_recovered':pathname.endsWith('recovery-key')?'recovery_configured':'password_changed');return issue(client,req,updated);
    });send(result);return true;
  }
  return {current,authorize,requireRecent,route,rateLimit,publicAccount,tokenDigest,lockIdentity};
}
