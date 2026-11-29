import { randomBytes } from 'node:crypto';
import { toInstant, zonedParts, addDays } from './time.js';
import { tokenHash } from './integrations.js';

const fail = (message, status = 400) => { const error = new Error(message); error.status = status; throw error; };
const validTime = value => typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
const minute = value => Number(value.slice(0, 2)) * 60 + Number(value.slice(3));
const clock = value => String(Math.floor(value / 60)).padStart(2, '0') + ':' + String(value % 60).padStart(2, '0');
const overlap = (time, duration, busy) => minute(time) < minute(busy.time) + busy.duration && minute(time) + duration > minute(busy.time);
const validId = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(value);
export function validateBookingConfig(config) {
  if (!config || typeof config.enabled !== 'boolean' || typeof config.practice !== 'string' || !config.practice.trim() || config.practice.length > 100 || !validTime(config.start) || !validTime(config.end) || config.start >= config.end || !Array.isArray(config.weekdays) || !config.weekdays.length || config.weekdays.some(n => !Number.isInteger(n) || n < 0 || n > 6) || !Number.isInteger(config.leadHours) || config.leadHours < 1 || config.leadHours > 168 || !Number.isInteger(config.cancelHours) || config.cancelHours < 0 || config.cancelHours > 168 || typeof config.privacyNotice !== 'string' || config.privacyNotice.length < 20 || config.privacyNotice.length > 10000 || !Array.isArray(config.services) || config.services.length < 1 || config.services.length > 30) fail('Completa el nombre, horario, días, aviso de privacidad y servicios de la reserva.');
  try { if (typeof config.timeZone !== 'string') throw new Error(); zonedParts(Date.now(), config.timeZone); } catch { fail('La zona horaria de la consulta no es válida.'); }
  const ids = new Set();
  for (const service of config.services) {
    if (!validId(service.id) || ids.has(service.id) || typeof service.name !== 'string' || !service.name.trim() || service.name.length > 160 || !Number.isInteger(service.duration) || service.duration < 5 || service.duration > Math.min(480, minute(config.end) - minute(config.start)) || !Number.isSafeInteger(service.priceCents) || service.priceCents < 0 || service.priceCents > 100000000 || !Number.isSafeInteger(service.depositCents) || service.depositCents < 0 || service.depositCents > service.priceCents) fail('Revisa la duración, el precio y el anticipo de cada servicio.');
    ids.add(service.id);
  }
  return config;
}
export function createOnlineServices(db, auth, integrations) {
  db.exec(`CREATE TABLE IF NOT EXISTS booking_config (id INTEGER PRIMARY KEY CHECK(id=1),payload TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS booking_busy (id TEXT PRIMARY KEY,date TEXT NOT NULL,time TEXT NOT NULL,duration INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS reservations (id TEXT PRIMARY KEY,service_id TEXT NOT NULL,service_name TEXT NOT NULL,date TEXT NOT NULL,time TEXT NOT NULL,duration INTEGER NOT NULL,price_cents INTEGER NOT NULL,deposit_cents INTEGER NOT NULL,contact TEXT NOT NULL,manage_hash TEXT NOT NULL,client_request TEXT UNIQUE NOT NULL,status TEXT NOT NULL,payment_status TEXT NOT NULL,paid_cents INTEGER NOT NULL DEFAULT 0,created_at TEXT NOT NULL,version INTEGER NOT NULL DEFAULT 1,synced_version INTEGER NOT NULL DEFAULT 0,checkout_id TEXT,payment_intent TEXT);
    CREATE TABLE IF NOT EXISTS provider_events (id TEXT PRIMARY KEY,type TEXT NOT NULL,processed_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS billing (id INTEGER PRIMARY KEY CHECK(id=1),customer TEXT,subscription TEXT,status TEXT NOT NULL,updated_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS push_subscriptions (id TEXT PRIMARY KEY,payload TEXT NOT NULL,created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS reminder_jobs (id TEXT PRIMARY KEY,due_at INTEGER NOT NULL,starts_at INTEGER NOT NULL,sent_at INTEGER,attempts INTEGER NOT NULL DEFAULT 0);
    CREATE INDEX IF NOT EXISTS reservations_date ON reservations(date,status);`);
  if (!db.prepare('PRAGMA table_info(reservations)').all().some(column => column.name === 'payment_mode')) db.exec('ALTER TABLE reservations ADD COLUMN payment_mode TEXT');
  const config = () => { const row = db.prepare('SELECT payload FROM booking_config WHERE id=1').get(); return row ? JSON.parse(row.payload) : null; };
  const ready = () => { const current = config(), state = integrations.status(); if (!current?.enabled || !state.protectedContacts || (state.internet && !state.antiSpam)) fail('La reserva de esta consulta todavía no está disponible.', 503); return current; };
  const publicRow = row => ({ id: row.id, service: row.service_name, date: row.date, time: row.time, duration: row.duration, priceCents: row.price_cents, depositCents: row.deposit_cents, status: row.status, paymentStatus: row.payment_status, paidCents: row.paid_cents, paymentMode: row.payment_mode || null, version: row.version, timeZone: config()?.timeZone });
  function slots(date, serviceId) {
    const current = ready(), service = current.services.find(s => s.id === serviceId), today = zonedParts(Date.now(), current.timeZone).date;
    if (!service || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date < today || date > addDays(today, 60)) fail('Elige un servicio y una fecha dentro de los próximos 60 días.');
    if (!current.weekdays.includes(new Date(date + 'T12:00:00Z').getUTCDay())) return [];
    const busy = [...db.prepare("SELECT time,duration FROM booking_busy WHERE date=? AND NOT EXISTS (SELECT 1 FROM reservations WHERE reservations.id=booking_busy.id AND reservations.status='cancelled')").all(date), ...db.prepare("SELECT time,duration FROM reservations WHERE date=? AND status<>'cancelled'").all(date)];
    const available = [];
    for (let start = minute(current.start); start + service.duration <= minute(current.end); start += 15) {
      const time = clock(start);
      if (Date.parse(toInstant(date, time, current.timeZone)) <= Date.now() + current.leadHours * 3600000 || busy.some(b => overlap(time, service.duration, b))) continue;
      available.push(time);
    }
    return available;
  }
  function reservationFor(body) {
    if (!validId(body?.id) || !/^[a-f0-9]{64}$/.test(body?.token || '')) fail('No se encontró la reserva con esta clave.', 404);
    const row = db.prepare('SELECT * FROM reservations WHERE id=?').get(body.id);
    if (!row || tokenHash(body.token) !== row.manage_hash) fail('No se encontró la reserva con esta clave.', 404); return row;
  }
  function publishAvailability(appointments, reminderMinutes = 15, timeZone = 'America/Mexico_City', withinTransaction = false) {
    if (!Array.isArray(appointments) || appointments.length > 20000 || ![5, 10, 15, 30, 60].includes(reminderMinutes)) fail('La disponibilidad enviada no es válida.');
    for (const row of appointments) if (!validId(row.id) || !/^\d{4}-\d{2}-\d{2}$/.test(row.date) || !validTime(row.time) || !Number.isInteger(row.duration) || row.duration < 5 || row.duration > 480 || !['scheduled', 'arrived', 'completed', 'cancelled'].includes(row.status)) fail('Hay un horario no válido en la disponibilidad.');
    if (!withinTransaction) db.exec('BEGIN IMMEDIATE');
    try {
      db.exec('DELETE FROM booking_busy');
      const activeJobs = [];
      for (const row of appointments) {
        const booking = db.prepare('SELECT * FROM reservations WHERE id=?').get(row.id);
        const externallyCancelled = booking?.status === 'cancelled';
        if (row.status !== 'cancelled' && !externallyCancelled) {
          const collision = db.prepare("SELECT id,time,duration FROM reservations WHERE date=? AND status<>'cancelled' AND id<>?").all(row.date, row.id).find(other => overlap(row.time, row.duration, other));
          if (collision) { const error = new Error('Hay una reserva pública para el ' + row.date + ' a las ' + collision.time + '. Revisa las reservas recibidas antes de confirmar ese horario.'); error.status = 409; error.code = 'BOOKING_CONFLICT'; throw error; }
          db.prepare('INSERT INTO booking_busy VALUES (?,?,?,?)').run(row.id, row.date, row.time, row.duration);
        }
        if (booking && row.status === 'cancelled' && booking.status !== 'cancelled') db.prepare("UPDATE reservations SET status='cancelled',version=version+1,synced_version=version+1 WHERE id=?").run(row.id);
        else if (booking && booking.status !== 'cancelled' && (booking.date !== row.date || booking.time !== row.time || booking.duration !== row.duration)) db.prepare('UPDATE reservations SET date=?,time=?,duration=?,version=version+1,synced_version=version+1 WHERE id=?').run(row.date, row.time, row.duration, row.id);
        if (!['scheduled', 'arrived'].includes(row.status) || externallyCancelled) continue;
        const startsAt = Date.parse(toInstant(row.date, row.time, timeZone));
        if (startsAt < Date.now() || startsAt > Date.now() + 60 * 86400000) continue;
        const due = startsAt - reminderMinutes * 60000; activeJobs.push(row.id);
        db.prepare('INSERT INTO reminder_jobs (id,due_at,starts_at) VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET sent_at=CASE WHEN due_at=excluded.due_at THEN sent_at ELSE NULL END,attempts=CASE WHEN due_at=excluded.due_at THEN attempts ELSE 0 END,due_at=excluded.due_at,starts_at=excluded.starts_at').run(row.id, due, startsAt);
      }
      const retained = new Set(activeJobs); for (const job of db.prepare('SELECT id FROM reminder_jobs').all()) if (!retained.has(job.id)) db.prepare('DELETE FROM reminder_jobs WHERE id=?').run(job.id);
      if (!withinTransaction) db.exec('COMMIT');
    } catch (error) { if (!withinTransaction && db.isTransaction) db.exec('ROLLBACK'); throw error; }
  }
  async function route(url, req, res, reply, readJson) {
    const pathname = url.pathname;
    if (!pathname.startsWith('/api/public/') && !pathname.startsWith('/api/online/') && !pathname.startsWith('/api/push/')) return false;
    const isPublic = pathname.startsWith('/api/public/');
    if (!isPublic && !auth.authorize(req, reply)) return true;
    if (pathname === '/api/online/status' && req.method === 'GET') { const booking = config(); reply(200, { ...integrations.status(), booking, bookingVersion: booking ? tokenHash(JSON.stringify(booking)) : null, billing: db.prepare('SELECT status,updated_at FROM billing WHERE id=1').get() || null, pushDevices: db.prepare('SELECT COUNT(*) count FROM push_subscriptions').get().count }); return true; }
    if (pathname === '/api/online/reservations' && req.method === 'GET') {
      reply(200, { reservations: db.prepare('SELECT * FROM reservations WHERE version>synced_version ORDER BY created_at LIMIT 100').all().map(row => ({ ...publicRow(row), contact: integrations.reveal(row.contact, 'booking-contact'), createdAt: row.created_at })) }); return true;
    }
    if (pathname === '/api/public/booking' && req.method === 'GET') { const current = ready(); reply(200, { ...current, configVersion: tokenHash(JSON.stringify(current)), paymentsAvailable: integrations.status().payments, paymentsMode: integrations.status().paymentsMode, turnstileSiteKey: integrations.status().turnstileSiteKey, today: zonedParts(Date.now(), current.timeZone).date }); return true; }
    if (pathname === '/api/public/slots' && req.method === 'GET') { reply(200, { times: slots(url.searchParams.get('date'), url.searchParams.get('service')) }); return true; }
    if (req.method !== 'POST') { reply(405, { error: 'Método no permitido.' }); return true; }
    const body = await readJson(pathname.endsWith('/availability') ? 8 * 1024 * 1024 : 256 * 1024);
    if (!isPublic && !auth.authorize(req, reply)) return true;
    if (pathname === '/api/online/booking') {
      if (!auth.requireRecent(req, reply)) return true;
      const previous = config();
      if (previous && body.configRevision !== tokenHash(JSON.stringify(previous))) fail('La agenda pública cambió en otra sesión. Recarga sus servicios antes de guardar.', 409);
      const { configRevision, ...next } = body;
      validateBookingConfig(next); db.prepare('INSERT INTO booking_config VALUES (1,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload').run(JSON.stringify(next)); auth.audit('booking_configuration_updated'); reply(200, { ok: true }); return true;
    }
    if (pathname === '/api/online/availability') { publishAvailability(body.appointments, body.reminderMinutes, body.timeZone); reply(200, { ok: true }); return true; }
    if (pathname === '/api/public/reserve') {
      if (validId(body?.requestId) && /^[a-f0-9]{64}$/.test(body?.token || '')) {
        const previous = db.prepare('SELECT * FROM reservations WHERE client_request=?').get(body.requestId);
        if (previous) { if (previous.manage_hash !== tokenHash(body.token)) fail('La solicitud ya se utilizó.', 409); reply(200, { reservation: publicRow(previous), duplicate: true }); return true; }
      }
      const current = ready(), service = current.services.find(s => s.id === body?.serviceId);
      if (!service || !validId(body.requestId) || !/^[a-f0-9]{64}$/.test(body.token || '') || typeof body.name !== 'string' || !body.name.trim() || body.name.length > 120 || typeof body.phone !== 'string' || body.phone.length < 7 || body.phone.length > 40 || typeof body.email !== 'string' || body.email.length > 150 || (body.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email)) || body.privacyAccepted !== true) fail('Completa tus datos de contacto y confirma que conoces el aviso de privacidad.');
      if (body.configVersion !== tokenHash(JSON.stringify(current))) fail('Los servicios o sus precios se actualizaron. Recarga la agenda y revisa el importe antes de reservar.', 409);
      if (body.website) fail('No se pudo verificar la solicitud.');
      await integrations.verifyChallenge(body.challengeToken);
      const id = crypto.randomUUID(), contact = integrations.protect({ name: body.name.trim(), phone: body.phone.trim(), email: body.email.trim().toLowerCase(), privacyAcceptedAt: new Date().toISOString() }, 'booking-contact');
      db.exec('BEGIN IMMEDIATE');
      try {
        if (body.configVersion !== tokenHash(JSON.stringify(config()))) fail('La consulta actualizó sus servicios. Recarga la agenda para reservar.', 409);
        if (!slots(body.date, body.serviceId).includes(body.time)) fail('Ese horario acaba de ocuparse. Elige otro disponible.', 409);
        db.prepare('INSERT INTO reservations (id,service_id,service_name,date,time,duration,price_cents,deposit_cents,contact,manage_hash,client_request,status,payment_status,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(id, service.id, service.name, body.date, body.time, service.duration, service.priceCents, service.depositCents, contact, tokenHash(body.token), body.requestId, 'reserved', 'unpaid', new Date().toISOString());
        db.exec('COMMIT');
      } catch (error) { if (db.isTransaction) db.exec('ROLLBACK'); throw error; }
      const row = db.prepare('SELECT * FROM reservations WHERE id=?').get(id);
      // La reserva ya existe aunque el proveedor de correo no esté disponible.
      let emailSent = false;
      if (body.email && integrations.status().email) try { emailSent = (await integrations.mail(body.email, 'Confirmación de tu reserva · ' + current.practice, `Tu reserva está registrada: ${service.name}, ${body.date} a las ${body.time} (${current.timeZone}).\nConserva este enlace privado para consultarla o cancelarla:\n${integrations.status().publicOrigin || ''}${integrations.status().bookingPath || '/reservar'}#reserva=${id}&clave=${body.token}`, 'booking-' + id)).sent; } catch { auth.audit('booking_email_failed'); }
      auth.audit('public_booking_created'); reply(201, { reservation: publicRow(row), emailSent }); return true;
    }
    if (pathname === '/api/public/reservation') { reply(200, { reservation: publicRow(reservationFor(body)) }); return true; }
    if (pathname === '/api/public/cancel') {
      const current = config(), row = reservationFor(body);
      if (row.status !== 'cancelled' && Date.parse(toInstant(row.date, row.time, current.timeZone)) - Date.now() < current.cancelHours * 3600000) fail('La cancelación por Internet ya no está disponible. Contacta directamente a la consulta.', 409);
      db.prepare("UPDATE reservations SET status='cancelled',version=version+CASE WHEN status='cancelled' THEN 0 ELSE 1 END WHERE id=?").run(row.id);
      auth.audit('public_booking_cancelled'); reply(200, { reservation: publicRow(db.prepare('SELECT * FROM reservations WHERE id=?').get(row.id)), refundAutomatic: false }); return true;
    }
    if (pathname === '/api/public/checkout') {
      const row = reservationFor(body); if (row.status === 'cancelled' || row.payment_status === 'paid' || row.deposit_cents <= 0) fail('Esta reserva no tiene un anticipo pendiente.');
      const mode = integrations.status().paymentsMode;
      if (row.payment_mode && row.payment_mode !== mode) fail('El entorno de pagos cambió. Contacta con la consulta antes de pagar.', 409);
      const checkout = await integrations.checkout(row, body.token); db.prepare('UPDATE reservations SET checkout_id=?,payment_mode=? WHERE id=?').run(checkout.id, mode, row.id); reply(200, { url: checkout.url }); return true;
    }
    if (pathname === '/api/online/acknowledge') { const changed = db.prepare('UPDATE reservations SET synced_version=version WHERE id=? AND version=?').run(body.id, body.version); if (!changed.changes) fail('La reserva cambió. Vuelve a consultar la bandeja.', 409); reply(200, { ok: true }); return true; }
    if (pathname === '/api/online/subscribe' || pathname === '/api/online/billing-portal') {
      if (!auth.requireRecent(req, reply)) return true;
      reply(200, pathname.endsWith('subscribe') ? await integrations.subscribe(auth.account()) : await integrations.portal(db.prepare('SELECT customer FROM billing WHERE id=1').get()?.customer)); return true;
    }
    if (pathname === '/api/push/subscribe') {
      if (!integrations.status().push) fail('Los avisos con la aplicación cerrada todavía no están conectados.', 503);
      const subscription = body.subscription; let endpoint;
      try { endpoint = new URL(subscription.endpoint); } catch { fail('La suscripción de avisos no es válida.'); }
      if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password || (endpoint.port && endpoint.port !== '443') || !(/^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9.-]+\.push\.apple\.com|[a-z0-9.-]+\.notify\.windows\.com)$/i.test(endpoint.hostname)) || endpoint.href.length > 4096 || !/^[A-Za-z0-9_=-]{20,200}$/.test(subscription.keys?.p256dh || '') || !/^[A-Za-z0-9_=-]{16,100}$/.test(subscription.keys?.auth || '')) fail('El destino de avisos no pertenece a un servicio Push admitido.');
      if (db.prepare('SELECT COUNT(*) count FROM push_subscriptions').get().count >= 10 && !db.prepare('SELECT id FROM push_subscriptions WHERE id=?').get(tokenHash(endpoint.href))) fail('Ya hay diez dispositivos con avisos. Desactiva uno antes de agregar otro.');
      db.prepare('INSERT INTO push_subscriptions VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload').run(tokenHash(endpoint.href), integrations.protect(subscription, 'push-subscription'), new Date().toISOString()); auth.audit('push_enabled'); reply(200, { ok: true }); return true;
    }
    if (pathname === '/api/push/unsubscribe') { db.prepare('DELETE FROM push_subscriptions WHERE id=?').run(tokenHash(body.endpoint || '')); auth.audit('push_disabled'); reply(200, { ok: true }); return true; }
    reply(404, { error: 'Recurso no encontrado.' }); return true;
  }
  function acceptWebhook(event) {
    if (!event || typeof event.id !== 'string' || event.id.length > 200 || typeof event.type !== 'string') fail('El evento no es válido.');
    if (db.prepare('SELECT id FROM provider_events WHERE id=?').get(event.id)) return { duplicate: true };
    const object = event.data?.object;
    db.exec('BEGIN IMMEDIATE');
    try {
      if (['checkout.session.completed', 'checkout.session.async_payment_succeeded'].includes(event.type) && object?.mode === 'payment' && object.payment_status === 'paid') {
        const row = db.prepare('SELECT * FROM reservations WHERE id=?').get(object.metadata?.azoraReservation || '');
        const mode = event.livemode ? 'live' : 'test';
        if (!row || object.amount_total !== row.deposit_cents || object.currency !== 'mxn' || (row.checkout_id && row.checkout_id !== object.id) || (row.payment_mode && row.payment_mode !== mode)) fail('El pago no coincide con el anticipo autorizado.');
        db.prepare("UPDATE reservations SET payment_status='paid',paid_cents=?,payment_mode=?,payment_intent=?,version=version+CASE WHEN payment_status='paid' THEN 0 ELSE 1 END WHERE id=?").run(row.deposit_cents, mode, typeof object.payment_intent === 'string' ? object.payment_intent : null, row.id);
        auth.audit('deposit_confirmed');
      }
      if (event.type === 'checkout.session.completed' && object?.mode === 'subscription' && object.metadata?.azoraOwner === auth.owner()) db.prepare("INSERT INTO billing VALUES (1,?,?,'processing',?) ON CONFLICT(id) DO UPDATE SET customer=excluded.customer,subscription=excluded.subscription,status=excluded.status,updated_at=excluded.updated_at").run(object.customer, object.subscription, new Date().toISOString());
      if (['customer.subscription.created', 'customer.subscription.updated', 'customer.subscription.deleted'].includes(event.type) && object?.metadata?.azoraOwner === auth.owner()) db.prepare('INSERT INTO billing VALUES (1,?,?,?,?) ON CONFLICT(id) DO UPDATE SET customer=excluded.customer,subscription=excluded.subscription,status=excluded.status,updated_at=excluded.updated_at').run(object.customer, object.id, event.type.endsWith('deleted') ? 'canceled' : object.status, new Date().toISOString());
      db.prepare('INSERT INTO provider_events VALUES (?,?,?)').run(event.id, event.type, new Date().toISOString()); db.exec('COMMIT'); return { received: true };
    } catch (error) { if (db.isTransaction) db.exec('ROLLBACK'); throw error; }
  }
  let pushing = false;
  async function sendReminders() {
    if (pushing || !integrations.status().push) return; pushing = true;
    try {
      const jobs = db.prepare('SELECT * FROM reminder_jobs WHERE due_at<=? AND starts_at>? AND sent_at IS NULL AND attempts<5 LIMIT 20').all(Date.now(), Date.now());
      for (const job of jobs) {
        let delivered = false;
        for (const row of db.prepare('SELECT * FROM push_subscriptions').all()) {
          try { await integrations.push(integrations.reveal(row.payload, 'push-subscription'), { title: 'Azora · Próxima consulta', body: 'Tienes una consulta próxima. Abre tu agenda para ver los detalles.', tag: 'appointment-' + job.id, url: '/#agenda' }); delivered = true; }
          catch (error) { if ([404, 410].includes(error.statusCode)) db.prepare('DELETE FROM push_subscriptions WHERE id=?').run(row.id); }
        }
        db.prepare('UPDATE reminder_jobs SET attempts=attempts+1,sent_at=? WHERE id=?').run(delivered ? Date.now() : null, job.id);
      }
    } finally { pushing = false; }
  }
  const interval = setInterval(() => { void sendReminders().catch(() => {}); }, 60000); interval.unref();
  return { route, publishAvailability, acceptWebhook, sendReminders, close: () => clearInterval(interval) };
}
