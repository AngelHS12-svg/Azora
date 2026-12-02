// Transferencia sin argumentos con secretos, sin volcados de entorno y sin logs de valores.
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
const cli=fileURLToPath(new URL('../secrets/tools/vercel/node_modules/vercel/dist/vc.js',import.meta.url));
const projectId='prj_vfdEqcT8frdHap86lrfy4Wx3EaRy',teamId='team_CEzOcVac4lQvw90K1lYUh7vL';
const linked=JSON.parse(await readFile(new URL('../.vercel/project.json',import.meta.url),'utf8'));
if(linked.projectId!==projectId||linked.orgId!==teamId)throw new Error('El enlace local no corresponde al proyecto autorizado.');
const childEnv=Object.fromEntries(Object.entries(process.env).filter(([key])=>!(/^(AZORA_|SUPABASE_|VAPID_|TURNSTILE_|STRIPE_|RESEND_|MAIL_FROM|CRON_SECRET|PUBLIC_ORIGIN)/.test(key))));
childEnv.VERCEL_TELEMETRY_DISABLED='1';
async function run(args,input) {
  return new Promise((resolve,reject)=>{
    const child=spawn(process.execPath,[cli,...args,'--scope',teamId,'--non-interactive'],{cwd:root,windowsHide:true,env:childEnv,stdio:['pipe','pipe','pipe']});
    let output='';
    const timer=setTimeout(()=>{child.kill();reject(new Error('La CLI no terminó dentro del tiempo esperado.'));},60000);
    child.stdout.on('data',value=>{if(output.length<1000000)output+=value;});
    child.stderr.on('data',()=>{});
    child.once('error',()=>{clearTimeout(timer);reject(new Error('No se pudo iniciar la CLI oficial de Vercel.'));});
    child.once('close',code=>{clearTimeout(timer);code===0?resolve(output):reject(new Error('La CLI rechazó la operación. Revisa su sesión y los permisos del proyecto; no se muestran valores ni registros privados.'));});
    child.stdin.on('error',()=>{});child.stdin.end(input===undefined?'':input);
  });
}
await run(['whoami','--format','json']);
const inspected=JSON.parse(await run(['project','inspect','azora','--json']));
if(inspected.id!==projectId)throw new Error('La inspección en el equipo autorizado no confirmó el proyecto esperado.');
const secretNames=['AZORA_DATABASE_URL','AZORA_INTEGRATION_KEY','CRON_SECRET','VAPID_PRIVATE_KEY'];
const configNames=['VAPID_PUBLIC_KEY','VAPID_SUBJECT','PUBLIC_ORIGIN','AZORA_REGISTRATION_OPEN'];
for(const key of [...secretNames,...configNames]) {
  const value=process.env[key];if(!value)throw new Error('Falta la variable privada: '+key);
  await run(['env','add',key,'--environment','production','--project',projectId,'--type',secretNames.includes(key)?'secret':'config','--force','--yes'],value);
  console.log('Configurada en producción: '+key);
}
console.log('Configuración completada. Los valores privados se transmitieron únicamente por stdin.');
