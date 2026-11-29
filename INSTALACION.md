# Instalar y trasladar Azora

Azora 1.5 · Windows · 28 de noviembre de 2026.

En el modo local no necesitas contratar hosting ni conectar pagos. En una computadora compartida utiliza datos ficticios y conserva tus archivos privados fuera del repositorio.

## 1. Preparar y clonar

Instala [Node.js 24](https://nodejs.org/en/download) y [Git para Windows](https://git-scm.com/downloads/win). Si el laboratorio restringe instalaciones, pide ayuda al responsable del equipo.

~~~powershell
node --version
npm.cmd --version
git --version
git clone https://github.com/AngelHS12-svg/Azora.git
cd Azora
npm.cmd ci
npm.cmd run setup
npm.cmd run check
npm.cmd start
~~~

Abre **[http://127.0.0.1:4187/](http://127.0.0.1:4187/)**. Node debe ser v24 o superior. npm ci instala las versiones exactas de package-lock.json. Si el repositorio es privado, usa el acceso normal de GitHub; no pongas tokens en la URL.

Los cambios de esta entrega deben estar publicados en el repositorio para recibirlos al clonar. Esta guía no realiza commit ni push.

npm run setup crea .env.local una sola vez. Genera una clave de integración de 32 bytes, una clave de instalación y un par VAPID, sin imprimirlas. Si ya existe, lo conserva. Los servicios externos siguen desactivados hasta configurarlos.

No desactives la política de PowerShell: npm.cmd evita el problema de npm.ps1. No necesitas instalar SQLite por separado.

## 2. Abrir y configurar

La cuenta que ya utilizabas antes de la versión 1.5 se reconoce como empresa. Sus datos permanecen en el espacio anterior. Consulta [CUENTAS_Y_LANZAMIENTO.md](CUENTAS_Y_LANZAMIENTO.md) para conocer los permisos y el almacenamiento por cuenta.

La terminal debe seguir abierta. Para detener tu instancia, Ctrl+C. Después puedes abrir Iniciar-Azora.cmd o ejecutar npm.cmd start.

1. En Crear una cuenta elige Cliente o Empresa/profesional. Escribe tu nombre, correo y una frase de al menos 15 caracteres; una empresa también indica el nombre de la consulta.
2. Descarga o guarda la clave privada de recuperación y confirma que la conservaste. No la guardes junto con el respaldo ni la compartas.
3. Si eres empresa, configura nombre de consulta, profesional y jornada. Si eres cliente, abre Reservar para ver consultas publicadas.
4. Crea una ficha, programa una cita y registra su atención o un pago recibido.
5. Abre Configuración → Acceso y respaldos para revisar sesiones, recuperación, segundo factor y copias.
6. Completa tu aviso y política de conservación en Privacidad y solicitudes.

La app no envía recuperaciones por correo. La clave privada permite restablecer el acceso y renovar la contraseña; también reinicia el segundo factor si perdiste tu autenticador. Sin contraseña ni clave de recuperación no se pueden abrir los registros.

Las cuentas anteriores pueden seguir iniciando sesión con su contraseña y crear su clave de recuperación desde Acceso y respaldos. No borres data/ para resolver un problema de acceso.

## 3. Guardar y comprobar una copia

En Acceso y respaldos descarga un JSON cifrado. Guárdalo en una ubicación privada independiente y usa Comprobar un archivo de respaldo para verificar su lectura sin reemplazar registros.

Para copias automáticas, define AZORA_BACKUP_DIR en .env.local con una carpeta privada escribible y reinicia Azora. El servidor comprueba cambios cada 30 minutos mientras está encendido. Una carpeta del mismo disco no cubre pérdida del equipo. Revisa el estado y las copias; no se eliminan automáticamente los archivos antiguos.

Los CSV, comprobantes TXT, exportaciones por paciente y capturas son legibles. No tienen la protección del JSON cifrado.

## 4. Llevar registros a otra computadora

GitHub lleva el código; el traslado clínico es independiente:

1. En el origen, descarga y comprueba un respaldo cifrado.
2. Llévalo por un medio privado autorizado.
3. En el destino, instala Azora y configura su propia cuenta.
4. En Configuración → Restaurar respaldo, selecciona el JSON y revisa la confirmación. Reemplaza los registros de destino y conserva una copia anterior cifrada.
5. Si el archivo es de otro espacio, introduce la contraseña con la que se creó. El acceso de destino permanece igual.

Los respaldos antiguos conservan la contraseña y la clave de recuperación de su fecha de creación. Cambiar el acceso actual no modifica archivos ya descargados.

Para trasladar **la instancia completa del servidor**, detén tu servidor y conserva data/ y .env.local por un medio privado. No los publiques. Copia íntegra la base con su configuración y no arranques dos servidores escribiendo el mismo archivo. En un sistema con WAL, una copia de archivos mientras hay escrituras no equivale a un respaldo consistente.

El respaldo clínico JSON no incluye las credenciales de los proveedores ni sustituye la copia privada de .env.local. Sin AZORA_INTEGRATION_KEY no pueden abrirse los contactos de reservas, las suscripciones Push o los secretos TOTP guardados por esa instancia.

No mezcles trabajo de dos instalaciones locales independientes importando archivos sin acordar cuál contiene los cambios actuales. Para varios dispositivos usa una misma instancia HTTPS, descrita en [DESPLIEGUE.md](DESPLIEGUE.md).

## 5. PWA y trabajo offline

Abre e inicia sesión una vez con servidor disponible para preparar el shell PWA y la copia del navegador. Usa siempre el mismo origen y perfil: localhost, 127.0.0.1 y otros puertos tienen almacenes separados.

Con el servidor detenido puedes recargar desde el Service Worker y desbloquear la copia local con la contraseña. Si el formulario aún ofrece iniciar sesión, pulsa Volver a comprobar el servidor. Al volver el servidor, bloquea e inicia sesión para reanudar la sincronización si la sesión anterior terminó.

El segundo factor protege el acceso al servidor. El desbloqueo offline se basa en la contraseña y la copia local; no permite revocación remota de archivos descargados.

El navegador puede ofrecer instalar Azora. Instalarla no mantiene encendido el servidor ni activa Push por sí solo. Los recordatorios con la app cerrada necesitan la configuración VAPID, permiso del dispositivo, soporte del navegador y servidor funcionando.

## 6. Actualizar

Descarga y comprueba un respaldo antes de actualizar. Detén tu instancia:

~~~powershell
git pull --ff-only
npm.cmd ci
npm.cmd run setup
npm.cmd run check
npm.cmd start
~~~

setup conserva las claves existentes. Si hay cambios locales o conflictos de Git, revísalos antes de actualizar; no uses reset ni borres data/. Recarga la PWA después de actualizar.

## Problemas frecuentes

| Síntoma | Acción |
| --- | --- |
| node:sqlite no existe | Instala Node 24 y vuelve a abrir la terminal. |
| npm.ps1 bloqueado | Ejecuta npm.cmd, sin cambiar políticas del sistema. |
| EADDRINUSE | Revisa si ya tienes Azora funcionando; usa o detén tu propia instancia. |
| MFA no disponible | Ejecuta setup y reinicia con npm start para cargar .env.local. |
| Clave de recuperación rechazada | Usa la clave más reciente del espacio; un respaldo antiguo conserva su acceso anterior. |
| Copia pendiente | Conserva la copia local, inicia sesión con servidor disponible y revisa conflictos antes de reemplazar. |
| Registros ausentes tras clonar | GitHub no incluye pacientes; importa tu respaldo privado. |
| La página no abre | Deja la terminal funcionando y utiliza la URL exacta. |
| Reservas o pagos pendientes de conexión | Es intencional hasta conectar proveedores; sigue DESPLIEGUE.md. |

Para otro puerto define $env:PORT = '4188' en una terminal nueva antes de iniciar. No alternes de origen sin un respaldo.

Consulta [SEGURIDAD.md](SEGURIDAD.md) antes de usar expedientes reales o compartir el repositorio.
