// Las instrucciones públicas llegan como HTML completo; no leen cuentas ni expedientes.
export function renderGuide({ remote = false } = {}) {
  const edition = remote ? 'Acceso por Internet' : 'Servidor en esta computadora';
  const connection = remote
    ? 'Abre siempre la dirección que te haya proporcionado tu consulta. Las cuentas de una instalación local no se trasladan automáticamente a este sitio.'
    : 'Mantén el servidor de Azora encendido mientras usas esta instalación. La dirección 127.0.0.1 corresponde a esta computadora; no abre su agenda desde otro teléfono.';
  return `<!doctype html>
<html lang="es-MX"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#253e4d">
<meta name="description" content="Cómo instalar Azora, crear tu cuenta y conservar tus citas, expedientes y cobros sin conexión.">
<title>Azora · Instalación y primeros pasos</title>
<link rel="icon" href="/icons/icon.svg" type="image/svg+xml">
<link rel="stylesheet" href="/guide.css">
</head><body>
<a class="skip" href="#contenido">Ir a las instrucciones</a>
<header><a class="brand" href="/" aria-label="Azora, abrir aplicación">azora<span>.</span></a><a class="open" href="/#acceso">Abrir Azora <span aria-hidden="true">↗</span></a></header>
<main id="contenido">
<section class="intro" aria-labelledby="titulo"><p class="eyebrow">INSTALACIÓN Y PRIMEROS PASOS</p>
<h1 id="titulo">Tu próxima jornada<br>empieza aquí.</h1>
<p class="lead">Instala Azora, prepara tu cuenta y aprende qué hacer cuando se interrumpe la conexión.</p>
<p class="edition">${edition}</p><p class="connection">${connection}</p></section>
<nav class="contents" aria-label="En esta guía"><a href="#instalar">01 · Instalar</a><a href="#cuenta">02 · Entrar</a><a href="#jornada">03 · Trabajar</a><a href="#sin-conexion">04 · Sin conexión</a><a href="#respaldo">05 · Conservar tus datos</a></nav>
<section class="chapter" id="instalar"><div class="chapter-label">01 / INSTALAR</div><div><h2>Una ventana propia para tu consulta.</h2><p>La instalación desde el navegador agrega un acceso a Azora. La opción disponible depende de tu navegador y dispositivo.</p>
<div class="instructions"><article><h3>Computadora · Chrome o Edge</h3><ol><li>Abre Azora en el navegador.</li><li>Busca el botón de instalación en la barra de direcciones o la opción de instalar en el menú del navegador.</li><li>Confirma <strong>Instalar</strong> y abre Azora desde su nuevo acceso.</li></ol></article>
<article><h3>Android · Chrome</h3><ol><li>Abre Azora y toca el menú de tres puntos.</li><li>Selecciona <strong>Instalar aplicación</strong> o <strong>Agregar a la pantalla principal</strong>.</li><li>Confirma y busca el icono de Azora en tu teléfono.</li></ol></article>
<article><h3>iPhone o iPad · Safari</h3><ol><li>Abre Azora en Safari.</li><li>Toca <strong>Compartir</strong> y busca <strong>Agregar a inicio</strong>.</li><li>Confirma el nombre y toca <strong>Agregar</strong>.</li></ol></article></div>
<p class="note">Si la opción de instalación no aparece, puedes seguir usando Azora en una pestaña del navegador.</p></div></section>
<section class="chapter" id="cuenta"><div class="chapter-label">02 / TU CUENTA</div><div><h2>Elige el espacio que necesitas.</h2><dl><dt>Empresa o profesional</dt><dd>Crea la consulta donde llevarás la agenda, las fichas de pacientes, las notas y los cobros.</dd><dt>Cliente</dt><dd>Busca consultas que hayan publicado su agenda y revisa tus propias reservas.</dd></dl><p>Usa <a href="/#registro">Crear una cuenta</a>, completa tus datos y elige una contraseña de al menos 15 caracteres. Guarda la clave privada de recuperación que se muestra al terminar.</p><p>En accesos posteriores basta con tu correo y contraseña; Azora abre el espacio correspondiente a tu cuenta.</p></div></section>
<section class="chapter" id="jornada"><div class="chapter-label">03 / TU JORNADA</div><div><h2>De la cita al comprobante.</h2><ol class="workflow"><li><strong>Pacientes.</strong> Registra la ficha de la persona y sus datos de contacto.</li><li><strong>Agenda.</strong> Elige día, hora, servicio y duración; revisa los posibles cruces.</li><li><strong>Atención.</strong> Abre su expediente y agrega la nota de seguimiento.</li><li><strong>Cobros.</strong> Registra el pago o abono y comparte el comprobante cuando lo necesites.</li></ol><p>Desde Configuración puedes preparar los servicios, revisar la protección de tu cuenta y habilitar las reservas públicas cuando el servidor y sus integraciones estén disponibles.</p></div></section>
<section class="chapter" id="sin-conexion"><div class="chapter-label">04 / SIN CONEXIÓN</div><div><h2>Tu copia local puede acompañarte.</h2><p>Abre Azora e inicia sesión con conexión al menos una vez. Después podrás desbloquear la copia cifrada que conserve ese navegador y trabajar con los registros que ya estén allí.</p><p>Revisa el indicador de guardado antes de cerrar. Si hay cambios pendientes, vuelve a abrir Azora al recuperar la conexión e inicia sesión si lo solicita.</p><p class="note">Crear cuentas, consultar horarios públicos y enviar reservas requieren conexión con el servidor. Una reserva no está confirmada hasta que el servidor la acepta. Borrar los datos del navegador elimina su copia local.</p></div></section>
<section class="chapter" id="respaldo"><div class="chapter-label">05 / CONSERVAR TUS DATOS</div><div><h2>Un respaldo y su clave, por separado.</h2><p>Los expedientes se cifran con AES-GCM de 256 bits antes de guardarse en el navegador y respaldarse en el servidor. La contraseña permite abrir la clave de tus registros.</p><ol><li>En <strong>Configuración → Acceso y respaldos</strong>, descarga un respaldo cifrado.</li><li>Conserva el archivo en un lugar privado y la clave de recuperación por separado.</li><li>Usa <strong>Comprobar respaldo</strong> para verificar que puedes abrirlo antes de necesitar una restauración.</li></ol><p>Si pierdes la contraseña y la clave privada de recuperación, Azora no podrá descifrar tus expedientes. Revisa las sesiones abiertas y bloquea el espacio cuando termines.</p></div></section>
</main><footer><span>Azora · Agenda, expedientes y cobros</span><a href="/">Volver a la aplicación</a></footer>
</body></html>`;
}

export function servePublicPage(url, req, res, headers, { remote = false } = {}) {
  if (url.pathname !== '/guia') return false;
  if (!['GET', 'HEAD'].includes(req.method)) {
    res.writeHead(405, { ...headers, Allow: 'GET, HEAD', 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Método no permitido.');
    return true;
  }
  res.writeHead(200, { ...headers, 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
  res.end(req.method === 'HEAD' ? undefined : renderGuide({ remote }));
  return true;
}
