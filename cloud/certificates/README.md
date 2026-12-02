# Certificado público de Supabase

`supabase-ca-2021.crt` es la autoridad pública descargada por el propietario desde **Database Settings → SSL Configuration → Download Certificate** del proyecto de producción. No contiene una clave privada.

- Emisor y sujeto: **Supabase Root 2021 CA**, Supabase Inc.
- SHA-256 del certificado X.509: `80:70:25:AD:50:D4:ED:21:9D:2C:9C:7D:29:9C:00:4F:82:4E:B0:0C:F7:F6:5A:FE:F6:07:D0:7B:72:E6:CA:FA`.
- Vencimiento: **26 de abril de 2031, 10:56:53 UTC**. Revisar y renovar antes de esa fecha o cuando el proveedor cambie su autoridad.

El controlador exige TLS 1.2 o superior y verifica la cadena y el nombre del servidor. Los parámetros SSL de la URL se retiran antes de construir la conexión para que no reemplacen esa configuración. No se desactiva `rejectUnauthorized` ni se modifica la confianza TLS del sistema.

Documentación: [conexiones verificadas de Supabase](https://supabase.com/docs/guides/platform/ssl-enforcement#a-note-about-postgres-ssl-modes) y [configuración SSL de node-postgres](https://node-postgres.com/features/ssl).
