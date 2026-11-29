import { mkdtemp, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { createPlatform } from '../platform-store.js';
import { createVault, seal } from '../vault.js';
import { sampleData } from '../domain.js';
import { addDays, zonedParts } from '../time.js';

const directory = await mkdtemp(path.resolve('data', 'platform-qa-'));
const password = ['Revision', 'aislada', 'de', 'Azora', 'para', 'cuentas', 'ficticias'].join(' ');
const integrationKey = randomBytes(32).toString('base64');
for (const key of ['PUBLIC_ORIGIN', 'AZORA_SETUP_TOKEN', 'STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET', 'STRIPE_PRICE_ID', 'RESEND_API_KEY', 'MAIL_FROM', 'VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY', 'VAPID_SUBJECT', 'TURNSTILE_SITE_KEY', 'TURNSTILE_SECRET_KEY']) delete process.env[key];
const env = { ...process.env, AZORA_INTEGRATION_KEY: integrationKey, AZORA_REGISTRATION_OPEN: '1' };
const platform = createPlatform({ directory, env, cookieName: 'qa_session' });
async function register(email, role, name, businessName = '') {
  const vault = await createVault(password); let result, cookie;
  const body = { email, role, name, businessName, password, vault: vault.config };
  await platform.authentication(new URL('http://localhost/api/auth/register'), { method: 'POST', headers: {} }, { setHeader(key, value) { if (key === 'Set-Cookie') cookie = value.split(';')[0]; } }, (status, data) => { result = { status, ...data }; }, async () => body);
  if (result.status !== 200) throw new Error(result.error);
  return { ...result, cookie, key: vault.key, store: platform.current({ headers: { cookie } }) };
}
const business = await register('consulta@example.test', 'business', 'Valeria Martínez', 'Consulta Horizonte');
const client = await register('cliente@example.test', 'client', 'Renata Salas');
const other = await register('otra-persona@example.test', 'client', 'Diego Lara');
const data = sampleData(); data.settings.practice = 'Consulta Horizonte · Demostración'; data.settings.professional = 'Valeria Martínez'; data.settings.timeZone = 'America/Mexico_City';
data.settings.privacyNotice = 'Entorno ficticio de Azora. Los datos de esta consulta se utilizan solo para comprobar el registro y las reservas. No introduzcas información real.';
business.store.db.prepare('INSERT INTO workspace VALUES (1,1,?,?)').run(JSON.stringify(await seal(data, business.key, business.account.id, 'server-data')), new Date().toISOString());
const config = { enabled: true, practice: data.settings.practice, start: '08:30', end: '18:00', weekdays: [0,1,2,3,4,5,6], leadHours: 1, cancelHours: 2, timeZone: data.settings.timeZone, privacyNotice: data.settings.privacyNotice, services: [{ id: 'valoracion', name: 'Valoración inicial de movilidad', duration: 60, priceCents: 82550, depositCents: 0 }, { id: 'seguimiento', name: 'Seguimiento de rehabilitación', duration: 45, priceCents: 67550, depositCents: 0 }] };
business.store.db.prepare('INSERT INTO booking_config VALUES (1,?)').run(JSON.stringify(config));
business.store.online.publishAvailability(data.appointments.map(({id,date,time,duration,status})=>({id,date,time,duration,status})), 15, config.timeZone);
let publicConfig;
await business.store.online.route(new URL('http://localhost/api/public/booking'), { method: 'GET', headers: {} }, {}, (_, value) => { publicConfig = value; }, async () => null);
const bookingDate = addDays(zonedParts(Date.now(), config.timeZone).date, 3);
for (const [person,time] of [[client,'10:00'],[other,'15:00']]) {
  const body = { serviceId: 'valoracion', date: bookingDate, time, name: person.account.name, phone: '5550000028', email: person.account.email, privacyAccepted: true, requestId: crypto.randomUUID(), token: randomBytes(32).toString('hex'), configVersion: publicConfig.configVersion };
  let result;
  await business.store.online.route(new URL('http://localhost/api/public/reserve'), { method: 'POST', headers: {} }, {}, (_, value) => { result = value; }, async () => body);
  platform.linkBooking(person.store, business.store, body, result);
}
platform.close();
await writeFile(path.join(directory, 'cuentas-ficticias.json'), JSON.stringify({ password, business: business.account.email, client: client.account.email, otherClient: other.account.email }), { mode: 0o600 });
process.env.PORT = '0'; process.env.AZORA_MULTI_ACCOUNT = '1'; process.env.AZORA_DATA_DIR = directory; process.env.AZORA_INTEGRATION_KEY = integrationKey; process.env.AZORA_BACKUP_DIR = ''; process.env.AZORA_REGISTRATION_OPEN = '1';
console.log('QA de cuentas separadas con datos ficticios. Carpeta: ' + directory);
await import('../server.js');
