# Azora 1.6: web con Vercel y Supabase

Estado al 1 de diciembre de 2026: aplicación disponible en **https://azora-blush.vercel.app**, con registro protegido por Turnstile y PostgreSQL privado. Se verificaron HTTPS, HSTS, la guía SSR, los archivos PWA y el rechazo de APIs privadas sin sesión. El propietario confirmó la recepción de Push en su celular con Azora cerrada.

## Entornos separados

- **Computadora:** `npm start`, `.env.local`, SQLite y puerto 4187. No se abre ni copia esa base para desplegar la web.
- **Android local:** SQLite privada del teléfono. La APK 1.5.4 conserva su funcionamiento y sus cuentas propias. Su acceso biométrico no representa un inicio de sesión de la PWA.
- **Web:** archivos públicos en `dist/`, función `api/azora.js`, Node 24, región `iad1` y PostgreSQL en Supabase `us-east-1`. No se escribe SQLite ni se depende del disco de la función.

La instalación local y el traslado a otra computadora se explican en [INSTALACION.md](INSTALACION.md). Clonar el repositorio no incluye datos, contraseñas, firma de Android ni variables privadas.

## Configuración privada

El enlace local de Vercel está en `.vercel/project.json`, excluido de Git. La configuración administrativa de nube está separada en `secrets/cloud/.env.production`, también excluida. No subirla como artefacto de CI ni copiarla a un equipo compartido.

| Variable | Uso | Alcance |
| --- | --- | --- |
| AZORA_DATABASE_URL | Conexión del usuario limitado `azora_runtime` | Secreto de producción |
| AZORA_INTEGRATION_KEY | 32 bytes en base64: contactos, MFA y suscripciones Push | Secreto de producción; conservar |
| CRON_SECRET | Autorización del planificador | Secreto de producción |
| VAPID_PRIVATE_KEY | Firma de Web Push | Secreto de producción; conservar |
| VAPID_PUBLIC_KEY | Alta de suscripciones | Configuración pública |
| VAPID_SUBJECT | Contacto del responsable de Push | Configuración pública |
| PUBLIC_ORIGIN | Origen HTTPS exacto, sin rutas | Configuración de producción |
| AZORA_REGISTRATION_OPEN | `0` cierra nuevos registros; `1` los permite | Configuración de producción |
| TURNSTILE_SITE_KEY / TURNSTILE_SECRET_KEY | Protección de registro y reservas públicas | Pública / secreta, respectivamente |
| SUPABASE_POSTGRES_URL | Conexión administradora para migraciones | Solo operaciones administrativas; no es la conexión del API |
| AZORA_EXPECTED_PROJECT_REF | Confirmación del destino antes de migrar | Parámetro público del operador |

Las variables de producción no se comparten con Preview. Los cambios de configuración requieren un despliegue nuevo. Los secretos de producción no se recuperan mediante `vercel env pull`; conservar la copia privada y controlar quién puede usarla.

## Datos y permisos

Las tablas de Azora viven en `azora_private`, sin permisos para `PUBLIC`, `anon` ni `authenticated`. El API usa un usuario sin privilegios de administrador ni `BYPASSRLS`. Cambia a un rol acotado dentro de una transacción y establece el identificador interno de cuenta con `set_config(..., true)`.

Los espacios y sus revisiones tienen políticas RLS por cuenta. El rol de autenticación accede a sus tablas de cuentas y sesiones, pero no a los expedientes. Las reservas públicas y los trabajos programados utilizan permisos separados. El rol que atiende el API no puede crear tablas ni usuarios.

El navegador cifra el contenido clínico con AES-GCM de 256 bits. La contraseña envuelve su clave mediante PBKDF2-HMAC-SHA256 de 600 000 iteraciones; el servidor verifica contraseñas con scrypt. La clave privada de recuperación permite renovar la protección sin cambiar la clave de los expedientes. Las sesiones usan cookies HttpOnly, SameSite=Strict y Secure bajo HTTPS, con protección CSRF y revocación.

Los horarios mínimos de disponibilidad se envían como metadatos operativos para comprobar cruces, sin nombres ni notas. La cola local contiene la carga clínica cifrada y esos metadatos mínimos; no guarda la contraseña ni la clave de descifrado. Los contactos de reserva y las suscripciones Push se cifran con una clave del servidor, por lo que el operador del servidor puede procesarlos; no deben describirse como datos inaccesibles al operador.

## Migraciones y comprobación

Los archivos de `supabase/migrations/` fueron creados con la CLI oficial 3.5.0 y se aplican de forma transaccional. `azora_private.schema_versions` registra nombre y SHA-256 para rechazar cambios en migraciones ya aplicadas. Las credenciales no forman parte de ningún SQL versionado.

Para una base nueva y vacía, preparar la configuración privada de Supabase, comprobar el proyecto exacto y ejecutar, desde PowerShell:

```powershell
$env:AZORA_EXPECTED_PROJECT_REF='referencia-publica-del-proyecto'
node --env-file=secrets/cloud/.env.production scripts/migrate-cloud.mjs
node --env-file=secrets/cloud/.env.production scripts/setup-cloud-secrets.mjs
node --env-file=secrets/cloud/.env.production scripts/check-cloud.mjs
node --env-file=secrets/cloud/.env.production scripts/test-cloud-isolation.mjs
```

El migrador crea una credencial de ejecución solo si no existe. Al volver a ejecutarlo conserva el rol y su contraseña. El usuario de base de datos y la referencia del destino deben coincidir. El archivo público `cloud/certificates/supabase-ca-2021.crt` permite comprobar la cadena y el nombre del servidor; no se desactiva la validación TLS.

## Validación y despliegue

```powershell
npm.cmd ci
npm.cmd run check
npm.cmd run build:web
npm.cmd audit --omit=dev
```

`npm run test:cloud` es una prueba administrativa opcional contra la base configurada: crea cuentas ficticias con UUID propios, comprueba el API y retira exclusivamente esas cuentas. No debe ejecutarse desde un pull request no revisado con secretos de producción.

La CLI de Vercel 68.2.0 está fijada para esta entrega. Autorizarla con su flujo oficial, comprobar el equipo y proyecto enlazados y cargar las variables con `scripts/configure-vercel-env.mjs`: el script envía valores por stdin y solo imprime nombres. La instalación de esa CLI se mantiene en una carpeta privada de herramientas.

`.vercelignore` limita los archivos enviados al hosting. Ejecutar primero `vercel deploy --dry --json` y verificar que incluya API, certificado e iconos y excluya `secrets/`, `data/`, `.env.local`, APK y documentos privados. Después crear una producción protegida con `vercel deploy --prod --skip-domain`, verificarla y promover ese mismo despliegue. No habilitar acceso público ni registros antes de comprobar el resultado.

El repositorio conserva pruebas automáticas en GitHub Actions. Para despliegue continuo, conectar el repositorio **AngelHS12-svg/Azora** al proyecto **azora** de Vercel, elegir `main` como rama de producción y conservar los comandos de `vercel.json`. La integración de GitHub todavía requiere autorización del propietario; no debe confundirse con iniciar sesión en Vercel mediante GitHub.

## PWA y operación

La guía `/guia` se genera en el servidor y llega como HTML completo. La agenda privada se genera en el navegador. El manifiesto se ofrece en `/manifest.webmanifest` y `/manifest.json`; el Service Worker precarga la interfaz y evita cachear APIs privadas.

Background Sync envía pendientes cifrados mientras exista una sesión válida. Si el navegador no lo admite, se utiliza el reintento al volver a abrir Azora o recuperar conexión. Una sesión vencida exige iniciar sesión; un conflicto de revisión conserva la copia local y requiere revisión. El sistema no promete ejecución inmediata en todos los sistemas operativos.

Los recordatorios utilizan trabajos persistentes, suscripciones cifradas, reintentos y un arrendamiento temporal para evitar procesar el mismo trabajo simultáneamente. El endpoint requiere CRON_SECRET. El planificador de Supabase está activo cada minuto con pg_cron y pg_net; su token se conserva en Supabase Vault. Se observaron respuestas HTTP 200. No se consumen cron jobs de Vercel Hobby.

Después de aplicar las migraciones, configurar el planificador con `scripts/setup-cloud-scheduler.mjs` y AZORA_EXPECTED_PROJECT_REF. Comprobarlo con `scripts/check-cloud-scheduler.mjs`; ninguno imprime secretos. El historial de estas tareas se conserva siete días. Los avisos requieren suscripción y permiso por dispositivo; el sistema operativo puede retrasarlos. El botón «Enviar un aviso de prueba» permite comprobar la recepción sin crear una cita clínica. La prueba simulada del API y la confirmación manual de recepción en el celular son evidencias diferentes.

Lighthouse 13.6.0 sobre la pantalla pública de acceso: rendimiento 100, accesibilidad 100, buenas prácticas 100 y SEO 100; FCP 1.0 s, LCP 1.3 s y CLS 0. Es una medición móvil simulada, no una garantía para todo dispositivo o carga. La categoría PWA ya no forma parte de Lighthouse; manifiesto, caché y sincronización tienen comprobaciones separadas.

El registro y las reservas públicas necesitan Turnstile. Los anticipos y suscripciones de pago por empresa requieren una integración propia. La cuenta de Google Play, el nivel de API vigente, la ficha de privacidad y las pruebas de publicación se prepararán después de la entrega web; no hay una publicación en Play Store confirmada.
