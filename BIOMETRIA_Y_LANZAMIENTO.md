# Acceso biométrico de Azora

## Probar en Android

La APK **1.5.4-local** incorpora activación opcional durante el registro y solicitud automática al abrir Azora, por cuenta y por teléfono. Instálala como actualización, sin desinstalar ni borrar los datos.

1. Al crear una cuenta, puedes marcar **Quiero entrar con mi huella al abrir Azora**. La opción no viene marcada y solo aparece con biometría compatible disponible.
2. Si ya tienes cuenta, escribe tu correo en el acceso. Si todavía no activaste la huella, puedes marcar **Activar huella después de entrar con mi contraseña**. También sigue disponible la activación desde **Configuración → Acceso y respaldos**.
3. Confirma en el diálogo de Android. Cancelar no elimina la cuenta: puedes continuar con contraseña y activarla después.
4. Cierra y vuelve a abrir Azora. La cuenta recordada que tenga huella activada solicitará automáticamente el diálogo de Android, sin escribir de nuevo el correo ni pulsar el botón.
5. Si cancelas el diálogo, no se repetirá en bucle. Puedes usar la contraseña o volver a pulsar **Entrar con biometría**.

Si en 1.5.3 no pudiste activar la huella, entra una vez con contraseña y actívala con esta actualización. Tener una cuenta registrada por sí solo no autoriza el uso de huella: la activación requiere tu elección y la confirmación de Android.

La cuenta también se recuerda en el almacenamiento privado de Android. Esto permite recuperarla para el acceso aunque falte su identificador en el almacenamiento de la interfaz. La contraseña no se guarda.

Requiere una huella registrada y Android 9 o posterior. En Android 11 o posterior también admite otros sensores clasificados como biometría fuerte por Android. En Android 8 o en equipos sin sensor compatible se mantiene el acceso con contraseña. Azora no registra huellas: esa configuración se hace en los ajustes del teléfono.

La activación acepta cualquier biometría fuerte que Android tenga registrada en ese dispositivo. Actívala únicamente en un teléfono cuyo acceso controles.

## Cómo protege el acceso

- Android muestra el diálogo de autenticación; Azora no dibuja un lector ni recibe imágenes o plantillas de huellas.
- Una clave AES-GCM de 256 bits generada en **Android Keystore** protege una copia cifrada de la clave de datos de la cuenta. La clave de Keystore no se exporta y exige una operación biométrica autorizada cada vez que se usa.
- El resultado biométrico debe autorizar el descifrado real de la clave. Recibir un callback de éxito, sin un `CryptoObject` válido y sin poder descifrar, no abre la cuenta.
- La contraseña se comprueba al activar o desactivar la función; no se conserva para volver a iniciar sesión.
- Cada envoltura está vinculada a la cuenta y a su configuración de cifrado. Cambiar o recuperar la contraseña, o renovar la recuperación, elimina ese acceso biométrico local.
- Las nuevas huellas invalidan la clave de Keystore. Si Android invalida el acceso, entra con contraseña y actívalo nuevamente. Quitar la protección de pantalla también puede invalidarlo.
- Las operaciones pendientes caducan a los dos minutos y el material temporal se borra. El resultado de un acceso es de un solo uso.
- Solo el WebView nativo recibe una capacidad de proceso mediante una cookie HttpOnly, emitida al abrir la app desde código nativo. Otro cliente que llame al servidor localhost no puede iniciar ni consumir operaciones biométricas.
- El acceso biométrico abre una sesión nueva y descifra el espacio. Para cambios de credenciales y exportaciones sensibles se mantiene la confirmación de contraseña de la aplicación.
- Con biometría configurada, pasar la aplicación a segundo plano bloquea el espacio al volver. Los selectores de archivos que abre Azora para respaldar o importar se exceptúan para permitir terminar la operación.

La activación no se incluye en los respaldos de expedientes y no se transfiere a otro teléfono. La contraseña y la clave de recuperación siguen siendo necesarias como alternativas.

## Comprobaciones antes de publicar Android

El mecanismo usa APIs de Android y puede conservarse al preparar la distribución de la app. La APK actual sigue siendo la edición local de pruebas: no agrega sincronización ni un servidor en Internet.

Antes de distribuirla como versión de lanzamiento se debe completar la prueba con sensores físicos: activación, acceso correcto, intento fallido, cancelación, bloqueo temporal del sensor, cambios de huellas, cambio de contraseña, recuperación, reinicio del teléfono y actualización de una APK ya instalada. También se deben verificar la firma de publicación y los requisitos vigentes de la tienda.

No se considera validado un lector físico por el hecho de que compile una APK o pase una prueba de cifrado en el emulador. Las comprobaciones automáticas cubren la apertura de recursos, el cifrado y los límites de acceso entre clientes locales; la confirmación biométrica en un teléfono real es una validación adicional.

### Correcciones y comprobaciones de 1.5.4

- Se movió la actualización de datos autenticados AES-GCM (AAD) hasta después de que Android autorice el `CryptoObject`. Antes podía invalidar una operación de Keystore que exigía autenticación por cada uso.
- El resultado debe contener exactamente el `Cipher` preparado para ese diálogo. Una operación distinta o una cuenta distinta se rechaza.
- El diálogo espera a que la actividad esté en primer plano. Un cambio de estado asociado al propio diálogo no se trata como si el usuario hubiera abandonado la aplicación. Salir de Azora o bloquear la pantalla mantiene el bloqueo del espacio.
- Se distinguen cancelación, bloqueo temporal, huella no registrada e incompatibilidad. Los fallos criptográficos incluyen un código breve para comunicar el problema sin revelar claves.
- La compilación ejecuta una prueba JVM con un proveedor que rechaza operaciones anteriores a la autorización. Reproduce la secuencia anterior y comprueba activación, apertura AES-GCM y rechazo de otra cuenta/operación. Es una prueba de protocolo criptográfico; no simula una validación física exitosa.
- La prueba instrumentada, firmada y separada de la APK distribuida, comprueba dentro de Android el acceso nativo del WebView, el registro con activación opcional que no llega a completarse, la cuenta recordada y la alternativa con contraseña. Usa exclusivamente una cuenta ficticia y el emulador sin huellas registradas.
- Las pruebas JavaScript comprueban que solo se solicita automáticamente una vez, para la cuenta recordada y con la pantalla visible. Cancelar no inicia solicitudes repetidas.

La instrumentación se construye con `scripts/build-android-instrumentation.ps1`. Sus archivos y credenciales ficticias se generan en `android-local/.qa`, excluido de Git. No se empaquetan ni se habilitan accesos de prueba en la APK que recibe el usuario.

## PWA en el navegador: fuera de este alcance

El alcance acordado para esta entrega es la APK Android y su futura publicación en Play Store. No se incorpora acceso biométrico al navegador en esta actualización.

El navegador no utiliza el Keystore privado de esta APK. El acceso biométrico web requiere una integración de **passkeys/WebAuthn**, con desafíos verificados por el servidor, dominio y origen definidos. Azora cifra los expedientes con una clave propia: autenticar una passkey no basta por sí solo para descifrar esa clave.

La edición web conserva por ahora su acceso con contraseña. Esta entrega no presenta el acceso nativo como si ya fuera un inicio de sesión web ni conecta cuentas de teléfonos diferentes. La integración web de passkeys y su protección de la clave cifrada deben probarse junto con el dominio HTTPS de lanzamiento.

## Fuentes oficiales consultadas

- [Diálogo biométrico y CryptoObject](https://developer.android.com/identity/sign-in/biometric-auth).
- [Restricciones de uso y protección de claves en Android Keystore](https://developer.android.com/privacy-and-security/keystore).
- [Parámetros de autenticación de KeyGenParameterSpec](https://developer.android.com/reference/android/security/keystore/KeyGenParameterSpec.Builder).
- [Implementación AOSP de Cipher y actualización de AAD en Keystore](https://github.com/aosp-mirror/platform_frameworks_base/blob/master/keystore/java/android/security/keystore2/AndroidKeyStoreCipherSpiBase.java).
- [Passkeys y su relación con WebAuthn](https://developer.android.com/identity/passkeys).
