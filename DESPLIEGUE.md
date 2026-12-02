# Alternativa: alojamiento propio con SQLite

Esta guía conserva la alternativa de Azora 1.5 con Docker, Caddy y disco persistente. No describe la web actual: **Azora 1.6 ya está publicada en Vercel y Supabase**, según [DESPLIEGUE_WEB.md](DESPLIEGUE_WEB.md). Los estados de proveedores de esta guía corresponden solo a una nueva instancia autogestionada con SQLite.

El servidor permite cuentas de cliente y empresa. Cada empresa tiene una consulta independiente y los clientes consultan solo sus reservas. No incluye empleados con permisos dentro de una misma empresa. Usa primero una instancia de pruebas con registros ficticios y claves de prueba.

Antes de publicar esta versión, revisa [CUENTAS_Y_LANZAMIENTO.md](CUENTAS_Y_LANZAMIENTO.md). El registro público requiere HTTPS y Turnstile. Puedes cerrarlo con AZORA_REGISTRATION_OPEN=0. Las empresas nuevas no reutilizan las claves Stripe de la consulta anterior; los pagos por empresa siguen pendientes de una integración propia.

## 1. Cuentas y requisitos

| Recurso | Para qué se necesita | Estado de esta entrega |
| --- | --- | --- |
| Servidor con Node 24 o Docker y disco persistente | API, SQLite, tareas y archivos | Configuración preparada; hosting pendiente. |
| Dominio y HTTPS | Acceso remoto y cookies seguras | Pendientes. |
| Turnstile | Protección de reservas públicas | Integrado; claves pendientes. |
| Stripe | Anticipos y suscripción opcional | Checkout y webhook implementados; cuenta y claves pendientes. |
| Resend y dominio remitente | Confirmación de reserva por correo | Integrado; verificación del dominio y claves pendientes. |
| VAPID y contacto válido | Recordatorios Web Push | Par local generado; contacto y activación del dispositivo pendientes. |
| Ubicación independiente de copias | Recuperación ante pérdida del servidor | Debe configurarse y probarse. |

El costo depende de los servicios elegidos. No uses disco efímero para SQLite. Por ejemplo, [Render documenta que su sistema de archivos normal es efímero y que los discos persistentes requieren un servicio de pago](https://render.com/docs/disks). Revisa el costo antes de contratar.

## 2. Configuración privada

En el servidor de destino, instala las dependencias y ejecuta setup una vez:

~~~sh
npm ci --omit=dev
npm run setup
~~~

Edita .env.local de forma privada. No pegues claves en chats, Git, incidencias ni capturas. No ejecutes comandos que impriman todo el entorno.

| Variable | Parámetro |
| --- | --- |
| PORT | 4187 en la configuración de contenedores. |
| AZORA_DOMAIN | Tu dominio sin protocolo ni rutas, para Compose/Caddy. |
| PUBLIC_ORIGIN | https:// seguido del mismo dominio, sin rutas. Compose lo establece a partir de AZORA_DOMAIN. |
| AZORA_SETUP_TOKEN | Clave aleatoria generada por setup; protege la creación de la primera cuenta pública. |
| AZORA_INTEGRATION_KEY | 32 bytes en base64, generados por setup; conservar para abrir contactos, MFA y Push. |
| AZORA_DATA_DIR | /app/data en Docker; debe ser persistente. |
| AZORA_BACKUP_DIR | Carpeta privada escribible dentro del servidor o contenedor; requiere montaje si debe salir del contenedor. |
| VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY | Par generado por setup; conservar el mismo par entre reinicios. |
| VAPID_SUBJECT | Contacto válido del responsable, como mailto con tu correo. |
| TURNSTILE_SITE_KEY / TURNSTILE_SECRET_KEY | Par del widget de tu dominio. |
| STRIPE_SECRET_KEY / STRIPE_WEBHOOK_SECRET | Claves del mismo entorno de Stripe, primero pruebas. |
| STRIPE_PRICE_ID | Precio recurrente para el plan opcional de la consulta. No se necesita para un anticipo puntual. |
| RESEND_API_KEY / MAIL_FROM | Acceso y remitente del dominio verificado en Resend. |

Las variables ya definidas en el sistema prevalecen sobre .env.local al iniciar con npm start. Nunca reemplaces la clave de integración o el par VAPID de una instalación existente con valores nuevos para intentar resolver un fallo.

Respalda data/ y .env.local mediante un proceso privado y consistente. El JSON clínico descargable no es un respaldo de todas las tablas operativas del servidor. Perder .env.local puede inutilizar los secretos TOTP, los contactos de reservas y los dispositivos Push existentes.

## 3. HTTPS con Docker Compose y Caddy

Se incluyen Dockerfile, compose.yaml y Caddyfile. La imagen usa Node 24 y un usuario sin privilegios; .dockerignore excluye secretos, datos y exportaciones. En esta computadora no hay Docker: **no se construyó la imagen ni se ejecutó Compose durante esta entrega**.

En un servidor que controles:

1. Instala Docker desde su fuente oficial y configura el dominio para que apunte al servidor.
2. Prepara .env.local y una copia privada de recuperación. Revisa las condiciones y costos del proveedor.
3. Permite el tráfico público de los puertos 80 y 443 para Caddy. El puerto de Node debe permanecer privado; no lo publiques con ports en Compose.
4. Valida la configuración sin imprimir secretos y construye:

~~~sh
docker compose --env-file .env.local config --quiet
docker compose --env-file .env.local up --build -d
~~~

Caddy usa el dominio para HTTPS automático. Conserva sus volúmenes de certificados y configuración. [Su documentación explica los requisitos de DNS, puertos y persistencia](https://caddyserver.com/docs/automatic-https).

Los volúmenes azora-data, caddy-data y caddy-config sobreviven a reinicios. **No ejecutes down -v en una instalación con datos**: elimina los volúmenes. Una copia en otro volumen del mismo servidor no cubre pérdida de ese servidor.

Para respaldos programados, monta un destino privado en el contenedor, asigna permisos al usuario node y define AZORA_BACKUP_DIR con la ruta interna. No pongas una ruta de Windows dentro de un contenedor Linux esperando que aparezca automáticamente. Prueba Crear copia ahora y verifica la lectura del archivo antes de confiar en el horario automático.

Si eliges otra plataforma, configura las mismas variables, un disco persistente y un único proceso que escriba SQLite. Mantén un servidor activo para recordatorios; una función efímera o varias réplicas con bases independientes no equivalen a esta arquitectura.

## 4. Primera cuenta y acceso

Abre el dominio HTTPS. En el registro normal elige Cliente o Empresa/profesional. AZORA_SETUP_TOKEN corresponde a la configuración del modo anterior de compatibilidad, no al registro público de cuentas nuevas. Guarda la clave de recuperación fuera de la aplicación, separada de respaldos y claves del servidor. Configura el autenticador TOTP desde Acceso y respaldos.

No hay usuarios ni contraseñas predeterminados. No hay recuperación por correo. No crees una nueva cuenta ni borres la base para recuperar una instalación existente.

Si trasladas el espacio local, importa el respaldo clínico desde una cuenta configurada en el destino. Para conservar íntegra la instancia operativa, usa un respaldo consistente de la base y su configuración privada; revisa [INSTALACION.md](INSTALACION.md).

## 5. Reservas y Turnstile

Configura el widget para tu dominio y guarda el par de claves en el entorno privado. El servidor comprueba el token y hostname; usa la acción booking para reservas y registration para registros. Las reservas por Internet permanecen cerradas sin esta configuración.

En Reservas y servicios define servicios, duración, precio, anticipo, zona horaria, horario, aviso y plazos. El aviso público solo debe describir el uso real de datos por tu consulta y proveedores. Publicar un texto no sustituye su revisión profesional.

Abre /reservar y prueba una reserva ficticia. Confirma que el horario deja de ofrecerse, revisa la ficha a asociar y usa Agregar a mi agenda. Prueba también cancelación dentro del plazo. El enlace de gestión es privado: no lo publiques.

La disponibilidad usa los horarios sincronizados. El trabajo offline puede entrar en conflicto con una reserva posterior; Azora conserva la copia local y pide revisión. No promete fusión automática.

Referencia: [verificación de Turnstile en servidor](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/).

## 6. Stripe: primero pagos de prueba

Configura las claves de prueba y un destino de webhook **https://tu-dominio/api/stripe/webhook**. Guarda el secreto de firma de ese destino y del mismo entorno.

Eventos utilizados:

- checkout.session.completed
- checkout.session.async_payment_succeeded
- customer.subscription.created
- customer.subscription.updated
- customer.subscription.deleted

Para suscripciones configura además un precio recurrente y el portal de cliente en Stripe. Es opcional: no bloquea la descarga de expedientes. Esta versión registra el estado del plan; no implementa un sistema de licencias ni una plataforma multiconsulta.

El retorno del navegador desde Checkout no confirma dinero recibido. La confirmación proviene del webhook firmado y del importe/moneda esperados. Los eventos duplicados no duplican el anticipo. Un pago de prueba se marca como simulado y no se añade al registro de dinero real.

Antes de activar el entorno real, revisa cuenta, condiciones, importes, devoluciones y webhooks reales. No mezcles claves de prueba y producción. Las reservas que iniciaron Checkout conservan su modo; no cambies su entorno a mitad de pago. Los reembolsos se gestionan en el proveedor y no se concilian automáticamente en esta versión.

Referencias: [Stripe Checkout](https://docs.stripe.com/checkout/quickstart), [webhooks y firmas](https://docs.stripe.com/webhooks).

## 7. Correo y recordatorios

En Resend verifica el dominio remitente y configura MAIL_FROM. Prueba una reserva con un correo que controles. Un fallo de correo no borra la reserva; conserva el enlace privado. No se implementa recuperación de contraseña mediante ese correo.

Para Push, configura VAPID_SUBJECT y activa los avisos desde cada dispositivo mediante el botón de Azora. El usuario concede el permiso. El servidor debe seguir encendido; consulta el soporte del navegador y, donde corresponda, su instalación como PWA. Los mensajes no incluyen nombre ni notas clínicas.

Prueba una cita futura con permiso concedido y Azora cerrada. Esta entrega comprobó programación, reintentos e idempotencia con un proveedor simulado; no se enviaron correos, Push ni cargos reales.

Referencias: [Resend enviar correo](https://resend.com/docs/api-reference/emails/send-email), [web-push](https://github.com/web-push-libs/web-push).

## 8. Revisión antes de datos reales

Verifica HTTPS, cookies, creación protegida de cuenta, permisos del disco, copias independientes, restauración, proveedor de pagos en pruebas, correo, Push, zonas horarias y recuperación de acceso. Completa revisión de seguridad y privacidad para tu uso profesional.

No se ha ejecutado una auditoría independiente ni se declara cumplimiento clínico o legal. Los detalles pendientes están en [SEGURIDAD.md](SEGURIDAD.md) y la evidencia realizada en [PRUEBAS.md](PRUEBAS.md).
