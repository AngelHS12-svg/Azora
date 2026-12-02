import { createCloudPool } from '../cloud-database.js';
const pool=createCloudPool({SUPABASE_POSTGRES_URL:process.env.SUPABASE_POSTGRES_URL});
try {
  const job=(await pool.query("SELECT jobid,schedule,active FROM cron.job WHERE jobname='azora-minute-reminders'")).rows[0];
  const runs=job?(await pool.query('SELECT status,start_time,end_time FROM cron.job_run_details WHERE jobid=$1 ORDER BY start_time DESC LIMIT 3',[job.jobid])).rows:[];
  const network=(await pool.query('SELECT status_code,timed_out,created FROM net._http_response ORDER BY created DESC LIMIT 3')).rows;
  console.log(JSON.stringify({job,runs,network}));
} finally {await pool.end();}
