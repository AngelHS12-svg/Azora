import { createVault, unlockVault, seal, unseal, SEALED_FORMAT } from './vault.js';
import { configureEncryption, protectLocalRecords, readAccount, saveAccount } from './db.js';
import { validateData } from './domain.js';

let account = null, key = null, csrf = '', onlineSession = false, onUnlock, onLock, busy = false, locking = false;
let lastActivity = Date.now(), hiddenAt = 0;
let accessGeneration = 0;
const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('azora-access') : null;
const $ = selector => document.querySelector(selector);
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export const isUnlocked = () => !!key;
export const accountInfo = () => account && { id: account.id, name: account.name, email: account.email };
export const hasServerSession = () => onlineSession;
async function rawRequest(path, options = {}) {
  const response = await fetch(path, { ...options, credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(15000) });
  let data;
  try { data = await response.json(); } catch { throw new Error('El servidor no respondió como Azora. No se enviaron registros.'); }
  if (!response.ok) { const error = new Error(data.error || 'No se pudo completar la solicitud.'); error.status = response.status; error.code = data.code; throw error; }
  return data;
}
const jsonOptions = (method, value, token = csrf) => ({ method, headers: { 'Content-Type': 'application/json', ...(token ? { 'X-CSRF-Token': token } : {}) }, body: JSON.stringify(value) });
export async function refreshServerSession() {
  if (!key || !navigator.onLine) return false;
  try {
    const session = await rawRequest('/api/auth/session');
    if (session.account.id !== account.id) { onlineSession = false; return false; }
    csrf = session.csrf; onlineSession = true; return true;
  } catch { onlineSession = false; return false; }
}
export async function authenticatedRequest(path, options = {}) {
  if (!key || !onlineSession) throw new Error('La copia local está desbloqueada. Inicia sesión con el servidor disponible para actualizar su respaldo.');
  const context = { key, id: account.id };
  let body;
  if (options.body) {
    body = JSON.parse(options.body);
    if (path === '/api/state' && body.data) body.data = await seal(body.data, context.key, context.id, 'server-data');
  }
  const request = { ...options, headers: { ...options.headers, 'X-CSRF-Token': csrf }, ...(body ? { body: JSON.stringify(body) } : {}) };
  let result;
  try { result = await rawRequest(path, request); }
  catch (error) {
    if (error.status === 403 && await refreshServerSession()) result = await rawRequest(path, { ...request, headers: { ...request.headers, 'X-CSRF-Token': csrf } });
    else { if (error.status === 401) void lockSpace('La sesión del servidor terminó. Vuelve a iniciar sesión.'); throw error; }
  }
  if (result.data) {
    if (result.data.format !== SEALED_FORMAT) throw new Error('El servidor devolvió una copia anterior sin protección. Vuelve a iniciar sesión para cifrarla.');
    result.data = await unseal(result.data, context.key, context.id, 'server-data');
    validateData(result.data);
  }
  return result;
}
async function migrateServer() {
  const task = async () => {
    const migration = await rawRequest('/api/migration');
    for (const [index, record] of migration.records.entries()) {
      $('#auth-progress').textContent = 'Protegiendo copia anterior ' + (index + 1) + ' de ' + migration.records.length + '…';
      const path = '/api/migration/' + record.kind + '/' + record.revision;
      const previous = await rawRequest(path); validateData(previous.data);
      const encrypted = await seal(previous.data, key, account.id, 'server-data');
      await rawRequest(path, jsonOptions('PUT', { data: encrypted }));
    }
    if (migration.records.length) await rawRequest('/api/migration/finish', jsonOptions('POST', {}));
  };
  return navigator.locks ? navigator.locks.request('azora-encrypt-server', task) : task();
}
function errorMessage(message) {
  const target = $('#auth-error'); if (!target) return;
  target.textContent = message; target.hidden = false; target.focus();
}
function renderAccess(setup, serverAvailable, cached, message = '') {
  document.body.classList.add('is-locked');
  document.title = 'Azora · ' + (setup ? 'Crear cuenta propietaria' : 'Acceso a tu consulta');
  $('#auth-screen').innerHTML = '<div class="access-frame"><aside class="access-context"><a href="#hoy" class="access-brand" aria-label="Azora"><svg viewBox="0 0 40 40" aria-hidden="true"><path d="M5 32 17 6h6l12 26h-8l-7-17-7 17Z" fill="currentColor"/><rect x="29" y="5" width="6" height="6" rx="1" fill="#c48454"/></svg><span>azora.</span></a><div><p class="access-eyebrow">ACCESO A LA CONSULTA</p><h1>' + (setup ? 'Configura quién puede abrir este espacio.' : 'La agenda y los expedientes requieren tu acceso.') + '</h1><p>Los registros del navegador y las copias del servidor local se cifran. Tu contraseña permite abrirlos; no se guarda en este dispositivo.</p></div><p class="access-boundary">Una consulta · una cuenta propietaria<br>No es una cuenta en la nube.</p></aside><section class="access-form-region"><div class="access-connection">' + (serverAvailable ? 'Servidor local disponible' : 'Desbloqueo de la copia de este navegador') + '</div><h2>' + (setup ? 'Crear cuenta propietaria' : 'Abrir mi consulta') + '</h2><p class="access-description">' + (setup ? 'Esta cuenta protegerá los registros existentes y los que agregues a partir de ahora.' : 'Usa la contraseña de este espacio para descifrar tu copia local.') + '</p>' + (!serverAvailable ? '<p class="access-notice">El servidor no está disponible. ' + (cached ? 'Puedes trabajar con la copia cifrada que ya existe aquí. El respaldo del servidor se reanudará cuando vuelvas a iniciar sesión con él disponible.' : 'Inicia Azora con npm start para configurar el primer acceso. No se borraron tus registros.') + '</p>' : '') + '<form id="access-form" novalidate><div id="auth-error" class="access-error" tabindex="-1" role="alert" hidden></div>' + (setup ? '<label>Nombre del profesional<input name="name" autocomplete="name" maxlength="120" required></label>' : '') + '<label>Correo de la cuenta<input name="email" type="email" autocomplete="username" maxlength="150" required value="' + escape(cached?.email || '') + '"></label><label>Contraseña<span class="access-password-field"><input name="password" type="password" autocomplete="' + (setup ? 'new-password' : 'current-password') + '" maxlength="128" required><button type="button" id="show-access-password" aria-pressed="false">Mostrar</button></span></label>' + (setup ? '<p class="access-hint">Usa una frase de al menos 15 caracteres. Puede incluir espacios. Guárdala en un gestor de contraseñas.</p><label>Repite la contraseña<input name="confirmation" type="password" autocomplete="new-password" maxlength="128" required></label><label class="access-ack"><input type="checkbox" name="acknowledge" required><span>Entiendo que, si pierdo la contraseña, Azora no podrá descifrar mis datos. No hay recuperación por correo en esta versión.</span></label>' : '<p class="access-hint">El correo identifica la cuenta; esta versión no verifica ni envía correos de recuperación.</p>') + '<button class="access-submit" type="submit"' + (!serverAvailable && !cached ? ' disabled' : '') + '>' + (setup ? 'Crear cuenta y proteger registros' : serverAvailable ? 'Iniciar sesión' : 'Desbloquear copia local') + '</button><p id="auth-progress" role="status"></p></form><button class="access-retry" type="button" id="retry-access">Volver a comprobar el servidor</button><div class="access-help"><strong>Sobre este acceso</strong><p>La clave de descifrado solo se conserva mientras el espacio está abierto. Se bloqueará tras 10 minutos sin actividad o al volver después de un minuto en segundo plano.</p></div></section></div>';
  $('#access-form [name=password]').setAttribute('aria-label', 'Contraseña');
  if (message) errorMessage(message);
  $('#show-access-password').addEventListener('click', event => {
    const showing = event.target.getAttribute('aria-pressed') !== 'true';
    $('#access-form').querySelectorAll('[name=password],[name=confirmation]').forEach(input => { input.type = showing ? 'text' : 'password'; });
    event.target.setAttribute('aria-pressed', String(showing)); event.target.textContent = showing ? 'Ocultar' : 'Mostrar';
  });
  $('#retry-access').addEventListener('click', () => { if (!busy) void showAccess(); });
  $('#access-form').addEventListener('submit', async event => {
    event.preventDefault(); event.stopPropagation();
    if (busy || locking) return;
    const form = event.currentTarget, values = Object.fromEntries(new FormData(form));
    if (!form.elements.email.validity.valid || !values.email.trim()) return errorMessage('Escribe un correo electrónico válido.');
    if (!values.password) return errorMessage('Escribe la contraseña del espacio.');
    if (setup && (!values.name.trim() || [...values.password].length < 15 || values.password !== values.confirmation || values.acknowledge !== 'on')) return errorMessage(!values.name.trim() ? 'Escribe el nombre del profesional.' : values.password !== values.confirmation ? 'Las contraseñas no coinciden.' : values.acknowledge !== 'on' ? 'Confirma que comprendes cómo se recuperan los datos cifrados.' : 'Usa una frase de al menos 15 caracteres.');
    const attempt = accessGeneration;
    busy = true; form.querySelector('[type=submit]').disabled = true;
    $('#auth-error').hidden = true; $('#auth-progress').textContent = setup ? 'Preparando el cifrado…' : 'Comprobando el acceso…';
    try {
      let session, nextKey, nextAccount;
      if (serverAvailable) {
        let config;
        if (setup) { const created = await createVault(values.password); config = created.config; nextKey = created.key; }
        session = await rawRequest('/api/auth/' + (setup ? 'register' : 'login'), jsonOptions('POST', { email: values.email, password: values.password, ...(setup ? { name: values.name, vault: config } : {}) }, ''));
        nextAccount = session.account;
        nextKey ||= await unlockVault(values.password, nextAccount.vault);
      } else {
        if (!cached || values.email.trim().toLowerCase() !== cached.email) throw new Error('El correo o la contraseña no coinciden con la copia de este navegador.');
        nextAccount = cached; nextKey = await unlockVault(values.password, cached.vault);
      }
      form.reset(); values.password = ''; values.confirmation = '';
      if (attempt !== accessGeneration) return;
      account = nextAccount; key = nextKey; csrf = session?.csrf || ''; onlineSession = !!session;
      configureEncryption(key, account.id);
      $('#auth-progress').textContent = 'Protegiendo la copia de este navegador…';
      await protectLocalRecords(); await saveAccount(account);
      if (onlineSession) await migrateServer();
      await onUnlock();
      if (attempt !== accessGeneration || !key) { onLock?.(); return; }
      lastActivity = Date.now(); hiddenAt = 0;
      document.body.classList.remove('is-locked'); $('#auth-screen').replaceChildren();
    } catch (error) {
      key = null; csrf = ''; onlineSession = false; configureEncryption(null);
      onLock?.();
      form.elements.password.value = ''; if (form.elements.confirmation) form.elements.confirmation.value = '';
      errorMessage(error.message); $('#auth-progress').textContent = '';
    } finally { busy = false; if (form.isConnected) form.querySelector('[type=submit]').disabled = !serverAvailable && !cached; }
  });
}
async function showAccess(message = '') {
  let cached;
  try { cached = await readAccount(); } catch { /* El formulario mostrará el error al guardar, sin descartar nada. */ }
  try {
    const status = await rawRequest('/api/auth/status');
    renderAccess(!status.configured, true, cached, message);
  } catch { renderAccess(false, false, cached, message); }
}
export async function lockSpace(message = 'El espacio está bloqueado.', broadcast = true) {
  if (locking) return;
  locking = true;
  accessGeneration++;
  const token = csrf;
  key = null; csrf = ''; onlineSession = false; configureEncryption(null);
  onLock?.(); document.body.classList.add('is-locked');
  if (broadcast) channel?.postMessage('lock');
  try { if (token && broadcast) await rawRequest('/api/auth/logout', jsonOptions('POST', {}, token)); } catch { /* Sin servidor, se retira igualmente la clave de esta sesión local. */ }
  await showAccess(message); locking = false;
}
export async function beginAuthentication(unlocked, locked) {
  onUnlock = unlocked; onLock = locked;
  await showAccess();
}
export async function encryptedBackup(data) {
  if (!key) throw new Error('Desbloquea el espacio para exportar.');
  return { format: 'azora-encrypted-backup', version: 1, account, payload: await seal(data, key, account.id, 'backup') };
}
export async function openBackup(file) {
  if (file.format !== 'azora-encrypted-backup') return file;
  if (file.version !== 1 || !file.account?.vault || file.account.vault.id !== file.account.id) throw new Error('El respaldo protegido no es válido.');
  if (file.account.id === account.id) return unseal(file.payload, key, account.id, 'backup');
  const dialog = $('#backup-password-dialog');
  dialog.innerHTML = '<form id="backup-password-form" class="backup-password-form"><h2>Abrir respaldo de otro espacio</h2><p>Escribe la contraseña con la que se creó este respaldo. La cuenta actual no se modificará.</p><label>Contraseña del respaldo<input name="password" type="password" autocomplete="off" maxlength="128" required></label><p class="access-error" role="alert" hidden></p><div><button type="button" data-backup-cancel>Cancelar</button><button type="submit" class="btn primary">Descifrar respaldo</button></div></form>';
  return new Promise((resolve, reject) => {
    const controller = new AbortController();
    const finish = (value, error) => { controller.abort(); dialog.close(); dialog.replaceChildren(); if (error) reject(error); else resolve(value); };
    dialog.querySelector('[data-backup-cancel]').addEventListener('click', () => finish(null, new Error('Restauración cancelada.')), { signal: controller.signal });
    dialog.addEventListener('cancel', event => { event.preventDefault(); finish(null, new Error('Restauración cancelada.')); }, { signal: controller.signal });
    dialog.querySelector('form').addEventListener('submit', async event => {
      event.preventDefault(); event.stopPropagation(); const form = event.currentTarget, button = form.querySelector('[type=submit]');
      if (button.disabled) return; button.disabled = true;
      try { const backupKey = await unlockVault(form.elements.password.value, file.account.vault); form.reset(); finish(await unseal(file.payload, backupKey, file.account.id, 'backup')); }
      catch (error) { const box = form.querySelector('[role=alert]'); box.hidden = false; box.textContent = error.message; form.elements.password.value = ''; button.disabled = false; }
    }, { signal: controller.signal });
    dialog.showModal(); dialog.querySelector('input').focus();
  });
}
['pointerdown', 'keydown', 'input', 'touchstart'].forEach(name => document.addEventListener(name, () => { lastActivity = Date.now(); }, { passive: true }));
document.addEventListener('visibilitychange', () => {
  if (document.hidden) hiddenAt = Date.now();
  else if (key && hiddenAt && Date.now() - hiddenAt >= 60000) void lockSpace('Se bloqueó el espacio al volver de segundo plano.');
});
window.addEventListener('pageshow', event => { if (event.persisted && key) void lockSpace('Vuelve a abrir el espacio para continuar.'); });
setInterval(() => { if (key && Date.now() - lastActivity >= 10 * 60000) void lockSpace('Se bloqueó el espacio por inactividad.'); }, 10000);
channel?.addEventListener('message', event => { if (event.data === 'lock') void lockSpace('La sesión se cerró desde otra pestaña.', false); });
