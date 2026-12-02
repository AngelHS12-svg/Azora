import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

for (const multiAccount of ['1', '0']) {
  test(`Guía SSR y manifiesto público: contenido sin JavaScript y rutas privadas cerradas (plataforma=${multiAccount})`, { timeout: 15000 }, async () => {
    const parent = path.resolve(os.tmpdir());
    const directory = await mkdtemp(path.join(parent, 'azora-public-test-'));
    const child = fork(new URL('../server.js', import.meta.url), [], {
      windowsHide: true, stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
      env: { ...process.env, PORT: '0', AZORA_DATA_DIR: directory, AZORA_MULTI_ACCOUNT: multiAccount, AZORA_BIND_HOST: '127.0.0.1', PUBLIC_ORIGIN: '', AZORA_BACKUP_DIR: '', AZORA_INTEGRATION_KEY: '', STRIPE_SECRET_KEY: '', STRIPE_WEBHOOK_SECRET: '', RESEND_API_KEY: '', VAPID_PUBLIC_KEY: '', VAPID_PRIVATE_KEY: '', VAPID_SUBJECT: '', TURNSTILE_SITE_KEY: '', TURNSTILE_SECRET_KEY: '' },
    });
    let diagnostic = '';
    child.stderr.on('data', value => { diagnostic += value; });
    try {
      const { port } = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('No inició el servidor aislado: ' + diagnostic)), 7000);
        child.once('message', value => { clearTimeout(timer); resolve(value); });
        child.once('error', error => { clearTimeout(timer); reject(error); });
        child.once('exit', code => { clearTimeout(timer); reject(new Error('Servidor terminó: ' + code + ' ' + diagnostic)); });
      });
      const base = 'http://127.0.0.1:' + port;
      const response = await fetch(base + '/guia');
      assert.equal(response.status, 200);
      assert.match(response.headers.get('content-type'), /text\/html/);
      assert.equal(response.headers.get('x-frame-options'), 'DENY');
      assert.match(response.headers.get('content-security-policy'), /script-src 'self'/);
      assert.equal(response.headers.get('set-cookie'), null);
      const html = await response.text();
      for (const section of ['instalar', 'cuenta', 'jornada', 'sin-conexion', 'respaldo']) assert.ok(html.includes(`id="${section}"`), section);
      assert.match(html, /Servidor en esta computadora/);
      assert.doesNotMatch(html, /<script\b/i);
      assert.equal((await fetch(base + '/guia', { method: 'HEAD' })).status, 200);
      assert.equal((await fetch(base + '/guia', { method: 'HEAD' })).headers.get('content-type'), response.headers.get('content-type'));
      assert.equal((await fetch(base + '/guia', { method: 'POST' })).status, 405);
      const css = await fetch(base + '/guide.css');
      assert.equal(css.status, 200); assert.match(css.headers.get('content-type'), /text\/css/);
      const manifestResponse = await fetch(base + '/manifest.json');
      assert.equal(manifestResponse.status, 200); assert.match(manifestResponse.headers.get('content-type'), /application\/manifest\+json/);
      const manifest = await manifestResponse.json();
      assert.equal(manifest.short_name, 'Azora'); assert.equal(manifest.display, 'standalone');
      for (const icon of manifest.icons) assert.equal((await fetch(new URL(icon.src, base))).status, 200, icon.src);
      assert.equal((await fetch(base + '/api/state')).status, 401);
      for (const privateRoute of ['/public-pages.js', '/data/platform.sqlite', '/.env.local', '/.vercel/project.json']) assert.equal((await fetch(base + privateRoute)).status, 404, privateRoute);
    } finally {
      if (child.exitCode === null && child.signalCode === null) { const ended = once(child, 'exit'); child.kill(); await ended; }
      const target = path.resolve(directory);
      if (path.dirname(target) !== parent || !path.basename(target).startsWith('azora-public-test-')) throw new Error('Ruta temporal inesperada.');
      await rm(target, { recursive: true, force: true });
    }
  });
}
