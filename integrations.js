import { createCipheriv, createDecipheriv, randomBytes, createHash } from 'node:crypto';
import Stripe from 'stripe';
import * as webpush from 'web-push';

export const tokenHash = value => createHash('sha256').update(String(value)).digest('hex');
export function createIntegrations(env = process.env, clients = {}) {
  const origin = env.PUBLIC_ORIGIN || '', encryptionKey = env.AZORA_INTEGRATION_KEY ? Buffer.from(env.AZORA_INTEGRATION_KEY, 'base64') : null;
  if (encryptionKey && encryptionKey.length !== 32) throw new Error('AZORA_INTEGRATION_KEY debe contener 32 bytes en base64.');
  const stripe = clients.stripe || (env.STRIPE_SECRET_KEY ? new Stripe(env.STRIPE_SECRET_KEY, { timeout: 15000, maxNetworkRetries: 2 }) : null);
  const bookingPath = '/reservar' + (env.AZORA_COMPANY_SLUG ? '?consulta=' + encodeURIComponent(env.AZORA_COMPANY_SLUG) : '');
  const pushReady = !!(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY && env.VAPID_SUBJECT && encryptionKey);
  if (pushReady) webpush.setVapidDetails(env.VAPID_SUBJECT, env.VAPID_PUBLIC_KEY, env.VAPID_PRIVATE_KEY);
  const status = () => ({ internet: !!origin, bookingPath, protectedContacts: !!encryptionKey, payments: !!(stripe && env.STRIPE_WEBHOOK_SECRET && origin), paymentsMode: /^(?:sk|rk)_live_/.test(env.STRIPE_SECRET_KEY || '') ? 'live' : 'test', subscriptions: !!(stripe && env.STRIPE_PRICE_ID && env.STRIPE_WEBHOOK_SECRET && origin), email: !!(env.RESEND_API_KEY && env.MAIL_FROM), push: pushReady, antiSpam: !!(env.TURNSTILE_SECRET_KEY && env.TURNSTILE_SITE_KEY), turnstileSiteKey: env.TURNSTILE_SITE_KEY || null, vapidPublicKey: pushReady ? env.VAPID_PUBLIC_KEY : null, publicOrigin: origin || null });
  async function verifyChallenge(token, action = 'booking') {
    if (!origin) return;
    if (!status().antiSpam || typeof token !== 'string' || !token || token.length > 2048) throw new Error('Completa la verificación de la reserva.');
    const response = await (clients.fetch || fetch)('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: new URLSearchParams({ secret: env.TURNSTILE_SECRET_KEY, response: token }), signal: AbortSignal.timeout(10000) });
    const verification = await response.json();
    if (!response.ok || !verification.success || verification.hostname !== new URL(origin).hostname || verification.action !== action) throw new Error('La verificación terminó. Vuelve a intentarlo.');
  }
  const protect = (value, purpose) => {
    if (!encryptionKey) throw new Error('Falta configurar la protección de las integraciones del servidor.');
    const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', encryptionKey, iv); cipher.setAAD(Buffer.from('Azora/integrations/' + purpose));
    const encrypted = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
    return JSON.stringify({ iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), data: encrypted.toString('base64') });
  };
  const reveal = (value, purpose) => {
    if (!encryptionKey) throw new Error('No está disponible la protección de las integraciones.');
    const stored = JSON.parse(value), cipher = createDecipheriv('aes-256-gcm', encryptionKey, Buffer.from(stored.iv, 'base64')); cipher.setAAD(Buffer.from('Azora/integrations/' + purpose)); cipher.setAuthTag(Buffer.from(stored.tag, 'base64'));
    return JSON.parse(Buffer.concat([cipher.update(Buffer.from(stored.data, 'base64')), cipher.final()]).toString('utf8'));
  };
  async function checkout(reservation, token) {
    if (!status().payments) throw new Error('Los pagos en línea todavía no están conectados.');
    const session = await stripe.checkout.sessions.create({ mode: 'payment', client_reference_id: reservation.id, line_items: [{ price_data: { currency: 'mxn', unit_amount: reservation.deposit_cents, product_data: { name: 'Anticipo · ' + reservation.service_name } }, quantity: 1 }], metadata: { azoraReservation: reservation.id }, success_url: origin + bookingPath + '#reserva=' + reservation.id + '&clave=' + token + '&pago=pendiente', cancel_url: origin + bookingPath + '#reserva=' + reservation.id + '&clave=' + token }, { idempotencyKey: 'azora-reservation-' + reservation.id });
    return { id: session.id, url: session.url };
  }
  async function subscribe(account) {
    if (!status().subscriptions) throw new Error('El plan de suscripción todavía no está conectado.');
    const session = await stripe.checkout.sessions.create({ mode: 'subscription', client_reference_id: account.id, customer_email: account.email, line_items: [{ price: env.STRIPE_PRICE_ID, quantity: 1 }], metadata: { azoraOwner: account.id }, subscription_data: { metadata: { azoraOwner: account.id } }, success_url: origin + '/#servicios', cancel_url: origin + '/#servicios' });
    return { url: session.url };
  }
  async function portal(customer) { if (!stripe || !origin || !customer) throw new Error('Todavía no existe una suscripción vinculada.'); return stripe.billingPortal.sessions.create({ customer, return_url: origin + '/#servicios' }); }
  const webhook = (raw, signature) => {
    if (!stripe || !env.STRIPE_WEBHOOK_SECRET) throw new Error('El webhook de pagos no está configurado.');
    const event = stripe.webhooks.constructEvent(raw, signature, env.STRIPE_WEBHOOK_SECRET);
    const live = /^(?:sk|rk)_live_/.test(env.STRIPE_SECRET_KEY || '');
    if (event.livemode !== live) throw new Error('El evento corresponde a otro modo de pagos.');
    return event;
  };
  async function mail(to, subject, text, id) {
    if (!status().email) return { sent: false };
    const response = await (clients.fetch || fetch)('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: 'Bearer ' + env.RESEND_API_KEY, 'Content-Type': 'application/json', 'Idempotency-Key': id }, body: JSON.stringify({ from: env.MAIL_FROM, to: [to], subject, text }), signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error('El proveedor no confirmó el envío del correo.'); return { sent: true };
  }
  async function push(subscription, payload) { if (!pushReady) throw new Error('Web Push no está conectado.'); return (clients.sendPush || webpush.sendNotification)(subscription, JSON.stringify(payload), { TTL: 900, timeout: 10000, urgency: 'normal' }); }
  return { status, protect, reveal, checkout, subscribe, portal, webhook, mail, push, verifyChallenge };
}
