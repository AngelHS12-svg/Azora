import { mkdir,copyFile,writeFile } from 'node:fs/promises';
const root=new URL('../',import.meta.url),output=new URL('../dist/',import.meta.url);
const files=['index.html','reservar.html','ronda.css','auth.css','security.css','client.css','reservar.css','guide.css','app.js','db.js','domain.js','workspace.js','vault.js','auth-client.js','access-view.js','client-ui.js','security-ui.js','privacy-ui.js','online-ui.js','time.js','reservar.js','device.js','biometric-flow.js','state-transport.js','sync-queue.js','sw.js','manifest.webmanifest'];
await mkdir(new URL('icons/',output),{recursive:true});
for(const file of files)await copyFile(new URL(file,root),new URL(file,output));
for(const file of ['icon.svg','icon-maskable.svg','icon-192.png','icon-512.png','icon-maskable-512.png'])await copyFile(new URL('icons/'+file,root),new URL('icons/'+file,output));
await copyFile(new URL('manifest.webmanifest',root),new URL('manifest.json',output));
await writeFile(new URL('robots.txt',output),'User-agent: *\nDisallow: /api/\nDisallow: /reservar\nAllow: /guia\n');
console.log('Interfaz pública preparada en dist/. No se copiaron bases, configuraciones privadas ni módulos del servidor.');
