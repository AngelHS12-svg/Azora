import { accountInfo, recoveryConfigured, changeAccess, showRecoveryKey, securityRequest, requestIdentity, confirmIdentity, mfaRequest, openBackup, isUnlocked, configureBiometrics } from './auth-client.js';
import { validateData } from './domain.js';
import { isAndroidLocal } from './device.js';

const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const date = value => value ? new Date(value).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' }) : 'Todavía no se ha registrado';
const bytes = value => new Intl.NumberFormat('es-MX', { maximumFractionDigits: 1 }).format((value || 0) / 1024 / 1024) + ' MiB';
const labels = { biometric_enabled: 'Acceso biométrico activado', biometric_disabled: 'Acceso biométrico desactivado', biometric_login: 'Acceso con biometría', owner_created: 'Cuenta propietaria creada', login_accepted: 'Inicio de sesión', login_rejected: 'Intento de acceso rechazado', session_closed: 'Sesión cerrada', sessions_revoked: 'Otras sesiones revocadas', identity_confirmed: 'Identidad confirmada', password_changed: 'Contraseña actualizada', recovery_started: 'Recuperación iniciada', access_recovered: 'Acceso recuperado', recovery_configured: 'Clave de recuperación actualizada', legacy_encrypted: 'Registros anteriores protegidos', external_backup_created: 'Respaldo guardado en la carpeta configurada' };
const feedback = '<p class="security-feedback" role="status" hidden></p>';

export function renderSecurityCenter(data) {
  const account = accountInfo();
  return '<div class="page security-page"><a class="security-back" href="#ajustes" data-section="ajustes">Configuración de la consulta</a><div class="page-heading"><div><p class="overline">PROTECCIÓN DE TU CONSULTA</p><h1>Acceso y respaldos</h1><p class="heading-copy">Recupera tu acceso, controla las sesiones y comprueba tus copias.</p></div><span class="security-owner">' + esc(account?.name) + '<small>' + esc(account?.email) + '</small></span></div><div class="security-summary"><div><strong>Registros cifrados</strong><span>Navegador y servidor de la consulta</span></div><div><strong>' + (recoveryConfigured() ? 'Recuperación configurada' : 'Recuperación pendiente') + '</strong><span>' + (recoveryConfigured() ? 'Con tu clave privada de recuperación' : 'Configúrala antes de olvidar tu contraseña') + '</span></div><div><strong>Bloqueo automático</strong><span>10 minutos sin actividad</span></div></div><div class="security-grid">' +
    '<section class="panel security-card"><div class="security-card-head"><span>ACCESO</span><h2>Cambiar mi contraseña</h2></div><p>Las otras sesiones se cerrarán. Los respaldos anteriores siguen necesitando la contraseña con la que se crearon.</p><form id="change-access-form" class="security-form"><label>Contraseña actual<input type="password" name="currentPassword" autocomplete="current-password" maxlength="128" required></label><label>Nueva contraseña<input type="password" name="newPassword" autocomplete="new-password" minlength="15" maxlength="128" required></label><label>Repite la nueva contraseña<input type="password" name="confirmation" autocomplete="new-password" minlength="15" maxlength="128" required></label><small>Usa una frase privada de al menos 15 caracteres.</small><button class="btn primary" type="submit">Actualizar contraseña</button>' + feedback + '</form></section>' +
    '<section class="panel security-card"><div class="security-card-head"><span>RECUPERACIÓN</span><h2>' + (recoveryConfigured() ? 'Renovar mi clave de recuperación' : 'Crear mi clave de recuperación') + '</h2></div><p>La clave abre una vía de recuperación si olvidas la contraseña. Guárdala por separado; Azora no puede mostrar de nuevo la clave anterior.</p><form id="recovery-key-form" class="security-form"><label>Contraseña actual<input type="password" name="currentPassword" autocomplete="current-password" maxlength="128" required></label><p class="security-caution">Al generar otra clave, la anterior dejará de servir para recuperar el acceso actual.</p><button class="btn" type="submit">' + (recoveryConfigured() ? 'Generar otra clave privada' : 'Crear clave y proteger el acceso') + '</button>' + feedback + '</form></section>' +
    '<section class="panel security-card security-wide"><div class="security-card-head"><span>SESIONES</span><h2>Dónde está abierto el acceso</h2></div><p>Revocar una sesión impide que siga usando el servidor. Las copias que ya se descargaron y el acceso offline requieren conservar la protección del dispositivo.</p><div id="security-sessions" aria-live="polite">Consultando las sesiones del servidor…</div><button class="btn" type="button" data-security="revoke-others">Cerrar las otras sesiones</button>' + feedback + '</section>' +
    '<section class="panel security-card"><div class="security-card-head"><span>COPIAS CIFRADAS</span><h2>Guardar y comprobar un respaldo</h2></div><p>Conserva una copia en una ubicación privada distinta de esta computadora. Comprobar un archivo no reemplaza tus registros.</p><div class="button-group"><button class="btn primary" type="button" data-security="download-backup">Descargar respaldo cifrado</button>' + (typeof window.showSaveFilePicker === 'function' ? '<button class="btn" type="button" data-security="choose-backup">Elegir dónde guardarlo</button>' : '') + '</div><label class="verify-backup-label">Comprobar un archivo de respaldo<input id="verify-backup-file" type="file" accept=".json,application/json"></label><div id="backup-verification" class="verification-result" role="status">' + (data.backupChecks?.verifiedAt ? 'Última comprobación registrada: ' + date(data.backupChecks.verifiedAt) + ' · Se verificó el archivo sin reemplazar los registros.' : 'Selecciona el archivo que guardaste para verificar que puede abrirse.') + '</div>' + feedback + '</section>' +
    '<section class="panel security-card"><div class="security-card-head"><span>RESPALDO PROGRAMADO</span><h2>Copia en otra ubicación</h2></div><div id="external-backup-status">Consultando la configuración de respaldo…</div><button class="btn" type="button" data-security="server-backup">Crear copia ahora</button><p class="security-footnote">La carpeta debe estar en un medio independiente para cubrir pérdida del equipo. Una carpeta del mismo disco no es un respaldo externo.</p>' + feedback + '</section>' +
    '<section class="panel security-card"><div class="security-card-head"><span>ESTE NAVEGADOR</span><h2>Almacenamiento de la copia local</h2></div><div id="storage-information">Comprobando el almacenamiento disponible…</div><button class="btn" type="button" data-security="persist-storage">Solicitar conservación de la copia</button><p class="security-footnote">La conservación reduce ciertos borrados automáticos. El navegador y el usuario todavía pueden eliminar datos; mantén tus respaldos.</p>' + feedback + '</section>' +
    '<section class="panel security-card"><div class="security-card-head"><span>TRATAMIENTO DE DATOS</span><h2>Privacidad y solicitudes</h2></div><p>Registra el aviso de la consulta, su política de conservación y las solicitudes de los pacientes. Las notas se corrigen mediante enmiendas que conservan el original.</p><a class="btn" href="#privacidad" data-section="privacidad">Administrar privacidad</a><p class="security-footnote">Estos registros apoyan tu gestión; el contenido legal debe corresponder a tu actividad profesional.</p></section>' +
    '<section class="panel security-card security-wide"><div class="security-card-head"><span>ACTIVIDAD DE LA CONSULTA</span><h2>Historial de acciones</h2></div><p>Los cambios se registran desde esta versión. El historial local está cifrado con el espacio; no constituye una bitácora externa inmutable.</p><div id="security-activity" class="activity-feed">' + (data.audit?.length ? data.audit.slice(-30).reverse().map(row => '<article><time>' + date(row.at) + '</time><div><strong>' + esc(row.action) + '</strong><small>' + esc(row.actor || 'Cuenta propietaria') + '</small></div></article>').join('') : '<p>Todavía no hay cambios registrados desde esta actualización.</p>') + '</div><details class="access-events"><summary>Eventos de acceso del servidor</summary><div id="security-events">Consultando los eventos de acceso…</div></details></section></div></div>';
}

export function bindSecurityCenter({ exportBackup, commit, refresh }) {
  const root = document.querySelector('.security-page'); if (!root) return;
  const account = accountInfo();
  root.querySelector('.security-grid').insertAdjacentHTML('afterbegin', '<section class="panel security-card" id="mfa-card"><div class="security-card-head"><span>SEGUNDO FACTOR</span><h2>' + (account.mfaEnabled ? 'Aplicación autenticadora activada' : 'Proteger también el inicio de sesión') + '</h2></div><p>' + (account.mfaEnabled ? 'El servidor solicita un código de seis dígitos al iniciar sesión. El desbloqueo de una copia offline sigue dependiendo de su contraseña.' : 'Agrega un código temporal de una aplicación autenticadora para abrir sesiones en el servidor. El QR se genera aquí, sin enviarlo a servicios de imágenes.') + '</p><form id="mfa-form" class="security-form"><label>Contraseña actual<input name="currentPassword" type="password" autocomplete="current-password" maxlength="128" required></label>' + (account.mfaEnabled ? '<label>Código autenticador vigente<input name="totp" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required></label><label class="privacy-checkbox"><input name="acknowledge" type="checkbox" required> Quiero desactivar el segundo factor y cerrar las otras sesiones.</label>' : '') + '<button type="submit" class="btn"' + (!account.mfaAvailable || !recoveryConfigured() ? ' disabled' : '') + '>' + (account.mfaEnabled ? 'Desactivar segundo factor' : 'Configurar mi autenticador') + '</button><p class="security-feedback" role="alert" hidden></p></form>' + (!recoveryConfigured() ? '<p class="security-footnote">Configura primero tu clave de recuperación para poder recuperar acceso si pierdes el autenticador.</p>' : !account.mfaAvailable ? '<p class="security-footnote">El administrador debe completar la protección de las integraciones del servidor antes de activar este factor.</p>' : '') + '<div id="mfa-enrollment"></div></section>');
  if (isAndroidLocal) {
    root.querySelector('#mfa-card').hidden = true;
    root.querySelector('.security-grid').insertAdjacentHTML('afterbegin', '<section class="panel security-card" id="biometric-card"><div class="security-card-head"><span>ACCESO EN ESTE TELÉFONO</span><h2>Entrar con huella o biometría</h2></div><p>Android comprueba tu identidad y protege la clave que abre tus registros. Azora no guarda tu huella ni tu contraseña. Cualquier biometría fuerte registrada en este teléfono puede autorizar el acceso.</p><p id="biometric-state" role="status">Comprobando la disponibilidad…</p><form id="biometric-form" class="security-form"><label>Contraseña de esta cuenta<input name="currentPassword" type="password" autocomplete="current-password" maxlength="128" required></label><button class="btn primary" type="submit" disabled>Activar acceso biométrico</button><p class="security-feedback" role="status" hidden></p></form><p class="security-footnote">Es opcional y solo se activa para esta cuenta en este teléfono. Al cambiar o recuperar la contraseña deberás activarlo de nuevo. Conserva tu clave de recuperación.</p></section>');
    const card = root.querySelector('#biometric-card'), form = card.querySelector('form'), button = form.querySelector('button');
    let enabled = false;
    const reload = async () => {
      const result = await securityRequest('/api/device/biometric/status');
      if (!root.isConnected || !isUnlocked()) return;
      enabled = result.enabled;
      card.querySelector('#biometric-state').textContent = enabled ? 'Acceso biométrico activado para esta cuenta.' : result.available ? 'Listo para activar con el diálogo seguro de Android.' : result.reason;
      button.textContent = enabled ? 'Desactivar acceso biométrico' : 'Activar acceso biométrico';
      button.disabled = !enabled && !result.available;
      form.hidden = !enabled && !result.available;
    };
    form.addEventListener('submit', async event => {
      event.preventDefault(); event.stopPropagation(); if (button.disabled) return;
      button.disabled = true; const feedback = form.querySelector('.security-feedback'); feedback.hidden = true;
      const activating = !enabled;
      try {
        await configureBiometrics(activating, form.elements.currentPassword.value); form.reset();
        await reload(); feedback.hidden = false; feedback.textContent = activating ? 'Acceso activado. Al bloquear o volver a abrir Azora podrás entrar con tu biometría.' : 'Acceso desactivado. Continúa usando tu contraseña.';
      } catch (error) { form.reset(); if (error.name !== 'AbortError') { feedback.hidden = false; feedback.textContent = error.message; } await reload().catch(() => {}); }
    });
    void reload().catch(error => { if (root.isConnected) card.querySelector('#biometric-state').textContent = error.message; });
    root.querySelector('.security-summary>div:first-child span').textContent = 'Almacenamiento privado de este teléfono';
    root.querySelector('#external-backup-status')?.closest('section').setAttribute('hidden', '');
    for (const card of root.querySelectorAll('.security-card')) {
      if (card.querySelector('h2')?.textContent === 'Guardar y comprobar un respaldo') card.querySelector('p').textContent = 'Guarda una copia cifrada fuera de este teléfono. Android te permite elegir la ubicación. Comprobar un archivo no reemplaza tus registros.';
    }
  }
  const show = (element, message, failure = false) => { const box = element.closest('.security-card').querySelector('.security-feedback'); box.hidden = false; box.textContent = message; box.classList.toggle('failure', failure); };
  root.querySelector('#mfa-form').addEventListener('submit', async event => {
    event.preventDefault(); event.stopPropagation(); const form = event.currentTarget, button = form.querySelector('[type=submit]'); if (button.disabled) return; button.disabled = true;
    try {
      const password = form.elements.currentPassword.value;
      if (account.mfaEnabled) { await mfaRequest('disable', { currentPassword: password, totp: form.elements.totp.value }); form.reset(); refresh(); show(document.querySelector('#mfa-form'), 'Segundo factor desactivado. Se cerraron las otras sesiones.'); return; }
      await confirmIdentity(password);
      const enrollment = await mfaRequest('start', { currentPassword: password }); form.reset();
      root.querySelector('#mfa-enrollment').innerHTML = '<div class="mfa-enrollment"><h3>Escanea el QR con tu autenticador</h3><img src="' + enrollment.qr + '" alt="Código QR privado para configurar el segundo factor" width="260" height="260"><details><summary>Introducir la clave manualmente</summary><code>' + esc(enrollment.secret) + '</code></details><p>Esta configuración caduca en cinco minutos. No compartas el QR ni la clave.</p><form id="confirm-mfa-form" class="security-form"><label>Primer código de seis dígitos<input name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required></label><button class="btn primary" type="submit">Confirmar y activar el segundo factor</button></form></div>';
      root.querySelector('#confirm-mfa-form').addEventListener('submit', async e => {
        e.preventDefault(); e.stopPropagation(); const confirmation = e.currentTarget, submit = confirmation.querySelector('[type=submit]'); if (submit.disabled) return; submit.disabled = true;
        try { await mfaRequest('confirm', { code: confirmation.elements.code.value }); root.querySelector('#mfa-enrollment').replaceChildren(); refresh(); show(document.querySelector('#mfa-form'), 'Segundo factor activado. En el próximo inicio de sesión se solicitará el código de tu autenticador.'); }
        catch (error) { show(form, error.message, true); if (submit.isConnected) submit.disabled = false; }
      });
    } catch (error) { show(form, error.message, true); form.elements.currentPassword.value = ''; }
    finally { if (button.isConnected) button.disabled = false; }
  });
  for (const id of ['change-access-form', 'recovery-key-form']) root.querySelector('#' + id).addEventListener('submit', async event => {
    event.preventDefault(); event.stopPropagation(); const form = event.currentTarget, button = form.querySelector('[type=submit]');
    if (button.disabled) return; const values = Object.fromEntries(new FormData(form));
    if (id === 'change-access-form' && values.newPassword !== values.confirmation) { show(form, 'Las nuevas contraseñas no coinciden.', true); return; }
    button.disabled = true;
    try {
      const code = await changeAccess(values.currentPassword, values.newPassword, id === 'recovery-key-form', values.totp);
      form.reset(); values.currentPassword = ''; values.newPassword = ''; values.confirmation = '';
      if (code) await showRecoveryKey(code);
      if (isUnlocked()) { refresh(); show(document.querySelector('#' + id), id === 'change-access-form' ? 'Contraseña actualizada. Se cerraron las otras sesiones.' : 'Clave de recuperación actualizada y acceso protegido.'); }
    } catch (error) { show(form, error.message, true); form.querySelector('[name=currentPassword]').value = ''; }
    finally { if (button.isConnected) button.disabled = false; }
  });
  if (account.mfaEnabled) for (const id of ['change-access-form', 'recovery-key-form']) root.querySelector('#' + id + ' [type=submit]').insertAdjacentHTML('beforebegin', '<label>Código autenticador si se solicita confirmar acceso<input name="totp" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6"></label>');
  root.addEventListener('click', async event => {
    const button = event.target.closest('[data-security]'); if (!button || button.disabled) return;
    button.disabled = true;
    try {
      const action = button.dataset.security;
      if (['download-backup', 'choose-backup'].includes(action)) await exportBackup(action === 'choose-backup');
      if (action === 'revoke-others' || action === 'revoke-session') {
        if (!(await requestIdentity('Confirma tu acceso para cerrar las sesiones seleccionadas del servidor.'))) return;
        await securityRequest('/api/auth/' + (action === 'revoke-others' ? 'revoke-others' : 'revoke'), action === 'revoke-session' ? { sessionId: button.dataset.id } : {});
        show(button, 'Acceso revocado. Las otras sesiones ya no pueden usar el servidor.'); await loadSessions(root);
      }
      if (action === 'server-backup') {
        if (!(await requestIdentity('Confirma tu acceso para crear una copia en la carpeta de respaldo configurada.'))) return;
        const status = await securityRequest('/api/backups/run', {}); showBackupStatus(root, status); show(button, 'Copia cifrada creada: ' + date(status.lastBackup.at));
      }
      if (action === 'persist-storage') {
        if (!navigator.storage?.persist) throw new Error('Este navegador no ofrece una solicitud de conservación. Usa el respaldo cifrado.');
        const granted = await navigator.storage.persist(); await loadStorage(root); show(button, granted ? 'El navegador concedió almacenamiento persistente.' : 'El navegador no concedió persistencia. Mantén una copia fuera del equipo.');
      }
    } catch (error) { if (error.name !== 'AbortError') show(button, error.message, true); }
    finally { if (button.isConnected) button.disabled = false; }
  });
  root.querySelector('#verify-backup-file')?.addEventListener('change', async event => {
    const input = event.currentTarget, file = input.files[0]; if (!file) return;
    try {
      if (file.size > 8 * 1024 * 1024) throw new Error('El archivo supera el límite de 8 MiB.');
      if (!(await requestIdentity('Confirma tu acceso para comprobar el contenido de este respaldo.'))) return;
      const opened = await openBackup(JSON.parse(await file.text()));
      if (opened.format !== 'ronda-backup') throw new Error('El archivo no es un respaldo de Azora.');
      validateData(opened.data);
      await commit(d => { d.backupChecks = { ...(d.backupChecks || {}), verifiedAt: new Date().toISOString(), exportedAt: opened.exportedAt || null }; }, 'Respaldo comprobado sin reemplazar registros.');
      const target = document.querySelector('#backup-verification');
      if (target) target.textContent = 'Archivo válido: ' + opened.data.patients.length + (opened.data.patients.length === 1 ? ' paciente, ' : ' pacientes, ') + opened.data.appointments.length + (opened.data.appointments.length === 1 ? ' cita y ' : ' citas y ') + opened.data.notes.length + (opened.data.notes.length === 1 ? ' nota.' : ' notas.') + ' No se reemplazaron tus registros.';
    } catch (error) { if (input.isConnected) show(input, error.message, true); }
    finally { input.value = ''; }
  });
  void loadSessions(root); if (root.querySelector('#storage-information')) void loadStorage(root);
  if (root.querySelector('#external-backup-status')) void securityRequest('/api/backups/status').then(status => { if (root.isConnected && isUnlocked()) showBackupStatus(root, status); }).catch(error => { if (root.isConnected) root.querySelector('#external-backup-status').textContent = error.message; });
  if (root.querySelector('#security-events')) void securityRequest('/api/auth/events').then(result => { if (root.isConnected && isUnlocked()) root.querySelector('#security-events').innerHTML = result.events.map(row => '<article><time>' + date(row.created_at) + '</time><span>' + esc(labels[row.event] || row.event) + '</span></article>').join(''); }).catch(error => { if (root.isConnected) root.querySelector('#security-events').textContent = error.message; });
}
async function loadSessions(root) {
  try {
    const { sessions } = await securityRequest('/api/auth/sessions'); if (!root.isConnected || !isUnlocked()) return;
    root.querySelector('#security-sessions').innerHTML = sessions.map(row => '<article class="session-row"><div><strong>' + (row.current ? 'Esta sesión' : 'Otra sesión') + '</strong><small>' + esc(row.device) + '</small><span>Abierta: ' + date(row.createdAt) + '<br>Última actividad: ' + date(row.lastActiveAt) + '</span></div>' + (row.current ? '<span class="badge paid">Actual</span>' : '<button type="button" class="btn small" data-security="revoke-session" data-id="' + row.id + '">Revocar acceso</button>') + '</article>').join('');
  } catch (error) { if (root.isConnected) root.querySelector('#security-sessions').textContent = error.message; }
}
function showBackupStatus(root, status) {
  root.querySelector('#external-backup-status').innerHTML = status.configured ? '<p>Destino: <strong>' + esc(status.destination) + '</strong></p><p>Última copia: ' + date(status.lastBackup?.at) + '</p><p>Se comprueban cambios cada 30 minutos mientras el servidor está encendido.</p>' : '<p>No se ha configurado una carpeta de respaldo en el servidor. Puedes descargar y guardar una copia cifrada en una ubicación privada.</p>';
  if (status.lastError) root.querySelector('#external-backup-status').insertAdjacentHTML('beforeend', '<p class="security-caution">' + esc(status.lastError.message) + ' · ' + date(status.lastError.at) + '</p>');
  root.querySelector('[data-security=server-backup]').disabled = !status.configured;
}
async function loadStorage(root) {
  try {
    const estimate = await navigator.storage?.estimate?.(), persisted = await navigator.storage?.persisted?.(); if (!root.isConnected || !isUnlocked()) return;
    root.querySelector('#storage-information').innerHTML = '<p><strong>' + (persisted ? 'Conservación persistente concedida' : 'Almacenamiento administrado por el navegador') + '</strong></p><p>Uso aproximado de este origen: ' + bytes(estimate?.usage) + '<br>Cuota informada: ' + (estimate?.quota ? bytes(estimate.quota) : 'No disponible') + '</p>';
  } catch { if (root.isConnected) root.querySelector('#storage-information').textContent = 'No se pudo consultar la cuota. Conserva un respaldo externo.'; }
}
