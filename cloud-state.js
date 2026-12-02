import { randomUUID } from 'node:crypto';
import { cloudTransaction } from './cloud-database.js';
import { validateSealed } from './vault.js';
import { tokenHash } from './integrations.js';
import { toInstant } from './time.js';
import { cloudFailure } from './cloud-auth.js';

const fail=(...args)=>{throw cloudFailure(...args);};
const validId=value=>typeof value==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(value);
const minute=time=>Number(time.slice(0,2))*60+Number(time.slice(3));
const overlaps=(a,b)=>a.date===b.date&&minute(a.time)<minute(b.time)+b.duration&&minute(a.time)+a.duration>minute(b.time);
export async function lockCompany(client,id){await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[id]);}

export function createCloudState(pool,auth) {
  async function withAccount(req,context,task) {
    auth.authorize(req,context);
    return cloudTransaction(pool,'azora_auth',context.account.id,async client=>{
      const locked=await auth.lockIdentity(client,req,context);
      await client.query('SET LOCAL ROLE azora_app');
      await lockCompany(client,context.account.id);
      return task(client,locked);
    });
  }
  async function publishAvailability(client,id,body) {
    if(body.availability===undefined)return;
    const rows=body.availability;
    if(!Array.isArray(rows)||rows.length>20000||![5,10,15,30,60].includes(body.reminderMinutes))fail('La disponibilidad enviada no es válida.');
    const seen=new Set();
    for(const row of rows) {
      if(!validId(row.id)||seen.has(row.id)||!/^\d{4}-\d{2}-\d{2}$/.test(row.date)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(row.time)||!Number.isInteger(row.duration)||row.duration<5||row.duration>480||!['scheduled','arrived','completed','cancelled'].includes(row.status))fail('Hay un horario no válido en la disponibilidad.');
      seen.add(row.id);
    }
    const reservations=(await client.query("SELECT id,date,time,duration,status FROM azora_private.reservations WHERE account_id=$1 AND status<>'cancelled'",[id])).rows;
    for(const row of rows)if(row.status!=='cancelled'&&reservations.some(other=>other.id!==row.id&&overlaps(row,other)))fail('Hay una reserva pública en ese horario. Revisa las reservas recibidas antes de confirmar.',409,'BOOKING_CONFLICT');
    const cancelled=new Set((await client.query("SELECT id FROM azora_private.reservations WHERE account_id=$1 AND status='cancelled'",[id])).rows.map(r=>r.id));
    const busy=rows.filter(r=>r.status!=='cancelled'&&!cancelled.has(r.id));
    const jobs=[];
    for(const row of rows)if(['scheduled','arrived'].includes(row.status)&&!cancelled.has(row.id)) {
      const starts_at=Date.parse(toInstant(row.date,row.time,body.timeZone));
      if(starts_at>Date.now()&&starts_at<Date.now()+60*86400000)jobs.push({id:row.id,starts_at,due_at:starts_at-body.reminderMinutes*60000});
    }
    await client.query('DELETE FROM azora_private.busy_slots WHERE account_id=$1',[id]);
    if(busy.length)await client.query('INSERT INTO azora_private.busy_slots(account_id,id,date,time,duration) SELECT $1,r.id,r.date,r.time,r.duration FROM jsonb_to_recordset($2::jsonb) AS r(id text,date text,time text,duration int)',[id,JSON.stringify(busy)]);
    await client.query("UPDATE azora_private.reservations b SET date=r.date,time=r.time,duration=r.duration,status=CASE WHEN r.status='cancelled' THEN 'cancelled' ELSE b.status END,version=b.version+1,synced_version=b.version+1 FROM jsonb_to_recordset($2::jsonb) AS r(id text,date text,time text,duration int,status text) WHERE b.account_id=$1 AND b.id::text=r.id AND b.status<>'cancelled' AND (b.date<>r.date OR b.time<>r.time OR b.duration<>r.duration OR r.status='cancelled')",[id,JSON.stringify(rows)]);
    await client.query("DELETE FROM azora_private.reminder_jobs WHERE account_id=$1 AND id NOT LIKE 'test-%' AND NOT(id=ANY($2::text[]))",[id,jobs.map(r=>r.id)]);
    if(jobs.length)await client.query('INSERT INTO azora_private.reminder_jobs(account_id,id,due_at,starts_at) SELECT $1,r.id,r.due_at,r.starts_at FROM jsonb_to_recordset($2::jsonb) AS r(id text,due_at bigint,starts_at bigint) ON CONFLICT(account_id,id) DO UPDATE SET sent_at=CASE WHEN reminder_jobs.due_at=excluded.due_at THEN reminder_jobs.sent_at ELSE NULL END,attempts=CASE WHEN reminder_jobs.due_at=excluded.due_at THEN reminder_jobs.attempts ELSE 0 END,due_at=excluded.due_at,starts_at=excluded.starts_at',[id,JSON.stringify(jobs)]);
  }
  async function save(client,context,body) {
    if(!Number.isSafeInteger(body?.revision)||body.revision<0)fail('La revisión del respaldo no es válida.');
    try{validateSealed(body.data,context.account.vault_id);}catch{fail('El registro cifrado no corresponde a este espacio.');}
    const current=(await client.query('SELECT * FROM azora_private.workspaces WHERE account_id=$1',[context.account.id])).rows[0];
    if((current?.revision||0)!==body.revision)fail('Otro dispositivo guardó cambios. Conservamos tu copia local.',409,'REVISION_CONFLICT');
    await publishAvailability(client,context.account.id,body);
    if(current)await client.query('INSERT INTO azora_private.workspace_history(account_id,revision,payload,updated_at) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',[context.account.id,current.revision,JSON.stringify(current.payload),current.updated_at]);
    const result=(await client.query('INSERT INTO azora_private.workspaces(account_id,revision,payload) VALUES($1,$2,$3) ON CONFLICT(account_id) DO UPDATE SET revision=excluded.revision,payload=excluded.payload,updated_at=now() RETURNING revision,updated_at',[context.account.id,body.revision+1,JSON.stringify(body.data)])).rows[0];
    await client.query('DELETE FROM azora_private.workspace_history WHERE account_id=$1 AND revision<$2',[context.account.id,Math.max(0,result.revision-20)]);
    return {revision:result.revision,updatedAt:result.updated_at};
  }
  async function route(url,req,res,reply,readJson,context) {
    const pathname=url.pathname;
    if(!['/api/state','/api/state/uploads','/api/migration','/api/migration/finish','/api/backups/status','/api/backups/run'].includes(pathname)&&!pathname.startsWith('/api/state/uploads/'))return false;
    auth.authorize(req,context);if(context.account.role!=='business')fail('Esta función corresponde a una cuenta de empresa o profesional.',403);
    if(pathname==='/api/migration'&&req.method==='GET'){reply(200,{records:[],finishRequired:false});return true;}
    if(pathname==='/api/migration/finish'&&req.method==='POST'){reply(200,{ok:true});return true;}
    if(pathname==='/api/backups/status'&&req.method==='GET'){reply(200,{configured:false,destination:'',lastBackup:null,busy:false,lastError:null,historyAvailable:true});return true;}
    if(pathname==='/api/backups/run'){auth.requireRecent(context);fail('Descarga un respaldo cifrado desde Acceso y respaldos. No hay un destino externo de copias automáticas configurado.',409);}
    if(pathname==='/api/state'&&req.method==='GET') {
      const result=await withAccount(req,context,async client=>(await client.query('SELECT revision,payload,updated_at FROM azora_private.workspaces WHERE account_id=$1',[context.account.id])).rows[0]);
      reply(200,result?{revision:result.revision,data:result.payload,updatedAt:result.updated_at}:{revision:0,data:null});return true;
    }
    if(pathname==='/api/state'&&req.method==='PUT'){const body=await readJson();reply(200,await withAccount(req,context,(client,locked)=>save(client,locked,body)));return true;}
    if(pathname==='/api/state/uploads'&&req.method==='POST') {
      const body=await readJson(3000000);
      if(!Number.isInteger(body?.totalSize)||body.totalSize<16||body.totalSize>8388608||!/^[a-f0-9]{64}$/.test(body.digest||'')||!body.metadata||body.metadata.data?.accountId!==context.account.vault_id||body.metadata.data.ciphertext!==undefined||!Number.isSafeInteger(body.metadata.revision)||body.metadata.revision<0)fail('El envío cifrado no es válido.');
      const id=randomUUID();
      await withAccount(req,context,async client=>{
        await client.query('DELETE FROM azora_private.state_uploads WHERE account_id=$1 AND expires_at<$2',[context.account.id,Date.now()]);
        if((await client.query('SELECT 1 FROM azora_private.state_uploads WHERE account_id=$1',[context.account.id])).rowCount>=3)fail('Hay otros envíos pendientes. Espera unos minutos antes de volver a intentar.',429);
        await client.query('INSERT INTO azora_private.state_uploads(id,account_id,metadata,total_size,digest,expires_at) VALUES($1,$2,$3,$4,$5,$6)',[id,context.account.id,JSON.stringify(body.metadata),body.totalSize,body.digest,Date.now()+10*60000]);
      });reply(201,{uploadId:id,chunkSize:3000000});return true;
    }
    const upload=pathname.match(/^\/api\/state\/uploads\/([a-f0-9-]{36})(?:\/(\d+|complete))?$/);
    if(!upload)fail('Método no permitido.',405);
    const body=await readJson(3100000);
    const result=await withAccount(req,context,async(client,locked)=>{
      const stored=(await client.query('SELECT * FROM azora_private.state_uploads WHERE id=$1 AND account_id=$2 AND expires_at>$3 FOR UPDATE',[upload[1],context.account.id,Date.now()])).rows[0];
      if(!stored)fail('El envío terminó o no pertenece a esta cuenta.',404);
      if(upload[2]==='complete'&&req.method==='POST') {
        const chunks=(await client.query('SELECT part,content FROM azora_private.state_chunks WHERE upload_id=$1 AND account_id=$2 ORDER BY part',[upload[1],context.account.id])).rows;
        const size=3000000,expected=Math.ceil(stored.total_size/size);
        if(chunks.length!==expected||chunks.some((r,i)=>r.part!==i))fail('El respaldo está incompleto. Conservamos la copia local.');
        const ciphertext=chunks.map(r=>r.content).join('');
        if(ciphertext.length!==stored.total_size||tokenHash(ciphertext)!==stored.digest)fail('El respaldo no pasó la comprobación de integridad.');
        const saved=await save(client,locked,{...stored.metadata,data:{...stored.metadata.data,ciphertext}});
        await client.query('DELETE FROM azora_private.state_uploads WHERE id=$1',[upload[1]]);return saved;
      }
      const part=Number(upload[2]);
      if(req.method!=='PUT'||!Number.isInteger(part)||part<0||part>=Math.ceil(stored.total_size/3000000)||typeof body?.content!=='string'||body.content.length!==Math.min(3000000,stored.total_size-part*3000000)||/[^A-Za-z0-9+/=]/.test(body.content))fail('La parte enviada no es válida.');
      await client.query('INSERT INTO azora_private.state_chunks(upload_id,account_id,part,content) VALUES($1,$2,$3,$4) ON CONFLICT(upload_id,part) DO UPDATE SET content=excluded.content',[upload[1],context.account.id,part,body.content]);return {ok:true};
    });reply(200,result);return true;
  }
  return {route,withAccount,publishAvailability};
}
