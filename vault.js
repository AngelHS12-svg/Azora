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
  if (typeof value !== 'string' || value.length > max || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) throw new Error('El archivo cifrado no es válido.');
  return Uint8Array.from(atob(value), c => c.charCodeAt(0));
}
export function validateVault(config) {
  if (!config || config.version !== 1 || typeof config.id !== 'string' || !/^[a-zA-Z0-9_-]{1,100}$/.test(config.id) || config.iterations !== VAULT_ITERATIONS || fromBase64(config.salt, 100).length !== 32) throw new Error('La configuración del espacio protegido no es válida.');
  validateSealed(config.check, config.id);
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
export async function createVault(password, id = crypto.randomUUID()) {
  const config = { version: 1, id, salt: base64(crypto.getRandomValues(new Uint8Array(32))), iterations: VAULT_ITERATIONS };
  const key = await deriveVaultKey(password, config);
  config.check = await seal({ accountId: id, purpose: 'unlock' }, key, id, 'check');
  return { config, key };
}
export async function unlockVault(password, config) {
  validateVault(config);
  const key = await deriveVaultKey(password, config);
  const check = await unseal(config.check, key, config.id, 'check');
  if (check.accountId !== config.id || check.purpose !== 'unlock') throw new Error('El espacio no pudo desbloquearse.');
  return key;
}
