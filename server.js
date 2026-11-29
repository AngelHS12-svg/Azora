// El modo legado se conserva para migraciones y pruebas de compatibilidad 1.4.
await import(process.env.AZORA_MULTI_ACCOUNT === '0' ? './legacy-server.js' : './platform-server.js');
