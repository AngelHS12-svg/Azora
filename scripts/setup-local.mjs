import { open } from 'node:fs/promises';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { generateVAPIDKeys } from 'web-push';

let file;
try {
  file = await open(path.resolve('.env.local'), 'wx', 0o600);
  const push = generateVAPIDKeys();
  await file.writeFile([
    '# Configuración privada de Azora. No subir a GitHub ni compartir por chat.',
    '# Conserva una copia privada para recuperar las integraciones.',
    'PORT=4187',
    'AZORA_INTEGRATION_KEY=' + randomBytes(32).toString('base64'),
    'AZORA_SETUP_TOKEN=' + randomBytes(32).toString('base64url'),
    'VAPID_PUBLIC_KEY=' + push.publicKey,
    'VAPID_PRIVATE_KEY=' + push.privateKey,
    'VAPID_SUBJECT=',
    'PUBLIC_ORIGIN=', 'AZORA_DOMAIN=', 'AZORA_BACKUP_DIR=',
    'STRIPE_SECRET_KEY=', 'STRIPE_WEBHOOK_SECRET=', 'STRIPE_PRICE_ID=',
    'RESEND_API_KEY=', 'MAIL_FROM=', 'TURNSTILE_SITE_KEY=', 'TURNSTILE_SECRET_KEY=', '',
  ].join('\n'), 'utf8');
  console.log('Configuración privada creada en .env.local. No se imprimieron las claves.');
  console.log('npm start cargará este archivo. Los servicios externos permanecen desactivados hasta conectarlos.');
} catch (error) {
  if (error.code === 'EEXIST') console.log('Ya existe .env.local: se conserva sin cambiar ninguna clave.');
  else throw error;
} finally { await file?.close(); }
