export function privatePath(file) {
  const path = file.replaceAll('\\', '/');
  return /(^|\/)(data|backups|exports|downloads|secrets|\.aws|\.codex|\.agents|node_modules)(\/|$)/i.test(path)
    || /(^|\/)(\.vercel|\.supabase)(\/|$)/i.test(path)
    || /(^|\/)supabase\/(\.temp|\.branches)(\/|$)/i.test(path)
    || /(^|\/)id_(rsa|dsa|ecdsa|ed25519)$/i.test(path)
    || /\.env$/i.test(path)
    || /(^|\/)\.env(?:\..*)?$/i.test(path) && !path.endsWith('.env.example')
    || /\.(sqlite(?:3)?(?:-.*)?|db(?:-.*)?|pem|key|p12|pfx|jks|keystore|apk|aab|idsig|zip|7z|docx)$/i.test(path)
    || /(^|\/)android-local\/(build|\.qa)(\/|$)/i.test(path)
    || /(^|\/)(?:.*credentials.*|.*service-account.*)\.json$/i.test(path)
    || /(^|\/)(?:azora-respaldo-.*\.json|azora-movimientos-.*\.csv|azora-(?:comprobante|expediente|reserva|clave-recuperacion).*\.txt|(?:azora|ronda)-.*\.jpg)$/i.test(path);
}

export function secretKinds(text) {
  const rules = [
    ['Token de GitHub', /(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})/],
    ['Clave de AWS', /(?:AKIA|ASIA)[A-Z0-9]{16}/],
    ['Clave de Google', /AIza[0-9A-Za-z_-]{30,}/],
    ['Clave de API', /\bsk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{24,}/],
    ['Clave privada', /-----BEGIN (?:RSA |EC |OPENSSH |ENCRYPTED )?PRIVATE KEY-----/],
    ['Clave de Stripe', /\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}/],
    ['Secreto de webhook', /\bwhsec_[A-Za-z0-9]{16,}/],
    ['Clave de Resend', /\bre_[A-Za-z0-9]{24,}/],
    ['Clave de recuperación de Azora', /\bAZR-(?:[A-F0-9]{8}-){7}[A-F0-9]{8}\b/],
    ['Clave secreta de Supabase', /\bsb_secret_[A-Za-z0-9_-]{20,}/],
    ['Token de administración de Supabase', /\bsbp_[A-Za-z0-9_-]{20,}/],
  ];
  const detected = rules.filter(([, pattern]) => pattern.test(text)).map(([name]) => name);
  for (const match of text.matchAll(/\beyJ[A-Za-z0-9_-]+\.([A-Za-z0-9_-]+)\.[A-Za-z0-9_-]+/g)) {
    try { if (JSON.parse(Buffer.from(match[1], 'base64url').toString('utf8')).role === 'service_role') detected.push('Clave service_role de Supabase'); } catch { /* No es un JWT decodificable. */ }
  }
  return [...new Set(detected)];
}
