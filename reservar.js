const main = document.querySelector('#booking-main');
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const money = cents => new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(cents / 100);
const day = value => new Date(value + 'T12:00:00Z').toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
let config, selectedService, selectedDate, selectedTime = '', loadingSlots = 0, challengeToken = '', widgetId, currentReservation;
let requestId = crypto.randomUUID(), privateToken = [...crypto.getRandomValues(new Uint8Array(32))].map(n => n.toString(16).padStart(2, '0')).join('');
async function api(path, value) {
  const endpoint = new URL(path, location.origin), company = new URLSearchParams(location.search).get('consulta');
  if (company) endpoint.searchParams.set('consulta', company);
  const response = await fetch(endpoint, { credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(20000), ...(value ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value) } : {}) });
  const result = await response.json(); if (!response.ok) throw new Error(result.error || 'No se pudo completar la reserva.'); return result;
}
function showError(message) { const box = document.querySelector('#booking-error'); if (box) { box.hidden = false; box.textContent = message; box.focus(); } }
function summary() {
  const service = config.services.find(s => s.id === selectedService);
  document.querySelector('#booking-summary').innerHTML = '<h2>Tu consulta</h2><dl><div><dt>Servicio</dt><dd>' + esc(service?.name || 'Selecciona un servicio') + '</dd></div><div><dt>Duración</dt><dd>' + (service ? service.duration + ' minutos' : 'Se mostrará al elegir') + '</dd></div><div><dt>Fecha</dt><dd>' + (selectedDate ? day(selectedDate) : 'Elige un día') + '</dd></div><div><dt>Horario</dt><dd>' + (selectedTime || 'Selecciona una hora disponible') + '</dd></div></dl>' + (service ? '<div class="summary-total">' + money(service.priceCents) + '</div><p class="booking-fineprint">' + (service.depositCents > 0 ? 'Anticipo disponible: ' + money(service.depositCents) + '. ' + (config.paymentsAvailable ? (config.paymentsMode === 'test' ? 'Modo de prueba: no se cobra dinero real.' : 'El pago se realiza en la página del proveedor.') : 'El pago en línea aún no está habilitado; consulta al profesional.') : 'No se solicita anticipo en línea para este servicio.') + '</p>' : '') + '<p class="booking-fineprint">Horario de la consulta: ' + esc(config.timeZone) + '.<br>Cancelación por Internet hasta ' + config.cancelHours + ' horas antes. Las devoluciones se acuerdan con el profesional.</p>';
}
async function loadSlots() {
  const request = ++loadingSlots, container = document.querySelector('#booking-slots'); selectedTime = ''; summary(); container.textContent = 'Consultando horarios disponibles…';
  try { const { times } = await api('/api/public/slots?date=' + encodeURIComponent(selectedDate) + '&service=' + encodeURIComponent(selectedService)); if (request !== loadingSlots) return; container.innerHTML = times.length ? times.map(time => '<button type="button" data-time="' + time + '" aria-pressed="false">' + time + '</button>').join('') : '<p class="slot-notice">No hay horarios disponibles ese día. Elige otra fecha.</p>'; }
  catch (error) { if (request === loadingSlots) { container.textContent = ''; showError(error.message); } }
}
async function renderForm() {
  selectedService = config.services[0].id; selectedDate = config.today;
  main.innerHTML = '<div class="booking-intro"><p class="booking-eyebrow">' + esc(config.practice) + '</p><h1>Elige el momento de tu próxima consulta.</h1><p>Selecciona un servicio y un horario disponible. Solo pediremos los datos necesarios para registrar tu reserva.</p></div><div class="booking-layout"><div><section class="booking-step"><header><span>1</span><h2>Servicio de la consulta</h2></header><div class="service-list">' + config.services.map((service, index) => '<button class="service-option" type="button" data-service="' + service.id + '" aria-pressed="' + (index === 0) + '"><span><strong>' + esc(service.name) + '</strong><small>' + service.duration + ' minutos</small></span><span class="service-price">' + money(service.priceCents) + '</span></button>').join('') + '</div></section><section class="booking-step"><header><span>2</span><h2>Fecha y horario</h2></header><label>Día de tu consulta<input id="booking-date" type="date" min="' + config.today + '" value="' + selectedDate + '" required></label><p class="slot-notice">Los horarios corresponden a ' + esc(config.timeZone) + '.</p><div id="booking-slots" class="slots" aria-live="polite"></div></section><section class="booking-step"><header><span>3</span><h2>Datos para tu reserva</h2></header><form id="public-booking-form"><label>Nombre completo<input name="name" autocomplete="name" maxlength="120" required></label><div class="contact-row"><label>Teléfono<input name="phone" type="tel" autocomplete="tel" minlength="7" maxlength="40" required></label><label>Correo para confirmación <span>Opcional</span><input name="email" type="email" autocomplete="email" maxlength="150"></label></div><div class="booking-honeypot" aria-hidden="true"><label>Deja este campo vacío<input name="website" tabindex="-1" autocomplete="off"></label></div><details class="privacy-notice"><summary>Aviso de privacidad de la consulta</summary><p>' + esc(config.privacyNotice) + '</p></details><label class="privacy-checkbox"><input name="privacyAccepted" type="checkbox" required><span>Conozco el aviso de privacidad y solicito que se usen mis datos para gestionar esta reserva y su confirmación.</span></label><div id="booking-challenge"></div><p id="booking-error" class="booking-error" role="alert" tabindex="-1" hidden></p><button class="booking-submit" type="submit">Confirmar mi reserva</button><p class="booking-fineprint">El horario se vuelve a comprobar al confirmar. Este formulario no solicita antecedentes ni información clínica.</p></form></section></div><aside id="booking-summary" class="booking-aside"></aside></div>';
  summary(); void loadSlots();
  main.addEventListener('click', event => {
    const service = event.target.closest('[data-service]'), time = event.target.closest('[data-time]');
    if (service) { selectedService = service.dataset.service; main.querySelectorAll('[data-service]').forEach(b => b.setAttribute('aria-pressed', String(b === service))); void loadSlots(); }
    if (time) { selectedTime = time.dataset.time; main.querySelectorAll('[data-time]').forEach(b => b.setAttribute('aria-pressed', String(b === time))); summary(); }
  }, { once: false });
  document.querySelector('#booking-date').addEventListener('change', event => { selectedDate = event.target.value; if (selectedDate) void loadSlots(); });
  document.querySelector('#public-booking-form').addEventListener('submit', async event => {
    event.preventDefault(); const form = event.currentTarget, button = form.querySelector('[type=submit]'); if (button.disabled) return;
    if (!selectedTime) { showError('Selecciona un horario disponible para confirmar.'); return; }
    button.disabled = true; button.textContent = 'Comprobando y registrando tu reserva…';
    try {
      const values = Object.fromEntries(new FormData(form));
      const result = await api('/api/public/reserve', { ...values, privacyAccepted: values.privacyAccepted === 'on', serviceId: selectedService, date: selectedDate, time: selectedTime, requestId, token: privateToken, challengeToken, configVersion: config.configVersion });
      form.reset(); history.replaceState(null, '', '#reserva=' + result.reservation.id + '&clave=' + privateToken); renderReservation(result.reservation, result.emailSent);
    } catch (error) { showError(error.message); if (widgetId !== undefined) { window.turnstile?.reset(widgetId); challengeToken = ''; } button.disabled = false; button.textContent = 'Confirmar mi reserva'; }
  });
  if (config.turnstileSiteKey) {
    const script = document.createElement('script'); script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'; script.async = true;
    script.onload = () => { widgetId = window.turnstile.render('#booking-challenge', { sitekey: config.turnstileSiteKey, action: 'booking', callback: token => { challengeToken = token; }, 'expired-callback': () => { challengeToken = ''; }, 'error-callback': () => showError('No se pudo completar la verificación. Vuelve a intentarlo.') }); };
    script.onerror = () => showError('La verificación de reservas no pudo cargar. Revisa tu conexión.'); document.head.appendChild(script);
  }
}
function renderReservation(row, emailSent) {
  currentReservation = row;
  main.innerHTML = '<section class="booking-confirmation"><p class="booking-eyebrow">' + esc(config?.practice || 'Azora') + '</p><h1>' + (row.status === 'cancelled' ? 'Tu reserva está cancelada.' : 'Tu consulta está reservada.') + '</h1><p>' + (row.status === 'cancelled' ? 'El horario quedó disponible para otra persona. Si habías pagado un anticipo, acuerda cualquier devolución con la consulta.' : 'Conserva tu enlace privado. Con él puedes revisar el estado o cancelar dentro del plazo permitido.') + '</p><dl><div><dt>Servicio</dt><dd>' + esc(row.service) + '</dd></div><div><dt>Día y hora</dt><dd>' + day(row.date) + '<br>' + row.time + ' · ' + esc(row.timeZone) + '</dd></div><div><dt>Duración y costo</dt><dd>' + row.duration + ' minutos · ' + money(row.priceCents) + '</dd></div><div><dt>Anticipo</dt><dd class="booking-state ' + (row.paymentStatus === 'paid' ? '' : 'pending') + '">' + (row.paymentStatus === 'paid' ? money(row.paidCents) + (row.paymentMode === 'test' ? ' simulado · sin dinero real' : ' confirmado por el proveedor') : row.depositCents > 0 ? money(row.depositCents) + ' pendiente' : 'No solicitado') + '</dd></div></dl><p class="booking-fineprint">Referencia: ' + esc(row.id.slice(0, 8).toUpperCase()) + (emailSent ? '<br>Se envió el correo de confirmación.' : '') + '</p><div class="actions"><button type="button" class="booking-button" id="save-booking-link">Guardar confirmación</button><button type="button" class="booking-button secondary" id="refresh-booking">Actualizar estado</button>' + (row.status !== 'cancelled' && row.depositCents > 0 && row.paymentStatus !== 'paid' && config?.paymentsAvailable ? '<button type="button" class="booking-button" id="pay-booking">' + (config.paymentsMode === 'test' ? 'Probar anticipo sin dinero real' : 'Pagar anticipo con Stripe') + '</button>' : '') + (row.status !== 'cancelled' ? '<button type="button" class="booking-button secondary" id="cancel-booking">Cancelar esta reserva</button>' : '') + '</div><p id="booking-error" class="booking-error" role="alert" tabindex="-1" hidden></p><p class="booking-fineprint">Tu enlace permite gestionar la reserva. No lo publiques ni lo compartas con otras personas.</p></section>';
  const credentials = () => ({ id: currentReservation.id, token: privateToken });
  document.querySelector('#save-booking-link').addEventListener('click', () => {
    const text = ['Confirmación de reserva · ' + (config?.practice || 'Azora'), row.service, row.date + ' · ' + row.time + ' · ' + row.timeZone, 'Referencia: ' + row.id, 'Enlace privado: ' + location.href, 'No compartas el enlace: permite cancelar esta reserva.'].join('\n');
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' })), link = document.createElement('a'); link.href = url; link.download = 'azora-reserva-' + row.id.slice(0, 8) + '.txt'; link.click(); setTimeout(() => URL.revokeObjectURL(url), 2000);
  });
  document.querySelector('#refresh-booking').addEventListener('click', async () => { try { renderReservation((await api('/api/public/reservation', credentials())).reservation); } catch (error) { showError(error.message); } });
  document.querySelector('#pay-booking')?.addEventListener('click', async event => { const button = event.currentTarget; button.disabled = true; try { const result = await api('/api/public/checkout', credentials()); const target = new URL(result.url); if (target.protocol !== 'https:' || target.hostname !== 'checkout.stripe.com') throw new Error('El proveedor no devolvió un destino de pago válido.'); location.assign(target.href); } catch (error) { showError(error.message); if (button.isConnected) button.disabled = false; } });
  document.querySelector('#cancel-booking')?.addEventListener('click', event => {
    const button = event.currentTarget;
    if (button.dataset.confirm !== 'yes') { button.dataset.confirm = 'yes'; button.textContent = 'Confirmar cancelación de esta reserva'; showError('Se liberará tu horario. Esta acción no devuelve automáticamente un anticipo. Pulsa de nuevo para confirmar la cancelación.'); return; }
    button.disabled = true; void api('/api/public/cancel', credentials()).then(result => renderReservation(result.reservation)).catch(error => { showError(error.message); button.disabled = false; });
  });
}
async function boot() {
  const params = new URLSearchParams(location.hash.slice(1)), id = params.get('reserva'), token = params.get('clave');
  try {
    if (id && token) {
      privateToken = token;
      try { config = await api('/api/public/booking'); } catch { /* Las reservas existentes se pueden consultar aunque cierre la agenda pública. */ }
      renderReservation((await api('/api/public/reservation', { id, token })).reservation); return;
    }
    config = await api('/api/public/booking'); await renderForm();
  } catch (error) { main.innerHTML = '<section class="booking-unavailable"><p class="booking-eyebrow">RESERVAS DE LA CONSULTA</p><h1>No podemos abrir la agenda en este momento.</h1><p>' + esc(error.message) + '</p><p>Si ya tienes una reserva, utiliza el enlace privado de tu confirmación. Para otras consultas, contacta directamente al profesional.</p><button class="booking-button" id="retry-booking" type="button">Volver a comprobar</button></section>'; document.querySelector('#retry-booking').addEventListener('click', () => void boot()); }
}
void boot();
