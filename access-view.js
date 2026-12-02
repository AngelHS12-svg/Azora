// Presentación de acceso. El servidor determina los permisos de la cuenta.
export function decoratePlatformAccess({ setup, registrationOpen, remote, siteKey, onChallenge }) {
  document.title = setup ? 'Azora · Crear tu cuenta' : 'Azora · Iniciar sesión';
  const form = document.querySelector('#access-form');
  document.querySelector('.access-eyebrow').textContent = 'TU CUENTA EN AZORA';
  document.querySelector('.access-context h1').textContent = setup ? 'Tu consulta o tus próximas citas empiezan aquí.' : 'Un acceso para tus citas y tu consulta.';
  document.querySelector('.access-context>div>p:last-child').textContent = 'Las empresas gestionan su consulta. Los clientes reservan y revisan sus propias citas. Cada cuenta conserva su acceso y sus datos.';
  document.querySelector('.access-boundary').textContent = 'Cuentas de cliente y empresa · Datos separados por consulta';
  document.querySelector('.access-form-region h2').textContent = setup ? 'Crear tu cuenta' : 'Iniciar sesión';
  if(remote) document.querySelector('.access-connection').textContent='Conexión segura con Azora';
  document.querySelector('.access-description').textContent = setup ? 'Elige cómo usarás Azora. Podrás proteger el acceso con tu contraseña y una clave privada de recuperación.' : 'Escribe tu correo y contraseña. Abriremos el espacio que corresponde a tu cuenta.';
  const submit = form.querySelector('[type=submit]');
  if (!document.querySelector('meta[name="azora-edition"][content="android-local"]')) {
    document.querySelector('.access-help').insertAdjacentHTML('beforeend', '<a href="/guia">Instalar Azora y dar los primeros pasos</a>');
  }
  submit.textContent = setup ? 'Crear mi cuenta' : 'Iniciar sesión';
  document.querySelector('#retry-access').insertAdjacentHTML('beforebegin', '<p class="access-switch">' + (setup ? '¿Ya tienes una cuenta? <a href="#acceso">Iniciar sesión</a>' : '¿Primera vez en Azora? <a href="#registro">Crear una cuenta</a>') + '</p>');
  if (setup) {
    const name = form.elements.name;
    name.parentElement.firstChild.textContent = 'Tu nombre';
    form.insertAdjacentHTML('afterbegin', '<fieldset class="account-types"><legend>¿Cómo usarás Azora?</legend><label><input name="role" type="radio" value="client" required><span><strong>Cliente</strong><small>Reservar y revisar mis citas.</small></span></label><label><input name="role" type="radio" value="business" required><span><strong>Empresa o profesional</strong><small>Gestionar mi consulta y sus pacientes.</small></span></label></fieldset>');
    name.parentElement.insertAdjacentHTML('afterend', '<label id="business-name-field" hidden>Nombre de tu consulta o empresa<input name="businessName" autocomplete="organization" maxlength="100" disabled></label>');
    form.addEventListener('change', event => {
      if (event.target.name !== 'role') return;
      const business = event.target.value === 'business', field = document.querySelector('#business-name-field'), input = form.elements.businessName;
      field.hidden = !business; input.disabled = !business; input.required = business;
      submit.textContent = business ? 'Registrar mi empresa' : 'Crear mi cuenta de cliente';
    });
    if (!registrationOpen) { submit.disabled = true; document.querySelector('.access-description').textContent = 'El administrador ha cerrado temporalmente el registro. Si ya tienes cuenta, inicia sesión.'; }
    if (remote) {
      submit.insertAdjacentHTML('beforebegin', '<div id="registration-challenge" aria-label="Verificación del registro"></div>');
      if (siteKey) {
        const script = document.createElement('script');
        script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
        script.async = true;
        script.onload = () => { if (form.isConnected && window.turnstile) window.turnstile.render('#registration-challenge', { sitekey: siteKey, action: 'registration', callback: token => { if (form.isConnected) onChallenge(token); }, 'expired-callback': () => { if (form.isConnected) onChallenge(''); }, 'error-callback': () => { if (form.isConnected) onChallenge(''); } }); };
        document.head.append(script);
      } else { submit.disabled = true; document.querySelector('.access-description').textContent = 'El registro por Internet aún necesita la verificación del servidor. Puedes iniciar sesión con una cuenta existente.'; }
    }
  }
  for (const link of document.querySelectorAll('.access-switch a')) link.addEventListener('click', event => { if (submit.disabled && document.querySelector('#auth-progress')?.textContent) event.preventDefault(); });
}
