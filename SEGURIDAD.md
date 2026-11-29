# Seguridad de Azora 1.5

28 de noviembre de 2026. Esta entrega implementa protecciones y pruebas; no constituye una auditoría independiente, certificación ni garantía de seguridad absoluta.

## Separación de empresas y clientes

El servidor obtiene la identidad de la sesión y selecciona su base; no acepta un identificador de empresa del navegador para elegir registros privados. Una empresa no puede leer el espacio de otra y un cliente recibe 403 al solicitar las APIs clínicas. Los enlaces públicos incluyen la consulta de destino.

Las copias de IndexedDB usan nombres por cuenta y cifrado vinculado a su identificador. La consulta anterior conserva sus claves locales sin mezclarse con registros nuevos. Un cambio de cuenta bloquea otras pestañas del origen para evitar mezclar sesiones. Las reservas del portal se vinculan a la cuenta autenticada; no se asignan por una coincidencia de nombre o correo.

AZORA_REGISTRATION_OPEN=0 cierra nuevos registros. Por Internet, el registro requiere Turnstile con la acción registration, además de los límites de peticiones existentes. No hay todavía verificación de correo, verificación de empresas ni personal con permisos dentro de una misma consulta. No debe afirmarse que una empresa está acreditada por estar registrada.

Las empresas nuevas no usan las claves Stripe de la consulta anterior. Su integración de cobros debe configurarse por separado antes de activar dinero real.

## Acceso y registros

- Cuentas de cliente y empresa separadas por el servidor. Cada empresa tiene su propia base y cuenta propietaria. Frases de 15 a 128 caracteres, verificador scrypt con sal independiente, N=131072, r=8, p=1. Se rechazan algunas frases comunes; no se consulta una base completa de contraseñas comprometidas.
- Límite persistente tras cinco fallos y límites de solicitudes en la API.
- Sesiones aleatorias guardadas como hash; cookie HttpOnly, SameSite=Strict, vencimiento absoluto de 8 horas y por inactividad del servidor de 30 minutos. Revocación individual y de otras sesiones.
- Confirmación reciente de identidad para operaciones sensibles. TOTP opcional, QR generado localmente, secreto cifrado en servidor y rechazo de códigos repetidos.
- Bloqueo de interfaz tras 10 minutos sin interacción o al volver después de un minuto oculta. Retira la clave y limpia el contenido clínico visible; las pestañas del mismo origen reciben el bloqueo.
- AES-GCM de 256 bits, IV aleatorio de 96 bits y contexto autenticado por cuenta y finalidad, para datos clínicos en navegador, servidor, historial y respaldos nuevos.
- Clave de datos aleatoria nueva, no extraíble durante el uso, envuelta por una clave derivada de la contraseña con PBKDF2-SHA256, 600000 iteraciones. La clave de recuperación independiente permite abrir esa misma clave de datos.
- Compatibilidad con el cifrado anterior; la actualización de acceso conserva la clave de datos para mantener registros e historial.
- La recuperación usa una clave privada de 256 bits, un ticket de cinco minutos y un solo uso, cambia el acceso, renueva la recuperación y revoca sesiones. También desactiva el TOTP anterior para recuperar un autenticador perdido. No existe recuperación por correo.

**Cambiar contraseña o recuperación no rota toda la clave de datos ni inutiliza copias antiguas descargadas.** Una persona que ya posea un archivo y su acceso anterior puede conservar capacidad de lectura. La revocación del servidor no borra dispositivos ni su acceso offline. El TOTP no impide el desbloqueo offline de una copia ya autorizada con su contraseña.

## API, integraciones y publicación

El modo local solo escucha en 127.0.0.1. Para Internet se exige PUBLIC_ORIGIN HTTPS y AZORA_SETUP_TOKEN de al menos 32 caracteres. Se preparan cookies Secure con prefijo __Host-, HSTS y redirección al origen HTTPS; el proxy TLS debe ser el único acceso público al proceso Node.

Se comprueban Host y origen, CSRF para escrituras privadas, tipo y tamaño del cuerpo, sesión vigente después de recibir escrituras largas y revisión de la copia. Las rutas estáticas se sirven con una lista explícita: .env, base, Git, backend y artefactos no se publican. CSP, protección de marcos y tipo de contenido reducen riesgos del navegador. Turnstile se permite únicamente para reservas cuando está configurado.

Los contactos de reservas, secretos TOTP y suscripciones Push se cifran con AZORA_INTEGRATION_KEY del servidor, distinta de la clave clínica. El servidor sí necesita leer esos datos para operar sus servicios. Las fechas, horarios y duración de citas se publican al servidor como disponibilidad mínima, sin texto clínico.

Las reservas usan transacción para evitar doble horario, importes decididos por el servidor, versión de precios, token de gestión aleatorio guardado como hash e idempotencia. En Internet requieren Turnstile con verificación de hostname y acción. Un cambio offline todavía puede requerir resolver un conflicto con reservas posteriores.

Stripe procesa tarjetas fuera de Azora. El webhook valida firma, modo de prueba/real, importe, moneda e identificador; los eventos repetidos no duplican el pago. Los anticipos de prueba se identifican y no se suman como dinero recibido en la agenda. No se implementan reembolsos automáticos ni conciliación bancaria completa.

El correo envía datos de reserva y su enlace privado mediante Resend si se configura. No envía notas clínicas. Push utiliza mensajes genéricos, limita destinos de suscripciones y elimina dispositivos que el proveedor declara expirados. La entrega depende del servidor, proveedor, navegador y sistema operativo.

## Copias y recuperación operativa

- Comprobar respaldo abre y valida el archivo sin restaurar. Restaurar requiere confirmación y conserva una copia anterior cifrada.
- AZORA_BACKUP_DIR permite copias cifradas por revisión cada 30 minutos y ejecución manual. No hay borrado automático de copias antiguas.
- Configura un medio independiente, monitoriza fallos y prueba periódicamente la restauración.
- Respalda .env.local **por separado y de forma privada**: su clave de integración es necesaria para reservas, MFA y Push. Un respaldo clínico JSON no la incluye.
- La recuperación del acceso de una cuenta no sustituye la recuperación del disco, base o configuración del servidor.
- El navegador puede eliminar almacenamiento; solicitar persistencia reduce ciertos borrados, no reemplaza un respaldo externo.

El cifrado no protege frente a software malicioso, código modificado o una sesión abierta en un equipo comprometido. La compactación de SQLite tras migrar no garantiza borrado forense de copias antiguas o sectores del disco.

## Privacidad y trazabilidad

Se conservan originales de notas y enmiendas, autor y motivo; solicitudes de privacidad y fecha de entrega del aviso. El historial de acciones de la consulta está cifrado; los eventos de seguridad del servidor conservan hasta 2000 entradas sin texto clínico.

La bitácora no es externa ni inmutable. No hay firma clínica electrónica, control de acceso por puesto ni política automática de borrado. El profesional debe definir el aviso, conservación, atención de solicitudes y base legal aplicable. La aplicación no declara cumplimiento normativo.

## Qué queda fuera del cifrado clínico

Nombre y correo de cuenta, parámetros criptográficos, revisiones, fechas, disponibilidad mínima, configuración pública de servicios, identificadores de pagos y eventos técnicos. El servidor de integraciones puede descifrar sus contactos operativos.

CSV, comprobantes TXT, exportaciones por paciente, capturas, portapapeles, ZIP y respaldos antiguos sin cifrar siguen siendo legibles. No se transforman automáticamente por actualizar la app.

## Repositorio e imagen

.gitignore y .dockerignore excluyen .env, datos, respaldos, claves privadas, exportaciones y artefactos. .env.example solo contiene campos vacíos. No añadas claves al código, comandos, capturas o documentación.

~~~powershell
npm.cmd run check
npm.cmd run audit:dependencies
node scripts/security-check.mjs --history
git status --short
git diff --stat
~~~

El detector busca patrones concretos y nombres de archivos; no garantiza ausencia de secretos. La auditoría npm detecta avisos conocidos de dependencias, no errores de lógica. CI y Dependabot están preparados; su ejecución remota depende de GitHub.

Siete Word/ZIP/capturas de versiones iniciales permanecen en el historial local aunque se retiraron del seguimiento actual. No se inspeccionó su interior binario ni se reescribió el historial. Si alguna credencial se publicó, revócala primero; ignorar o borrar un archivo actual no invalida lo publicado. Consulta [GitHub: retirar datos sensibles](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/removing-sensitive-data-from-a-repository).

## Límites antes de operación pública real

Faltan auditoría independiente, pruebas con proveedores reales y recuperación completa de infraestructura. Hay cuentas de empresa y cliente con datos separados; no hay empleados con roles dentro de una empresa, recuperación ni verificación por correo, revocación offline, rotación completa de clave clínica, servicio distribuido ni protección de infraestructura contra DDoS. Los límites de solicitudes detrás del proxy se comparten por IP del proxy; deben complementarse en el perímetro.

La configuración de contenedores no se construyó aquí porque Docker no está disponible. El flujo HTTPS se probó como configuración de aplicación en loopback, simulando el proxy; no se ha validado un certificado ni un dominio público real. Ver [DESPLIEGUE.md](DESPLIEGUE.md).

Referencias de diseño: [OWASP autenticación](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html), [sesiones](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html), [gestión de claves](https://cheatsheetseries.owasp.org/cheatsheets/Key_Management_Cheat_Sheet.html), [MDN Web Crypto](https://developer.mozilla.org/en-US/docs/Web/API/SubtleCrypto) y [almacenamiento persistente](https://developer.mozilla.org/en-US/docs/Web/API/StorageManager/persist).
