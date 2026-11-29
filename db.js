import { emptyData, validateData, uid, localDate } from './domain.js';
import { seal, unseal, SEALED_FORMAT } from './vault.js';

const openDB = () => new Promise((resolve, reject) => {
  const request = indexedDB.open('ronda-functional-v1', 1);
  request.onupgradeneeded = () => request.result.createObjectStore('workspace');
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});
let dbPromise;
async function operation(mode, callback) {
  // La apertura se difiere para que boot() pueda mostrar un error recuperable.
  dbPromise ||= openDB();
  const db = await dbPromise;
  return new Promise((resolve, reject) => {
    const tx = db.transaction('workspace', mode);
    const req = callback(tx.objectStore('workspace'));
    tx.oncomplete = () => resolve(req?.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('No se pudo guardar la información.'));
  });
}
let encryption = null;
export function configureEncryption(key, accountId, legacy = true) { encryption = key ? { key, accountId, prefix: legacy ? '' : accountId + '/' } : null; }
function unlocked() { if (!encryption) throw new Error('Desbloquea el espacio antes de acceder a los datos.'); return encryption; }
async function readProtected(name) {
  const context = unlocked();
  const stored = await operation('readonly', store => store.get(context.prefix + name));
  if (!stored) return undefined;
  if (stored.format !== SEALED_FORMAT) throw new Error('La copia anterior necesita protección antes de abrirse.');
  const value = await unseal(stored, context.key, context.accountId, 'local-' + name);
  if (encryption !== context) throw new Error('El espacio se bloqueó durante la lectura.');
  return value;
}
async function saveProtected(name, value) {
  const context = unlocked();
  const stored = await seal(value, context.key, context.accountId, 'local-' + name);
  if (encryption !== context) throw new Error('El espacio se bloqueó antes de guardar.');
  return operation('readwrite', store => store.put(stored, context.prefix + name));
}
export const readWorkspace = () => readProtected('current');
export const saveWorkspace = state => saveProtected('current', state);
export const saveRecovery = state => saveProtected('recovery', state);
export const readRecovery = () => readProtected('recovery');
export const readAccount = () => operation('readonly', store => store.get('account'));
export const saveAccount = account => operation('readwrite', store => store.put(account, 'account'));
export const withWorkspaceLock = task => navigator.locks ? navigator.locks.request('ronda-data-write', task) : task();
export async function protectLocalRecords() {
  const context = unlocked();
  return withWorkspaceLock(async () => {
    for (const name of ['current', 'recovery']) {
      const stored = await operation('readonly', store => store.get(context.prefix + name));
      if (!stored) continue;
      if (stored.format === SEALED_FORMAT) { await unseal(stored, context.key, context.accountId, 'local-' + name); continue; }
      validateData(stored.data);
      await saveProtected(name, stored);
    }
    // Conserva el original cifrado antes de retirar el dato legado sin cifrar.
    if (context.prefix) return;
    let raw;
    try { raw = localStorage.getItem('ronda-appointments-v1'); } catch { return; }
    if (raw) {
      if (!(await operation('readonly', store => store.get('current')))) {
        const initial = migratePrototype();
        await saveProtected('current', { data: initial, revision: 0, dirty: initial.appointments.length > 0, generation: uid(), syncedAt: null });
      }
      await saveProtected('prototype-original', raw);
      localStorage.removeItem('ronda-appointments-v1');
    }
  });
}
export function migratePrototype() {
  const data = emptyData();
  if (encryption?.prefix) return data;
  try {
    const raw = localStorage.getItem('ronda-appointments-v1');
    if (!raw) return data;
    const old = JSON.parse(raw);
    if (!Array.isArray(old)) return data;
    for (const a of old) {
      if (!a || typeof a.client !== 'string' || !a.client.trim() || typeof a.time !== 'string') continue;
      let p = data.patients.find(p => p.name === a.client.trim());
      if (!p) { p = { id: uid(), name: a.client.trim(), phone: '', email: '', birthDate: '', background: '', allergies: '', archived: false }; data.patients.push(p); }
      const priceCents = Math.round(Number(a.price) * 100);
      const appt = { id: uid(), patientId: p.id, date: localDate(), time: a.time, duration: 30, service: a.service || 'Consulta', priceCents, status: a.completed ? 'completed' : 'scheduled' };
      data.appointments.push(appt);
      if (a.status === 'Pagado' && priceCents > 0) data.payments.push({ id: uid(), appointmentId: appt.id, amountCents: priceCents, method: 'Efectivo', reference: 'Migrado del prototipo', createdAt: new Date().toISOString() });
    }
    return validateData(data);
  } catch { return emptyData(); }
}
