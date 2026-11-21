import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import Stripe from 'stripe';
import * as webpush from 'web-push';
import { createIntegrations } from '../integrations.js';
import { createOnlineServices } from '../online-server.js';
import { toInstant, zonedParts, addDays } from '../time.js';
import { sampleData, validateData } from '../domain.js';

test('zona horaria: conversión explícita y rechazo de horas inexistentes', () => {
  assert.equal(toInstant('2026-11-20', '10:00', 'America/Mexico_City'), '2026-11-20T16:00:00.000Z');
  assert.deepEqual(zonedParts('2026-11-20T16:00:00Z', 'America/Mexico_City'), { date: '2026-11-20', time: '10:00' });
  assert.throws(() => toInstant('2026-03-08', '02:30', 'America/New_York'), /no existe/);
});
test('enmiendas y solicitudes conservan referencias y rechazan propiedades peligrosas', () => {
  const data = sampleData(), original = data.notes[0];
  data.notes.push({ ...original, id: crypto.randomUUID(), amendsId: original.id, reason: 'Corrección ficticia', author: 'Profesional de prueba' });
  assert.doesNotThrow(() => validateData(data));
  data.notes[1].patientId = 'sample-p2'; assert.throws(() => validateData(data), /enmienda/);
  const invalid = JSON.parse(JSON.stringify(sampleData()).replace('"version":1', '"version":1,"__proto__":{"alterado":true}'));
  assert.throws(() => validateData(invalid), /propiedades/);
});
test('reservas públicas: concurrencia, privacidad, cancelación, anticipo y webhook idempotente', async () => {
  const db = new DatabaseSync(':memory:'), events = [], deliveries = [], checkoutRequests = [];
  const pushKeys = webpush.generateVAPIDKeys();
  const stripeVerifier = new Stripe('clave-ficticia-sin-permisos');
  const secret = 'secreto-ficticio-de-webhook-solo-para-pruebas';
  const integrations = createIntegrations({ PUBLIC_ORIGIN: 'https://azora.example.test', AZORA_INTEGRATION_KEY: randomBytes(32).toString('base64'), STRIPE_WEBHOOK_SECRET: secret, TURNSTILE_SECRET_KEY: 'secreto-ficticio', TURNSTILE_SITE_KEY: 'sitio-ficticio', VAPID_PUBLIC_KEY: pushKeys.publicKey, VAPID_PRIVATE_KEY: pushKeys.privateKey, VAPID_SUBJECT: 'mailto:qa@example.test' }, {
    stripe: { checkout: { sessions: { create: async (payload, options) => { checkoutRequests.push({ payload, options }); return { id: 'cs_ficticio', url: 'https://checkout.stripe.com/c/pay/ficticio' }; } } }, webhooks: stripeVerifier.webhooks },
    fetch: async url => { assert.equal(url, 'https://challenges.cloudflare.com/turnstile/v0/siteverify'); return { ok: true, json: async () => ({ success: true, hostname: 'azora.example.test', action: 'booking' }) }; },
    sendPush: async (subscription, payload) => { deliveries.push({ subscription, payload: JSON.parse(payload) }); },
  });
  const auth = { authorize(req, reply) { if (req.headers.cookie === 'sesion-ficticia') return true; reply(401, { error: 'Inicia sesión.' }); return false; }, requireRecent() { return {}; }, owner: () => 'owner-ficticio', account: () => ({ id: 'owner-ficticio', email: 'qa@example.test' }), audit: event => events.push(event) };
  const online = createOnlineServices(db, auth, integrations);
  async function call(route, body, owner = false) {
    let result;
    try { await online.route(new URL(route, 'https://azora.example.test'), { method: body === undefined ? 'GET' : 'POST', headers: { cookie: owner ? 'sesion-ficticia' : '' } }, {}, (status, packet) => { result = { status, ...packet }; }, async () => body); }
    catch (error) { result = { status: error.status || 400, error: error.message }; }
    return result;
  }
  try {
    assert.equal((await call('/api/online/reservations')).status, 401);
    const today = zonedParts(Date.now(), 'UTC').date, date = addDays(today, 4);
    const config = { enabled: true, practice: 'Consulta ficticia', start: '08:30', end: '18:00', weekdays: [0, 1, 2, 3, 4, 5, 6], leadHours: 2, cancelHours: 12, timeZone: 'UTC', privacyNotice: 'Aviso ficticio exclusivamente para pruebas aisladas.', services: [{ id: 'seguimiento', name: 'Seguimiento de prueba', duration: 45, priceCents: 72550, depositCents: 20000 }] };
    assert.equal((await call('/api/online/booking', config, true)).status, 200);
    const publicConfig = await call('/api/public/booking'); assert.equal(publicConfig.status, 200); assert.equal(publicConfig.paymentsAvailable, true);
    const before = await call('/api/public/slots?date=' + date + '&service=seguimiento'); assert.ok(before.times.includes('10:00'));
    const body = { name: 'Paciente ficticio MarcadorContacto', phone: '5550001112', email: 'persona@example.test', privacyAccepted: true, requestId: crypto.randomUUID(), token: randomBytes(32).toString('hex'), serviceId: 'seguimiento', date, time: '10:00', challengeToken: 'prueba-ficticia', configVersion: publicConfig.configVersion };
    const competing = { ...body, requestId: crypto.randomUUID(), token: randomBytes(32).toString('hex') };
    const results = await Promise.all([call('/api/public/reserve', body), call('/api/public/reserve', competing)]);
    assert.deepEqual(results.map(r => r.status).sort(), [201, 409]);
    const successful = results[0].status === 201 ? body : competing, booking = results.find(r => r.status === 201).reservation;
    assert.equal((await call('/api/public/reserve', successful)).duplicate, true);
    const stored = db.prepare('SELECT contact FROM reservations WHERE id=?').get(booking.id).contact;
    assert.equal(stored.includes(successful.name), false); assert.equal(stored.includes(successful.phone), false);
    const credentials = { id: booking.id, token: successful.token };
    assert.equal((await call('/api/public/reservation', { ...credentials, token: '0'.repeat(64) })).status, 404);
    assert.equal((await call('/api/public/reservation', credentials)).reservation.contact, undefined);
    assert.equal((await call('/api/online/reservations', undefined, true)).reservations[0].contact.name, successful.name);
    assert.equal((await call('/api/public/checkout', { ...credentials, amount: 1 })).status, 200);
    assert.equal(checkoutRequests[0].payload.line_items[0].price_data.unit_amount, 20000);
    assert.match(checkoutRequests[0].options.idempotencyKey, /^azora-reservation-/);
    const event = { id: 'evt_ficticio', livemode: false, type: 'checkout.session.completed', data: { object: { id: 'cs_ficticio', mode: 'payment', payment_status: 'paid', currency: 'mxn', amount_total: 20000, payment_intent: 'pi_ficticio', metadata: { azoraReservation: booking.id } } } };
    const raw = JSON.stringify(event), signature = stripeVerifier.webhooks.generateTestHeaderString({ payload: raw, secret });
    assert.throws(() => integrations.webhook(Buffer.from(raw), 'firma-falsa'));
    assert.equal(online.acceptWebhook(integrations.webhook(Buffer.from(raw), signature)).received, true);
    const paidVersion = (await call('/api/public/reservation', credentials)).reservation.version;
    assert.equal(online.acceptWebhook(event).duplicate, true);
    assert.equal((await call('/api/public/reservation', credentials)).reservation.version, paidVersion);
    assert.equal((await call('/api/public/reservation', credentials)).reservation.paidCents, 20000);
    assert.equal((await call('/api/public/reservation', credentials)).reservation.paymentMode, 'test');
    assert.throws(() => online.publishAvailability([{ id: 'cita-que-cruza', date, time: '10:15', duration: 30, status: 'scheduled' }]), error => error.code === 'BOOKING_CONFLICT');
    online.publishAvailability([{ id: booking.id, date, time: '10:00', duration: 45, status: 'scheduled' }]);
    assert.equal((await call('/api/public/cancel', credentials)).reservation.status, 'cancelled');
    assert.ok((await call('/api/public/slots?date=' + date + '&service=seguimiento')).times.includes('10:00'));
    assert.equal(db.prepare('SELECT COUNT(*) count FROM reservations').get().count, 1);
    assert.equal((await call('/api/push/subscribe', { subscription: { endpoint: 'https://127.0.0.1/private', keys: { p256dh: 'A'.repeat(87), auth: 'A'.repeat(22) } } }, true)).status, 400);
    const subscription = { endpoint: 'https://fcm.googleapis.com/fcm/send/ficticio', keys: { p256dh: randomBytes(65).toString('base64url'), auth: randomBytes(16).toString('base64url') } };
    assert.equal((await call('/api/push/subscribe', { subscription }, true)).status, 200);
    assert.equal(db.prepare('SELECT payload FROM push_subscriptions').get().payload.includes('fcm.googleapis.com'), false);
    const next = zonedParts(Date.now() + 5 * 60000, 'UTC');
    online.publishAvailability([{ id: 'recordatorio-ficticio', date: next.date, time: next.time, duration: 30, status: 'scheduled' }], 15, 'UTC');
    await online.sendReminders(); await online.sendReminders();
    assert.equal(deliveries.length, 1); assert.equal(deliveries[0].payload.body.includes(successful.name), false);
    assert.ok(events.includes('deposit_confirmed'));
  } finally { online.close(); db.close(); }
});
