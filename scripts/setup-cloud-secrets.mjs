import { randomBytes } from 'node:crypto';
import { appendFile } from 'node:fs/promises';
import { generateVAPIDKeys } from 'web-push';
const file=new URL('../secrets/cloud/.env.production',import.meta.url);
const next={};
for(const key of ['AZORA_INTEGRATION_KEY','CRON_SECRET'])if(!process.env[key])next[key]=randomBytes(32).toString(key==='AZORA_INTEGRATION_KEY'?'base64':'hex');
if(!process.env.VAPID_PUBLIC_KEY&&!process.env.VAPID_PRIVATE_KEY){const pair=generateVAPIDKeys();next.VAPID_PUBLIC_KEY=pair.publicKey;next.VAPID_PRIVATE_KEY=pair.privateKey;}
else if(!process.env.VAPID_PUBLIC_KEY||!process.env.VAPID_PRIVATE_KEY)throw new Error('El par VAPID está incompleto. No se regenerará automáticamente.');
if(!process.env.VAPID_SUBJECT)next.VAPID_SUBJECT='https://github.com/AngelHS12-svg/Azora/issues';
if(Object.keys(next).length)await appendFile(file,'\n'+Object.entries(next).map(([k,v])=>k+'='+JSON.stringify(v)).join('\n')+'\n',{mode:0o600});
console.log('Configuración privada preparada. Nombres agregados: '+(Object.keys(next).join(', ')||'ninguno; se conservaron los existentes')+'.');
