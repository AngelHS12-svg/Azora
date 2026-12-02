import { mkdir, writeFile, access } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateVAPIDKeys } from 'web-push';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const origin = new URL(process.argv[2] || 'https://invalid.example');
if (origin.protocol !== 'https:' || origin.pathname !== '/' || origin.search || origin.hash || origin.username || origin.password || origin.hostname.endsWith('.example')) throw new Error('Indica el origen HTTPS real del alojamiento, sin rutas.');
const envFile = path.join(root, '.env.production');
try { await access(envFile); console.log('La configuración de producción ya existe. Se conserva sin rotar claves.'); process.exit(0); } catch { }
const persistent = path.resolve(process.env.AZORA_HOST_DATA || path.join(root, '..', 'azora-private-data'));
if (persistent === root || persistent.startsWith(root + path.sep)) throw new Error('La base remota debe quedar fuera de la carpeta del código desplegado.');
await mkdir(persistent, { recursive: true, mode: 0o700 });
const vapid = generateVAPIDKeys();
const values = {
  NODE_ENV: 'production', PUBLIC_ORIGIN: origin.origin, AZORA_DATA_DIR: persistent,
  AZORA_BACKUP_DIR: path.join(persistent, 'encrypted-backups'), AZORA_REGISTRATION_OPEN: '0',
  AZORA_SETUP_TOKEN: randomBytes(32).toString('hex'), AZORA_INTEGRATION_KEY: randomBytes(32).toString('base64'),
  VAPID_PUBLIC_KEY: vapid.publicKey, VAPID_PRIVATE_KEY: vapid.privateKey, VAPID_SUBJECT: origin.origin,
  TURNSTILE_SITE_KEY: '', TURNSTILE_SECRET_KEY: '',
};
await writeFile(envFile, Object.entries(values).map(([name, value]) => name + '=' + JSON.stringify(value)).join('\n') + '\n', { mode: 0o600, flag: 'wx' });
await mkdir(path.join(persistent, 'encrypted-backups'), { recursive: true, mode: 0o700 });
console.log('Configuración privada creada. Registro público cerrado hasta conectar Turnstile. Las claves no se imprimen.');
