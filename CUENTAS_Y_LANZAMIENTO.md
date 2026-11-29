# Cuentas de cliente y empresa en Azora

Versión 1.5 · 28 de noviembre de 2026.

Azora ya permite que cada persona se registre y entre con su propia cuenta. La cuenta anterior sigue funcionando como empresa, con su contraseña y registros. Esta entrega añade las funciones básicas de varias cuentas; todavía requiere preparar y validar los servicios de producción antes de un lanzamiento público.

## Qué puede hacer cada cuenta

| Función | Cliente | Empresa o profesional |
| --- | --- | --- |
| Registro, contraseña, recuperación y autenticador | Su cuenta | Su cuenta |
| Buscar consultas con agenda publicada | Sí | Gestiona la suya |
| Consultar y gestionar reservas | Solo las realizadas con su sesión abierta | Las recibidas por su consulta |
| Pacientes, expedientes y notas | Sin acceso al panel clínico | Solo los de su consulta |
| Agenda, cobros y respaldos clínicos | Sin acceso | Solo su consulta |

El tipo de cuenta se elige al registrarse. El inicio de sesión usa correo y contraseña; el servidor determina los permisos a partir de la cuenta. Una empresa registrada no se considera acreditada o verificada por ese solo hecho.

## Registrarse e iniciar sesión

1. Arranca la aplicación con npm start y abre http://127.0.0.1:4187/.
2. Selecciona Crear una cuenta o abre /#registro.
3. Elige Cliente o Empresa/profesional. Una empresa también indica el nombre de su consulta.
4. Completa nombre, correo, contraseña y su confirmación. Guarda la clave privada de recuperación que se muestra después del alta.
5. Entra con tu correo y contraseña desde /#acceso. Abrirás Mis citas si eres cliente o Jornada si eres empresa.

No hay usuarios predeterminados. El registro usa una cuenta nueva; no permite apropiarse de la consulta anterior ni de sus registros. El correo aún no está verificado y no se utiliza para recuperar automáticamente expedientes.

## Reservas de los clientes

La empresa publica sus servicios, horarios, precios y aviso en Reservas y servicios. Su enlace incluye un identificador de consulta; no comparte expedientes. Los clientes pueden buscar consultas publicadas y abrir el flujo de reserva.

Las reservas hechas con una sesión de cliente abierta se vinculan a esa cuenta y aparecen en Mis citas. Las reservas anónimas anteriores siguen usando su enlace privado; no se adjudican a una cuenta solo por coincidir el nombre o el correo. El cliente puede usar Ver y gestionar reserva para revisar su estado y cancelar dentro del plazo definido.

El profesional debe revisar la asociación de cada reserva con una ficha antes de incorporarla a su agenda. El cliente no recibe acceso a las notas clínicas.

## Datos y actualización desde la versión anterior

- La consulta anterior conserva data/ronda.sqlite y su identificador de cifrado.
- data/platform.sqlite registra cuentas, rutas de sesiones y vínculos de reservas.
- data/accounts/ contiene una base independiente para cada cuenta nueva, con nombres internos generados por el servidor.
- Las copias del navegador se cifran con la clave de cada cuenta y se guardan con nombres separados. No se borra ni se importa automáticamente la copia de otra cuenta.
- Una sesión de navegador identifica una cuenta. Al cambiar de cuenta se bloquean las otras pestañas del mismo origen.

Conserva **toda la carpeta data/** y la configuración privada al respaldar la instalación completa. Un JSON clínico de una empresa no sustituye el registro de cuentas ni los vínculos de reservas de sus clientes. Las copias programadas se organizan por cuenta en subcarpetas del destino configurado; las copias anteriores permanecen donde estaban.

AZORA_MULTI_ACCOUNT=0 conserva el motor anterior para pruebas de compatibilidad o una migración controlada. No lo uses para alternar entre versiones mientras usuarios trabajan: las cuentas nuevas pertenecen al modo de plataforma, que es el predeterminado.

## Parámetros de registro

AZORA_REGISTRATION_OPEN=1 permite nuevas cuentas. Define 0 y reinicia el servidor para cerrar el registro sin impedir el acceso de cuentas existentes.

En Internet, configura HTTPS y el widget Turnstile del dominio. Se verifica la acción registration para altas y booking para reservas. Sin esa protección, el formulario de alta público indica que el registro todavía no está disponible. El registro local no requiere una cuenta de CAPTCHA.

No se deben imprimir ni publicar claves del servidor, archivos de datos, contraseñas ni claves privadas de recuperación. .gitignore y .dockerignore mantienen esas exclusiones.

## Pendientes antes de lanzamiento público

Los flujos básicos de registro, acceso, separación de consultas y portal de reservas están implementados y probados. Permanecen pendientes:

- Hosting con disco persistente, dominio y HTTPS reales.
- Verificación de correo y un proceso de verificación de empresas según el uso previsto.
- Integración de cobros propia por empresa. Las empresas nuevas no usan las claves Stripe de la consulta anterior; sus botones de pago permanecen pendientes.
- Conectar y probar correo, Push y CAPTCHA reales con las cuentas correspondientes.
- Revisión de seguridad independiente, privacidad, términos de uso, copias de la instalación completa y recuperación operativa.
- Pruebas de carga y operación para la cantidad de cuentas prevista. Esta versión utiliza un proceso Node y SQLite; no se ha validado una operación distribuida.

No se incluyen empleados con roles dentro de una empresa, eliminación integral de cuentas, publicación en tiendas, reembolsos automáticos ni verificación profesional. No se ha publicado un servidor ni realizado cargos en esta entrega.

Consulta INSTALACION.md, SEGURIDAD.md, DESPLIEGUE.md y PRUEBAS.md para los pasos y límites concretos.
