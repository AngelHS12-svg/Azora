import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createBiometricAutoPrompt } from '../biometric-flow.js';

test('huella automática: una sola vez por apertura, solo para la cuenta recordada y con la pantalla visible', () => {
  const request = createBiometricAutoPrompt(' Persona@Example.test ');
  const ready = { email: 'persona@example.test', available: true, enabled: true, visible: true };
  assert.equal(request({ ...ready, visible: false }), false);
  assert.equal(request({ ...ready, enabled: false }), false);
  assert.equal(request({ ...ready, available: false }), false);
  assert.equal(request({ ...ready, email: 'otra@example.test' }), false);
  assert.equal(request(ready), true);
  assert.equal(request(ready), false, 'Cancelar no debe iniciar un bucle de diálogos.');
  assert.equal(createBiometricAutoPrompt('')(ready), false);
  assert.equal(createBiometricAutoPrompt(ready.email, false)(ready), false);
  assert.equal(createBiometricAutoPrompt(ready.email)(ready), true, 'Una apertura nueva sí puede solicitar huella.');
});
