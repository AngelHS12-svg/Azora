# Seguimiento de seguridad de Azora 1.5

28 de noviembre de 2026. Las cuentas de empresa y cliente, su separación y las pruebas nuevas se describen en [CUENTAS_Y_LANZAMIENTO.md](CUENTAS_Y_LANZAMIENTO.md), [SEGURIDAD.md](SEGURIDAD.md) y [PRUEBAS.md](PRUEBAS.md). La revisión actual pasa 32 pruebas y mantiene 0 alertas del detector.

Cada empresa tiene una base propia, los clientes no acceden a las APIs clínicas y las copias del navegador se guardan por cuenta. La consulta anterior conserva su acceso y registros. El registro público requiere Turnstile y HTTPS; falta verificación de correo/empresa, integración de dinero por empresa, pruebas con proveedores reales y revisión independiente antes del lanzamiento público.

## Seguimiento anterior de la versión 1.4

El texto siguiente conserva el estado de esa entrega y sus referencias; sus pendientes no sustituyen los límites actuales de 1.5.

20 de noviembre de 2026. El diagnóstico original de 1.3 se conserva más abajo como antecedente. **Los pendientes y afirmaciones de ese diagnóstico corresponden a la versión anterior.** El estado actual se describe aquí, en [SEGURIDAD.md](SEGURIDAD.md) y [PRUEBAS.md](PRUEBAS.md).

| Recomendación inicial | Implementación 1.4 | Límite vigente |
| --- | --- | --- |
| Cambiar y recuperar el acceso | Clave de datos envuelta, cambio de contraseña, clave privada y ticket de un solo uso. | No hay recuperación por correo ni rotación completa de la clave de datos; copias antiguas conservan su acceso. |
| Segundo factor | TOTP con QR local y secreto cifrado. | Protege sesiones del servidor; una copia offline se abre con su contraseña. |
| Control de sesiones | Lista real, revocación y reautenticación para acciones sensibles. | No borra dispositivos ni archivos descargados. |
| Respaldos | Carpeta programada, copia manual y comprobación sin restaurar. | Hay que configurar un medio independiente, copiar la configuración privada y probar recuperación de infraestructura. |
| Trazabilidad y privacidad | Enmiendas, autor, motivo, actividad y solicitudes de privacidad. | No hay bitácora externa inmutable, firma clínica ni cumplimiento legal declarado. |
| Reservas | Flujo público, disponibilidad transaccional, precios vigentes y asociación explícita con ficha. | Turnstile y HTTPS necesarios por Internet; el trabajo offline puede requerir resolver conflictos. |
| Pagos y suscripción | Stripe Checkout, webhook firmado, modo y eventos idempotentes. | Sin cuentas conectadas, reembolsos automáticos ni plataforma multiconsulta. |
| Correo y avisos con app cerrada | Resend y tareas Web Push integrados. | Requieren configuración, permiso, soporte del dispositivo y servidor activo; solo se probaron proveedores simulados. |
| Preparación pública | Entorno privado, clave de instalación, HTTPS/proxy, cookies Secure, Docker/Compose/Caddy y guía. | No hay hosting publicado; contenedores y TLS real no se ejecutaron en esta computadora. |
| Mantenimiento | Dependencias fijadas en lockfile, CI, auditoría npm y Dependabot. | Mantener Node y paquetes, revisar avisos y verificar la ejecución remota de CI. |

Las 28 pruebas actuales pasan. La auditoría npm no reporta vulnerabilidades conocidas y el detector de archivos no detecta alertas actuales. Estas comprobaciones tienen un alcance específico y no demuestran seguridad absoluta.

Continúan pendientes una auditoría independiente, revisión del uso clínico/legal, infraestructura de producción, pruebas reales con proveedores y un ejercicio completo de recuperación ante pérdida del servidor. No hay personal con roles ni varias consultas en una misma base; se mantiene una cuenta propietaria por instancia.

La preparación técnica y los parámetros están en [DESPLIEGUE.md](DESPLIEGUE.md). No se cambiaron las credenciales humanas del espacio principal, no se realizaron cargos ni se enviaron mensajes a pacientes. El escaneo histórico anterior no inspeccionó el interior de los siete documentos/ZIP/capturas antiguos ni reescribió Git.

---

## Diagnóstico original conservado · Azora 1.3 / corrección 1.3.1

**Documento histórico: no usar sus pendientes como lista del estado actual.**

20 de noviembre de 2026 · Base revisada: Azora 1.3, commit `b437c39` · Correcciones locales: 1.3.1.

Azora tiene una base de protección para una cuenta propietaria y una computadora. No está terminada para operar como servicio público ni para considerar resuelto el manejo de expedientes reales. El inicio de sesión y el cifrado cubren parte del problema; faltan recuperación de acceso, gestión de claves, copias independientes, trazabilidad y preparación del despliegue.

Esta revisión combina lectura del código, pruebas con registros ficticios y criterios de [OWASP ASVS 5.0](https://asvs.owasp.org/). No equivale a una certificación ASVS ni a una auditoría independiente. No se inspeccionaron los expedientes del espacio principal ni se cambiaron sus credenciales. El documento original del proyecto se usó para comparar funciones; sus ejemplos de código no son órdenes de instalar paquetes o abrir servicios.

## Qué está protegido actualmente

| Área | Protección existente | Límite relevante |
| --- | --- | --- |
| Acceso | Una cuenta, contraseña de al menos 15 caracteres, verificador scrypt con sal y límite persistente de intentos. | No hay cambio de contraseña, recuperación ni segundo factor. La lista de frases vetadas es muy pequeña. |
| Sesiones | Cookie HttpOnly y SameSite=Strict, tokens guardados como hash, CSRF y vencimientos del servidor. | La cookie no lleva Secure porque el servidor solo usa HTTP local. No existe una pantalla para revocar otras sesiones. |
| Bloqueo | Cierre manual, bloqueo por inactividad y limpieza del contenido de la pantalla. | Un equipo comprometido puede capturar información mientras está abierta. |
| Registros | AES-GCM de 256 bits en IndexedDB, SQLite e historial después de completar el primer acceso y la migración. | Nombre y correo de cuenta, revisiones y fechas siguen legibles. No es cifrado completo del disco. |
| Claves | PBKDF2-SHA256 con 600000 iteraciones; clave no extraíble mantenida en memoria durante el uso. | Se deriva directamente de la contraseña; perderla impide abrir datos y respaldos. |
| API | Sesión obligatoria, comprobación de Host/origen, límite de tamaño y consultas SQL parametrizadas. | Está diseñada para loopback y una cuenta, no para organizaciones o usuarios con distintos permisos. |
| Interfaz | Escape de texto dinámico, CSP sin scripts externos ni inline y protección de marcos. | Hace falta ampliar las pruebas de XSS en campos, importaciones y mensajes. |
| PWA | El Service Worker excluye `/api/`; sus respuestas no se guardan en Cache Storage. | El trabajo offline depende del almacenamiento y perfil del navegador. |
| Exportaciones | JSON cifrado y CSV con neutralización de fórmulas. | CSV, comprobantes, portapapeles, capturas y archivos antiguos quedan fuera del cifrado de registros. |
| Código | Datos y credenciales excluidos de Git, detector básico de patrones y pruebas en CI. | No prueba la ausencia de secretos ni analiza el interior de documentos y ZIP antiguos. |

La implementación está en [auth-server.js](auth-server.js), [auth-client.js](auth-client.js), [vault.js](vault.js), [server.js](server.js), [db.js](db.js) y [sw.js](sw.js). Los parámetros de almacenamiento de contraseñas se contrastaron con [OWASP Password Storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html).

## Riesgos que el cifrado no elimina

Una copia robada de SQLite o de un respaldo cifrado exige conocer o adivinar la contraseña para abrir los registros. El límite de intentos del servidor no se aplica a un archivo que un atacante prueba fuera de Azora. La resistencia depende de la contraseña y de su derivación; el control del dispositivo y de las copias sigue siendo necesario.

Durante una sesión abierta, un script inyectado, una extensión maliciosa o un programa que controle el equipo podría leer lo que muestra la aplicación. HttpOnly impide leer la cookie desde JavaScript, pero no impide todas las acciones con una sesión comprometida. El servidor recibe la contraseña al autenticar: este diseño no debe presentarse como cifrado de extremo a extremo frente al operador del propio servidor. [OWASP HTML5 Security](https://cheatsheetseries.owasp.org/cheatsheets/HTML5_Security_Cheat_Sheet.html) explica los límites del almacenamiento del navegador ante XSS y privilegios locales.

La copia de recuperación del navegador y SQLite en el mismo equipo ayudan ante errores de edición, pero no ante pérdida del disco o ransomware. Tampoco garantizan por sí solas la autoría o inmutabilidad de una nota clínica.

## Fallos reproducidos y corregidos en esta revisión

### Respaldos grandes que no se podían descifrar

Una entrada válida cercana al límite de 5 MiB producía `RangeError: Maximum call stack size exceeded`. La expresión regular de base64 repetía un grupo por cada bloque hasta agotar la pila del motor. Afectaba la disponibilidad de lecturas y restauraciones; no demuestra exposición de datos ni ejecución de código.

Se sustituyó por comprobaciones del alfabeto, longitud y relleno sin repetición de grupos sobre toda la cadena. La prueba descifra un respaldo cifrado cercano a 5 MiB y comprueba además el rechazo de relleno, caracteres y tamaños inválidos. Archivos: [vault.js](vault.js) y [tests/vault.test.js](tests/vault.test.js).

### Guardados que terminaban después de cerrar sesión

La API comprobaba la sesión antes de recibir el cuerpo completo. Una subida ya iniciada podía terminar de escribir tras revocar esa sesión mediante logout. El caso requería una sesión válida previa; no permitía iniciar una escritura anónima.

La API vuelve a validar sesión y CSRF después de leer el cuerpo y antes de modificar SQLite, tanto en `/api/state` como en la migración. La prueba retiene parte del cuerpo, comprueba que el servidor recibió la petición, cierra la sesión y termina la subida: debe devolver 401 y conservar la revisión. Archivos: [server.js](server.js) y [tests/server.test.js](tests/server.test.js).

La suite pasó de 18 a 20 pruebas; ambas regresiones se reprodujeron antes de corregirlas. La caché cambia a `ronda-app-v15` para distribuir el cliente corregido cuando la PWA vuelva a conectarse. El servidor debe reiniciarse para cargar su cambio.

## Pendientes antes de utilizar expedientes reales

Estas prioridades corresponden a la arquitectura actual; no son una puntuación CVSS ni una declaración de cumplimiento.

| Prioridad | Trabajo pendiente | Criterio de aceptación |
| --- | --- | --- |
| Alta | Cambio y recuperación de contraseña compatibles con el cifrado. | Verificar la contraseña actual, conservar los datos ante interrupciones, revocar sesiones y probar recuperación con una clave separada. Restablecer solo el verificador no recupera registros cifrados. |
| Alta | Copias cifradas fuera del equipo. | Exportar a un destino privado elegido por el propietario, registrar la última copia y restaurarla con éxito en un espacio aislado. |
| Alta | Gestión de sesiones y reautenticación. | Mostrar sesiones activas, permitir revocarlas y pedir acceso reciente para acciones sensibles. Definir qué permite una copia offline tras una revocación remota. |
| Alta | Historial de acciones y correcciones. | Registrar actor, fecha, acción y referencia de exportaciones, restauraciones, cambios de acceso y enmiendas; evitar contraseñas, tokens y texto clínico en el log. |
| Alta | Protección de exportaciones y del equipo. | Confirmaciones con contexto, reautenticación para exportaciones sensibles, dispositivo con bloqueo y cifrado del sistema, y política para archivos descargados. |
| Alta | Privacidad y conservación de expedientes. | Definir finalidades, aviso de privacidad, tratamiento de solicitudes y conservación según el uso profesional aplicable. Archivar un paciente no equivale a cumplir ese proceso. |
| Media | Contraseñas comunes y segundo factor. | Ampliar la lista local de contraseñas conocidas, probar el limitador y diseñar MFA/passkeys para acceso remoto. Un segundo factor del servidor no protege automáticamente un JSON robado. |
| Media | Persistencia, cuota y fallos de almacenamiento. | Informar del estado de persistencia/cuota, manejar falta de espacio y recuperación de IndexedDB. Evitar prometer que el navegador nunca borrará su copia. |
| Media | Migraciones interrumpidas. | Probar cortes después de cada paso, incluido el último cifrado antes de la compactación; guardar una marca de finalización y reanudar sin pérdida. La compactación actual solo se solicita si se encontraron filas pendientes en ese inicio. |
| Media | Límites de consumo y validación de importaciones. | Limitar frecuencia de escrituras y operaciones costosas, probar cuerpos lentos y esquemas inesperados, y ampliar pruebas de XSS. Mantener una lista explícita de recursos públicos cacheables si aparecen más rutas. |
| Media | Aislamiento de pruebas y mantenimiento. | Separar producción y QA por perfil/host, revisar Node y CI periódicamente y evaluar las alertas del repositorio. |

La recuperación necesita diseño de claves, no un botón que borre la cuenta. Una opción a evaluar es una clave de datos aleatoria protegida por la contraseña y por una clave de recuperación independiente. La transición desde el formato actual debe migrar también historial y recuperación local. Los archivos antiguos ya descargados seguirán necesitando su contraseña original. Véanse [OWASP Authentication](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html), [Cryptographic Storage](https://cheatsheetseries.owasp.org/cheatsheets/Cryptographic_Storage_Cheat_Sheet.html) y [Key Management](https://cheatsheetseries.owasp.org/cheatsheets/Key_Management_Cheat_Sheet.html).

El log actual conserva hasta 200 eventos básicos de autenticación; no existe todavía una bitácora de operaciones clínicas y exportaciones. [OWASP Logging](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html) incluye importación/exportación, cambios de acceso y eventos de autenticación entre las actividades relevantes. Una bitácora en el mismo disco, modificable por su administrador, tampoco debe llamarse inmutable.

IndexedDB utiliza almacenamiento sujeto a las políticas del navegador. Solicitar persistencia reduce ciertos desalojos, pero no evita el borrado voluntario ni sustituye un respaldo externo. Referencia: [MDN sobre cuotas y desalojo](https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria).

Las cookies no aíslan servicios por puerto. La cookie actual usa un nombre fijo y `Path=/`; distintas instancias en `127.0.0.1` pueden interferir. Cambiar solo el nombre evita algunas colisiones, pero no crea una frontera de seguridad entre puertos. Referencia: [RFC 6265, sección 8.5](https://www.rfc-editor.org/rfc/rfc6265#section-8.5).

## Requisitos para Internet y múltiples usuarios

El servidor debe seguir en `127.0.0.1` hasta preparar el despliegue remoto. El navegador permite Service Workers en localhost como excepción para desarrollo; una publicación necesita HTTPS. Véase [MDN Service Worker API](https://developer.mozilla.org/en-US/docs/Web/API/Service_Worker_API).

Para acceso remoto faltan dominio y TLS, cookies Secure, configuración de proxy/orígenes, límites de tráfico, monitorización, copias independientes y respuesta a incidentes. Para varias personas o consultas hacen falta permisos comprobados por operación y organización, sin compartir una sola cuenta. Los criterios de expiración y reautenticación están en [OWASP Session Management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html); los límites de recursos, en [OWASP Denial of Service](https://cheatsheetseries.owasp.org/cheatsheets/Denial_of_Service_Cheat_Sheet.html).

La API actual almacena una copia cifrada completa y valida su envoltorio; las reglas clínicas se ejecutan en el cliente. Antes de reservas públicas, roles o pagos centralizados hay que definir cómo el servidor autoriza operaciones, evita conflictos y verifica importes sin confiar en lo enviado por el navegador. El cifrado de un bloque completo no proporciona por sí solo esos controles.

## Funciones que faltan respecto al proyecto original

| Función | Estado de Azora | Qué falta para completarla |
| --- | --- | --- |
| Agenda, pacientes, notas y cobros manuales | Implementación básica local. | Enmiendas trazables de notas y mejoras de calendario según el flujo profesional. No confundir el comprobante TXT con una factura. |
| Trabajo offline | Disponible en el navegador previamente configurado. | Gestión visible de almacenamiento y pruebas de fallos, cortes y recuperación. |
| Reserva del paciente | No implementada. | Un flujo público separado, disponibilidad autorizada, cancelación y prevención de reservas simultáneas, sin exponer expedientes. |
| Recordatorios con la app cerrada | No implementados. | Servicio Push, programación en backend, alta/baja de permisos y mensajes discretos. Los avisos actuales requieren Azora abierta. |
| Compartir comprobantes | Disponible mediante Web Share, portapapeles o descarga. | Confirmación del destinatario por parte del profesional y tratamiento seguro del archivo fuera de Azora. |
| Sincronización entre equipos | No existe por Internet. | Backend remoto, autorización, conflictos por registro y reglas para cambios offline. El clon de Git solo traslada código. |
| Anticipos y pagos en línea | No implementados. | Proveedor de pagos, importes autorizados por backend, webhooks verificados y prevención de duplicados. |
| Suscripción SaaS | No implementada. | Planes, estado de suscripción, separación de consultas y facturación del servicio. Es una fase comercial distinta del uso local universitario. |
| Aplicaciones en tiendas | Publicación aplazada. | Elegir empaquetado, probar almacenamiento/permisos/enlaces en cada plataforma y preparar privacidad. Publicar no añade seguridad automáticamente. |

Para pagos, la recepción de un evento debe verificar su firma y evitar procesarlo dos veces; las solicitudes de creación requieren idempotencia. Referencias: [Stripe Webhooks](https://docs.stripe.com/webhooks) y [solicitudes idempotentes](https://docs.stripe.com/api/idempotent_requests). No se integraron cuentas, claves ni cobros durante esta revisión.

Si se crea un contenedor móvil, hay que revisar almacenamiento, interacción con otras aplicaciones, red, autenticación y privacidad con [OWASP MASVS](https://mas.owasp.org/MASVS/). Un PIN o biometría visual sin proteger la clave no sustituye ese diseño.

## Privacidad en México y mantenimiento del repositorio

La información de salud figura entre los datos personales sensibles en la [LFPDPPP vigente publicada por la Cámara de Diputados](https://www.diputados.gob.mx/LeyesBiblio/pdf/LFPDPPP.pdf). Para una consulta real deben evaluarse aviso, consentimiento o fundamento aplicable, derechos de los titulares, conservación y respuesta a incidentes según la actividad. Este diagnóstico técnico no determina el cumplimiento legal ni el de un sistema de expediente clínico.

La revisión del historial local encontró 67 blobs, ningún patrón de credencial y siete documentos/ZIP/capturas de trabajo antiguos. No se abrió su contenido binario: no se puede afirmar que estén libres de información privada. `.gitignore` no retira lo que ya está en commits. Si contienen información real, corresponde evaluar su exposición y retirada; no se reescribió el historial. [GitHub Secret Scanning](https://docs.github.com/en/code-security/concepts/secret-security/secret-scanning) complementa, pero no sustituye, la revisión de documentos.

Aunque no hay dependencias npm externas, Node incorpora componentes que también reciben parches. Debe mantenerse una [versión soportada de Node](https://nodejs.org/en/about/previous-releases), revisar avisos y comprobar la ejecución de CI. La ausencia de paquetes no elimina el mantenimiento.

## Orden de trabajo propuesto

1. Completar recuperación y cambio de contraseña con migración de claves y pruebas de interrupción.
2. Añadir respaldo externo verificable, gestión de sesiones, reautenticación y bitácora de acciones.
3. Cerrar las pruebas de almacenamiento, importación, XSS y migraciones, junto con el flujo de privacidad del uso real.
4. Preparar HTTPS, permisos y sincronización antes de reservas, Push o pagos públicos.
5. Revisar el paquete móvil y realizar una auditoría independiente antes de una publicación con datos sensibles.

Para revisar las correcciones locales: `npm.cmd run check`. El resultado de esta revisión es 20 pruebas aprobadas y 0 alertas del detector actual; estas comprobaciones no cubren todos los controles de ASVS, el interior de los archivos históricos ni una infraestructura pública.
