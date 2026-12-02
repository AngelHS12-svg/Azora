import { securityRequest, requestIdentity, isUnlocked } from './auth-client.js';
import { uid, localDate } from './domain.js';
import { isAndroidLocal } from './device.js';
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const money = cents => new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(cents / 100);
const serviceRow = service => '<div class="service-editor-row" data-service-row="' + service.id + '"><label>Servicio<input id="service-name-' + service.id + '" name="serviceName" maxlength="160" value="' + esc(service.name) + '" required></label><label>Duración (min)<input id="service-duration-' + service.id + '" name="duration" type="number" min="5" max="480" step="5" value="' + service.duration + '" required></label><label>Precio (MXN)<input id="service-price-' + service.id + '" name="price" type="number" min="0" max="1000000" step=".01" value="' + service.priceCents / 100 + '" required></label><label>Anticipo (MXN)<input id="service-deposit-' + service.id + '" name="deposit" type="number" min="0" max="1000000" step=".01" value="' + service.depositCents / 100 + '" required></label><button class="btn small" type="button" data-remove-service>Retirar servicio</button></div>';
export function renderOnlineCenter() {
  if (isAndroidLocal) return '<div class="page"><a href="#ajustes" data-section="ajustes">Configuración de la consulta</a><div class="page-heading"><div><p class="overline">EDICIÓN ANDROID LOCAL</p><h1>Tu consulta en este teléfono</h1><p class="heading-copy">Agenda, pacientes, notas y cobros manuales funcionan sin Internet.</p></div></div><section class="panel settings-card"><h2>Las conexiones llegarán con la versión en Internet</h2><p>Esta APK no publica horarios ni recibe reservas de otros teléfonos. Tampoco realiza cargos con tarjeta, envía correos o programa avisos con la aplicación cerrada.</p><p>Los registros de este teléfono no se sincronizan con la computadora. Descarga tus respaldos cifrados desde Acceso y respaldos y guarda tu clave de recuperación por separado.</p><a class="btn primary" href="#proteccion" data-section="proteccion">Acceso y respaldos</a></section></div>';
  return '<div class="page security-page online-page"><a class="security-back" href="#ajustes" data-section="ajustes">Configuración de la consulta</a><div class="page-heading"><div><p class="overline">AGENDA PÚBLICA Y CONEXIONES</p><h1>Reservas y servicios</h1><p class="heading-copy">Recibe solicitudes de reserva y administra las conexiones de tu consulta.</p></div></div><div id="online-connections" class="connection-strip" role="status">Consultando las conexiones del servidor…</div><div class="security-grid"><section class="panel security-card security-wide"><div class="security-card-head"><span>RESERVAS RECIBIDAS</span><h2>Revisar antes de incorporar a la agenda</h2></div><p>Asocia cada reserva a una ficha existente o crea una nueva. Los anticipos se incorporan solo cuando el proveedor confirmó el pago.</p><button type="button" class="btn" data-online="refresh-reservations">Consultar reservas</button><div id="online-reservations" aria-live="polite">Consultando solicitudes pendientes…</div><p class="security-feedback" role="status" hidden></p></section><section class="panel security-card security-wide"><div class="security-card-head"><span>RESERVA DEL PACIENTE</span><h2>Servicios y disponibilidad pública</h2></div><div id="booking-configuration">Consultando la configuración de la agenda…</div><p class="security-feedback" role="status" hidden></p></section><section class="panel security-card"><div class="security-card-head"><span>RECORDATORIOS</span><h2>Avisos con Azora cerrada</h2></div><p>Los avisos Push los programa el servidor. No muestran nombres ni información clínica en la pantalla bloqueada.</p><div id="push-connection-state"></div><div class="button-group"><button class="btn primary" type="button" data-online="enable-push">Activar avisos en este dispositivo</button><button class="btn" type="button" data-online="disable-push">Desactivar estos avisos</button></div><p class="security-footnote">Requiere que el servidor siga encendido y que el navegador o sistema permita los avisos.</p><p class="security-feedback" role="status" hidden></p></section><section class="panel security-card"><div class="security-card-head"><span>PLAN DEL SERVICIO</span><h2>Suscripción de la consulta</h2></div><div id="billing-connection-state"></div><div class="button-group"><button class="btn" type="button" data-online="subscribe">Consultar plan en Stripe</button><button class="btn" type="button" data-online="billing-portal">Administrar suscripción</button></div><p class="security-footnote">La contratación y cualquier cargo se confirman en Stripe. El estado del plan no impide descargar tus registros.</p><p class="security-feedback" role="status" hidden></p></section></div></div>';
}
export function bindOnlineCenter({ getData, commit, prepareForm, generation }) {
  const root = document.querySelector('.online-page'); if (!root) return;
  let state, reservations = [];
  root.querySelector('[data-online="enable-push"]').insertAdjacentHTML('afterend','<button class="btn" type="button" data-online="test-push" hidden>Enviar un aviso de prueba</button>');
  const show = (node, message, failure = false) => { const box = node.closest('.security-card')?.querySelector('.security-feedback'); if (box) { box.hidden = false; box.textContent = message; box.classList.toggle('failure', failure); } };
  const publish = () => securityRequest('/api/online/availability', { appointments: getData().appointments.map(({ id, date, time, duration, status }) => ({ id, date, time, duration, status })), reminderMinutes: getData().settings.reminderMinutes, timeZone: state?.booking?.timeZone || getData().settings.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone });
  function renderPushStatus(result) {
    root.querySelector('#push-connection-state').textContent = result.push ? 'Servicio preparado. Dispositivos registrados: ' + result.pushDevices + '.' : 'Faltan las claves del servicio Push en el servidor. Puedes continuar usando los avisos locales con Azora abierta.';
    root.querySelector('[data-online=enable-push]').disabled = !result.push;
    root.querySelector('[data-online=test-push]').hidden = !result.pushTest;
    root.querySelector('[data-online=test-push]').disabled = !result.push || !result.pushDevices;
  }
  async function refreshPushStatus() {
    const result = await securityRequest('/api/online/status');
    if (!root.isConnected || !isUnlocked()) return;
    state = result; renderPushStatus(result);
  }
  async function refreshReservations() {
    const result = await securityRequest('/api/online/reservations'); if (!root.isConnected || !isUnlocked()) return;
    reservations = result.reservations;
    root.querySelector('#online-reservations').innerHTML = reservations.length ? reservations.map(row => '<article class="reservation-inbox" data-booking="' + row.id + '"><div><span class="badge ' + (row.status === 'cancelled' ? 'cancelled' : row.paymentStatus === 'paid' ? 'paid' : 'pending') + '">' + (row.status === 'cancelled' ? 'Cancelación recibida' : row.paymentStatus === 'paid' ? (row.paymentMode === 'live' ? 'Anticipo confirmado' : 'Anticipo de prueba · sin dinero real') : 'Reserva recibida') + '</span><h3>' + esc(row.contact.name) + '</h3><p>' + esc(row.service) + '<br>' + row.date + ' · ' + row.time + ' · ' + esc(row.timeZone) + '<br>' + esc(row.contact.phone) + (row.contact.email ? '<br>' + esc(row.contact.email) : '') + '</p><p>Costo: ' + money(row.priceCents) + ' · Anticipo ' + (row.paymentMode === 'test' ? 'de prueba: ' : 'confirmado: ') + money(row.paidCents) + '</p></div><div>' + (!getData().appointments.some(a => a.id === row.id) && row.status !== 'cancelled' ? '<label>Ficha a asociar<select data-booking-patient><option value="">Crear una ficha nueva</option>' + getData().patients.filter(p => !p.archived).map(p => '<option value="' + p.id + '">' + esc(p.name) + '</option>').join('') + '</select></label>' : '') + '<button class="btn primary" type="button" data-online="import-reservation" data-id="' + row.id + '">' + (row.status === 'cancelled' ? 'Aplicar cancelación' : getData().appointments.some(a => a.id === row.id) ? 'Actualizar anticipo confirmado' : 'Agregar a mi agenda') + '</button></div></article>').join('') : '<div class="verification-result">No hay reservas nuevas por incorporar. Las ya atendidas se encuentran en tu agenda.</div>';
  }
  root.addEventListener('click', async event => {
    const button = event.target.closest('[data-online]'); if (!button || button.disabled) return; button.disabled = true;
    try {
      const action = button.dataset.online;
      if (action === 'refresh-reservations') await refreshReservations();
      if (action === 'import-reservation') {
        const row = reservations.find(r => r.id === button.dataset.id); if (!row) throw new Error('Vuelve a consultar las reservas.');
        const selectedPatient = button.closest('[data-booking]').querySelector('[data-booking-patient]')?.value;
        await commit(d => {
          const existing = d.appointments.find(a => a.id === row.id);
          if (row.status === 'cancelled') { if (existing) existing.status = 'cancelled'; return; }
          if (!existing) {
            let patientId = selectedPatient;
            if (patientId && !d.patients.some(p => p.id === patientId && !p.archived)) throw new Error('La ficha seleccionada ya no está activa.');
            if (!patientId) { patientId = uid(); d.patients.push({ id: patientId, name: row.contact.name, phone: row.contact.phone, email: row.contact.email, birthDate: '', background: '', allergies: '', archived: false, privacyAcknowledgedAt: localDate(new Date(row.contact.privacyAcceptedAt)) }); }
            d.appointments.push({ id: row.id, patientId, date: row.date, time: row.time, duration: row.duration, service: row.service, priceCents: row.priceCents, status: 'scheduled', source: 'public-booking' });
          }
          const paymentId = 'stripe-' + row.id;
          if (row.paidCents > 0 && row.paymentMode === 'live' && !d.payments.some(p => p.id === paymentId)) d.payments.push({ id: paymentId, appointmentId: row.id, amountCents: row.paidCents, method: 'Tarjeta externa', reference: 'Anticipo confirmado por Stripe', createdAt: new Date().toISOString(), provider: 'stripe' });
        }, row.status === 'cancelled' ? 'Cancelación de reserva aplicada conservando los pagos.' : row.paidCents > 0 && row.paymentMode === 'live' ? 'Reserva y anticipo confirmado incorporados a la agenda.' : 'Reserva incorporada a la agenda.', generation());
        await securityRequest('/api/online/acknowledge', { id: row.id, version: row.version });
        // commit vuelve a crear la vista; se consulta la bandeja desde su botón si hizo falta reconciliar.
        const latest = document.querySelector('#online-reservations'); if (latest) latest.textContent = 'La reserva se incorporó. Pulsa «Consultar reservas» para revisar las restantes.';
      }
      if (action === 'enable-push') {
        if (!state?.push) throw new Error('El administrador todavía no conectó el servicio Push.');
        if (!('Notification' in window) || !('PushManager' in window) || !navigator.serviceWorker) throw new Error('Este navegador no permite activar Web Push.');
        const permission = await Notification.requestPermission(); if (permission !== 'granted') throw new Error('El navegador no concedió permiso para avisos.');
        const registration = await navigator.serviceWorker.ready;
        const publicKey = Uint8Array.from(atob(state.vapidPublicKey.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
        const subscription = await registration.pushManager.getSubscription() || await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: publicKey });
        await securityRequest('/api/push/subscribe', { subscription: subscription.toJSON() }); await publish(); await refreshPushStatus(); show(button, 'Avisos activados. El servidor enviará recordatorios sin datos del expediente.');
      }
      if(action==='test-push') {
        if(!(await requestIdentity('Confirma tu acceso para probar los avisos en tus dispositivos registrados.')))return;
        await securityRequest('/api/push/test',{});
        show(button,'Aviso de prueba programado. Puedes cerrar Azora; el navegador lo mostrará cuando el servidor lo envíe y el sistema lo permita.');return;
      }
      if (action === 'disable-push') {
        const registration = await navigator.serviceWorker?.getRegistration(), subscription = await registration?.pushManager?.getSubscription();
        if (subscription) { await securityRequest('/api/push/unsubscribe', { endpoint: subscription.endpoint }); await subscription.unsubscribe(); }
        await refreshPushStatus(); show(button, 'Los avisos Push de este dispositivo están desactivados.');
      }
      if (action === 'subscribe' || action === 'billing-portal') {
        if (!(await requestIdentity('Confirma tu identidad antes de abrir la gestión de suscripción del proveedor.'))) return;
        const result = await securityRequest('/api/online/' + action, {}), target = new URL(result.url);
        if (target.protocol !== 'https:' || !['checkout.stripe.com', 'billing.stripe.com'].includes(target.hostname)) throw new Error('El proveedor no devolvió un destino válido.'); location.assign(target.href);
      }
    } catch (error) { if (button.isConnected) show(button, error.message, true); else { const latest = document.querySelector('#online-reservations'); if (latest) latest.textContent = error.message; } }
    finally { if (button.isConnected) button.disabled = false; }
  });
  void securityRequest('/api/online/status').then(result => {
    if (!root.isConnected || !isUnlocked()) return; state = result;
    root.querySelector('#online-connections').innerHTML = [['Agenda pública', result.booking?.enabled && result.protectedContacts && (!result.internet || result.antiSpam)], [result.paymentsMode === 'test' ? 'Pagos · modo de prueba' : 'Pagos', result.payments], ['Correo', result.email], ['Web Push', result.push]].map(([name, ready]) => '<div><strong>' + name + '</strong><span class="' + (ready ? 'connected' : '') + '">' + (ready ? 'Configurado' : 'Pendiente de conexión') + '</span></div>').join('');
    renderPushStatus(result);
    if(result.billingSupported===false)root.querySelector('[data-online=subscribe]').closest('.security-card').hidden=true;
    const billingLabels = { active: 'Activa', trialing: 'En periodo de prueba', canceled: 'Cancelada', processing: 'Esperando confirmación del proveedor', past_due: 'Pago pendiente', unpaid: 'Pago sin confirmar' };
    root.querySelector('#billing-connection-state').innerHTML = '<p>' + (result.billing ? 'Estado confirmado: <strong>' + esc(billingLabels[result.billing.status] || result.billing.status) + '</strong>' : 'Esta instancia no tiene una suscripción confirmada.') + '</p><p>' + (result.subscriptions ? 'El plan se consulta y contrata en Stripe.' : 'Falta conectar el plan y el proveedor de pagos.') + '</p>';
    root.querySelector('[data-online=subscribe]').disabled = !result.subscriptions;
    root.querySelector('[data-online=billing-portal]').disabled = !result.billing;
    const data = getData(), current = result.booking || { enabled: false, practice: data.settings.practice, start: data.settings.start, end: data.settings.end, weekdays: [1, 2, 3, 4, 5], leadHours: 2, cancelHours: 12, timeZone: data.settings.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone, privacyNotice: data.settings.privacyNotice || '', services: [{ id: uid(), name: 'Consulta de seguimiento', duration: 45, priceCents: 0, depositCents: 0 }] };
    const link = (result.publicOrigin || location.origin) + (result.bookingPath || '/reservar');
    root.querySelector('#booking-configuration').innerHTML = '<div class="booking-link-line"><label>Enlace para tus pacientes<input readonly value="' + esc(link) + '"></label><a class="btn" href="' + esc(link) + '" target="_blank" rel="noopener noreferrer">Abrir agenda de reservas</a></div><form id="online-booking-form" class="security-form" data-track-changes><label class="privacy-checkbox"><input type="checkbox" name="enabled"' + (current.enabled ? ' checked' : '') + '> Permitir reservas con los servicios y horarios de esta página</label><div class="form-row"><label>Nombre visible de la consulta<input name="practice" maxlength="100" required value="' + esc(current.practice) + '"></label><label>Zona horaria<input name="timeZone" value="' + esc(current.timeZone) + '" required></label></div><div class="form-row"><label>Inicio<input name="start" type="time" required value="' + current.start + '"></label><label>Fin<input name="end" type="time" required value="' + current.end + '"></label></div><fieldset class="booking-weekdays"><legend>Días que reciben reservas</legend>' + ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'].map((label, value) => '<label><input type="checkbox" name="weekdays" value="' + value + '"' + (current.weekdays.includes(value) ? ' checked' : '') + '>' + label + '</label>').join('') + '</fieldset><div class="form-row"><label>Anticipación mínima (horas)<input name="leadHours" type="number" min="1" max="168" value="' + current.leadHours + '" required></label><label>Cancelar hasta (horas antes)<input name="cancelHours" type="number" min="0" max="168" value="' + current.cancelHours + '" required></label></div><div id="service-editor">' + current.services.map(serviceRow).join('') + '</div><button type="button" class="btn" id="add-public-service">Agregar otro servicio</button><label>Aviso de privacidad que verá el paciente<textarea name="privacyNotice" minlength="20" maxlength="10000" rows="5" required>' + esc(current.privacyNotice) + '</textarea></label><p class="security-footnote">Solo se publica esta información y los horarios disponibles. Los expedientes y datos de contacto de otros pacientes no se muestran.</p><button class="btn primary" type="submit">Guardar y actualizar la agenda pública</button><p class="security-feedback" role="alert" hidden></p></form>';
    const form = root.querySelector('#online-booking-form'); form.dataset.generation = generation(); prepareForm(form);
    root.querySelector('#add-public-service').addEventListener('click', () => { const initial = form.dataset.initial; root.querySelector('#service-editor').insertAdjacentHTML('beforeend', serviceRow({ id: uid(), name: '', duration: 45, priceCents: 0, depositCents: 0 })); prepareForm(form); form.dataset.initial = initial; });
    root.querySelector('#service-editor').addEventListener('click', event => { const button = event.target.closest('[data-remove-service]'); if (button && form.querySelectorAll('[data-service-row]').length > 1) button.closest('[data-service-row]').remove(); });
    form.addEventListener('submit', async event => {
      event.preventDefault(); event.stopPropagation(); const button = form.querySelector('[type=submit]'); if (button.disabled) return; button.disabled = true;
      try {
        if (!(await requestIdentity('Confirma tu acceso para modificar lo que pueden reservar los pacientes.'))) return;
        const values = new FormData(form);
        const booking = { enabled: values.get('enabled') === 'on', practice: values.get('practice'), timeZone: values.get('timeZone'), start: values.get('start'), end: values.get('end'), weekdays: values.getAll('weekdays').map(Number), leadHours: Number(values.get('leadHours')), cancelHours: Number(values.get('cancelHours')), privacyNotice: values.get('privacyNotice'), services: [...form.querySelectorAll('[data-service-row]')].map(row => ({ id: row.dataset.serviceRow, name: row.querySelector('[name=serviceName]').value, duration: Number(row.querySelector('[name=duration]').value), priceCents: Math.round(Number(row.querySelector('[name=price]').value) * 100), depositCents: Math.round(Number(row.querySelector('[name=deposit]').value) * 100) })) };
        await securityRequest('/api/online/booking', { ...booking, configRevision: result.bookingVersion }); state.booking = booking; await publish();
        await commit(d => { d.settings.timeZone = booking.timeZone; }, 'Configuración de reservas públicas actualizada.', generation());
        const latest = document.querySelector('#booking-configuration'); if (latest) latest.insertAdjacentHTML('afterbegin', '<p class="security-feedback" role="status">Agenda actualizada. El enlace recibirá reservas cuando estén completas las conexiones necesarias.</p>');
      } catch (error) { show(form, error.message, true); }
      finally { if (button.isConnected) button.disabled = false; }
    });
  }).catch(error => { if (root.isConnected) root.querySelector('#online-connections').textContent = error.message; });
  void refreshReservations().catch(error => { if (root.isConnected) root.querySelector('#online-reservations').textContent = error.message; });
}
