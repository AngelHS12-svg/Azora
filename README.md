# Azora 1.4

PWA para una consulta independiente: agenda, pacientes, expedientes y cobros, con trabajo sin conexión. Una instalación tiene **una cuenta propietaria**. La navegación conserva los cuatro destinos de la aplicación y añade centros específicos de protección, privacidad y reservas.

## Iniciar en esta computadora

Requiere Node.js 24 y npm. Desde la carpeta del proyecto:

~~~powershell
npm.cmd ci
npm.cmd run setup
npm.cmd run check
npm.cmd start
~~~

Abre **[http://127.0.0.1:4187/](http://127.0.0.1:4187/)**. También puedes usar Iniciar-Azora.cmd después de instalar las dependencias. Mantén la terminal abierta y detén tu servidor con Ctrl+C. No uses Live Server ni abras index.html directamente.

El modo local escucha en 127.0.0.1. Usa siempre la misma dirección y perfil del navegador. Clonar el código no copia pacientes, contraseñas ni configuración privada.

- [Instalación y traslado entre computadoras](INSTALACION.md).
- [Reporte para el cliente sobre funciones y protección de datos](REPORTE_CLIENTE.md).
- [Preparar la versión en Internet y conectar proveedores](DESPLIEGUE.md).
- [Protecciones, claves y límites](SEGURIDAD.md).
- [Pruebas y evidencia de la entrega](PRUEBAS.md).
- [Revisión inicial y seguimiento de seguridad](REVISION_SEGURIDAD.md).

## Funciones

- Agenda diaria y semanal, duración, horario, cruces, reprogramación, llegada, atención y cancelación.
- Pacientes, contacto, antecedentes, archivo y reactivación.
- Notas de seguimiento y enmiendas con motivo que conservan el texto original y su autor.
- Abonos, liquidación, anulaciones con motivo y comprobantes; importes en centavos enteros.
- Exportación por paciente, movimientos CSV y respaldo JSON cifrado.
- Aviso de privacidad, fecha de entrega y solicitudes de acceso, rectificación, cancelación u oposición con seguimiento.
- Contraseña, recuperación mediante clave privada, segundo factor TOTP, sesiones y revocación.
- Comprobación de respaldos sin restaurar, copias programadas a una carpeta configurada y estado del almacenamiento del navegador.
- Reserva pública con servicios y precios reales de la consulta, disponibilidad y cancelación mediante enlace privado. La propietaria revisa la asociación con una ficha antes de incorporar la reserva.
- Integraciones opcionales: anticipos y suscripción mediante Stripe, correo mediante Resend y recordatorios Web Push genéricos con la aplicación cerrada.
- PWA instalable, caché de interfaz e IndexedDB cifrado para trabajar offline. La reserva pública requiere servidor disponible.

**La integración está implementada; los proveedores no están activados en esta entrega.** Introducir claves no demuestra que un servicio haya sido verificado. Los anticipos de Stripe en modo de prueba se identifican y no se incorporan como dinero recibido. No hay reembolso automático.

## Primer acceso y datos

Crea tu cuenta desde la pantalla de acceso con una frase privada de 15 a 128 caracteres. No hay credenciales predeterminadas. El correo identifica la cuenta; no se verifica ni permite recuperar expedientes por sí solo.

Guarda la clave privada de recuperación fuera de Azora y separada de tus respaldos. Las instalaciones anteriores conservan sus registros y completan su cifrado al iniciar sesión. Una cuenta antigua puede crear su recuperación desde Configuración → Acceso y respaldos.

Los registros clínicos se cifran antes de guardarse en IndexedDB y SQLite. La base está en data/ronda.sqlite y conserva 20 revisiones. El cifrado nuevo usa una clave de datos aleatoria envuelta por la contraseña y por una clave de recuperación independiente. La configuración anterior sigue siendo compatible.

Tras iniciar sesión una vez, el mismo navegador puede desbloquear su copia sin servidor. Al reconectar, inicia sesión para reanudar el respaldo. Un conflicto de revisión conserva la copia local para revisarla; no mezcla expedientes automáticamente. Los cambios offline pueden entrar en conflicto con una reserva recibida mientras el servidor estaba disponible.

npm run setup crea .env.local con claves privadas de integración, instalación y VAPID; no sobrescribe un archivo existente. Conserva ese archivo por un medio privado. **No lo subas a GitHub.** Perder su clave de integración afecta a reservas pendientes, MFA y Push, aunque conserves el respaldo clínico.

## Uso por Internet

Se incluyen Dockerfile, Compose y Caddy para una instancia privada con HTTPS y disco persistente. La instalación pública exige una clave de instalación para crear la primera cuenta y Turnstile para aceptar reservas. Sigue DESPLIEGUE.md antes de exponer el servidor.

No se ha contratado hosting, configurado un dominio ni publicado esta instalación. No hay organizaciones, personal con roles, múltiples consultas en una base, recuperación por correo, borrado remoto de dispositivos ni rotación completa de la clave de datos.

## Validación

~~~powershell
npm.cmd run check
npm.cmd run audit:dependencies
~~~

Las pruebas usan datos ficticios y bases separadas. El escaneo de credenciales es preventivo y no constituye una auditoría completa. Para inspeccionar también el historial local: node scripts/security-check.mjs --history.

## Archivos principales

| Archivo | Responsabilidad |
| --- | --- |
| app.js, ronda.css, index.html | Agenda, expedientes, cobros y navegación adaptable. |
| domain.js, workspace.js, db.js | Reglas, revisiones, guardado y migración local. |
| vault.js, auth-client.js, auth-server.js | Cifrado, acceso, recuperación, sesiones y TOTP. |
| security-ui.js, backup-server.js | Protección y respaldos cifrados. |
| privacy-ui.js | Aviso, política y solicitudes de privacidad. |
| online-server.js, online-ui.js, integrations.js | Reservas, proveedores y recordatorios. |
| reservar.html, reservar.js, reservar.css | Reserva del paciente sin acceso a expedientes. |
| sw.js, manifest.webmanifest | Caché PWA y recepción de Push. |
| tests/ | Pruebas del dominio, API, cifrado e integraciones simuladas. |

Los nombres internos ronda-functional-v1, ronda-backup y ronda.sqlite se conservan para no perder compatibilidad. styles.css es una referencia del boceto. El criterio de diseño se documenta en UX_UI_AZORA.md.
