# Verificación de Azora

## Entrega web 1.6 · 1 de diciembre de 2026

`npm run check`: **45 pruebas aprobadas, 0 fallidas**; detector actual sin alertas. La suite comprueba también la cola IndexedDB, la conservación de ediciones que llegan durante una subida, sesiones ajenas o vencidas, conflictos, cargas fragmentadas y precaché offline. El aviso Push descarta nombres y texto clínico recibidos en la carga.

Prueba real contra el PostgreSQL seleccionado: TLS 1.3 con certificado validado, RLS entre consultas, cuentas de cliente y empresa, persistencia cifrada, carga grande, reservas concurrentes e idempotentes, cancelación, MFA, recuperación y revocación. El proveedor Push se simula en esa prueba; cada ejecución usa UUID propios, programa sus trabajos fuera de la ventana real y retira solo sus cuentas ficticias.

Despliegue: 13 comprobaciones HTTP aprobadas sobre archivos públicos, módulos privados no publicados y APIs sin sesión. Confirmados HTTPS/HSTS y registro abierto con Turnstile. Planificador de Supabase activo cada minuto con respuestas HTTP 200. El propietario confirmó en su celular una notificación real recibida con Azora cerrada y navegación entre Jornada, Agenda y Pacientes en modo avión; son pruebas manuales reportadas, sin captura de la notificación ni instrumentación del sistema operativo.

Navegador en producción con consulta ficticia: inicio de sesión, jornada, expediente, abono de $275.50 y saldo correcto de $374.50, reapertura, centro de protección y estado Push. Sin errores de consola en ese recorrido; sin desbordamiento horizontal del documento a 390 y 1440 píxeles. Las capturas muestran datos de demostración, no pacientes reales.

Lighthouse 13.6.0, perfil móvil simulado, pantalla de acceso: **100 rendimiento, 100 accesibilidad, 100 buenas prácticas, 100 SEO**. FCP 1.0 s; LCP 1.3 s; CLS 0. Informes HTML y JSON locales en `artifacts/lighthouse/`. Esta auditoría no mide el panel privado ni certifica la seguridad clínica. Lighthouse retiró la categoría PWA; no se presenta una calificación PWA inventada.

Las evidencias anteriores de 1.5 y 1.4 se conservan como historial. No representan conexiones pendientes de la web 1.6.

## Cuentas de empresa y cliente 1.5 · 28 de noviembre de 2026

32 pruebas aprobadas y 0 alertas del detector actual. Se añadió cobertura de:

- Registro de dos empresas y dos clientes, inicio y cierre de sesión, correo duplicado y tipo de cuenta determinado por el servidor.
- Rechazo de lectura y escritura entre consultas; una clave y un archivo cifrado de A no se aceptan en B.
- APIs clínicas, disponibilidad privada y respaldos bloqueados para clientes.
- Reservas visibles solo para su cliente y su empresa, incluso ante parámetros que intentan solicitar otra cuenta.
- Migración de una consulta 1.4 conservando contraseña, identificador de cifrado y revisión de registros, también después de reiniciar.
- Copias del navegador separadas por cuenta, con conservación del espacio anterior y rechazo de la clave de otra cuenta.
- Precaché PWA coherente con los archivos que importa la página y exclusión de las APIs privadas.

Navegador en una copia aislada de QA con datos ficticios: selección de ambos tipos de registro, login de cliente, una única reserva propia, búsqueda de consultas, protección de la cuenta y cambio al panel de empresa. Revisión a 320 y 390 píxeles sin desbordamiento horizontal y sin errores de consola en esos recorridos. El alta de credenciales se comprobó programáticamente, sin cambiar contraseñas humanas mediante la interfaz. Capturas locales en artifacts/azora-1.5.

No hubo correos, Push, pagos ni CAPTCHA reales. Las conexiones de proveedores y el despliegue público siguen pendientes. Los resultados de 1.4 que siguen corresponden a esa entrega anterior.

## Entrega 1.4 · 20 de noviembre de 2026

Resultado actual: **28 pruebas aprobadas, 0 fallidas** en npm run check; detector de archivos y credenciales sin alertas. npm audit --omit=dev reportó **0 vulnerabilidades conocidas**. Sintaxis verificada en los 29 archivos JavaScript del proyecto, scripts y pruebas. Estos resultados no equivalen a una auditoría independiente.

### Cobertura automatizada añadida

- Migración del acceso v1 al esquema de clave envuelta sin perder la lectura de registros anteriores.
- Cambio de contraseña y clave de recuperación, revocación de sesiones, confirmación reciente y tickets de recuperación con caducidad y un solo uso.
- TOTP con QR local, secreto cifrado, código requerido y rechazo de repetición.
- Archivo programado cifrado y recuperable; no duplica revisiones sin cambios.
- Parámetros de despliegue HTTPS probados en un servidor temporal de loopback: redirección, clave de instalación, cookie __Host-/Secure/HttpOnly/SameSite, rechazo de otro origen y archivos privados.
- Reserva concurrente, precio/configuración vigentes, idempotencia, contacto cifrado y enlace de gestión.
- Cancelación, publicación de disponibilidad sin pisar otra reserva y liberación del horario tras cancelar.
- Stripe simulado con firma generada por el SDK oficial, importe, moneda, modo de prueba e idempotencia. El estado conserva la distinción de pago de prueba.
- Web Push simulado: destinos permitidos, suscripción cifrada y un solo envío de un recordatorio sin nombres clínicos.
- Zona horaria explícita y rechazo de una hora inexistente por cambio de horario.
- Enmiendas y solicitudes con referencias válidas; rechazo de propiedades peligrosas en importaciones.

Se conservan las regresiones de citas, saldos, CSV, generaciones del navegador, cifrado, base de datos, origen y sesión revocada durante una subida lenta.

### Navegador con datos ficticios

La revisión nueva utilizó únicamente http://127.0.0.1:49171/ y su base QA aislada:

1. Acceso al espacio cifrado conservando cuatro pacientes, cuatro citas y la nota de ejemplo.
2. Solicitud de privacidad creada y resuelta con respuesta registrada.
3. Enmienda de una nota conservando original, autor y motivo.
4. Descarga de respaldo cifrado y creación de una copia en la carpeta QA configurada.
5. Reserva pública de Valoración inicial de movilidad, 60 minutos, $825.50, sin anticipo, el 24 de noviembre a las 10:00.
6. Incorporación explícita de la reserva a una ficha nueva; agenda y saldo correctos, sin inventar un pago recibido.
7. Con autorización del usuario, selección del archivo ficticio descargado para Comprobar respaldo. Se abrió y validó sin restaurar: permanecieron los cinco pacientes actuales y las dos notas de Laura.
8. Revisión móvil de protección y reserva pública a 320 y 390 píxeles, sin desbordamiento horizontal del documento. Se restableció la anulación temporal de tamaño.
9. Servidor QA detenido: recarga desde el Service Worker, desbloqueo v2 con contraseña y lectura de los cinco pacientes. La cabecera indicó Copia local desbloqueada.
10. Capturas de escritorio y móvil guardadas en artifacts/azora-1.4, con galería y ZIP. Los registros clínicos mostrados son ficticios; la captura del acceso principal tiene los campos de credenciales vacíos.

Sin errores de consola durante la revisión online final. Los fallos de red de la desconexión intencional son esperados. El servidor QA se detuvo y sus pestañas se cerraron. La instalación principal quedó abierta en http://127.0.0.1:4187/ con Azora 1.4 y su acceso existente, sin cambiar la contraseña del usuario ni activar su MFA.

### Límites de la comprobación

- Los flujos de cambio y recuperación de credenciales y TOTP se comprobaron programáticamente con cuentas ficticias; no se modificaron credenciales humanas mediante el navegador.
- Stripe, Turnstile, Resend y Web Push se probaron con respuestas simuladas donde corresponde. No hubo cargos, correo ni Push reales ni se concedió permiso de notificaciones.
- No se ha contratado hosting, configurado DNS, emitido un certificado ni desplegado una instancia pública.
- No hay Docker disponible: Dockerfile y Compose están preparados, no construidos ni ejecutados aquí.
- Las funciones de proveedor requieren sus cuentas y una validación completa en su entorno de pruebas antes de uso real.
- No se completó instalación PWA en el sistema operativo ni publicación en tiendas. No se declara certificación de seguridad o cumplimiento legal.
- Las claves privadas, datos QA y capturas están ignorados por Git. La revisión inicial se entregó sin commit ni push; la publicación posterior se identifica en el historial del repositorio.

Las secciones que siguen son el historial de pruebas de versiones anteriores; sus límites describen esas versiones, no sustituyen el estado 1.4 anterior.

## Correcciones de seguridad 1.3.1 · 20 de noviembre de 2026

`npm.cmd run check`: 20 pruebas aprobadas y 0 alertas del detector de archivos/credenciales.

- Se reprodujo el agotamiento de pila al descifrar un respaldo válido cercano a 5 MiB. La validación base64 corregida permite abrirlo y mantiene el rechazo de caracteres, relleno y tamaños inválidos.
- Se reprodujo un guardado que terminaba después de revocar la sesión: el cuerpo se enviaba parcialmente, se comprobaba en la base temporal que la API ya había recibido la petición, se cerraba sesión y después se enviaba el resto. Ahora tanto las escrituras normales como las de migración devuelven 401 y conservan su revisión. El inicio de sesión posterior sigue funcionando.
- Las pruebas usan una base temporal con datos ficticios. No cambian las credenciales ni los expedientes del espacio principal.
- Actualizada la caché PWA a v15 para entregar la corrección del cliente al volver a conectar. No se cambió el formato de cifrado ni las claves existentes.
- El escaneo del historial local revisó 67 blobs: 0 patrones de credenciales y 7 documentos/ZIP/capturas antiguos. No inspecciona su contenido binario. El diagnóstico y los pendientes están en [REVISION_SEGURIDAD.md](REVISION_SEGURIDAD.md).

## Acceso local y cifrado 1.3 · 18 de noviembre de 2026

`npm run check`: 18 pruebas aprobadas, 0 fallidas; detector de archivos y patrones de credenciales con 0 alertas. Pruebas API en un puerto temporal y base separada, sin alterar el espacio principal.

Cobertura añadida:

- API de registros y migración inaccesible sin sesión; una única cuenta propietaria; cierre y rechazo de la sesión revocada. Cookie HttpOnly/SameSite=Strict, CSRF y origen exacto en escrituras.
- Contraseñas largas con espacios, rechazo de frases débiles básicas y límite persistente tras cinco fallos, incluso al reiniciar el servicio.
- AES-GCM: contraseña incorrecta, alteración del cifrado, cuenta o contexto distinto rechazados; IV diferente en cada escritura y clave no extraíble.
- Migración de registros e historial anteriores a contenido cifrado, lectura con la clave correcta, persistencia al reiniciar, control de revisión y rechazo de datos sin cifrar en la API normal.
- Inspección de la base ficticia compactada: ni el marcador del paciente ni la contraseña aparecen como texto; los tokens de sesión se guardan como hash. Esto no constituye una prueba de borrado forense.

Navegador, exclusivamente en `http://127.0.0.1:14188/`, con una cuenta y registros ficticios:

- Creación de la cuenta de QA y conservación de pacientes, notas y ajustes anteriores después de cifrar. Una contraseña incorrecta muestra el rechazo y la correcta abre el espacio.
- Bloqueo manual y bloqueo por inactividad observados; la pantalla de acceso vuelve a ocultar el espacio clínico.
- Descarga de un JSON con formato `azora-encrypted-backup`, sin el nombre de paciente legible. Restauración autorizada y completada con confirmación y copia de recuperación.
- Servidor detenido: recarga del shell desde el Service Worker, desbloqueo con contraseña y guardado de configuración en el navegador.
- Reinicio de QA: nuevo inicio de sesión, recuperación del cambio offline y confirmación de que quedó cifrado en SQLite; todos los registros e historial de QA inspeccionados tenían formato cifrado.
- Pantallas de acceso y configuración revisadas en móvil de 390 y 320 píxeles. Se corrigió un desbordamiento a 320; ancho del documento igual al disponible después del ajuste. Se restableció el tamaño normal al terminar.
- Tras bloquear: contenido principal, editor y diálogo de confirmación vacíos. La instalación principal se dejó en «Crear cuenta propietaria» y se guardó la captura `artifacts/azora-acceso-1.3.jpg`.

La cuenta de la instalación principal no se creó durante las pruebas: su propietario debe introducir su propia contraseña. No se publicaron servicios ni se probó una recuperación por correo (no existe en esta versión). Las capturas locales se excluyen de Git.

## Primera versión funcional revisada 1.2 · 30 de octubre de 2026

`npm run check`: 15 pruebas aprobadas y control de archivos/credenciales sin alertas en la versión actual. Las pruebas de servidor usan un puerto temporal asignado por el sistema y una base separada. No se instalaron paquetes externos.

Correcciones con regresión automatizada:

- Una cita con pagos (incluidos anulados) o notas no puede reasignarse a otro paciente desde la aplicación.
- Es posible cancelar una cita histórica aunque el horario de la consulta haya cambiado. Una reprogramación activa sí debe respetar la jornada actual.
- Guardado basado en la revisión actual de IndexedDB y rechazo de una generación antigua; confirmación de respaldo sin descartar cambios que llegaron mientras se enviaba.
- Control del límite de 5 MB antes de confirmar un cambio local.
- Fallos de apertura de IndexedDB capturables por el arranque; migración tolerante a localStorage no disponible.
- Lectura correcta de JSON UTF-8 con una letra ñ dividida entre fragmentos de la petición.
- Rechazo de revisiones inválidas, JSON incorrecto, peticiones superiores a 5 MB y solicitudes API de origen externo; rutas privadas no servidas.
- CSV protegido frente a fórmulas, incluso con espacios o caracteres de control iniciales.

Comprobaciones de navegador con datos ficticios en 127.0.0.1:14188 (no en el espacio principal):

- Alta de Begoña Núñez de prueba con acentos y antecedentes; consulta de su expediente.
- Cita del 30 de octubre a las 10:00 por $725.50, nota asociada y abono de $200: comprobante y saldo $525.50.
- Selector de paciente bloqueado al editar esa cita con historia; guardado de los demás campos sin perder la relación.
- Configuración modificada sin guardar: aviso de salida y continuación de la edición.
- Dos pestañas: la primera conserva su texto pendiente cuando la segunda guarda y rechaza sobrescribir la nueva versión desde el formulario antiguo.
- Atrás y Adelante entre las secciones principales verificados.
- Sin servidor de QA: recarga correcta del shell PWA, la cita y su nota desde el navegador. La nueva dependencia workspace.js también está incluida en la caché. No se detectaron errores de consola antes de la desconexión intencional.

Evidencia visual ficticia: artifacts/azora-v1.2-prueba.jpg (excluida de Git). El servidor de QA se detuvo y se dejó abierta la URL principal 127.0.0.1:4187; los datos de prueba no se cargaron en el espacio principal.

Revisión de Git: 7 archivos de trabajo retirados del índice, conservando las copias locales. El detector de patrones no encontró credenciales en el texto del único commit local disponible; advierte que esos 7 archivos siguen en el historial. No inspecciona el interior de binarios ni referencias que no estén en este clon. No se hizo commit, push ni reescritura del historial. GitHub Actions está preparado, no ejecutado remotamente durante esta revisión.

Guías añadidas: INSTALACION.md y SEGURIDAD.md. Continúan los límites de uso local, falta de autenticación/cifrado y notificaciones solo mientras la app está abierta; no se completó una instalación PWA en el sistema operativo.

## Rediseño 1.1 · 23 de octubre de 2026

### Actualización de navegación horizontal

- Retirado el lateral; los cuatro destinos se abren desde enlaces de cabecera y mantienen `aria-current` en la sección activa.
- Navegación a Agenda mediante Enter, apertura de las cuatro secciones y acceso único a Configuración verificados.
- Selección de consulta y apertura/cierre de su editor probados sin modificar datos.
- Revisión visual en escritorio de 1440 px, tablet de 768 px y móviles de 390 y 320 px.
- Comprobación del ancho del documento en 1024, 900, 768, 390 y 320 px: sin desbordamiento horizontal de la jornada.
- Cabecera de dos filas en tablet y navegación inferior en móvil. La selección desplaza al detalle únicamente cuando este se presenta debajo de la agenda.
- Sin errores de consola durante esta revisión. `npm test`: 7 pruebas aprobadas. Comprobación de sintaxis de app.js y sw.js aprobada.
- Con el servidor de QA detenido, la recarga conservó la jornada y la navegación móvil desde la caché PWA. El servidor principal permaneció disponible.
- Evidencia: azora-navegacion-horizontal.jpg, con datos ficticios separados del espacio principal.

### Verificación previa del rediseño

Se repitió `npm test`: 7 pruebas aprobadas y ninguna fallida. La comprobación de sintaxis de app.js, domain.js y sw.js también pasó.

Revisión adicional con datos ficticios en un origen de QA separado:

- Los registros y la configuración anteriores siguen disponibles después del cambio de identidad.
- Pago de $700 rechazado sobre un saldo de $650: mensaje específico, resumen enfocado y valores conservados.
- Abono de $200: comprobante con saldo de $450, folio y datos del movimiento.
- Alta de cita de $725.50 y cancelación posterior: los resúmenes reflejan los centavos y excluyen su saldo al cancelar.
- Confirmación de salida con cambios pendientes y opciones para continuar editando.
- Anulación de pago: contexto con paciente, importe, método y folio; consecuencias explícitas. La revisión final de este nuevo diálogo no anuló otro movimiento.
- Búsqueda y expediente en móvil de 390 px; panel de nota sin doble desplazamiento ni margen recortado.
- Tablas de cobros adaptadas a móvil con etiquetas por campo.
- Revisión de escritorio de 1440 px, navegación y detalle persistente de consulta.
- Recuperación del respaldo cuando el servidor local está vacío pero el navegador conserva información previamente sincronizada.
- Sin errores de consola en la revisión final del origen de QA.

Se revisaron combinaciones de contraste del texto secundario y se corrigieron las que no alcanzaban 4.5:1. Esto no sustituye una auditoría completa de accesibilidad ni pruebas con usuarios. No se completó la instalación en el sistema operativo.

Evidencia visual: azora-jornada.jpg (contiene exclusivamente ejemplos y registros ficticios de QA). Criterios y fuentes: UX_UI_AZORA.md.

## Historial de la versión funcional 1.0 (nombre anterior: Ronda)

Fecha: 23 de octubre de 2026.

## Automatizadas

`npm test`: 7 pruebas aprobadas.

- Relaciones entre pacientes, citas y notas.
- Cruces de horario y citas canceladas.
- Abonos, liquidación y anulación de movimientos.
- Rechazo de pagos superiores al costo de la consulta.
- Rechazo de fechas imposibles, referencias inexistentes e identificadores con HTML.
- Conservación del dinero recibido al cancelar una cita.
- API: persistencia SQLite después de reiniciar, conflictos de revisión, origen externo bloqueado y rutas privadas inaccesibles.

`node --check` aprobado para los archivos JavaScript de la aplicación y servidor.

## Navegador

Pruebas realizadas con datos ficticios en un servidor separado del espacio principal:

- Carga explícita de ejemplos y presentación de agenda y contexto clínico.
- Alta de paciente con contacto y antecedentes; búsqueda por nombre.
- Nota de seguimiento y consulta del expediente.
- Rechazo visible de una cita que cruza otra consulta.
- Alta de consulta desde el expediente y llegada registrada.
- Anticipo de $200 sobre una consulta de $500: comprobante con saldo $300.
- Anulación con motivo: el historial conserva el movimiento y el saldo vuelve a $500.
- Con el servidor detenido: nota guardada, recarga de página desde el Service Worker y recuperación desde IndexedDB.
- Al reiniciar: respaldo confirmado; la API devolvió la nota offline dentro de SQLite.
- Modificación de la configuración de consulta.
- Descarga JSON y restauración con copia de recuperación.
- Dos pestañas: un formulario antiguo rechaza el guardado después de que la otra pestaña modifica los datos.
- Revisión visual en móvil de 390 px y escritorio; se restableció el tamaño normal del navegador al terminar.

El espacio principal se entrega vacío. Los registros ficticios de QA se mantuvieron separados y se retiró su servidor al terminar.

## Límites verificados y pendientes

Las notificaciones requieren permiso y que la aplicación permanezca abierta; el aviso del sistema operativo no se probó porque no se solicitó permiso durante QA. La compartición usa Web Share cuando existe, o portapapeles/descarga como alternativa; no se enviaron mensajes externos.

La instalabilidad está preparada con manifiesto, iconos PNG y Service Worker. No se completó una instalación en el sistema operativo.

No hay pagos en línea, autenticación remota, suscripciones, backend en la nube ni Push con la app cerrada. Los pagos de esta versión son registros manuales.
