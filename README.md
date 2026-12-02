# Azora 1.6

La versión web incorpora un API para Vercel y PostgreSQL en Supabase, con esquema privado, roles limitados, sesiones revocables, MFA, respaldo cifrado, reservas concurrentes y cola de sincronización en segundo plano. El modo local sigue utilizando SQLite con `npm start`. Las cuentas y registros de ambos entornos son independientes.

**Aplicación publicada:** [azora-blush.vercel.app](https://azora-blush.vercel.app). Registro de cliente y empresa abierto con Turnstile. Base privada en Supabase y planificador de avisos activo; el propietario confirmó una notificación recibida con Azora cerrada. Los pagos en línea y el correo transaccional no están habilitados en el API web; sí funcionan los cobros manuales, abonos y comprobantes.

También hay una **edición Android local 1.5.4** con SQLite dentro del teléfono, sin depender de una computadora. Lee [instalación, respaldo y alcance de la APK](ANDROID_LOCAL.md). La edición local no sincroniza entre dispositivos ni recibe reservas remotas. El acceso biométrico opcional de Android se activa por cuenta; consulta [cómo funciona y qué validar antes del lanzamiento](BIOMETRIA_Y_LANZAMIENTO.md).

PWA para una consulta independiente: agenda, pacientes, expedientes y cobros, con trabajo sin conexión. Cada persona puede crear una cuenta de **cliente** o de **empresa/profesional**. Cada empresa tiene su propia consulta; los clientes ven sus propias reservas. La navegación conserva los cuatro destinos de la aplicación y añade centros específicos de protección, privacidad y reservas.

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

- [Cuentas de cliente y empresa y preparación del lanzamiento](CUENTAS_Y_LANZAMIENTO.md).
- [Instalación y traslado entre computadoras](INSTALACION.md).
- [Reporte para el cliente sobre funciones y protección de datos](REPORTE_CLIENTE.md).
- [Despliegue web actual: Vercel y Supabase](DESPLIEGUE_WEB.md).
- [Alternativa de alojamiento propio con SQLite](DESPLIEGUE.md).
- Guía de instalación y primeros pasos en `/guia`: HTML renderizado en el servidor, consultable sin JavaScript. La agenda privada utiliza renderizado en el cliente. El manifiesto también está disponible en `/manifest.json`, con el mismo contenido que `/manifest.webmanifest`.
- [Protecciones, claves y límites](SEGURIDAD.md).
- [Pruebas y evidencia de la entrega](PRUEBAS.md).
- [Revisión inicial y seguimiento de seguridad](REVISION_SEGURIDAD.md).

## Registro y acceso

Entra en /#acceso y usa Crear una cuenta para abrir /#registro. El registro pide el tipo de cuenta; para una empresa también pide el nombre de la consulta. Al iniciar sesión, el servidor determina qué panel corresponde a la cuenta, sin pedir elegir permisos en el login.

- **Empresa o profesional:** su agenda, pacientes, expedientes, cobros, servicios y reservas recibidas.
- **Cliente:** sus citas, búsqueda de consultas publicadas y protección de su cuenta. No accede a los expedientes ni al panel clínico.
- La cuenta anterior se conserva como empresa, con la misma contraseña y los mismos registros. No borres data/ ni crees otra cuenta para recuperar esa consulta.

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

**Alcance web 1.6:** registro protegido, base remota y planificador Push activos. Las integraciones Stripe y Resend del servidor local no equivalen a pagos o correos disponibles en la nube. Los anticipos en modo de prueba no se incorporan como dinero recibido. No hay reembolso automático.

## Primer acceso y datos

Crea tu cuenta desde la pantalla de acceso con una frase privada de 15 a 128 caracteres. No hay credenciales predeterminadas. El correo identifica la cuenta; no se verifica ni permite recuperar expedientes por sí solo.

Guarda la clave privada de recuperación fuera de Azora y separada de tus respaldos. Las instalaciones anteriores conservan sus registros y completan su cifrado al iniciar sesión. Una cuenta antigua puede crear su recuperación desde Configuración → Acceso y respaldos.

Los registros clínicos se cifran antes de guardarse en IndexedDB y en el servidor. En la nube, PostgreSQL conserva la carga cifrada en un esquema privado. En el modo local, la consulta anterior permanece en data/ronda.sqlite; las cuentas nuevas usan data/accounts/ y data/platform.sqlite. Cada consulta conserva 20 revisiones. La clave de datos aleatoria se envuelve mediante la contraseña y una clave de recuperación independiente. La configuración anterior sigue siendo compatible.

Tras iniciar sesión una vez, el mismo navegador puede desbloquear su copia sin servidor. Al reconectar, inicia sesión para reanudar el respaldo. Un conflicto de revisión conserva la copia local para revisarla; no mezcla expedientes automáticamente. Los cambios offline pueden entrar en conflicto con una reserva recibida mientras el servidor estaba disponible.

npm run setup crea .env.local con claves privadas de integración, instalación y VAPID; no sobrescribe un archivo existente. Conserva ese archivo por un medio privado. **No lo subas a GitHub.** Perder su clave de integración afecta a reservas pendientes, MFA y Push, aunque conserves el respaldo clínico.

## Uso por Internet

Se incluyen Dockerfile, Compose y Caddy para una instancia privada con HTTPS y disco persistente. El registro de varias cuentas y las reservas por Internet requieren Turnstile y HTTPS. La clave de instalación se conserva para el modo anterior de compatibilidad. Sigue DESPLIEGUE.md antes de exponer el servidor.

La web usa la dirección gratuita de Vercel indicada arriba y una base de Supabase. Las empresas y clientes tienen cuentas separadas. No hay empleados con permisos dentro de una misma empresa, verificación ni recuperación por correo, borrado remoto de dispositivos ni rotación completa de la clave de datos. Los pagos en línea por empresa requieren una integración propia. La publicación en Google Play sigue pendiente.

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
| platform-store.js, platform-server.js | Registro por tipo, selección de la cuenta y aislamiento de las consultas. |
| client-ui.js, client.css, access-view.js | Portal del cliente y registro público. |
| vault.js, auth-client.js, auth-server.js | Cifrado, acceso, recuperación, sesiones y TOTP. |
| security-ui.js, backup-server.js | Protección y respaldos cifrados. |
| privacy-ui.js | Aviso, política y solicitudes de privacidad. |
| online-server.js, online-ui.js, integrations.js | Reservas, proveedores y recordatorios. |
| reservar.html, reservar.js, reservar.css | Reserva del paciente sin acceso a expedientes. |
| sw.js, manifest.webmanifest | Caché PWA y recepción de Push. |
| tests/ | Pruebas del dominio, API, cifrado e integraciones simuladas. |

Los nombres internos ronda-functional-v1, ronda-backup y ronda.sqlite se conservan para no perder compatibilidad. styles.css es una referencia del boceto. El criterio de diseño se documenta en UX_UI_AZORA.md.
