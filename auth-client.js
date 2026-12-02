import { createVault, unlockVault, unlockDeviceVault, rewrapVault, seal, unseal, SEALED_FORMAT } from './vault.js';
import { configureEncryption, protectLocalRecords, readAccount, saveAccount } from './db.js';
import { validateData } from './domain.js';
import { decoratePlatformAccess } from './access-view.js';
import { isAndroidLocal, backendAvailable, configureDeviceExport, downloadFile } from './device.js';
import { createBiometricAutoPrompt } from './biometric-flow.js';
import './state-transport.js';
import './sync-queue.js';

let account = null, key = null, csrf = '', onlineSession = false, onUnlock, onLock, busy = false, locking = false;
let lastActivity = Date.now(), hiddenAt = 0;
let accessGeneration = 0;
let freshUntil = 0;
let accessViewGeneration = 0, registrationChallenge = '', mfaRequested = false, accessEmailHint = '';
let cancelRecoveryPresentation = null, identityPrompt = null;
let automaticBiometricOpening = isAndroidLocal;
const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('azora-access') : null;
const $ = selector => document.querySelector(selector);
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export const isUnlocked = () => !!key;
export const accountInfo = () => account && { id: account.id, name: account.name, email: account.email, mfaEnabled: !!account.mfaEnabled, mfaAvailable: !!account.mfaAvailable, remote: !!account.remote, cloud: !!account.cloud, role: account.role || 'business', businessName: account.businessName || '', companySlug: account.companySlug || null };
export const hasServerSession = () => onlineSession;
export async function stageBackgroundSync(snapshot) {
  if(!key||!account?.cloud||account.role!=='business'||!snapshot.dirty)return;
  const context={key,id:account.id,generation:accessGeneration};
  const body={revision:snapshot.revision,data:await seal(snapshot.data,context.key,context.id,'server-data'),availability:snapshot.data.appointments.map(({id,date,time,duration,status})=>({id,date,time,duration,status})),reminderMinutes:snapshot.data.settings.reminderMinutes,timeZone:snapshot.data.settings.timeZone||Intl.DateTimeFormat().resolvedOptions().timeZone||'America/Mexico_City'};
  if(!key||context.generation!==accessGeneration)return;
  await globalThis.AzoraSyncQueue.put({accountId:context.id,generation:snapshot.generation,body});
  await globalThis.AzoraSyncQueue.schedule().catch(()=>false);
}
export async function backgroundSyncReceipt() {return account?.cloud?globalThis.AzoraSyncQueue.receipt(account.id):null;}
export async function clearBackgroundSyncReceipt(revision) {if(account?.cloud)await globalThis.AzoraSyncQueue.clearReceipt(account.id,revision);}
export async function discardBackgroundSync() {if(account?.cloud)await globalThis.AzoraSyncQueue.remove(account.id);}
export const recoveryConfigured = () => account?.vault.version === 2;
export const hasRecentIdentity = () => isUnlocked() && freshUntil > Date.now();
async function rawRequest(path, options = {}) {
  const response = await fetch(path, { ...options, credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(isAndroidLocal ? 90000 : 15000) });
  let data;
  try { data = await response.json(); } catch { throw new Error('El servidor no respondió como Azora. No se enviaron registros.'); }
  if (!response.ok) { const error = new Error(data.error || 'No se pudo completar la solicitud.'); error.status = response.status; error.code = data.code; throw error; }
  return data;
}
const jsonOptions = (method, value, token = csrf) => ({ method, headers: { 'Content-Type': 'application/json', ...(token ? { 'X-CSRF-Token': token } : {}) }, body: JSON.stringify(value) });
export async function refreshServerSession() {
  if (!key || !backendAvailable()) return false;
  const attempt = accessGeneration;
  try {
    const session = await rawRequest('/api/auth/session');
    if (attempt !== accessGeneration || !key) return false;
    if (session.account.id !== account.id) { onlineSession = false; return false; }
    if (JSON.stringify(session.account.vault) !== JSON.stringify(account.vault)) { void lockSpace('El acceso cambió. Vuelve a abrir la consulta con su contraseña actual.'); return false; }
    csrf = session.csrf; freshUntil = session.freshUntil || 0; onlineSession = true; return true;
  } catch { onlineSession = false; return false; }
}
export async function authenticatedRequest(path, options = {}) {
  if (!key || !onlineSession) throw new Error('La copia local está desbloqueada. Inicia sesión con el servidor disponible para actualizar su respaldo.');
  const context = { key, id: account.id, generation: accessGeneration };
  const requireActive = () => { if (!key || context.generation !== accessGeneration) throw new Error('La consulta se bloqueó antes de completar la operación. Vuelve a iniciar sesión.'); };
  let body;
  if (options.body) {
    body = JSON.parse(options.body);
    if (path === '/api/state' && body.data) {
      body.availability = body.data.appointments.map(({ id, date, time, duration, status }) => ({ id, date, time, duration, status }));
      body.reminderMinutes = body.data.settings.reminderMinutes;
      body.timeZone = body.data.settings.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Mexico_City';
      body.data = await seal(body.data, context.key, context.id, 'server-data');
    }
  }
  const request = { ...options, headers: { ...options.headers, 'X-CSRF-Token': csrf }, ...(body ? { body: JSON.stringify(body) } : {}) };
  delete request.syncGeneration;
  const queued=account.cloud&&path==='/api/state'&&options.method==='PUT'&&body&&options.syncGeneration?{accountId:context.id,generation:options.syncGeneration,body}:null;
  if(queued)await globalThis.AzoraSyncQueue.put(queued);
  const send=()=>account.cloud&&path==='/api/state'&&options.method==='PUT'&&body
    ?globalThis.AzoraStateTransport.send(body,(target,settings)=>{requireActive();return rawRequest(target,{...settings,headers:{...settings.headers,'X-CSRF-Token':csrf}});})
    :rawRequest(path,{...request,headers:{...request.headers,'X-CSRF-Token':csrf}});
  requireActive();
  let result;
  try { result = await send(); }
  catch (error) {
    if (error.status === 403 && await refreshServerSession()) result = await send();
    else { if(queued)void globalThis.AzoraSyncQueue.schedule().catch(()=>false);if (error.status === 401) void lockSpace('La sesión del servidor terminó. Vuelve a iniciar sesión.'); throw error; }
  }
  requireActive();
  if(queued)await globalThis.AzoraSyncQueue.complete(queued,result);
  if (result.data) {
    if (result.data.format !== SEALED_FORMAT) throw new Error('El servidor devolvió una copia anterior sin protección. Vuelve a iniciar sesión para cifrarla.');
    result.data = await unseal(result.data, context.key, context.id, 'server-data');
    requireActive();
    validateData(result.data);
  }
  return result;
}
async function migrateServer() {
  const task = async () => {
    const migration = await rawRequest('/api/migration');
    for (const [index, record] of migration.records.entries()) {
      if ($('#auth-progress')) $('#auth-progress').textContent = 'Protegiendo copia anterior ' + (index + 1) + ' de ' + migration.records.length + '…';
      const path = '/api/migration/' + record.kind + '/' + record.revision;
      const previous = await rawRequest(path); validateData(previous.data);
      const encrypted = await seal(previous.data, key, account.id, 'server-data');
      await rawRequest(path, jsonOptions('PUT', { data: encrypted }));
    }
    if (migration.finishRequired || migration.records.length) await rawRequest('/api/migration/finish', jsonOptions('POST', {}));
  };
  return navigator.locks ? navigator.locks.request('azora-encrypt-server', task) : task();
}
function errorMessage(message) {
  const target = $('#auth-error'); if (!target) return;
  target.textContent = message; target.hidden = false; target.focus();
}
function renderAccess(setup, serverAvailable, cached, message = '', setupTokenRequired = false, requiresTotp = false, remote = false, platform = null) {
  document.body.classList.add('is-locked');
  document.title = 'Azora · ' + (setup ? 'Crear cuenta propietaria' : 'Acceso a tu consulta');
  $('#auth-screen').innerHTML = '<div class="access-frame"><aside class="access-context"><a href="#hoy" class="access-brand" aria-label="Azora"><svg viewBox="0 0 40 40" aria-hidden="true"><path d="M5 32 17 6h6l12 26h-8l-7-17-7 17Z" fill="currentColor"/><rect x="29" y="5" width="6" height="6" rx="1" fill="#c48454"/></svg><span>azora.</span></a><div><p class="access-eyebrow">ACCESO A LA CONSULTA</p><h1>' + (setup ? 'Configura quién puede abrir este espacio.' : 'La agenda y los expedientes requieren tu acceso.') + '</h1><p>Los registros del navegador y las copias del servidor local se cifran. Tu contraseña permite abrirlos; no se guarda en este dispositivo.</p></div><p class="access-boundary">Una consulta · una cuenta propietaria<br>No es una cuenta en la nube.</p></aside><section class="access-form-region"><div class="access-connection">' + (serverAvailable ? 'Servidor local disponible' : 'Desbloqueo de la copia de este navegador') + '</div><h2>' + (setup ? 'Crear cuenta propietaria' : 'Abrir mi consulta') + '</h2><p class="access-description">' + (setup ? 'Esta cuenta protegerá los registros existentes y los que agregues a partir de ahora.' : 'Usa la contraseña de este espacio para descifrar tu copia local.') + '</p>' + (!serverAvailable ? '<p class="access-notice">El servidor no está disponible. ' + (cached ? 'Puedes trabajar con la copia cifrada que ya existe aquí. El respaldo del servidor se reanudará cuando vuelvas a iniciar sesión con él disponible.' : 'Inicia Azora con npm start para configurar el primer acceso. No se borraron tus registros.') + '</p>' : '') + '<form id="access-form" novalidate><div id="auth-error" class="access-error" tabindex="-1" role="alert" hidden></div>' + (setup ? '<label>Nombre del profesional<input name="name" autocomplete="name" maxlength="120" required></label>' : '') + '<label>Correo de la cuenta<input name="email" type="email" autocomplete="username" maxlength="150" required value="' + escape(cached?.email || '') + '"></label><label>Contraseña<span class="access-password-field"><input name="password" type="password" autocomplete="' + (setup ? 'new-password' : 'current-password') + '" maxlength="128" required><button type="button" id="show-access-password" aria-pressed="false">Mostrar</button></span></label>' + (setup ? '<p class="access-hint">Usa una frase de al menos 15 caracteres. Puede incluir espacios. Guárdala en un gestor de contraseñas.</p><label>Repite la contraseña<input name="confirmation" type="password" autocomplete="new-password" maxlength="128" required></label><label class="access-ack"><input type="checkbox" name="acknowledge" required><span>Entiendo que, si pierdo la contraseña, Azora no podrá descifrar mis datos. No hay recuperación por correo en esta versión.</span></label>' : '<p class="access-hint">El correo identifica la cuenta; esta versión no verifica ni envía correos de recuperación.</p>') + '<button class="access-submit" type="submit"' + (!serverAvailable && !cached ? ' disabled' : '') + '>' + (setup ? 'Crear cuenta y proteger registros' : serverAvailable ? 'Iniciar sesión' : 'Desbloquear copia local') + '</button><p id="auth-progress" role="status"></p></form><button class="access-retry" type="button" id="retry-access">Volver a comprobar el servidor</button><div class="access-help"><strong>Sobre este acceso</strong><p>La clave de descifrado solo se conserva mientras el espacio está abierto. Se bloqueará tras 10 minutos sin actividad o al volver después de un minuto en segundo plano.</p></div></section></div>';
  $('#access-form [name=password]').setAttribute('aria-label', 'Contraseña');
  if (remote || cached?.remote) {
    document.querySelector('.access-boundary').textContent = 'Una consulta · una cuenta propietaria. Instancia privada por Internet.';
    if (serverAvailable) document.querySelector('.access-connection').textContent = 'Servidor de tu consulta disponible';
    document.querySelector('.access-context>div>p:last-child').textContent = 'Los registros se cifran en el navegador antes de respaldarse en el servidor de tu consulta. Tu contraseña abre el espacio protegido.';
  }
  if (setupTokenRequired) $('#access-form').insertAdjacentHTML('afterbegin', '<label>Clave de instalación del servidor<input name="setupToken" type="password" autocomplete="off" required maxlength="256"></label>');
  if (!setup && requiresTotp) $('#access-form [type=submit]').insertAdjacentHTML('beforebegin', '<label>Código de tu aplicación autenticadora<input name="totp" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" minlength="6" maxlength="6" required></label>');
  if (setup) $('#access-form .access-ack span').textContent = 'Guardaré la clave de recuperación que Azora mostrará después de crear la cuenta. Sin contraseña ni clave de recuperación no se pueden abrir los registros.';
  registrationChallenge = '';
  if (platform) decoratePlatformAccess({ setup, registrationOpen: platform.registrationOpen, remote, siteKey: platform.turnstileSiteKey, onChallenge: token => { registrationChallenge = token; } });
  if (isAndroidLocal) {
    document.querySelector('.access-connection').textContent = 'Azora en este teléfono · sin servidor externo';
    document.querySelector('.access-context>div>p:last-child').textContent = 'Tu agenda y tus expedientes se guardan cifrados en este teléfono. Puedes trabajar sin Internet ni computadora.';
    document.querySelector('.access-boundary').textContent = 'Edición Android local · No sincroniza con otros dispositivos';
    document.querySelector('.access-description').textContent += ' Las cuentas se crean solo en este teléfono; no son las de tu computadora.';
    if (setup) {
      $('#access-form [type=submit]').insertAdjacentHTML('beforebegin', platform?.biometricHardwareAvailable
        ? '<label class="access-ack"><input type="checkbox" name="enableBiometrics"><span>Quiero entrar con mi huella al abrir Azora. Es opcional; Android me pedirá confirmarla al crear la cuenta.</span></label>'
        : '<p class="access-hint">Puedes crear tu cuenta con contraseña. Para activar huella, configura primero una biometría compatible en los ajustes de Android.</p>');
    }
  }
  if (!setup && serverAvailable) {
    $('#retry-access').insertAdjacentHTML('beforebegin', '<button class="access-retry" id="recover-access" type="button">Recuperar acceso con mi clave</button>');
    $('#recover-access').addEventListener('click', () => { if (!busy) renderRecovery(cached); });
  }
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
    accessEmailHint = values.email?.trim() || '';
    if (!form.elements.email.validity.valid || !values.email.trim()) return errorMessage('Escribe un correo electrónico válido.');
    if (!values.password) return errorMessage('Escribe la contraseña del espacio.');
    if (setup && platform && (!['business', 'client'].includes(values.role) || (values.role === 'business' && !values.businessName?.trim()))) return errorMessage(!values.role ? 'Elige una cuenta de cliente o de empresa.' : 'Escribe el nombre de tu consulta o empresa.');
    if (setup && (!values.name.trim() || [...values.password].length < 15 || values.password !== values.confirmation || values.acknowledge !== 'on')) return errorMessage(!values.name.trim() ? 'Escribe el nombre del profesional.' : values.password !== values.confirmation ? 'Las contraseñas no coinciden.' : values.acknowledge !== 'on' ? 'Confirma que comprendes cómo se recuperan los datos cifrados.' : 'Usa una frase de al menos 15 caracteres.');
    const attempt = accessGeneration;
    busy = true; form.querySelector('[type=submit]').disabled = true;
    $('#auth-error').hidden = true; $('#auth-progress').textContent = setup ? 'Preparando el cifrado…' : 'Comprobando el acceso…';
    try {
      let session, nextKey, nextAccount, recoveryCode;
      if (serverAvailable) {
        let config;
        if (setup) { const created = await createVault(values.password); config = created.config; nextKey = created.key; recoveryCode = created.recoveryCode; }
        session = await rawRequest('/api/auth/' + (setup ? 'register' : 'login'), jsonOptions('POST', { email: values.email, password: values.password, totp: values.totp, ...(isAndroidLocal ? { enableBiometrics: values.enableBiometrics === 'on' } : {}), ...(setup ? { name: values.name, vault: config, setupToken: values.setupToken || '', ...(platform ? { role: values.role, businessName: values.businessName || '', challengeToken: registrationChallenge } : {}) } : {}) }, ''));
        nextAccount = session.account;
        nextKey ||= await unlockVault(values.password, nextAccount.vault);
      } else {
        if (!cached || values.email.trim().toLowerCase() !== cached.email) throw new Error('El correo o la contraseña no coinciden con la copia de este navegador.');
        nextAccount = cached; nextKey = await unlockVault(values.password, cached.vault);
      }
      form.reset(); values.password = ''; values.confirmation = ''; values.setupToken = ''; values.totp = '';
      if (attempt !== accessGeneration) return;
      channel?.postMessage('lock');
      account = nextAccount; key = nextKey; csrf = session?.csrf || ''; freshUntil = session?.freshUntil || Date.now() + 5 * 60000; onlineSession = !!session;
      configureEncryption(key, account.id, account.legacy !== false);
      let biometricNotice = session?.biometricError || '';
      if (session?.biometricOperation) {
        const accessResult = setup ? 'Cuenta creada.' : 'Sesión iniciada.';
        $('#auth-progress').textContent = accessResult + ' Confirma tu huella en el diálogo de Android…';
        try { await awaitBiometric(session.biometricOperation, true); biometricNotice = 'Huella activada. Al abrir Azora se solicitará automáticamente para esta cuenta.'; }
        catch (error) { biometricNotice = error.name === 'AbortError' ? accessResult + ' La huella quedó sin activar; puedes hacerlo después en Acceso y respaldos.' : accessResult + ' No se activó la huella: ' + error.message; }
      }
      if (recoveryCode) await presentRecoveryCode(recoveryCode, biometricNotice);
      if (attempt !== accessGeneration || !key) return;
      if ($('#auth-progress')) $('#auth-progress').textContent = 'Protegiendo la copia de este navegador…';
      await protectLocalRecords(); await saveAccount(account);
      if (onlineSession && account.role !== 'client') await migrateServer();
      if (attempt !== accessGeneration || !key) return;
      await onUnlock();
      if (attempt !== accessGeneration || !key) { onLock?.(); return; }
      lastActivity = Date.now(); hiddenAt = 0;
      document.body.classList.remove('is-locked'); $('#auth-screen').replaceChildren();
      if (biometricNotice && !recoveryCode) document.querySelector('#main')?.insertAdjacentHTML('afterbegin', '<p class="access-notice" role="status">' + escape(biometricNotice) + '</p>');
    } catch (error) {
      if (attempt !== accessGeneration) return;
      if (error.code === 'MFA_REQUIRED') mfaRequested = true;
      key = null; csrf = ''; onlineSession = false; configureEncryption(null);
      onLock?.();
      form.elements.password.value = ''; if (form.elements.confirmation) form.elements.confirmation.value = '';
      await showAccess(error.message);
    } finally { busy = false; if (form.isConnected) form.querySelector('[type=submit]').disabled = (!serverAvailable && !cached) || !!(setup && platform && (!platform.registrationOpen || (remote && !platform.turnstileSiteKey))); }
  });
}
async function showAccess(message = '') {
  const view = ++accessViewGeneration;
  let cached;
  try { cached = await readAccount(); } catch { /* El formulario mostrará el error al guardar, sin descartar nada. */ }
  try {
    const status = await rawRequest('/api/auth/status');
    let rememberedEmail = cached?.email || '';
    if (isAndroidLocal && !rememberedEmail && !accessEmailHint) {
      try { rememberedEmail = (await rawRequest('/api/device/biometric/last')).email || ''; } catch { /* Password access stays available. */ }
    }
    if (view !== accessViewGeneration) return;
    const setup = status.platform ? location.hash === '#registro' : !status.configured;
    renderAccess(setup, true, cached, message, status.setupTokenRequired, status.requiresTotp || mfaRequested, status.remote, status.platform ? status : null);
    $('#access-form').elements.email.value = setup ? accessEmailHint : accessEmailHint || rememberedEmail;
    if (isAndroidLocal && !setup) {
      const automatic = automaticBiometricOpening && !message && !accessEmailHint;
      automaticBiometricOpening = false;
      bindBiometricAccess(automatic);
    } else automaticBiometricOpening = false;
  } catch { if (view === accessViewGeneration) renderAccess(false, false, cached, message); }
}
export async function lockSpace(message = 'El espacio está bloqueado.', broadcast = true) {
  if (locking) return;
  locking = true;
  accessGeneration++;
  cancelRecoveryPresentation?.();
  const identityDialog = $('#identity-dialog');
  if (identityDialog?.open) identityDialog.dispatchEvent(new Event('cancel', { cancelable: true }));
  const token = csrf;
  key = null; csrf = ''; freshUntil = 0; onlineSession = false; configureEncryption(null);
  onLock?.(); document.body.classList.add('is-locked');
  if (broadcast) channel?.postMessage('lock');
  try { if (token && broadcast) await rawRequest('/api/auth/logout', jsonOptions('POST', {}, token)); } catch { /* Sin servidor, se retira igualmente la clave de esta sesión local. */ }
  await showAccess(message); locking = false;
}
export async function beginAuthentication(unlocked, locked) {
  onUnlock = unlocked; onLock = locked;
  configureDeviceExport(securityRequest);
  await showAccess();
}
function presentRecoveryCode(code, notice = '') {
  return new Promise(resolve => {
    cancelRecoveryPresentation = () => { code = ''; cancelRecoveryPresentation = null; resolve(false); };
    $('#auth-screen').innerHTML = '<section class="recovery-sheet"><a class="access-brand" href="#hoy">azora.</a><p class="access-eyebrow">RECUPERACIÓN DE TU CUENTA</p><h1>Guarda esta clave fuera de Azora.</h1><p>Permite recuperar el acceso sin perder los registros si olvidas la contraseña. Quien tenga esta clave puede recuperar tu cuenta. No la envíes por chat ni la guardes junto con tus respaldos.</p><label>Clave de recuperación<textarea id="recovery-code" readonly spellcheck="false">' + escape(code) + '</textarea></label><button type="button" class="btn" id="download-recovery-code">Descargar mi clave</button><label class="access-ack"><input type="checkbox" id="saved-recovery-code"> Ya guardé mi clave en un lugar privado.</label><button type="button" class="access-submit" id="finish-recovery-code" disabled>Continuar a mi cuenta</button></section>';
    if (notice) $('#auth-screen .recovery-sheet h1').insertAdjacentHTML('afterend', '<p class="access-notice" role="status">' + escape(notice) + '</p>');
    $('#download-recovery-code').addEventListener('click', async event => {
      const button = event.currentTarget; button.disabled = true;
      try { await downloadFile('azora-clave-recuperacion.txt', 'Azora · Clave privada de recuperación\nCuenta: ' + account.email + '\n\n' + code + '\n\nGuárdala separada de tus respaldos. No la subas a GitHub.\n', 'text/plain'); }
      catch (error) { if (error.name !== 'AbortError') button.textContent = error.message; }
      finally { if (button.isConnected) button.disabled = false; }
    });
    $('#saved-recovery-code').addEventListener('change', event => { $('#finish-recovery-code').disabled = !event.target.checked; });
    $('#finish-recovery-code').addEventListener('click', () => { $('#auth-screen').replaceChildren(); code = ''; cancelRecoveryPresentation = null; resolve(true); });
  });
}
function renderRecovery(cached) {
  $('#auth-screen').innerHTML = '<section class="recovery-sheet"><a class="access-brand" href="#hoy">azora.</a><h1>Recuperar mi cuenta</h1><p>Necesitas la clave privada que guardaste al configurar la recuperación. El correo por sí solo no permite abrir expedientes.</p><form id="access-recovery-form"><label>Correo de la cuenta<input name="email" type="email" autocomplete="username" required value="' + escape(cached?.email || '') + '"></label><label>Clave de recuperación<textarea name="code" autocomplete="off" spellcheck="false" required></textarea></label><label>Nueva contraseña<input name="password" type="password" minlength="15" maxlength="128" autocomplete="new-password" required></label><label>Repite la nueva contraseña<input name="confirmation" type="password" minlength="15" maxlength="128" autocomplete="new-password" required></label><p class="access-error" role="alert" hidden></p><button class="access-submit" type="submit">Recuperar acceso y proteger la cuenta</button></form><button class="access-retry" id="cancel-recovery" type="button">Volver al inicio de sesión</button></section>';
  $('#cancel-recovery').addEventListener('click', () => { accessGeneration++; void showAccess(); });
  $('#access-recovery-form').addEventListener('submit', async event => {
    event.preventDefault(); event.stopPropagation(); const form = event.currentTarget, button = form.querySelector('[type=submit]'), errorBox = form.querySelector('[role=alert]');
    if (button.disabled) return;
    const values = Object.fromEntries(new FormData(form));
    if (values.password !== values.confirmation) { errorBox.hidden = false; errorBox.textContent = 'Las contraseñas no coinciden.'; return; }
    button.disabled = true; const attempt = accessGeneration;
    try {
      const started = await rawRequest('/api/auth/recovery/start', jsonOptions('POST', { email: values.email, code: values.code }, ''));
      if (attempt !== accessGeneration) return;
      const next = await rewrapVault(values.code, started.account.vault, values.password, { recovery: true, renewRecovery: true });
      if (attempt !== accessGeneration) return;
      const session = await rawRequest('/api/auth/recovery/finish', jsonOptions('POST', { ticket: started.ticket, newPassword: values.password, vault: next.config }, ''));
      form.reset(); values.code = ''; values.password = ''; values.confirmation = '';
      if (attempt !== accessGeneration) return;
      account = session.account; key = next.key; csrf = session.csrf; onlineSession = true; freshUntil = session.freshUntil;
      configureEncryption(key, account.id, account.legacy !== false); channel?.postMessage('lock'); await presentRecoveryCode(next.recoveryCode);
      if (attempt !== accessGeneration || !key) return;
      await protectLocalRecords(); await saveAccount(account);
      if (account.role !== 'client') await migrateServer(); await onUnlock();
      if (attempt !== accessGeneration || !key) { onLock?.(); return; }
      lastActivity = Date.now(); hiddenAt = 0; document.body.classList.remove('is-locked'); $('#auth-screen').replaceChildren();
    } catch (error) {
      if (attempt !== accessGeneration) return;
      if (key) { key = null; csrf = ''; onlineSession = false; configureEncryption(null); onLock?.(); await showAccess(error.message); }
      else { errorBox.hidden = false; errorBox.textContent = error.message; }
    }
    finally { values.code = ''; values.password = ''; values.confirmation = ''; if (button.isConnected) button.disabled = false; }
  });
}
export async function confirmIdentity(password, totp = '') {
  if (!key) throw new Error('Abre tu consulta para continuar.');
  const attempt = accessGeneration;
  await unlockVault(password, account.vault);
  if (attempt !== accessGeneration || !key) throw new Error('El acceso se bloqueó. Vuelve a iniciar sesión.');
  if (onlineSession) {
    const result = await rawRequest('/api/auth/reauth', jsonOptions('POST', { currentPassword: password, totp }));
    if (attempt !== accessGeneration || !key) throw new Error('El acceso se bloqueó. Vuelve a iniciar sesión.');
    freshUntil = result.freshUntil;
  } else freshUntil = Date.now() + 5 * 60000;
  return true;
}
export async function changeAccess(currentPassword, newPassword, renewRecovery = false, totp = '') {
  if (!key || !onlineSession) throw new Error('Inicia sesión con el servidor disponible para actualizar el acceso.');
  const attempt = accessGeneration;
  const next = await rewrapVault(currentPassword, account.vault, newPassword || currentPassword, { renewRecovery });
  if (attempt !== accessGeneration || !key) throw new Error('El acceso se bloqueó. Vuelve a iniciar sesión.');
  const session = await rawRequest('/api/auth/' + (newPassword ? 'password' : 'recovery-key'), jsonOptions('POST', { currentPassword, totp, ...(newPassword ? { newPassword } : {}), vault: next.config }));
  if (attempt !== accessGeneration || !key) throw new Error('El acceso se bloqueó. Usa tu contraseña actualizada para iniciar sesión.');
  account = session.account; key = next.key; csrf = session.csrf; freshUntil = session.freshUntil;
  configureEncryption(key, account.id, account.legacy !== false); await saveAccount(account); channel?.postMessage('lock');
  return next.recoveryCode || null;
}
export async function showRecoveryKey(code) {
  document.body.classList.add('is-locked'); await presentRecoveryCode(code); if (key) document.body.classList.remove('is-locked');
}
export function requestIdentity(reason) {
  if (hasRecentIdentity()) return Promise.resolve(true);
  if (identityPrompt) return identityPrompt;
  const dialog = $('#identity-dialog');
  identityPrompt = new Promise(resolve => {
    const controller = new AbortController();
    const finish = accepted => { controller.abort(); dialog.close(); dialog.replaceChildren(); identityPrompt = null; resolve(accepted); };
    dialog.innerHTML = '<form id="identity-form" class="backup-password-form"><h2>Confirma tu identidad</h2><p>' + escape(reason) + '</p><label>Contraseña de tu consulta<input name="password" type="password" autocomplete="current-password" maxlength="128" required></label><p role="alert" class="access-error" hidden></p><div><button type="button" data-cancel-identity>Cancelar</button><button class="btn primary" type="submit">Confirmar y continuar</button></div></form>';
    if (account.mfaEnabled && onlineSession) dialog.querySelector('[role=alert]').insertAdjacentHTML('beforebegin', '<label>Código autenticador<input name="totp" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required></label>');
    dialog.querySelector('[data-cancel-identity]').addEventListener('click', () => finish(false), { signal: controller.signal });
    dialog.addEventListener('cancel', event => { event.preventDefault(); finish(false); }, { signal: controller.signal });
    dialog.querySelector('form').addEventListener('submit', async event => {
      event.preventDefault(); event.stopPropagation(); const form = event.currentTarget, button = form.querySelector('[type=submit]');
      if (button.disabled) return; button.disabled = true;
      try { await confirmIdentity(form.elements.password.value, form.elements.totp?.value); form.reset(); if (isUnlocked()) finish(true); }
      catch (error) { const box = form.querySelector('[role=alert]'); box.textContent = error.message; box.hidden = false; form.elements.password.value = ''; button.disabled = false; }
    }, { signal: controller.signal });
    dialog.showModal(); dialog.querySelector('input').focus();
  });
  return identityPrompt;
}
export async function securityRequest(path, body) {
  if (!key || !onlineSession) throw new Error('Esta operación necesita el servidor y una sesión activa.');
  return authenticatedRequest(path, body === undefined ? {} : jsonOptions('POST', body));
}
async function awaitBiometric(operation, authenticated = false) {
  const generation = accessGeneration;
  const deadline = Date.now() + 120000;
  while (Date.now() < deadline) {
    if (generation !== accessGeneration) throw new Error('El acceso cambió. Vuelve a iniciar sesión.');
    await new Promise(resolve => setTimeout(resolve, 400));
    const result = authenticated
      ? await securityRequest('/api/device/biometric/result', { operation })
      : await rawRequest('/api/device/biometric/result', jsonOptions('POST', { operation }, ''));
    if (result.status === 'pending') continue;
    if (result.status === 'cancelled') throw new DOMException('Comprobación cancelada.', 'AbortError');
    if (!['ready', 'enabled'].includes(result.status)) throw new Error((result.error || 'No se pudo comprobar tu biometría. Usa tu contraseña.') + (result.code ? ' (' + result.code + ')' : ''));
    return result;
  }
  throw new Error('La comprobación terminó. Vuelve a intentarlo.');
}
function bindBiometricAccess(automatic = false) {
  const form = $('#access-form');
  form.querySelector('[type=submit]').insertAdjacentHTML('beforebegin', '<button type="button" class="access-submit" id="biometric-login" hidden>Entrar con biometría</button><p class="access-hint" id="biometric-access-hint">Puedes activar tu huella después de entrar, en Acceso y respaldos.</p>');
  const button = $('#biometric-login'), hint = $('#biometric-access-hint'); let hintVersion = 0;
  hint.insertAdjacentHTML('afterend', '<label class="access-ack" id="biometric-enable-on-login" hidden><input type="checkbox" name="enableBiometrics"><span>Activar huella después de entrar con mi contraseña. La próxima vez se solicitará al abrir Azora.</span></label>');
  const choice = $('#biometric-enable-on-login');
  const automaticPrompt = createBiometricAutoPrompt(form.elements.email.value, automatic);
  const refreshHint = async () => {
    const version = ++hintVersion, email = form.elements.email.value.trim();
    button.hidden = true;
    choice.hidden = true; form.elements.enableBiometrics.checked = false;
    if (!email || !form.elements.email.validity.valid) return;
    try {
      const result = await rawRequest('/api/device/biometric/hint', jsonOptions('POST', { email }, ''));
      if (version !== hintVersion || !button.isConnected) return;
      button.hidden = !result.enabled || !result.available;
      choice.hidden = result.enabled || !result.available;
      hint.textContent = result.enabled && result.available ? 'Usa la huella o biometría fuerte configurada en este teléfono, o escribe tu contraseña.' : result.reason || 'Activa tu huella en Acceso y respaldos después de entrar con tu contraseña.';
      if (automaticPrompt({ ...result, email, visible: !document.hidden }) && !busy && !locking) button.click();
    } catch (error) { if (button.isConnected) hint.textContent = 'No se pudo comprobar el acceso con huella. Puedes entrar con contraseña. ' + error.message; }
  };
  form.elements.email.addEventListener('change', refreshHint);
  form.elements.email.addEventListener('input', () => { hintVersion++; button.hidden = true; choice.hidden = true; form.elements.enableBiometrics.checked = false; });
  void refreshHint();
  const visibleAgain = () => { if (document.hidden) return; document.removeEventListener('visibilitychange', visibleAgain); if (form.isConnected) void refreshHint(); };
  if (document.hidden && automatic) document.addEventListener('visibilitychange', visibleAgain);
  button.addEventListener('click', async () => {
    if (busy || locking) return;
    const attempt = accessGeneration; busy = true; button.disabled = true;
    form.querySelector('[type=submit]').disabled = true;
    $('#auth-error').hidden = true; $('#auth-progress').textContent = 'Confirma el acceso en el diálogo de Android…';
    try {
      const started = await rawRequest('/api/device/biometric/login', jsonOptions('POST', { email: form.elements.email.value.trim() }, ''));
      const session = await awaitBiometric(started.operation);
      let nextKey;
      try { nextKey = await unlockDeviceVault(session.material, session.account.vault); } finally { session.material = ''; }
      if (attempt !== accessGeneration) return;
      account = session.account; key = nextKey; csrf = session.csrf; onlineSession = true; freshUntil = 0;
      channel?.postMessage('lock'); configureEncryption(key, account.id, account.legacy !== false);
      await protectLocalRecords(); await saveAccount(account);
      if (account.role !== 'client') await migrateServer();
      if (attempt !== accessGeneration || !key) return;
      await onUnlock();
      if (attempt !== accessGeneration || !key) { onLock?.(); return; }
      lastActivity = Date.now(); hiddenAt = 0;
      document.body.classList.remove('is-locked'); $('#auth-screen').replaceChildren();
    } catch (error) {
      if (attempt !== accessGeneration) return;
      if (key) { key = null; csrf = ''; onlineSession = false; configureEncryption(null); onLock?.(); }
      if (error.name !== 'AbortError') errorMessage(error.message);
    } finally {
      busy = false;
      if (button.isConnected) { button.disabled = false; form.querySelector('[type=submit]').disabled = false; $('#auth-progress').textContent = ''; }
    }
  });
}
export async function configureBiometrics(enable, currentPassword) {
  if (!isAndroidLocal) throw new Error('Esta función pertenece a la aplicación Android.');
  const result = await securityRequest('/api/device/biometric/' + (enable ? 'enable' : 'disable'), { currentPassword });
  if (enable) await awaitBiometric(result.operation, true);
}
export async function mfaRequest(action, body) {
  const attempt = accessGeneration;
  const result = await securityRequest('/api/auth/mfa/' + action, body);
  if (attempt !== accessGeneration || !key) throw new Error('El acceso se bloqueó. Vuelve a iniciar sesión.');
  if (result.account) { account = result.account; csrf = result.csrf; freshUntil = result.freshUntil; await saveAccount(account); channel?.postMessage('lock'); }
  return result;
}
export async function encryptedBackup(data) {
  if (!key) throw new Error('Desbloquea el espacio para exportar.');
  if (!hasRecentIdentity()) { const error = new Error('Confirma tu contraseña antes de exportar.'); error.code = 'REAUTH_REQUIRED'; throw error; }
  return { format: 'azora-encrypted-backup', version: 1, account, payload: await seal(data, key, account.id, 'backup') };
}
export async function openBackup(file) {
  if (file.format !== 'azora-encrypted-backup') return file;
  if (![1, 2].includes(file.version) || !file.account?.vault || file.account.vault.id !== file.account.id) throw new Error('El respaldo protegido no es válido.');
  const decode = async backupKey => { const opened = await unseal(file.payload, backupKey, file.account.id, file.version === 2 ? 'server-data' : 'backup'); return file.version === 2 ? { format: 'ronda-backup', exportedAt: file.exportedAt, data: opened } : opened; };
  if (file.account.id === account.id) return decode(key);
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
      try { const backupKey = await unlockVault(form.elements.password.value, file.account.vault); form.reset(); finish(await decode(backupKey)); }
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
window.addEventListener('azora-background', () => { if (isAndroidLocal && key) void lockSpace('Confirma tu acceso al volver a Azora.'); });
setInterval(() => { if (key && Date.now() - lastActivity >= 10 * 60000) void lockSpace('Se bloqueó el espacio por inactividad.'); }, 10000);
channel?.addEventListener('message', event => { if (event.data === 'lock') void lockSpace('La sesión se cerró desde otra pestaña.', false); });
window.addEventListener('hashchange', () => { if (!key && !busy && !locking && ['#acceso', '#registro'].includes(location.hash)) { if (location.hash === '#registro') { accessEmailHint = ''; mfaRequested = false; } void showAccess(); } });
