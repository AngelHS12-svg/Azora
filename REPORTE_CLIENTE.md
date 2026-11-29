# Azora Informe para el cliente

Funcionamiento de la aplicación y protección de los datos

Versión 1.5 · 28 de noviembre de 2026

Presento Azora como una aplicación para organizar el trabajo de una consulta independiente: citas, pacientes, expedientes y cobros. Esta entrega ya permite realizar esas tareas en una computadora y continuar con la copia del navegador cuando el servidor no está disponible.

El documento explica cómo se utiliza la aplicación, dónde guarda la información y qué medidas protegen los registros. También distingue las funciones listas de las conexiones que todavía deben activarse para recibir reservas, pagos y avisos por Internet.

La versión actual permite cuentas de cliente y de empresa/profesional. Cada empresa gestiona su propia consulta; el cliente reserva y consulta únicamente sus citas. La preparación para Internet está incluida en el código; el servicio público aún no está publicado y los proveedores externos siguen pendientes de conexión.

## Registro e inicio de sesión

Desde Crear una cuenta se elige Cliente o Empresa/profesional. La empresa indica también el nombre de su consulta. Después, el inicio de sesión abre el panel correcto a partir del correo y la contraseña, sin que la persona tenga que elegir sus permisos cada vez.

La cuenta anterior se conserva como empresa con sus registros. Una nueva cuenta no recibe datos de otra consulta. Los clientes pueden buscar empresas con servicios publicados, revisar sus reservas y administrar contraseña, recuperación y sesiones. No pueden entrar al panel clínico ni leer expedientes de otras personas.

## Lo que puede gestionar la empresa en Azora

La navegación principal reúne cuatro destinos: Jornada, Agenda, Pacientes y Cobros. En computadora aparecen en la cabecera; en móvil se ubican en la parte inferior. Configuración concentra los datos de la consulta y los centros de protección, privacidad y servicios.

| Área | Qué permite hacer |
| --- | --- |
| Jornada y Agenda | Consultar el día o la semana; crear, editar y reprogramar citas; registrar llegada, atención o cancelación. Se comprueban duración, horario y cruces entre consultas. |
| Pacientes | Crear y editar fichas con contacto, antecedentes y alertas; buscar pacientes; archivar o reactivar una ficha conservando su historial. |
| Expediente | Registrar notas de seguimiento, plan y relación con una cita. Una enmienda conserva la nota original, la persona que la registró y el motivo de la corrección. |
| Cobros | Registrar abonos o liquidaciones, consultar saldos y anular un movimiento con motivo. Descargar comprobantes y exportar movimientos. |
| Privacidad | Guardar el aviso y la política de conservación; registrar su entrega y dar seguimiento a solicitudes de acceso, rectificación, cancelación u oposición. |
| Acceso y respaldos | Cambiar contraseña, configurar recuperación y autenticador, revisar sesiones, descargar copias y comprobar que un respaldo puede abrirse. |
| Reservas y servicios | Definir servicios, precios y disponibilidad pública; revisar reservas antes de asociarlas con una ficha; administrar conexiones opcionales. |

### Un ejemplo de cobro

Si una consulta cuesta $825.50 y se registra un abono de $200.00, Azora muestra $625.50 pendientes. Los cálculos se realizan en centavos enteros para conservar los importes. Cancelar una cita no borra el dinero ya recibido; una devolución debe gestionarse y registrarse por el procedimiento correspondiente.

## Cómo se utiliza y dónde se guarda

### El recorrido de la empresa

1. Abra Azora e inicie sesión con la cuenta propietaria.
2. Cree o busque la ficha del paciente y programe su consulta.
3. Al atenderlo, registre su llegada, la nota de seguimiento y el estado de la cita.
4. Registre únicamente pagos que ya recibió o incorpore un anticipo confirmado por el proveedor.
5. Revise el estado de guardado y conserve un respaldo cifrado independiente.

### La aplicación PWA

PWA significa aplicación web progresiva. Azora se usa desde el navegador y puede instalarse cuando el navegador ofrece esa opción. Su interfaz se adapta a computadora y móvil. Instalarla no publica un servidor ni la convierte automáticamente en una aplicación de Play Store o App Store. [1]

### La copia del navegador y la del servidor

Después de iniciar sesión una vez, el navegador conserva una copia cifrada de los registros. El servidor guarda otra copia cifrada en su base de datos. En el modo local ambas están en la misma computadora, por lo que todavía hace falta una copia independiente para cubrir pérdida o daño del equipo.

La empresa puede desbloquear, sin servidor, la copia del mismo navegador con su contraseña y seguir trabajando. Al volver el servicio debe iniciar sesión para reanudar su respaldo si la sesión terminó. Si dos dispositivos guardaron cambios distintos, Azora conserva la copia local y pide revisarlos; no combina expedientes automáticamente.

El portal del cliente necesita el servidor para mostrar reservas actuales. Las reservas hechas con una sesión de cliente abierta se vinculan a esa cuenta; no se adjudican citas antiguas por una coincidencia de correo.

Para consultar desde varios dispositivos se necesita una misma instalación privada por Internet con HTTPS. Una instalación local abierta en su computadora no es accesible automáticamente desde el teléfono. Clonar el repositorio descarga el código, no los pacientes ni las contraseñas.

## Cómo se protegen los registros

### Cifrado AES de 256 bits

Azora utiliza AES-GCM de 256 bits para cifrar los registros clínicos antes de guardarlos en el navegador, en la base del servidor y en los respaldos nuevos. Cifrar significa transformar el contenido en datos que necesitan la clave correcta para volver a leerse. Los 256 bits indican el tamaño de esa clave; el modo GCM también permite detectar alteraciones del contenido protegido. [2]

Por ejemplo, una nota que dice «el paciente reporta mejoría» no queda guardada como esa frase dentro de la copia clínica cifrada. Quien obtenga ese archivo sin su clave no debería poder leer la nota mediante una apertura normal. Al abrir la consulta con el acceso correcto, Azora descifra el contenido para mostrarlo en pantalla.

### La contraseña y la clave de datos

La configuración nueva utiliza una clave de datos aleatoria, protegida por la contraseña y por una clave privada de recuperación independiente. PBKDF2 convierte la contraseña en una clave de protección mediante muchas operaciones de cálculo. La contraseña no se guarda como texto; el servidor verifica el acceso mediante scrypt, un mecanismo de comprobación diseñado para dificultar intentos masivos.

La clave utilizada por la aplicación se mantiene en memoria mientras la consulta está abierta y se retira de su acceso al bloquearla. Cambiar la contraseña actualiza la protección de esa clave; no invalida los respaldos antiguos descargados ni borra copias que otra persona ya posea.

### Qué datos tienen un tratamiento distinto

Los nombres y correos de la cuenta, fechas y revisiones, horarios de disponibilidad, servicios públicos e identificadores de pago son metadatos y no tienen el mismo cifrado clínico. Los contactos de reserva, secretos del autenticador y dispositivos Push se cifran con una clave privada separada del servidor, que necesita leerlos para operar esas funciones.

El cifrado no protege una pantalla que quedó abierta ni un equipo infectado. Las descargas CSV, los comprobantes y expedientes TXT, las capturas y los archivos antiguos sin cifrar son legibles y requieren cuidado por separado.

## Quién puede abrir la consulta

### Contraseña y segundo factor

La cuenta utiliza una frase de 15 a 128 caracteres. Tras cinco intentos fallidos se limita temporalmente el acceso. Puede añadir TOTP: un código de seis dígitos generado por una aplicación autenticadora. El QR se genera localmente y el servidor rechaza la repetición de un código ya utilizado. El segundo factor protege las sesiones del servidor; la copia offline se desbloquea con su contraseña.

El cambio de contraseña, la recuperación y otras acciones sensibles exigen comprobar el acceso correspondiente. Esta combinación de controles sigue criterios de autenticación como la confirmación reciente y la limitación de intentos descritos por OWASP; no implica una certificación de la aplicación. [3]

### Bloqueo y sesiones abiertas

Azora bloquea la interfaz tras 10 minutos sin interacción o al volver después de un minuto en segundo plano. El contenido clínico se retira de la vista y las pestañas del mismo origen reciben el bloqueo. Los formularios que no se guardaron pueden perderse al bloquear.

En Acceso y respaldos puede revisar las sesiones del servidor y cerrarlas individualmente o cerrar las otras sesiones. Revocar impide seguir usando ese servidor; no elimina archivos descargados ni borra la copia offline de otro dispositivo. Mantenga protegido el equipo y evite compartir el perfil del navegador.

### Recuperar el acceso

La clave privada de recuperación permite establecer una nueva contraseña sin perder los registros. Se renueva durante la recuperación, cierra sesiones y reinicia el segundo factor anterior para permitir recuperar un autenticador perdido. Quien tenga esa clave puede recuperar la cuenta: guárdela separada de los respaldos y no la envíe por chat.

El correo identifica la cuenta, pero esta versión no lo verifica ni envía enlaces de recuperación. Si se pierden tanto la contraseña como la clave privada, no existe una vía que permita abrir los registros cifrados. Tampoco debe borrarse la base de datos para intentar resolver el acceso.

### La conexión por Internet

El modo local acepta conexiones solo desde la computadora. La configuración pública exige HTTPS, sesiones protegidas y una clave de instalación para crear la primera cuenta. El servidor comprueba el origen de las solicitudes y limita el acceso a rutas privadas; estas medidas necesitan un despliegue y mantenimiento adecuados.

## Copias privacidad y cuidado cotidiano

### Respaldar y comprobar

Puede descargar un JSON cifrado y usar Comprobar respaldo para verificar que se abre sin reemplazar registros. Restaurar es otra operación: solicita confirmación, reemplaza los datos del espacio y conserva una copia anterior cifrada. Un respaldo antiguo mantiene el acceso con el que se creó.

Cada consulta conserva 20 revisiones y permite copias por cambios cada 30 minutos a una carpeta configurada, mientras permanezca encendido. La carpeta debe estar en un medio independiente para cubrir pérdida del equipo. Los archivos viejos no se eliminan automáticamente; revise espacio, estado de las copias y recuperación periódica.

La configuración privada del servidor también necesita un respaldo separado y protegido. El JSON clínico no contiene todas las tablas operativas ni las claves de proveedores. Perder la clave de integración puede impedir abrir contactos de reservas, secretos TOTP y dispositivos Push aunque conserve su respaldo clínico.

### Correcciones y solicitudes del paciente

Las notas se corrigen con enmiendas que mantienen el original. Las solicitudes de privacidad permiten registrar qué pidió el paciente, su estado y la respuesta. Archivar una ficha o resolver una solicitud no elimina automáticamente todos sus datos. La conservación y cualquier eliminación requieren una decisión y procedimiento del responsable de la consulta.

El historial registra acciones de la aplicación y eventos de acceso, pero no es una bitácora externa inmutable ni una firma clínica electrónica. El aviso de privacidad, sus fundamentos y los plazos deben corresponder al uso real y revisarse con el asesoramiento que necesite la consulta.

### Medidas que corresponden al responsable

1. Use una contraseña privada y conserve la clave de recuperación fuera de Azora.
2. Mantenga actualizado el equipo, el navegador y la aplicación; bloquee la pantalla al ausentarse.
3. Guarde respaldos independientes y compruebe su lectura. Evite datos reales en equipos compartidos.
4. Proteja los archivos legibles que exporte y compártalos solo con las personas autorizadas.
5. Mantenga pacientes, respaldos y claves fuera de GitHub. El repositorio debe contener código y documentación.

## Reservas pagos y avisos por Internet

El flujo público está separado del expediente. El paciente elige un servicio, consulta el costo y los horarios disponibles y proporciona los datos necesarios para reservar. La aplicación vuelve a comprobar el horario antes de confirmar y entrega un enlace privado para revisar o cancelar dentro del plazo definido.

La empresa o profesional revisa la reserva y la asocia con una ficha existente o crea una nueva. La disponibilidad pública no incluye las notas clínicas. El enlace permite gestionar la reserva: debe conservarse de forma privada. Las reservas por Internet necesitan servidor activo, HTTPS y protección Turnstile configurada.

| Conexión | Para qué sirve | Estado |
| --- | --- | --- |
| Stripe | Anticipos con tarjeta y suscripción opcional de la consulta anterior. | Las empresas nuevas necesitan una integración de pagos propia; no usan las claves de otra consulta. |
| Resend | Correo de confirmación de la reserva, sin notas clínicas. | Pendiente de cuenta y remitente verificado. |
| Web Push | Recordatorios genéricos con Azora cerrada, sin nombres de pacientes. | Pendiente de configuración y permiso del dispositivo. |
| Turnstile | Verificación de las reservas públicas para reducir solicitudes automatizadas. | Pendiente de claves para el dominio. |

### Qué significa un pago confirmado

Stripe procesa la tarjeta fuera de Azora. La app no considera suficiente volver de la página de pago: espera una notificación firmada del proveedor y verifica importe, moneda y referencia. Las notificaciones repetidas no deben duplicar el anticipo. Los pagos de prueba se identifican y no se incorporan como dinero real recibido. [4]

Los pagos manuales siguen siendo registros de dinero ya recibido por otro medio. No hay devoluciones automáticas ni conciliación bancaria completa. El plan de suscripción es opcional y no impide descargar los registros. Los cargos y condiciones deben revisarse en el proveedor antes de confirmar.

Los avisos dependen del servidor, navegador, sistema operativo y permiso del usuario. Instalar la PWA no garantiza la entrega de notificaciones. En esta entrega no se hicieron cargos ni envíos reales de correo o Push.

## Estado de entrega y próximos pasos

Azora 1.5 está disponible localmente con agenda, pacientes, expedientes, cobros y las funciones de protección descritas. Las integraciones y la preparación del despliegue están en el código, pero el dominio, hosting y cuentas de proveedores todavía deben conectarse y verificarse.

### Qué se comprobó

Se aprobaron 32 pruebas automatizadas. Se comprobaron registros de empresa y cliente, separación de datos, permisos, reservas propias y conservación de la consulta anterior. El detector actual no encontró alertas de archivos o credenciales y la revisión npm no reportó vulnerabilidades conocidas en las dependencias. Esto describe el resultado de esas comprobaciones, no demuestra la ausencia de todos los problemas de seguridad.

Con registros ficticios se recorrieron reserva pública, incorporación a la agenda, solicitud de privacidad, enmienda de nota, respaldo cifrado y comprobación sin restaurar. También se revisaron pantallas móviles y la reapertura de cinco pacientes sin el servidor de pruebas. Los proveedores externos se comprobaron con simulaciones; no hay una validación real de todos sus servicios.

### Antes de operar por Internet

1. Elegir dominio y alojamiento con almacenamiento persistente y revisar sus costos.
2. Configurar HTTPS, copias independientes y recuperación de la instalación completa.
3. Conectar proveedores y probar reservas, anticipos, correo y avisos con datos ficticios.
4. Completar el aviso de privacidad, conservación y procedimientos de atención de solicitudes.
5. Realizar una revisión independiente de seguridad y del uso profesional antes de incorporar expedientes reales.

No se ha publicado una aplicación en tiendas. La versión separa las consultas en bases independientes. No incluye empleados con permisos dentro de una empresa, verificación de correo o de empresas, pagos propios por empresa, recuperación por correo, borrado remoto de copias offline ni rotación completa de la clave clínica. El funcionamiento local y la preparación pública son una base funcional que requiere operación y mantenimiento responsables.

### Documentación y referencias

La instalación, el despliegue, las protecciones y las pruebas de esta versión se detallan en INSTALACION.md, DESPLIEGUE.md, SEGURIDAD.md y PRUEBAS.md del repositorio Azora. Las referencias siguientes explican conceptos; no certifican esta implementación.

[1] [MDN Aplicaciones web progresivas](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps).

[2] [MDN Cifrado con Web Crypto y AES GCM](https://developer.mozilla.org/en-US/docs/Web/API/SubtleCrypto/encrypt).

[3] [OWASP Criterios de autenticación](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html).

[4] [Stripe Notificaciones y firmas de pagos](https://docs.stripe.com/webhooks).
