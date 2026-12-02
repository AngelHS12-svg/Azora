import net from 'node:net';
export function resolveListenHost(env, publicOrigin) {
  const host = env.AZORA_BIND_HOST || (publicOrigin && (env.IP || env.HOST)) || (publicOrigin ? '0.0.0.0' : '127.0.0.1');
  if (!net.isIP(host) || (!publicOrigin && host !== '127.0.0.1')) throw new Error('El acceso de red requiere PUBLIC_ORIGIN HTTPS y una dirección IP válida del alojamiento.');
  return host;
}
