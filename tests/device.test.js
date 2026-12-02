import { test } from 'node:test';
import assert from 'node:assert/strict';

test('Android: una exportación solo se confirma cuando el selector nativo informa que guardó el archivo', async () => {
  const previous = globalThis.document;
  globalThis.document = { querySelector: () => ({ content: 'android-local' }) };
  try {
    const device = await import('../device.js?native-export-test');
    assert.equal(device.isAndroidLocal, true);
    assert.equal(device.backendAvailable(), true);
    await assert.rejects(device.downloadFile('respaldo.json', '{}'), /Inicia sesión/);
    const requests = []; let checks = 0;
    device.configureDeviceExport(async (path, body) => {
      requests.push({ path, body });
      if (body) return { id: 'ficticio' };
      return { status: ++checks > 1 ? 'saved' : 'pending' };
    });
    await device.downloadFile('respaldo.json', '{"cifrado":true}');
    assert.equal(checks, 2);
    assert.equal(requests[0].body.content, '{"cifrado":true}');
    device.configureDeviceExport(async (path, body) => body ? { id: 'cancelado' } : { status: 'cancelled' });
    await assert.rejects(device.downloadFile('respaldo.json', '{}'), error => error.name === 'AbortError');
    device.configureDeviceExport(async (path, body) => body ? { id: 'error' } : { status: 'failed' });
    await assert.rejects(device.downloadFile('respaldo.json', '{}'), /no pudo guardar/);
  } finally { if (previous === undefined) delete globalThis.document; else globalThis.document = previous; }
});
