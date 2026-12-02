import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { devNull } from 'node:os';
import { mkdir,writeFile } from 'node:fs/promises';
const target=process.argv[2],url=new URL(target);
if(url.protocol!=='https:'||!/^azora-[a-z0-9.-]+\.vercel\.app$/.test(url.hostname)||url.pathname!=='/')throw new Error('Indica la URL HTTPS del despliegue de Azora.');
const cli=fileURLToPath(new URL('../secrets/tools/vercel/node_modules/vercel/dist/vc.js',import.meta.url));
const run=promisify(execFile);
const checks=[['/manifest.json',200],['/app.js?v=21',200],['/state-transport.js',200],['/sync-queue.js',200],['/sw.js',200],['/icons/icon-192.png',200],['/icons/icon-512.png',200],['/cloud-auth.js',404],['/.env.local',404],['/package.json',404],['/api/state',401],['/api/jobs/reminders',401],['/api/client/reservations',401]];
const results=[];let index=0;
async function worker(){while(index<checks.length){const [path,expected]=checks[index++];const {stdout}=await run(process.execPath,[cli,'curl',new URL(path,url).href,'--','--silent','--show-error','--output',devNull,'--write-out','%{http_code} %{content_type}'],{windowsHide:true,timeout:30000,maxBuffer:100000});const [status,...type]=stdout.trim().split(' ');results.push({path,status:Number(status),type:type.join(' '),expected,pass:Number(status)===expected});}}
await Promise.all([worker(),worker(),worker()]);
const report={url:target,at:new Date().toISOString(),passed:results.every(r=>r.pass),checks:results};
await mkdir(new URL('../artifacts/deployment/',import.meta.url),{recursive:true});
await writeFile(new URL('../artifacts/deployment/verification-staging.json',import.meta.url),JSON.stringify(report,null,2));
console.log(JSON.stringify(report));if(!report.passed)process.exitCode=1;
