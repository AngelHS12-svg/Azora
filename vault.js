// Cifrado autenticado mediante Web Crypto; la clave solo vive en memoria.
export const VAULT_ITERATIONS = 600000;
export const SEALED_FORMAT = 'azora-aes-gcm-v1';
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });
export function base64(bytes) {
  let value = '';
  for (let i = 0; i < bytes.length; i += 8192) value += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(value);
}
export function fromBase64(value, max = 8 * 1024 * 1024) {
  // Evita repetir grupos por cada bloque: las entradas válidas grandes agotaban
  // la pila del motor de expresiones regulares antes de poder descifrarse.
  if (typeof value !== 'string' || value.length > max || value.length % 4 !== 0 || /[^A-Za-z0-9+/=]/.test(value)) throw new Error('El archivo cifrado no es válido.');
  const padding = value.indexOf('=');
  if (padding !== -1 && (padding < value.length - 2 || !/^={1,2}$/.test(value.slice(padding)))) throw new Error('El archivo cifrado no es válido.');
  return Uint8Array.from(atob(value), c => c.charCodeAt(0));
}
export function validateVault(config) {
  if (!config || ![1, 2].includes(config.version) || typeof config.id !== 'string' || !/^[a-zA-Z0-9_-]{1,100}$/.test(config.id) || config.iterations !== VAULT_ITERATIONS || fromBase64(config.salt, 100).length !== 32) throw new Error('La configuración del espacio protegido no es válida.');
  validateSealed(config.check, config.id);
  if (config.version === 2) {
    validateSealed(config.wrappedKey, config.id);
    if (!config.recovery || fromBase64(config.recovery.salt, 100).length !== 32 || !/^[a-f0-9]{64}$/.test(config.recovery.verifier)) throw new Error('La configuración de recuperación no es válida.');
    validateSealed(config.recovery.wrappedKey, config.id);
  }
  return config;
}
export function validateSealed(value, accountId) {
  if (!value || value.format !== SEALED_FORMAT || value.accountId !== accountId || fromBase64(value.iv, 100).length !== 12 || fromBase64(value.ciphertext).length < 16) throw new Error('El registro cifrado no corresponde a este espacio.');
  return value;
}
export async function deriveVaultKey(password, config) {
  if (!crypto.subtle) throw new Error('El cifrado necesita localhost o una conexión HTTPS y un navegador actualizado.');
  if (typeof password !== 'string' || password.length > 128) throw new Error('La contraseña no es válida.');
  const source = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: fromBase64(config.salt, 100), iterations: VAULT_ITERATIONS }, source, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
export async function seal(value, key, accountId, purpose) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: encoder.encode('Azora/v1/' + accountId + '/' + purpose), tagLength: 128 }, key, encoder.encode(JSON.stringify(value)));
  return { format: SEALED_FORMAT, accountId, iv: base64(iv), ciphertext: base64(new Uint8Array(encrypted)) };
}
export async function unseal(value, key, accountId, purpose) {
  validateSealed(value, accountId);
  try {
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromBase64(value.iv, 100), additionalData: encoder.encode('Azora/v1/' + accountId + '/' + purpose), tagLength: 128 }, key, fromBase64(value.ciphertext));
    return JSON.parse(decoder.decode(plain));
  } catch { throw new Error('No se pudo abrir el registro: la contraseña no coincide o el archivo fue alterado.'); }
}
const newSalt = () => base64(crypto.getRandomValues(new Uint8Array(32)));
export const normalizeRecoveryCode = value => String(value || '').trim().toUpperCase().replace(/[\s-]/g, '');
export async function recoveryVerifier(code) {
  const normalized = normalizeRecoveryCode(code);
  if (!/^AZR[A-F0-9]{64}$/.test(normalized)) throw new Error('La clave de recuperación debe tener el formato que descargaste de Azora.');
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(normalized)))].map(n => n.toString(16).padStart(2, '0')).join('');
}
const importDataKey = material => crypto.subtle.importKey('raw', material, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
async function keyMaterial(secret, config, recovery = false) {
  validateVault(config);
  if (recovery) {
    if (config.version !== 2 || await recoveryVerifier(secret) !== config.recovery.verifier) throw new Error('La clave de recuperación no coincide.');
    const wrapping = await deriveVaultKey(normalizeRecoveryCode(secret), { salt: config.recovery.salt });
    return fromBase64(await unseal(config.recovery.wrappedKey, wrapping, config.id, 'key-recovery'), 100);
  }
  if (config.version === 2) {
    const wrapping = await deriveVaultKey(secret, config);
    return fromBase64(await unseal(config.wrappedKey, wrapping, config.id, 'key-password'), 100);
  }
  // El material PBKDF2 legado es idéntico al de deriveKey; se envuelve sin
  // cambiar la clave de datos ni reescribir los expedientes existentes.
  const source = await crypto.subtle.importKey('raw', encoder.encode(secret), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: fromBase64(config.salt, 100), iterations: VAULT_ITERATIONS }, source, 256));
}
async function wrapMaterial(material, password, id, existingRecovery) {
  if (material.length !== 32) throw new Error('La clave de datos no es válida.');
  const config = { version: 2, id, salt: newSalt(), iterations: VAULT_ITERATIONS };
  const key = await importDataKey(material), wrapping = await deriveVaultKey(password, config);
  config.wrappedKey = await seal(base64(material), wrapping, id, 'key-password');
  config.check = await seal({ accountId: id, purpose: 'unlock' }, key, id, 'check');
  let recoveryCode;
  if (existingRecovery) config.recovery = structuredClone(existingRecovery);
  else {
    const hex = [...crypto.getRandomValues(new Uint8Array(32))].map(n => n.toString(16).padStart(2, '0')).join('').toUpperCase();
    recoveryCode = 'AZR-' + hex.match(/.{8}/g).join('-');
    config.recovery = { salt: newSalt(), verifier: await recoveryVerifier(recoveryCode) };
    const recoveryKey = await deriveVaultKey(normalizeRecoveryCode(recoveryCode), { salt: config.recovery.salt });
    config.recovery.wrappedKey = await seal(base64(material), recoveryKey, id, 'key-recovery');
  }
  return { config, key, recoveryCode };
}
export async function createVault(password, id = crypto.randomUUID()) {
  const material = crypto.getRandomValues(new Uint8Array(32));
  try { return await wrapMaterial(material, password, id); } finally { material.fill(0); }
}
export async function rewrapVault(secret, config, newPassword, { recovery = false, renewRecovery = false } = {}) {
  const material = await keyMaterial(secret, config, recovery);
  try {
    const key = await importDataKey(material);
    const check = await unseal(config.check, key, config.id, 'check');
    if (check.accountId !== config.id || check.purpose !== 'unlock') throw new Error('El espacio no pudo desbloquearse.');
    return await wrapMaterial(material, newPassword, config.id, renewRecovery ? null : config.recovery);
  } finally { material.fill(0); }
}
export async function unlockVault(password, config) {
  validateVault(config);
  let key;
  if (config.version === 1) key = await deriveVaultKey(password, config);
  else {
    const material = await keyMaterial(password, config);
    try { key = await importDataKey(material); } finally { material.fill(0); }
  }
  const check = await unseal(config.check, key, config.id, 'check');
  if (check.accountId !== config.id || check.purpose !== 'unlock') throw new Error('El espacio no pudo desbloquearse.');
  return key;
}
// Only accepts the account key returned by a successful native CryptoObject.
// The imported browser key remains non-exportable, like password-based access.
export async function unlockDeviceVault(encoded, config) {
  validateVault(config);
  const material = fromBase64(encoded, 100);
  if (material.length !== 32) throw new Error('La clave biométrica no es válida.');
  let key;
  try { key = await importDataKey(material); } finally { material.fill(0); }
  const check = await unseal(config.check, key, config.id, 'check');
  if (check.accountId !== config.id || check.purpose !== 'unlock') throw new Error('La biometría no corresponde a esta cuenta.');
  return key;
}
