# Azora en Android · edición local 1.5.4

Esta APK incluye la interfaz y un motor SQLite propio. No necesitas dejar la computadora encendida, usar un cable USB ni contratar un servidor para abrirla. La base se crea vacía al instalar: el paquete no contiene pacientes, contraseñas ni configuraciones de tu computadora.

La actualización **1.5.2** corrige el error «Recurso no encontrado» al abrir la pantalla inicial. Conserva el identificador y la firma de 1.5.1: instálala sobre la versión anterior mediante **Actualizar**, sin desinstalar ni borrar el almacenamiento.

La actualización **1.5.3** añade acceso biométrico opcional. Después de entrar con contraseña, abre **Configuración → Acceso y respaldos → Entrar con huella o biometría**. Requiere Android 9 o posterior y una huella o biometría fuerte compatible ya registrada en el teléfono. Consulta [activación, protección y validación para lanzamiento](BIOMETRIA_Y_LANZAMIENTO.md).

La actualización **1.5.4** corrige el orden de la operación criptográfica de huella, ofrece activarla durante el registro o el inicio con contraseña y la solicita automáticamente al abrir la app para la cuenta recordada que ya la tenga activada. Cancelar permite continuar con contraseña. No se activa sin tu elección.

## Instalar y probar

1. Pasa `artifacts/android/Azora-1.5.4-local.apk` a tu Android por cable o por el medio que prefieras.
2. Abre el archivo en el teléfono. Si Android lo solicita, autoriza a esa aplicación de archivos a instalar esta APK. Después puedes retirar ese permiso. No necesitas activar la depuración USB.
3. Abre **Azora local** y entra en **Crear una cuenta**. Para probar la agenda, registra una cuenta de **Empresa o profesional**. Usa una frase de contraseña de al menos 15 caracteres.
4. Guarda la clave de recuperación fuera de Azora y separada de tus respaldos. El botón **Descargar mi clave** abre el selector de archivos de Android.
5. Registra un paciente, una cita, una nota y un cobro manual. Cierra y vuelve a abrir la aplicación para comprobar que siguen ahí. También puedes probarla sin Wi-Fi ni datos móviles.

Requiere Android 8.0 o posterior y Android System WebView actualizado. Es una APK de pruebas firmada para instalación directa, todavía no una publicación en Google Play ni una aplicación para iPhone.

## Qué funciona en el teléfono

- Registro e inicio de sesión con cuentas separadas de cliente y empresa, creadas únicamente en ese teléfono.
- Para empresas: agenda, pacientes, expedientes, notas, cobros manuales, historial, configuración y herramientas de privacidad de la aplicación.
- Contraseña, recuperación mediante clave privada, bloqueo por inactividad, cierre de sesión y control de las sesiones locales.
- Respaldo cifrado, comprobación y restauración mediante archivos JSON. El selector de Android permite elegir el archivo o la ubicación de destino.
- Exportaciones de expediente, comprobante y movimientos. Estas exportaciones son legibles; el respaldo general sí está cifrado.

Las cuentas de cliente pueden probar registro, acceso y protección de cuenta. La interfaz explica que las reservas entre dispositivos requieren conectar la versión en Internet.

## Datos y respaldo

La aplicación guarda dos copias locales cifradas: una en el almacenamiento de la interfaz y otra en SQLite. **Ambas están en el mismo teléfono**; no sustituyen un respaldo guardado por separado.

Los registros de la consulta utilizan **AES-GCM de 256 bits**, con una clave aleatoria por cuenta. La contraseña protege esa clave mediante PBKDF2-HMAC-SHA-256 con 600 000 iteraciones y sal aleatoria. La clave de recuperación protege otra envoltura de la misma clave. La APK no contiene una contraseña maestra.

SQLite conserva el contenido clínico cifrado; los metadatos de cuenta, como nombre y correo, no están cifrados por Azora. La base está en el espacio privado de la aplicación, no en Descargas. El sistema Android administra la protección del dispositivo. Esta edición desactiva la copia automática de la aplicación y la depuración de WebView, y protege la ventana frente a capturas y vistas previas del sistema.

El servicio interno escucha únicamente en `127.0.0.1`, dentro del teléfono. Las API privadas requieren sesión; las modificaciones requieren además un token CSRF. Las consultas a SQLite se separan por identificador de cuenta. Los intentos de acceso incorrectos se limitan también después de reiniciar la aplicación.

**Antes de desinstalar, borrar el almacenamiento o cambiar de celular:** entra en Configuración → Acceso y respaldos, descarga un respaldo cifrado y guarda una copia fuera del teléfono. Conserva también la contraseña con la que se generó. Desinstalar o borrar los datos elimina la base y las cuentas del dispositivo. La clave de recuperación restablece el acceso a una cuenta existente; por sí sola no reconstruye datos que se hayan borrado.

Para trasladar una consulta desde la computadora: exporta allí el respaldo cifrado, cópialo al teléfono, crea una cuenta de empresa y utiliza **Restaurar respaldo**. Azora solicita la contraseña del respaldo si corresponde a otro espacio. Este traslado es manual; no enlaza ni sincroniza las dos instalaciones.

## Lo que necesita la futura conexión por Internet

Esta edición no comparte automáticamente cuentas ni registros entre teléfonos y computadoras. No publica horarios ni recibe reservas remotas, no cobra con Stripe, no envía correos y no programa Push con la aplicación cerrada. La configuración de segundo factor del servidor tampoco se ofrece en esta APK. Esas funciones siguen perteneciendo a la edición web con su servidor y proveedores configurados.

## Volver a compilar

En Windows, con Android SDK Platform 34, Build Tools 34.0.0 y JDK 11:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/build-android.ps1 -Sdk "$env:LOCALAPPDATA\Android\Sdk" -Jdk "C:\Program Files\Microsoft\jdk-11.0.16.101-hotspot"
```

El script empaqueta una lista explícita de recursos públicos; no copia `data`, `.env`, respaldos ni otros archivos de la carpeta. Produce la APK, verifica su firma con `apksigner` y genera un archivo SHA-256 en `artifacts/android`.

La compilación comprueba que todas las rutas del ZIP usan `/`, que existe `assets/web/index.html` y que están presentes los módulos obligatorios. La prueba `scripts/test-android-assets.mjs` comprueba además la pantalla inicial, los tipos de contenido y las dependencias JavaScript/CSS servidas por la APK instalada en el emulador; reproduce el fallo en 1.5.1 y pasa en 1.5.2.

La firma de pruebas se conserva en `secrets/android-local`, excluida de Git. Guarda esa carpeta de manera privada: las actualizaciones de una APK instalada deben conservar la firma. La instalación de una actualización compatible mantiene los datos; no desinstales primero. Estas claves de pruebas no son una estrategia de firma para las tiendas.

## Pruebas de desarrollo

`scripts/start-android-qa.ps1` crea un emulador independiente llamado AzoraQA bajo `android-local/.qa`, utilizando la imagen Android 35 instalada. No usa datos de un teléfono real. `scripts/test-android-api.mjs` comprueba el contrato de cuentas, cifrado y almacenamiento contra ese emulador con datos ficticios, mediante un reenvío ADB local de `54187` a `4187`. No ejecutes ese script contra una instalación de uso real.

## Documentación de Android consultada

- [Almacenamiento privado y eliminación de archivos al desinstalar](https://developer.android.com/training/data-storage/app-specific).
- [WebView y acceso a un servidor local](https://developer.android.com/develop/ui/views/layout/webapps/access-local-server).
- [Firma y verificación de APK con apksigner](https://developer.android.com/tools/apksigner).
