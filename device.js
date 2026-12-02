// La edición Android empaqueta los mismos módulos y declara esta marca en HTML.
export const isAndroidLocal = globalThis.document?.querySelector('meta[name="azora-edition"]')?.content === 'android-local';
export const backendAvailable = () => isAndroidLocal || navigator.onLine;
let exportTransport;
export const configureDeviceExport = transport => { exportTransport = transport; };
export async function downloadFile(name, content, type = 'application/json') {
  if (isAndroidLocal) {
    if (!exportTransport) throw new Error('Inicia sesión para guardar el archivo.');
    const started = await exportTransport('/api/device/export', { name, content, type });
    const deadline = Date.now() + 10 * 60000;
    while (Date.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, 500));
      const result = await exportTransport('/api/device/export-status?id=' + encodeURIComponent(started.id));
      if (result.status === 'saved') return;
      if (result.status === 'cancelled') throw new DOMException('No se guardó el archivo.', 'AbortError');
      if (result.status === 'failed') throw new Error('Android no pudo guardar el archivo. Elige otra ubicación.');
    }
    throw new Error('La selección del archivo terminó. Vuelve a descargarlo.');
  }
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement('a'); link.href = url; link.download = name; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
