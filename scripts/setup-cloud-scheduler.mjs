// Configura exclusivamente el planificador de Azora. No imprime claves ni cabeceras.
import { createCloudPool } from '../cloud-database.js';
const expected=process.env.AZORA_EXPECTED_PROJECT_REF;
const owner=new URL(process.env.SUPABASE_POSTGRES_URL||'invalid:');
const origin=new URL(process.env.PUBLIC_ORIGIN||'invalid:');
if(!expected||!decodeURIComponent(owner.username).endsWith('.'+expected)||origin.protocol!=='https:'||origin.origin!==process.env.PUBLIC_ORIGIN||!process.env.CRON_SECRET||process.env.CRON_SECRET.length<32)throw new Error('Comprueba el proyecto, el origen HTTPS y la configuración del planificador.');
const pool=createCloudPool({SUPABASE_POSTGRES_URL:owner.toString()});const client=await pool.connect();
try {
  await client.query('BEGIN');
  const existing=(await client.query("SELECT id FROM vault.secrets WHERE name='azora_cron_bearer'")).rows[0];
  if(existing)await client.query('SELECT vault.update_secret($1,$2)',[existing.id,process.env.CRON_SECRET]);
  else await client.query("SELECT vault.create_secret($1,'azora_cron_bearer','Autorización exclusiva del planificador de Azora')",[process.env.CRON_SECRET]);
  const command="SELECT net.http_get(url := '"+origin.origin+"/api/jobs/reminders', headers := jsonb_build_object('Authorization','Bearer '||(SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name='azora_cron_bearer')), timeout_milliseconds := 90000)";
  const scheduled=(await client.query("SELECT cron.schedule('azora-minute-reminders','* * * * *',$1) AS id",[command])).rows[0];
  await client.query("SELECT cron.schedule('azora-cron-history-cleanup','0 3 * * *',$1)",["DELETE FROM cron.job_run_details WHERE jobid IN(SELECT jobid FROM cron.job WHERE jobname IN('azora-minute-reminders','azora-cron-history-cleanup')) AND end_time<now()-interval '7 days'"]);
  await client.query('COMMIT');
  console.log(JSON.stringify({configured:true,jobId:scheduled.id,schedule:'every minute',credentialsStored:'Supabase Vault',url:origin.origin+'/api/jobs/reminders'}));
} catch(error) {await client.query('ROLLBACK').catch(()=>{});console.error(JSON.stringify({configured:false,code:error.code||'SCHEDULER_FAILED'}));process.exitCode=1;}
finally{client.release();await pool.end();}
