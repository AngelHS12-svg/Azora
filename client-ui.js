import { accountInfo, securityRequest, isUnlocked } from './auth-client.js';
import { renderSecurityCenter, bindSecurityCenter } from './security-ui.js';
import { isAndroidLocal } from './device.js';

const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const money = value => new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(value / 100);
const date = value => new Date(value + 'T12:00:00').toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long' });
export function startClientPortal() {
  const main = document.querySelector('#main'), desktop = document.querySelector('.workspace-nav'), mobile = document.querySelector('.thumb-nav');
  const originalDesktop = desktop.innerHTML, originalMobile = mobile.innerHTML;
  const controller = new AbortController();
  let generation = 0;
  document.body.classList.add('client-account');
  document.querySelector('#practice-label').textContent = accountInfo().name;
  desktop.innerHTML = '<a href="#mis-citas" data-client-page="mis-citas">Mis citas</a><a href="#buscar-consulta" data-client-page="buscar-consulta">Reservar</a><a href="#mi-cuenta" data-client-page="mi-cuenta">Mi cuenta</a>';
  mobile.innerHTML = '<button type="button" data-client-page="mis-citas">Mis citas</button><button type="button" data-client-page="buscar-consulta">Reservar</button><button type="button" data-client-page="mi-cuenta">Mi cuenta</button>';
  const setConnection = () => { document.querySelector('#sync-copy').textContent = isAndroidLocal ? 'Cuenta local de cliente' : navigator.onLine ? 'Cuenta de cliente' : 'Sin conexión'; };
  async function render(target) {
    if (!isUnlocked()) return;
    const version = ++generation;
    const page = ['mis-citas', 'buscar-consulta', 'mi-cuenta'].includes(target) ? target : 'mis-citas';
    history.replaceState(null, '', '#' + page);
    document.querySelectorAll('[data-client-page]').forEach(link => { const selected = link.dataset.clientPage === page; link.classList.toggle('is-active', selected); if (selected) link.setAttribute('aria-current', 'page'); else link.removeAttribute('aria-current'); });
    setConnection();
    if (page === 'mi-cuenta') {
      document.title = 'Azora · Mi cuenta';
      main.innerHTML = renderSecurityCenter({ audit: [], settings: {} });
      for (const selector of ['#verify-backup-file', '#external-backup-status', '#storage-information', '#security-activity', '[data-section=privacidad]']) main.querySelector(selector)?.closest('section')?.remove();
      main.querySelector('.security-back')?.remove();
      main.querySelector('h1').textContent = 'Protección de mi cuenta';
      main.querySelector('.overline').textContent = 'PROTECCIÓN DE TU CUENTA';
      main.querySelector('.heading-copy').textContent = 'Administra tu contraseña, recuperación y sesiones.';
      main.querySelector('#change-access-form').previousElementSibling.textContent = 'Las otras sesiones del servidor se cerrarán. Usa la nueva contraseña en tus próximos accesos.';
      const summary = main.querySelector('.security-summary>div:first-child'); summary.innerHTML = '<strong>Cuenta de cliente</strong><span>Acceso a tus propias reservas</span>';
      bindSecurityCenter({ getData: () => ({ audit: [] }), refresh: () => void render('mi-cuenta') });
      return;
    }
    const booking = page === 'buscar-consulta';
    if (isAndroidLocal) {
      main.innerHTML = '<div class="page client-page"><div class="page-heading"><div><p class="overline">EDICIÓN ANDROID LOCAL</p><h1>Tu cuenta en este teléfono</h1><p class="heading-copy">El registro y la protección de tu cuenta ya están disponibles.</p></div></div><section class="panel client-empty"><h2>Las reservas entre dispositivos requieren la versión en Internet</h2><p>Esta APK no se conecta a las consultas de otros teléfonos. Para probar agenda, pacientes, expedientes y cobros, cierra esta sesión y registra una cuenta de empresa en este teléfono.</p><a class="btn" href="#mi-cuenta" data-client-page="mi-cuenta">Protección de mi cuenta</a></section></div>';
      return;
    }
    const title = booking ? 'Encuentra tu próxima consulta' : 'Mis citas';
    document.title = 'Azora · ' + (booking ? 'Reservar' : title);
    main.innerHTML = '<div class="page client-page"><div class="page-heading"><div><p class="overline">TU ESPACIO EN AZORA</p><h1>' + title + '</h1><p class="heading-copy">' + (booking ? 'Elige una consulta que haya publicado su disponibilidad.' : 'Reservas realizadas mientras usas tu cuenta. Los expedientes permanecen en la consulta.') + '</p></div>' + (!booking ? '<a class="btn primary" href="#buscar-consulta" data-client-page="buscar-consulta">Reservar una consulta</a>' : '') + '</div>' + (booking ? '<label class="client-search">Buscar consulta<input id="client-company-search" type="search" placeholder="Nombre de la consulta" autocomplete="off"></label>' : '') + '<div id="client-results" aria-live="polite">Consultando ' + (booking ? 'consultas disponibles' : 'tus reservas') + '…</div></div>';
    try {
      const result = await securityRequest(booking ? '/api/client/companies' : '/api/client/reservations');
      if (version !== generation || !isUnlocked()) return;
      const target = main.querySelector('#client-results');
      if (booking) {
        const draw = query => {
          const companies = result.companies.filter(company => company.name.toLocaleLowerCase().includes(query.toLocaleLowerCase()));
          target.innerHTML = companies.length ? '<div class="client-companies">' + companies.map(company => '<article class="panel client-company"><h2>' + esc(company.name) + '</h2><p>Horario de referencia: ' + esc(company.timeZone) + '</p><ul>' + company.services.map(service => '<li><span>' + esc(service.name) + '<small>' + service.duration + ' minutos</small></span><strong>' + money(service.priceCents) + '</strong></li>').join('') + '</ul><a class="btn primary" href="/reservar?consulta=' + encodeURIComponent(company.slug) + '">Consultar horarios</a></article>').join('') + '</div>' : '<section class="panel client-empty"><h2>' + (query ? 'No encontramos esa consulta' : 'Aún no hay consultas con reservas disponibles') + '</h2><p>' + (query ? 'Prueba con otra parte del nombre.' : 'Cuando una empresa publique sus servicios y horarios, podrás reservar aquí. Si ya tienes un enlace de la consulta, también puedes utilizarlo.') + '</p></section>';
        };
        draw(''); main.querySelector('#client-company-search').addEventListener('input', event => draw(event.target.value), { signal: controller.signal });
      } else target.innerHTML = result.reservations.length ? '<section class="panel client-reservations">' + result.reservations.map(row => '<article class="client-reservation"><div><span class="badge ' + (row.status === 'cancelled' ? 'cancelled' : 'pending') + '">' + (row.status === 'cancelled' ? 'Cancelada' : 'Reservada') + '</span><h2>' + esc(row.service) + '</h2><p>' + esc(row.company) + '</p><p><strong>' + date(row.date) + ' · ' + esc(row.time) + '</strong><br>' + row.duration + ' minutos · ' + esc(row.timeZone) + '</p></div><div><p>Costo <strong>' + money(row.priceCents) + '</strong></p>' + (row.paidCents > 0 ? '<p>Anticipo ' + (row.paymentMode === 'test' ? 'de prueba ' : 'confirmado ') + money(row.paidCents) + '</p>' : '') + '<a class="btn" href="' + esc(row.manageUrl) + '">Ver y gestionar reserva</a></div></article>').join('') + '</section>' : '<section class="panel client-empty"><h2>Todavía no tienes reservas en tu cuenta</h2><p>Busca una consulta y elige un horario. Las reservas que hagas con tu sesión abierta aparecerán aquí.</p><a class="btn primary" href="#buscar-consulta" data-client-page="buscar-consulta">Buscar una consulta</a></section>';
    } catch (error) {
      if (version !== generation || !isUnlocked()) return;
      main.querySelector('#client-results').innerHTML = '<section class="panel client-empty"><h2>No pudimos consultar el servidor</h2><p>' + esc(error.message) + '</p><button class="btn" type="button" data-client-retry>Volver a intentar</button></section>';
    }
  }
  document.addEventListener('click', event => {
    const link = event.target.closest('[data-client-page]');
    if (link) { event.preventDefault(); void render(link.dataset.clientPage); }
    if (event.target.closest('[data-client-retry]')) void render(location.hash.slice(1));
  }, { signal: controller.signal });
  window.addEventListener('hashchange', () => void render(location.hash.slice(1)), { signal: controller.signal });
  window.addEventListener('online', () => void render(location.hash.slice(1)), { signal: controller.signal });
  window.addEventListener('offline', setConnection, { signal: controller.signal });
  void render(location.hash.slice(1));
  return () => { generation++; controller.abort(); desktop.innerHTML = originalDesktop; mobile.innerHTML = originalMobile; document.body.classList.remove('client-account'); };
}
