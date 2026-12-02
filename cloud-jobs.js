import { timingSafeEqual } from 'node:crypto';
import { cloudTransaction } from './cloud-database.js';
import { cloudFailure } from './cloud-auth.js';

export function createCloudJobs(pool,integrations,env=process.env,clock=Date.now) {
  const jobsTx=task=>cloudTransaction(pool,'azora_jobs','',task);
  const allowed=request=>{
    if(!env.CRON_SECRET||env.CRON_SECRET.length<32)return false;
    const actual=Buffer.from(request.headers.get('authorization')||''),expected=Buffer.from('Bearer '+env.CRON_SECRET);
    return actual.length===expected.length&&timingSafeEqual(actual,expected);
  };
  async function run({accountId=null}={}) {
    const now=clock();
    const jobs=integrations.status().push?await jobsTx(async client=>(await client.query("WITH selected AS (SELECT j.account_id,j.id FROM azora_private.reminder_jobs j WHERE ($3::uuid IS NULL OR j.account_id=$3) AND j.due_at<=$1 AND j.starts_at>$1 AND j.sent_at IS NULL AND j.attempts<5 AND j.lease_until<$1 AND EXISTS(SELECT 1 FROM azora_private.push_subscriptions d WHERE d.account_id=j.account_id) ORDER BY j.due_at FOR UPDATE SKIP LOCKED LIMIT 5) UPDATE azora_private.reminder_jobs j SET lease_until=$2,attempts=j.attempts+1 FROM selected s WHERE j.account_id=s.account_id AND j.id=s.id RETURNING j.*",[now,now+5*60000,accountId])).rows):[];
    let delivered=0,failed=0;
    for(const job of jobs) {
      const devices=await jobsTx(async client=>(await client.query('SELECT * FROM azora_private.push_subscriptions WHERE account_id=$1 LIMIT 10',[job.account_id])).rows);
      const results=await Promise.all(devices.map(async device=>{
        try{await integrations.push(integrations.reveal(device.payload,'push/'+job.account_id),{tag:'appointment-'+job.id,...(job.id.startsWith('test-')?{kind:'test'}:{})});return true;}
        catch(error){if([404,410].includes(error.statusCode))await jobsTx(client=>client.query('DELETE FROM azora_private.push_subscriptions WHERE account_id=$1 AND id=$2',[job.account_id,device.id]));return false;}
      }));
      const success=results.some(Boolean);if(success)delivered++;else failed++;
      await jobsTx(client=>client.query('UPDATE azora_private.reminder_jobs SET sent_at=$3,lease_until=0 WHERE account_id=$1 AND id=$2',[job.account_id,job.id,success?Date.now():null]));
    }
    if(accountId===null){
      await jobsTx(async client=>{
        await client.query('DELETE FROM azora_private.state_uploads WHERE expires_at<$1',[Date.now()]);
        await client.query("DELETE FROM azora_private.reminder_jobs WHERE id LIKE 'test-%' AND starts_at<$1",[Date.now()-86400000]);
      });
      await cloudTransaction(pool,'azora_auth','',async client=>{
        await client.query('DELETE FROM azora_private.sessions WHERE expires_at<$1 OR touched_at<$2',[Date.now(),Date.now()-30*60000]);
        await client.query('DELETE FROM azora_private.recovery_tickets WHERE expires_at<$1',[Date.now()]);
        await client.query('DELETE FROM azora_private.rate_limits WHERE until_at<$1',[Date.now()-86400000]);
      });
    }
    return {processed:jobs.length,delivered,failed};
  }
  async function route(url,request) {
    if(url.pathname!=='/api/jobs/reminders')return null;
    if(!['GET','POST'].includes(request.method))throw cloudFailure('Método no permitido.',405);
    if(!allowed(request))throw cloudFailure('Acceso de mantenimiento no autorizado.',401);
    return run();
  }
  return {route,run};
}
