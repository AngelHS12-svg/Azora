import { createCloudPool } from './cloud-database.js';
import { createIntegrations } from './integrations.js';
import { createCloudAuthentication, cloudFailure } from './cloud-auth.js';
import { createCloudState } from './cloud-state.js';
import { renderGuide } from './public-pages.js';
import { createCloudOnline } from './cloud-online.js';
import { createCloudJobs } from './cloud-jobs.js';

export function cloudHeaders(env=process.env) {
  return {
    'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY',
    'Permissions-Policy':'camera=(), microphone=(), geolocation=()',
    'Content-Security-Policy':"default-src 'self'; script-src 'self' https://challenges.cloudflare.com; style-src 'self'; img-src 'self' data:; connect-src 'self' https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
    'Cache-Control':'no-store',...(env.PUBLIC_ORIGIN?{'Strict-Transport-Security':'max-age=31536000'}:{}),
  };
}
function jsonResponse(status,value,headers) {
  const body=JSON.stringify(value);
  const common={status,headers:{...headers,'Content-Type':'application/json; charset=utf-8'}};
  if(body.length<3000000)return new Response(body,common);
  // Las respuestas grandes se transmiten en partes para respetar el límite del hosting.
  const encoder=new TextEncoder();let offset=0;
  return new Response(new ReadableStream({pull(controller){if(offset>=body.length){controller.close();return;}controller.enqueue(encoder.encode(body.slice(offset,offset+65536)));offset+=65536;}}),common);
}
export function createCloudAPI({env=process.env,pool=createCloudPool(env),integrations=createIntegrations(env),clock=Date.now}={}) {
  if(!env.AZORA_DATABASE_URL||!decodeURIComponent(new URL(env.AZORA_DATABASE_URL).username).startsWith('azora_runtime.'))throw new Error('Configura el usuario limitado de ejecución para el API de Azora.');
  const origin=env.PUBLIC_ORIGIN?.replace(/\/$/,'')||'';
  if(origin){const url=new URL(origin);if(url.protocol!=='https:'||url.origin!==origin)throw new Error('PUBLIC_ORIGIN debe ser un origen HTTPS sin rutas.');}
  if(env.VERCEL&&!origin)throw new Error('Falta PUBLIC_ORIGIN para desplegar Azora.');
  const auth=createCloudAuthentication(pool,integrations,env),state=createCloudState(pool,auth);
  const online=createCloudOnline(pool,auth,state,integrations,clock);
  const jobs=createCloudJobs(pool,integrations,env,clock);
  async function fetchRequest(request) {
    const headers=new Headers(cloudHeaders(env));
    const reply=(status,value)=>jsonResponse(status,value,Object.fromEntries(headers));
    try {
      const url=new URL(request.url);
      const hosts=origin?[new URL(origin).host]:[];
      if(env.VERCEL==='1'&&/^[a-z0-9.-]+\.vercel\.app$/.test(env.VERCEL_URL||''))hosts.push(env.VERCEL_URL);
      if(origin&&!hosts.includes(url.host))return reply(403,{error:'Este dominio no está habilitado para el servidor de Azora.'});
      if(url.pathname==='/api/azora') {
        if(url.searchParams.get('_azora_view')==='guide')url.pathname='/guia';
        else {const route=url.searchParams.get('_azora_route')||'';if(!/^[a-z0-9/-]{1,150}$/.test(route))return reply(404,{error:'Recurso no encontrado.'});url.pathname=route==='health'?'/health':'/api/'+route;}
      }
      if(url.pathname==='/guia'&&['GET','HEAD'].includes(request.method))return new Response(request.method==='HEAD'?null:renderGuide({remote:!!origin}),{status:200,headers:{...Object.fromEntries(headers),'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-cache'}});
      if(url.pathname==='/health'&&request.method==='GET')return reply(200,{status:'ok',app:'Azora',storage:'postgresql'});
      const jobResult=await jobs.route(url,request);
      if(jobResult)return reply(200,jobResult);
      if(!url.pathname.startsWith('/api/'))return reply(404,{error:'Recurso no encontrado.'});
      const expectedOrigin=url.origin,submittedOrigin=request.headers.get('origin');
      if((submittedOrigin&&submittedOrigin!==expectedOrigin)||request.headers.get('sec-fetch-site')==='cross-site'||(!['GET','HEAD'].includes(request.method)&&submittedOrigin!==expectedOrigin))return reply(403,{error:'Origen no permitido.'});
      const req={method:request.method,headers:Object.fromEntries(request.headers)},res={setHeader:(name,value)=>headers.set(name,value)};
      const address=env.VERCEL==='1'?request.headers.get('x-vercel-forwarded-for')||'unknown':'local-preview';
      await auth.rateLimit('http/'+address+(url.pathname.startsWith('/api/auth/')?'/auth':'/data'),url.pathname.startsWith('/api/auth/')?60:240);
      let parsedBody;
      const readJson=async(limit=3900000)=>{
        if(parsedBody!==undefined)return parsedBody;
        if(!request.headers.get('content-type')?.startsWith('application/json'))throw cloudFailure('Se requiere JSON.',415);
        if(Number(request.headers.get('content-length'))>limit)throw cloudFailure('El contenido supera el límite permitido.',413);
        const reader=request.body?.getReader();if(!reader)throw cloudFailure('Falta el contenido de la solicitud.');
        const chunks=[];let size=0;
        while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>limit){await reader.cancel();throw cloudFailure('El contenido supera el límite permitido.',413);}chunks.push(value);}
        try{parsedBody=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw cloudFailure('El contenido JSON no es válido.');}
        if(!parsedBody||typeof parsedBody!=='object'||Array.isArray(parsedBody))throw cloudFailure('El contenido JSON debe ser un objeto.');
        return parsedBody;
      };
      const context=await auth.current(req);let response;
      const capture=(status,value)=>{response=reply(status,value);};
      if(await auth.route(url,req,res,capture,readJson,context))return response;
      if(await state.route(url,req,res,capture,readJson,context))return response;
      if(await online.route(url,req,res,capture,readJson,context))return response;
      return reply(404,{error:'Recurso no encontrado.'});
    } catch(error) {
      const status=error.status||503;
      // No devuelve detalles SQL, cuerpos cifrados, trazas ni credenciales.
      const message=error.status?error.message:'No se pudo completar la operación. Conservamos tu copia local; vuelve a intentar.';
      return reply(status,{error:message,...(error.status&&error.code?{code:error.code}:{})});
    }
  }
  return {fetch:fetchRequest,auth,state,close:()=>pool.end()};
}
