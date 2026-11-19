# Seguridad y publicación del código

Revisión local · Azora 1.3 · 18 de noviembre de 2026.

## Qué protege esta entrega

- `.gitignore` excluye bases SQLite y sus archivos auxiliares, respaldos/exportaciones, variables de entorno privadas, claves, documentos, archivos comprimidos, capturas de trabajo, dependencias y temporales.
- `.env.example` contiene únicamente una plantilla pública sin credenciales. No se carga automáticamente; el servidor lee variables del entorno.
- `npm run security:check` revisa rutas privadas versionadas y patrones comunes de tokens de GitHub, AWS, Google, claves de API y claves privadas. Nunca imprime el valor de una credencial. Es un control básico, no una auditoría completa.
- La verificación preparada para GitHub utiliza acciones oficiales fijadas a commits exactos, permisos de lectura y sin conservar credenciales de checkout ni caché de paquetes. Se verificó la existencia de esas referencias oficiales; la ejecución remota queda pendiente de publicar los cambios.
- La API escucha solo en `127.0.0.1`, valida Host y el origen exacto, requiere sesión para los registros y limita los cuerpos cifrados a 8 MiB (acceso: 64 KiB). Los datos clínicos descifrados mantienen el límite de 5 MB. Los archivos se sirven mediante una lista permitida: no se exponen `.git`, `.env`, documentos, bases ni `auth-server.js`.
- Una sola cuenta propietaria; verificador scrypt con sal aleatoria independiente (N=131072, r=8, p=1), sin contraseña almacenada en texto. A partir de cinco intentos fallidos se bloquea el acceso durante un minuto; el contador persiste en SQLite.
- Sesiones aleatorias con token almacenado como hash, cookie HttpOnly/SameSite=Strict, protección CSRF en escrituras, vencimiento absoluto de 8 horas y del servidor tras 30 minutos sin solicitudes. La interfaz bloquea tras 10 minutos sin interacción o al regresar después de un minuto oculta.
- AES-GCM de 256 bits, IV aleatorio de 96 bits por escritura y contexto autenticado distinto para servidor, navegador y respaldo. La clave no extraíble se deriva con PBKDF2-SHA256 y 600000 iteraciones, y se retira del acceso de la aplicación al bloquear. No se guarda en IndexedDB, localStorage ni SQLite.
- La exportación CSV neutraliza fórmulas iniciadas directamente o precedidas por espacios/tabuladores.
- Las citas con notas o pagos no pueden reasignarse a otro paciente desde la aplicación. Los pagos anulados se conservan.

## Resultado de la revisión de este clon

No se detectaron patrones de credenciales en los archivos de texto actuales ni en los blobs de texto del único commit disponible durante la revisión. La base `data/` no estaba versionada.

Se retiraron del índice de Git, **sin borrar las copias locales**, estos siete archivos de trabajo que sí estaban versionados:

- Configuracion_entorno_desarrollo_Ronda_PWA.docx
- Tabla_comparativa_tipos_de_aplicaciones.docx
- antes-identidad-azora.zip
- prototipo-original.zip
- azora-jornada.jpg
- azora-navegacion-horizontal.jpg
- ronda-funcional.jpg

Esa retirada correspondió a la entrega 1.2; los archivos no forman parte del código actual. Su contenido puede seguir en commits anteriores. No se inspeccionó el interior de binarios/ZIP con el detector de patrones ni referencias remotas ausentes en este clon. Tampoco se cambiaron la visibilidad ni las opciones de seguridad de GitHub.

## Subir esta versión desde tu computadora original

Primero revisa los cambios, especialmente que no aparezcan datos de pacientes ni respaldos:

```powershell
npm.cmd run check
git status --short
git diff --stat
git diff --cached --stat
```

Si todo corresponde a la entrega y quieres publicarlo en tu repositorio:

```powershell
git add -A
git diff --cached --stat
git commit -m "Azora 1.3: acceso local y registros cifrados"
git push
```

No se ejecutaron commit ni push durante esta entrega. Hazlos antes de clonar en la universidad para recibir los cambios nuevos. La carpeta `.github/workflows/` prepara verificaciones para push y pull request; su ejecución remota depende de que GitHub Actions esté habilitado y no se verificó aquí.

## Si ya subiste un secreto o un expediente real

Agregar una regla a `.gitignore` no borra lo publicado ni las versiones anteriores. Si se publicó una contraseña, token o clave, revócalo/rotalo primero en el proveedor. Eliminarlo en el siguiente commit no invalida la credencial.

La limpieza del historial puede requerir reescritura y coordinación con otros clones, forks o cachés. No se hizo automáticamente porque cambia la historia del repositorio y puede afectar a otras personas. Si los documentos, ZIP o capturas anteriores incluyen datos reales privados, hay que evaluar esa limpieza y el manejo de la exposición antes de seguir compartiendo el repositorio.

Referencias: [archivos ignorados de GitHub](https://docs.github.com/en/get-started/git-basics/ignoring-files), [retirar datos sensibles y rotar secretos](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/removing-sensitive-data-from-a-repository).

## No confundir seguridad del repositorio con seguridad clínica

El acceso y el cifrado se aplican después de crear la cuenta propietaria y completar la migración inicial. Hasta entonces, la API de registros ya exige sesión, pero las copias antiguas del disco pueden seguir sin cifrar. La migración conserva los registros y protege también el historial; el servidor compacta SQLite y trunca su WAL. Esto no garantiza borrado forense de copias del sistema operativo, respaldos antiguos o sectores del disco.

El nombre y correo de cuenta, los parámetros de derivación, las revisiones y fechas de almacenamiento permanecen legibles. Los respaldos nuevos contienen registros cifrados, pero sus metadatos de cuenta son legibles. CSV, comprobantes, capturas, ZIP y respaldos exportados antes de esta versión no se cifran automáticamente. Protégelos por separado.

La cookie no lleva Secure porque el servidor actual usa HTTP exclusivamente en loopback. No expongas esta configuración a Internet, no abras puertos del router y no la cambies a `0.0.0.0`. Para un servidor remoto falta diseñar HTTPS, cookies Secure, recuperación de acceso, gestión de usuarios y revisión de seguridad. Un atacante que controle la computadora o modifique el código podría capturar datos mientras el espacio está abierto; el cifrado no sustituye la protección del dispositivo.

No hay recuperación por correo, cambio de contraseña, MFA ni verificación de correo en esta versión. Perder la contraseña impide descifrar tanto los datos como los respaldos. Usa datos ficticios en la universidad. Antes de expedientes reales hacen falta revisión independiente, copias seguras externas y evaluación de las obligaciones de protección de datos aplicables. No se afirma cumplimiento normativo ni auditoría completa.

Los criterios criptográficos y de sesión se contrastaron con [OWASP: almacenamiento de contraseñas](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html), [OWASP: autenticación](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html), [OWASP: sesiones](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html) y [MDN: AES-GCM en Web Crypto](https://developer.mozilla.org/en-US/docs/Web/API/SubtleCrypto/encrypt). Son referencias de diseño, no una certificación de la aplicación.

## Comprobación adicional del historial local

```powershell
node scripts/security-check.mjs --history
```

Los archivos de trabajo antiguos generan avisos: se informa de su presencia, no se eliminan. Esta revisión no sustituye el escaneo de secretos de GitHub ni garantiza ausencia de todo tipo de información sensible. Si tu repositorio tiene disponibles secret scanning y push protection, puedes habilitarlos desde sus opciones de seguridad.
