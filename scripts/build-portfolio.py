"""Portafolio de entrega. Solo consume evidencia pública y capturas ficticias."""
from pathlib import Path
import json
from xml.sax.saxutils import escape
from reportlab.pdfgen import canvas
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, Image, PageBreak, Flowable, Preformatted
from reportlab.lib import colors
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.enums import TA_LEFT
from reportlab.lib.pagesizes import A4
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.lib.utils import ImageReader

ROOT=Path(__file__).resolve().parents[1]
OUT=ROOT/'artifacts/documentos/portafolio-base.pdf'
OUT.parent.mkdir(parents=True,exist_ok=True)
LH=json.loads((ROOT/'artifacts/lighthouse/azora-mobile.report.json').read_text('utf-8'))
SHOT=ROOT/'artifacts/screenshots'
for name,file in [('Azora','arial.ttf'),('AzoraBold','arialbd.ttf')]:
    pdfmetrics.registerFont(TTFont(name,'C:/Windows/Fonts/'+file))
pdfmetrics.registerFontFamily('Azora',normal='Azora',bold='AzoraBold')
INK=colors.HexColor('#253e4d'); COPPER=colors.HexColor('#b57549')
MUTED=colors.HexColor('#596b70'); PALE=colors.HexColor('#f2f5f3'); LINE=colors.HexColor('#d8dfdc')
styles={
 'body':ParagraphStyle('body',fontName='Azora',fontSize=10,leading=14.5,textColor=INK,spaceAfter=8),
 'small':ParagraphStyle('small',fontName='Azora',fontSize=8.5,leading=11.5,textColor=MUTED,spaceAfter=7),
 'title':ParagraphStyle('title',fontName='AzoraBold',fontSize=25,leading=29,textColor=INK,spaceAfter=14),
 'subtitle':ParagraphStyle('subtitle',fontName='AzoraBold',fontSize=12.5,leading=17,textColor=INK,spaceBefore=9,spaceAfter=7),
 'over':ParagraphStyle('over',fontName='AzoraBold',fontSize=8.5,leading=12,textColor=COPPER,spaceAfter=10),
 'cell':ParagraphStyle('cell',fontName='Azora',fontSize=8.6,leading=12,textColor=INK),
 'th':ParagraphStyle('th',fontName='AzoraBold',fontSize=8.6,leading=12,textColor=colors.white),
 'code':ParagraphStyle('code',fontName='Courier',fontSize=8,leading=11,textColor=INK,backColor=PALE,borderPadding=9,spaceBefore=7,spaceAfter=10),
}
W=A4[0]-88
story=[]
content=[]
def p(text,kind='body'): return Paragraph(text,styles[kind])
def add(text,kind='body'):
    story.append(p(text,kind));content.append({'type':'paragraph','kind':kind,'text':text})
def sub(text):add(text,'subtitle')
def step(n,title,text):add(f'<b>{n}. {title}</b> {text}')
def table(headers,rows,widths=None):
    content.append({'type':'table','headers':headers,'rows':rows,'widths':widths})
    data=[[p(escape(str(x)),'th') for x in headers]]+[[p(str(x),'cell') for x in row] for row in rows]
    t=Table(data,colWidths=widths or [W/len(headers)]*len(headers),hAlign='LEFT',repeatRows=1)
    t.setStyle(TableStyle([('BACKGROUND',(0,0),(-1,0),INK),('VALIGN',(0,0),(-1,-1),'TOP'),('LEFTPADDING',(0,0),(-1,-1),9),('RIGHTPADDING',(0,0),(-1,-1),9),('TOPPADDING',(0,0),(-1,-1),8),('BOTTOMPADDING',(0,0),(-1,-1),8),('ROWBACKGROUNDS',(0,1),(-1,-1),[colors.white,PALE]),('LINEBELOW',(0,1),(-1,-1),.4,LINE)]))
    story.extend([t,Spacer(1,9)])
def pic(name,width=W):
    content.append({'type':'image','name':name})
    path=SHOT/name
    iw,ih=ImageReader(str(path)).getSize()
    story.extend([Image(str(path),width=width,height=width*ih/iw,hAlign='LEFT'),Spacer(1,6)])
def page(section,title,lead):
    if story:story.append(PageBreak());content.append({'type':'break'})
    add(section,'over');add(title,'title');add(lead)
def code(text):story.append(Preformatted(text,styles['code']));content.append({'type':'code','text':text})
def foot(c,doc):
    c.setStrokeColor(LINE);c.setLineWidth(.6);c.line(44,37,A4[0]-44,37)
    c.setFont('Azora',8);c.setFillColor(MUTED);c.drawString(44,24,'AZORA 1.6  /  Entrega web  /  1 de diciembre de 2026')
    c.drawRightString(A4[0]-44,24,str(doc.page))
    if doc.page>1:
        c.setFont('AzoraBold',8);c.setFillColor(INK);c.drawString(44,A4[1]-30,'AZORA  /  PORTAFOLIO DE INGENIERÍA Y DESPLIEGUE')

class Architecture(Flowable):
    def __init__(self):Flowable.__init__(self);self.width=W;self.height=272
    def draw(self):
        c=self.canv
        def box(x,y,w,h,title,lines,fill=PALE):
            c.setFillColor(fill);c.setStrokeColor(LINE);c.roundRect(x,y,w,h,6,fill=1,stroke=1)
            c.setFillColor(INK);c.setFont('AzoraBold',9.5);c.drawString(x+10,y+h-17,title)
            c.setFont('Azora',8)
            for i,text in enumerate(lines):c.drawString(x+10,y+h-32-i*12,text)
        def arrow(x,y,xx,yy):
            c.setStrokeColor(COPPER);c.setLineWidth(1);c.line(x,y,xx,yy)
            import math
            angle=math.atan2(yy-y,xx-x)
            for offset in [-.5,.5]:c.line(xx,yy,xx-6*math.cos(angle+offset),yy-6*math.sin(angle+offset))
        box(0,186,235,75,'Cliente / App Shell',['HTML, CSS y módulos JavaScript','CSR: agenda y expedientes','Web Crypto: descifrado en memoria'])
        box(0,85,235,75,'Persistencia del navegador',['IndexedDB: copia y cola cifradas','Cache API: interfaz pública','SW: offline, sync y recepción Push'])
        box(280,186,227,75,'Vercel / API Node 24',['HTTPS, cookies y CSRF','SSR: /guia sin JavaScript','Roles, revisiones y reservas'])
        box(280,85,227,75,'Supabase / PostgreSQL',['Esquema privado y RLS por cuenta','Carga clínica cifrada y revisiones','Sesiones, reservas y trabajos Push'])
        box(0,0,235,60,'Cloudflare Turnstile',['Validación del registro y reservas','Token validado en el servidor'])
        box(280,0,227,60,'Planificador y proveedor Push',['pg_cron + pg_net + Vault','Aviso genérico al Service Worker'])
        arrow(117,186,117,160);arrow(132,160,132,186)
        arrow(235,224,280,224);arrow(280,209,235,209)
        arrow(393,186,393,160)
        arrow(235,30,280,199);arrow(393,85,393,60)
        arrow(280,30,235,100)
        c.setFont('Azora',7.5);c.setFillColor(MUTED);c.drawString(239,233,'API');c.drawString(399,171,'TLS');

# 1
add('UNIDAD I + UNIDAD II  /  VERSIÓN WEB 1.6','over')
story.append(Spacer(1,24));add('Azora','title')
add('Portafolio de ingeniería<br/>y despliegue','title')
add('Agenda, expedientes y cobros para una consulta independiente. Entrega pública, arquitectura, seguridad, pruebas y manuales.');story.append(Spacer(1,15))
table(['Entregable','Acceso'],[
 ['Aplicación HTTPS','<link href="https://azora-blush.vercel.app" color="#253e4d">https://azora-blush.vercel.app</link>'],
 ['Repositorio con historial','<link href="https://github.com/AngelHS12-svg/Azora" color="#253e4d">github.com/AngelHS12-svg/Azora</link>'],
 ['Guía renderizada en el servidor','<link href="https://azora-blush.vercel.app/guia" color="#253e4d">azora-blush.vercel.app/guia</link>'],
 ['Fecha de corte','1 de diciembre de 2026 · México'],
], [145,W-145])
sub('Resultado de la entrega')
add('PWA publicada con registro de cliente y empresa, datos remotos privados, copia local cifrada, reservas y planificador Push activo. El propietario confirmó recepción de un aviso con la app cerrada y navegación en modo avión desde su celular.')
add('Las capturas de este documento pertenecen a una consulta ficticia de QA. No contienen pacientes reales. Los resultados automáticos y las confirmaciones manuales se identifican por separado.','small')
table(['Lectura del portafolio','Páginas'],[['01 Análisis, definición y entorno','2-3'],['02 Arquitectura, interfaz y datos','4-6'],['03 Seguridad y aseguramiento de calidad','7-8'],['04 Despliegue y manuales','9-14'],['Referencias y cierre','15']],[W-80,80])

# 2
page('01 / ANÁLISIS Y DEFINICIÓN','Una consulta con continuidad','El problema es la separación entre agenda, notas y pagos: una cita puede cambiar, un abono quedar fuera del saldo o un expediente no estar disponible cuando falla Internet.')
sub('Objetivo y alcance')
add('Azora reúne la jornada, el expediente y la cuenta de cada consulta. Permite registrar pacientes, agendar sin cruces, conservar notas con enmiendas, registrar abonos y descargar copias cifradas. Una empresa administra su consulta; un cliente revisa sus propias reservas.')
add('La entrega web incluye cuentas independientes, reservas públicas configurables, recuperación mediante clave privada, MFA opcional y sincronización de una copia clínica cifrada. El alcance mantiene una persona propietaria por empresa; no incorpora empleados con permisos internos.')
sub('Elección de plataforma aplicada a Azora [1]')
table(['Alternativa','Aplicación al caso','Decisión'],[
 ['Web tradicional','Se abre desde un enlace, pero el trabajo offline necesita desarrollo adicional.','Insuficiente sin caché y persistencia.'],
 ['Nativa Android/iOS','Integra hardware a fondo; requiere mantenimiento por plataforma y distribución por tiendas.','La edición Android local continúa por separado.'],
 ['Multiplataforma / híbrida','Comparte código, pero suma empaquetado y validación en cada tienda.','Útil para una fase posterior.'],
 ['PWA','Una URL HTTPS, instalación desde el navegador, App Shell y datos locales. Push y Background Sync dependen del navegador.','Elegida para la entrega web y el acceso desde distintos equipos.'],
],[95,265,W-360])
sub('Criterios de aceptación')
add('Abrir la aplicación por HTTPS; iniciar una cuenta sin credenciales predeterminadas; conservar el aislamiento entre consultas; consultar la copia local sin red; recuperar los envíos pendientes sin sobrescribir otra revisión; documentar las pruebas y los pasos de instalación.')

# 3
page('01 / ENTORNO','Herramientas y parámetros','El repositorio conserva dos formas de ejecución: el servidor SQLite para una computadora y el API PostgreSQL para la web. Sus cuentas y registros son independientes.')
table(['Herramienta','Uso y configuración'],[
 ['JavaScript ESM, HTML y CSS','Interfaz CSR sin framework; módulos por función, SVG propios y diseño adaptable.'],
 ['Node.js / npm','Node 24 o superior; npm ci usa package-lock.json. Producción: Node 24.x.'],
 ['PostgreSQL / pg 8.23.1','Supabase en us-east-1. Pooler con TLS validado; máximo 3 conexiones por instancia del API.'],
 ['Web Crypto / IndexedDB','AES-GCM de 256 bits, claves envueltas y copia local por cuenta. Cache API conserva la interfaz.'],
 ['Vercel / CLI 68.2.0','Archivos dist/ y función api/azora.js. Región iad1; duración máxima configurada: 120 s.'],
 ['Supabase CLI 3.5.0','Generación de migraciones; aplicación transaccional mediante el migrador del proyecto.'],
 ['OTPAuth 9.6.0 / QRCode 1.5.4','Segundo factor TOTP y QR generado sin un servicio de imágenes externo.'],
 ['web-push 4.0.0 / Turnstile','Avisos firmados con VAPID y protección del alta y las reservas.'],
 ['Git / GitHub Actions','Historial de cambios y pruebas; el enlace GitHub-Vercel requiere autorización del propietario.'],
 ['Node Test / Lighthouse 13.6.0','Regresiones, QA y auditoría móvil simulada. fake-indexeddb 6.2.8 solo para pruebas.'],
],[145,W-145])
sub('Parámetros de referencia')
add('<b>Desarrollo:</b> http://127.0.0.1:4187, .env.local y SQLite. <b>Producción:</b> https://azora-blush.vercel.app, variables de servidor en Vercel y esquema azora_private en PostgreSQL. No se escribe una base SQLite en el disco efímero del hosting.')
add('Los secretos, datos locales, APK, firmas y archivos .env están excluidos de Git. El certificado CA de Supabase sí es público y está versionado en cloud/certificates/.','small')

# 4
page('02 / UI Y NAVEGACIÓN','La jornada como punto de partida','La navegación usa cuatro destinos: Jornada, Agenda, Pacientes y Cobros. En escritorio aparecen arriba; en móvil se ubican al alcance del pulgar, en la barra inferior.')
pic('azora-jornada-escritorio.jpg')
add('Captura real de producción con datos ficticios. El abono de QA ya está incluido: $825.50 cobrados en el día y $1,574.50 pendientes.','small')
table(['Decisión de interfaz','Motivo'],[['Fecha, horario y siguiente acción','El profesional identifica qué ocurre hoy antes de revisar métricas.'],['Importes MXN con centavos','Los saldos se calculan con enteros en centavos; no se muestran cifras promocionales inventadas.'],['Azul #253e4d, fondo #f5f6f3 y acento cobre','Jerarquía sobria; los estados incluyen texto e iconos, además de color.'],['Panel de consulta y formularios concretos','Una cita conserva paciente, atención y cuenta. Las acciones sensibles piden confirmación de identidad.']],[175,W-175])

# 5
page('02 / ARQUITECTURA','Del navegador a la base privada','La interfaz comparte el contrato de API con la edición local. La implementación cloud cambia la persistencia y las tareas programadas, sin depender de archivos del servidor.')
sub('App Shell, manifiesto y arranque')
add('manifest.webmanifest también se ofrece como manifest.json. Declara el nombre de Azora, start_url y scope en ./, display standalone, tema #253e4d y fondo #f5f6f3. Incluye iconos de 192 y 512 píxeles y uno maskable de 512. En una instalación compatible, el sistema usa estos recursos para la pantalla de inicio. [1]')
add('El App Shell contiene la estructura HTML, las hojas de estilo y los módulos de navegación. Mientras se comprueba la cuenta aparece el estado de carga; después se abre Jornada para la empresa o el portal de citas para el cliente. El Service Worker registra el alcance de la aplicación y conserva la interfaz pública para abrirla sin red.')
story.extend([Architecture(),Spacer(1,12)]);content.append({'type':'diagram'})
sub('App Shell y renderizado híbrido')
add('<b>CSR:</b> app.js genera agenda, fichas, notas y cobros después de abrir el espacio cifrado. El servidor no necesita descifrar las notas para construir estas pantallas. <b>SSR:</b> /guia llega como HTML completo desde public-pages.js y funciona sin JavaScript; es contenido público de instalación y uso.')
sub('Patrones y responsabilidades')
add('Los módulos de autenticación, estado clínico, reservas y trabajos están separados. El adaptador de datos aplica transacciones y roles limitados. Las escrituras usan revisión esperada; las reservas utilizan bloqueo por consulta e idempotencia. La cola local conserva pendientes cifrados y evita perder ediciones durante un envío.')
add('Los límites de confianza son el dispositivo, el API y la base. Turnstile reduce altas automatizadas; no sustituye autenticación ni permisos. El planificador utiliza su token exclusivo y no una sesión humana. [2, 3, 4]','small')

# 6
page('02 / DATOS Y SINCRONIZACIÓN','Una copia local, una revisión remota','El modelo clínico está cifrado como una carga por consulta. Las tablas operativas permiten autenticar, reservar y programar avisos sin publicar los expedientes.')
table(['Capa / entidades','Datos y relaciones'],[
 ['Modelo clínico del cliente','Pacientes 1:N citas; pacientes 1:N notas; citas 1:N pagos. Las enmiendas conservan el original. Solicitudes y auditoría forman parte del mismo espacio cifrado.'],
 ['accounts / sessions','Cuenta con rol y configuración de bóveda; sesiones revocables ligadas a su versión de credenciales.'],
 ['workspaces / workspace_history','account_id identifica la consulta. Carga cifrada, revisión y hasta 20 revisiones anteriores.'],
 ['booking_settings / busy_slots / reservations','Configuración pública, horarios ocupados mínimos y reserva de empresa/cliente. Contactos cifrados con clave del servidor.'],
 ['state_uploads / state_chunks','Carga grande segmentada, dueño, vencimiento de 10 min y verificación SHA-256 antes de confirmar.'],
 ['push_subscriptions / reminder_jobs','Destinos cifrados, hora del aviso, intentos, arrendamiento temporal y estado de envío.'],
],[172,W-172])
sub('Secuencia al guardar y recuperar conexión')
step(1,'Guardar aquí.','Se valida el cambio y se cifra la copia de IndexedDB. La cola conserva ciphertext y disponibilidad mínima; no guarda contraseña ni clave de descifrado.')
step(2,'Enviar.','Con conexión y sesión vigente, la página o Background Sync obtiene CSRF y comprueba que la cuenta de la cola sea la sesión actual.')
step(3,'Confirmar.','El API valida la revisión esperada y confirma una nueva. Un recibo reconoce lo enviado sin borrar modificaciones que llegaron durante la subida.')
step(4,'Resolver conflicto.','Un 409 conserva el pendiente y pide revisar las copias. Una sesión vencida exige iniciar sesión; no se fusionan notas automáticamente.')
add('El SW usa Network First con respuesta de caché para la interfaz; excluye APIs privadas y reservas. /guia se conserva tras visitarla. Background Sync depende del navegador: al reabrir o recuperar conexión existe un reintento desde la página. [5, 6]','small')

# 7
page('03 / SEGURIDAD','Protección por capas','Las medidas implementadas reducen riesgos concretos. No representan una certificación médica ni una garantía de seguridad absoluta.')
table(['Control','Implementación y límite'],[
 ['Transporte y origen','HTTPS, HSTS y TLS a PostgreSQL con CA y nombre verificados. Sin desactivar la validación del certificado. CSP, nosniff, frame-ancestors y validación de origen.'],
 ['Contraseña y sesión','scrypt en el servidor. Cookie __Host-azora_session con Secure, HttpOnly y SameSite=Strict; CSRF y revocación. Vida máxima de 8 h e inactividad de 30 min en el servidor.'],
 ['Cifrado clínico','AES-GCM de 256 bits en el navegador; clave de datos aleatoria envuelta mediante PBKDF2-HMAC-SHA256 con 600 000 iteraciones. Recuperación con una clave privada independiente.'],
 ['MFA y bloqueo','TOTP opcional con rechazo de reutilización. El espacio abierto se bloquea tras 10 min sin actividad o al regresar después de 1 min en segundo plano.'],
 ['Separación de consultas','Esquema azora_private, permisos por rol y RLS por account_id. Runtime sin administrador ni BYPASSRLS. El contexto dura una transacción.'],
 ['Datos operativos','Horarios e identificadores mínimos no se cifran como notas. Contactos, secretos MFA y destinos Push usan cifrado del servidor; el operador puede procesarlos.'],
 ['Recuperación y dispositivos','Descarga cifrada y clave fuera de Azora. Revocar una sesión bloquea el servidor; no borra una copia ya descargada. Protege y bloquea también el dispositivo.'],
],[135,W-135])
sub('Privacidad y responsabilidad del servicio [7]')
add('En México, la información de salud es un dato personal sensible conforme a la LFPDPPP vigente. El responsable de la consulta debe definir su aviso, finalidades, consentimiento cuando corresponda, conservación y atención de derechos ARCO. Azora aporta registros y seguimiento; no sustituye esos procedimientos ni la revisión legal.')
add('La base está en Estados Unidos: la contratación de proveedores y el tratamiento internacional deben reflejarse en la evaluación y documentación del responsable. No se afirma cumplimiento automático por usar cifrado. Referencia legal consultada: nueva ley de 20/03/2025, reforma de 14/11/2025.','small')

# 8
page('03 / QA Y AUDITORÍA','Evidencia de lo que se comprobó','Las pruebas usan datos ficticios. Los resultados siguientes corresponden a esta entrega; las confirmaciones del teléfono provienen del propietario.')
table(['Prueba','Resultado y evidencia'],[
 ['Suite y detector','45 pruebas aprobadas; 0 fallidas y 0 alertas. Incluye regresiones locales, precaché y cola IndexedDB.'],
 ['Base remota real','TLS validado; aislamiento RLS; registro de empresas/clientes; cifrado, CAS, carga grande, reservas concurrentes e idempotencia, cancelación, MFA y recuperación aprobados.'],
 ['HTTP del despliegue','13 verificaciones aprobadas. Archivos públicos 200, módulos privados 404 y APIs protegidas 401 sin sesión. Registro abierto y Turnstile configurado.'],
 ['CSR y SSR','Panel privado abierto en navegador; /guia servido como HTML completo. Prueba de SSR sin depender de JavaScript.'],
 ['Sincronización','Pruebas de cola y transporte aprobadas: sesión ajena/vencida, 409, error de red y edición durante subida. El API real persistió y recuperó ciphertext y una carga grande.'],
 ['Teléfono / reporte manual','El propietario confirmó Push con Azora cerrada y navegación entre Jornada, Agenda y Pacientes en modo avión, seguida de reconexión. Sin captura del aviso ni medición del SO.'],
 ['Recorrido visual','Acceso, expediente, abono $275.50, saldo $374.50 y reapertura. Sin errores de consola en el recorrido; sin desborde del documento a 390 y 1440 px.'],
 ['Hardware / Web Share','Compartir comprobante invoca navigator.share por gesto del usuario. Si no existe, copia o descarga TXT. No se documenta envío real a un destinatario.'],
],[130,W-130])
scores={k:round(v['score']*100) for k,v in LH['categories'].items()}
sub('Lighthouse '+LH['lighthouseVersion']+' - acceso público [8]')
table(['Rendimiento','Accesibilidad','Buenas prácticas','SEO'],[[scores['performance'],scores['accessibility'],scores['best-practices'],scores['seo']]])
add('Perfil móvil simulado: FCP 1.0 s; LCP 1.3 s; CLS 0. Fecha del informe: 01/12/2026, 23:04 (México). Los informes HTML y JSON originales se conservan en artifacts/lighthouse/. No se auditaron con Lighthouse las vistas privadas.','small')
add('Chrome retiró la categoría PWA de Lighthouse. Instalabilidad, manifiesto, SW y offline se verifican por separado; no se presenta una puntuación PWA ficticia. Los valores son de laboratorio, no una garantía para toda red. [9]','small')

# 9
page('04 / MANUAL TÉCNICO','Clonar y ejecutar en la universidad','Se requiere Git, Node.js 24 o superior y npm. No copies bases de pacientes ni archivos secretos a una computadora compartida.')
code('git clone https://github.com/AngelHS12-svg/Azora.git\ncd Azora\nnpm.cmd ci\nnpm.cmd run setup\nnpm.cmd run check\nnpm.cmd start')
add('Abrir <b>http://127.0.0.1:4187/</b> y conservar la terminal encendida. Ctrl+C detiene el servidor. No abrir index.html con doble clic ni usar Live Server para las funciones de cuenta.')
sub('Qué crea esta instalación')
add('setup crea .env.local si no existe y prepara las claves locales; no sobrescribe la configuración existente. El servidor escucha en 127.0.0.1 y usa SQLite en data/. Es una instalación independiente: no recupera automáticamente las cuentas del teléfono ni las de la web.')
table(['Comando','Finalidad'],[['npm.cmd run build:web','Prepara dist/ solo con archivos públicos.'],['npm.cmd run check','Pruebas automatizadas y detector de archivos o credenciales.'],['npm.cmd audit --omit=dev','Consulta vulnerabilidades conocidas de dependencias de producción.'],['npm.cmd run check:cloud','Comprueba conexión cloud configurada; requiere secretos administrativos guardados por el responsable.'],['npm.cmd run test:cloud','Prueba aislada contra la base seleccionada; crea y retira exclusivamente sus cuentas ficticias. No se ejecuta desde PR no revisado.']],[185,W-185])
sub('Respaldo y traslado')
add('Usa «Descargar respaldo cifrado» y conserva la contraseña correspondiente y la clave de recuperación por separado. Clonar Git no copia registros. Los respaldos antiguos continúan requiriendo la contraseña con la que se generaron.')
add('Para otro equipo que solo necesite usar el servicio publicado, basta abrir la URL HTTPS: no necesita instalar Node ni clonar el repositorio.','small')

# 10
page('04 / MANUAL TÉCNICO','Configurar y desplegar la web','La configuración de producción vive en Vercel; la copia administrativa local está bajo secrets/cloud/. Ningún valor secreto se incluye en este portafolio.')
table(['Variables','Propósito'],[
 ['AZORA_DATABASE_URL','Conexión limitada del API. Nunca usar la conexión administradora como runtime.'],
 ['AZORA_INTEGRATION_KEY','Cifrado operativo del servidor; conservar y respaldar por un medio privado.'],
 ['CRON_SECRET','Token del planificador; también guardado en Supabase Vault.'],
 ['VAPID_PRIVATE_KEY / VAPID_PUBLIC_KEY / VAPID_SUBJECT','Firma y configuración de Web Push. Solo la clave pública se entrega al navegador.'],
 ['TURNSTILE_SECRET_KEY / TURNSTILE_SITE_KEY','Verificación en servidor y widget público de Cloudflare.'],
 ['PUBLIC_ORIGIN / AZORA_REGISTRATION_OPEN','Origen HTTPS exacto / valor 1 para permitir altas o 0 para cerrarlas.'],
 ['SUPABASE_POSTGRES_URL / AZORA_EXPECTED_PROJECT_REF','Solo operaciones administrativas de migración y confirmación del destino.'],
],[218,W-218])
step(1,'Preparar Supabase.','Confirmar la base correcta; aplicar las migraciones con scripts/migrate-cloud.mjs. La conexión de administración no se publica. El migrador registra SHA-256 y rechaza alterar una migración ya aplicada.')
step(2,'Configurar Vercel.','Node 24.x, región iad1, npm ci --ignore-scripts, npm run build:web y salida dist/. Usar las rutas y cabeceras de vercel.json. Guardar secretos solo en Production.')
step(3,'Configurar Turnstile.','Widget Managed para azora-blush.vercel.app, sin protocolo ni ruta. Guardar ambas variables; los cambios de entorno exigen otro despliegue.')
step(4,'Verificar y promover.','Enviar la lista permitida de .vercelignore, crear despliegue con --prod --skip-domain, comprobar rutas y promover esa misma versión. Las vistas protegidas se prueban con vercel curl sin desactivar la protección.')
add('scripts/configure-vercel-env.mjs transfiere valores por stdin y solo muestra nombres. Nunca pegar secretos en el chat, comandos con argumentos visibles, capturas ni archivos versionados. [2, 10]','small')

# 11
page('04 / OPERACIÓN Y DESPLIEGUE CONTINUO','Mantener una versión recuperable','El historial está en GitHub. La publicación actual se realizó mediante la CLI autenticada de Vercel, con verificación antes de promover.')
sub('Despliegue continuo desde GitHub')
step(1,'Conectar repositorio.','En Vercel, abrir el proyecto azora y Settings → Git → Connect Git Repository. Autorizar la aplicación oficial de GitHub para AngelHS12-svg/Azora; ese enlace requiere acción del propietario.')
step(2,'Definir producción.','Elegir main y conservar vercel.json. GitHub Actions ejecuta pruebas y auditoría de dependencias; un push no equivale por sí solo a un despliegue aprobado.')
step(3,'Revisar antes de activar.','Comprobar build, estado del API, manifiesto y una cuenta de prueba. Los previews no reciben automáticamente los secretos de Production ni deben tocar datos clínicos reales.')
sub('Planificador, seguimiento y recuperación')
add('El job azora-minute-reminders ejecuta una solicitud cada minuto con pg_cron y pg_net. Supabase Vault conserva el token. check-cloud-scheduler.mjs permite consultar actividad y respuestas sin imprimir claves. Las ejecuciones y respuestas HTTP 200 se comprobaron en producción. [3]')
add('El worker reclama hasta cinco trabajos por ejecución, con arrendamiento de cinco minutos y hasta cinco intentos; ignora cuentas sin dispositivos registrados. Los destinos 404/410 se retiran. La recepción final depende de permisos, navegador, red y sistema operativo.')
add('Para recuperar una versión de código, promover un despliegue anterior ya conocido. Eso no revierte datos ni migraciones: las migraciones aplicadas no se editan; un cambio posterior usa otra migración. Ante pérdida de datos se requiere un respaldo cifrado comprobado y las claves correspondientes.')
sub('Límites de esta entrega')
table(['Disponible','Pendiente / fuera de alcance'],[['Vercel y Supabase en planes gratuitos actuales.','Sin SLA contratado; revisar límites, uso permitido y políticas vigentes antes de una operación comercial. [11, 12]'],['Copia clínica remota y descarga cifrada manual.','No hay destino externo automático de copias configurado para la web.'],['Registro, reservas y Push.','Sin correo transaccional, recuperación por correo ni cargos en línea.'],['PWA instalable desde navegador.','Google Play y una APK cloud de lanzamiento se prepararán en otra fase.']],[W/2,W/2])

# 12
page('04 / MANUAL DE USUARIO','Crear tu cuenta e instalar Azora','Usa la dirección pública HTTPS desde tu propio navegador. Crear una cuenta en la web no traslada automáticamente los registros de la APK local.')
pic('azora-acceso-escritorio.jpg')
add('Pantalla de acceso. La versión publicada indica conexión segura; no existen usuario ni contraseña predeterminados.','small')
step(1,'Registrarte.','Pulsa «Crear una cuenta». Elige «Cliente» para tus reservas o «Empresa o profesional» para administrar una consulta. Escribe tu correo y una frase privada de al menos 15 caracteres; completa la verificación.')
step(2,'Guardar la recuperación.','Conserva la clave privada fuera de Azora y separada de los respaldos. El correo no sirve por sí solo para recuperar expedientes.')
step(3,'Instalar.','En Chrome o Edge de escritorio, usa el icono de instalación o el menú «Instalar Azora». En Chrome Android: menú → «Agregar a pantalla de inicio» o «Instalar aplicación». En Safari iPhone: Compartir → «Agregar a pantalla de inicio». Los nombres pueden variar. [1]')
step(4,'Abrir.','El icono instala la PWA en modo standalone y el sistema utiliza los iconos, colores y nombre del manifiesto para el inicio. La guía /guia contiene estas indicaciones y no necesita JavaScript.')

# 13
page('04 / MANUAL DE USUARIO','Agenda y expediente de la consulta','Las capturas usan nombres y notas ficticios. En una cuenta nueva, registra tus propios datos; las cifras cambian conforme capturas citas y pagos.')
pic('azora-expediente.jpg')
step(1,'Registrar al paciente.','En Pacientes, pulsa «Agregar paciente». Completa solo los datos necesarios y registra la entrega del aviso de privacidad conforme a tu proceso.')
step(2,'Agendar.','Desde Jornada o Agenda pulsa «Nueva cita». Elige paciente, servicio, duración, fecha e importe. Azora comprueba el horario y los cruces.')
step(3,'Atender.','Abre la consulta y registra llegada, nota o atención. Desde el expediente puedes consultar seguimientos; una corrección se agrega como enmienda para conservar el texto original.')
step(4,'Trabajar sin red.','Después del primer acceso, la copia de ese navegador permite seguir trabajando. Al reconectar, revisa el indicador de sincronización. Si aparece conflicto, conserva tu copia y compara las revisiones antes de reemplazar una.')
add('El propietario comprobó en su celular la navegación entre Jornada, Agenda y Pacientes en modo avión. Esto demuestra ese recorrido; no implica que toda función remota, como reservar, funcione sin Internet.','small')

# 14
page('04 / MANUAL DE USUARIO','Cobros, reservas y protección','Un cobro manual registra dinero recibido; no carga una tarjeta. Los importes pendientes consideran los pagos vigentes y conservan el motivo de una anulación.')
pic('azora-comprobante.jpg',width=415)
step(1,'Registrar un abono.','En la consulta, pulsa «Registrar pago», escribe el importe recibido y el método. El ejemplo registra $275.50 sobre $650.00 y deja $374.50 pendientes. El comprobante se puede compartir mediante la función nativa del dispositivo o descargar como TXT.')
step(2,'Recibir reservas y avisos.','Configuración → Reservas y servicios. Define horarios, servicios, precios y aviso de privacidad; comparte el enlace publicado. Activa avisos por dispositivo y usa «Enviar un aviso de prueba». El propietario confirmó la recepción con Azora cerrada.')
step(3,'Proteger y respaldar.','Configuración → Acceso y respaldos. Activa TOTP si lo deseas, revisa sesiones, descarga una copia cifrada y comprueba que abre. Las solicitudes de privacidad se administran desde ese centro.')
add('La biometría de la APK local no forma parte del acceso web. El comprobante no es una factura fiscal. No se envían mensajes a contactos al usar «Compartir» hasta que tú eliges y confirmas un destino.','small')

# 15
page('REFERENCIAS Y CIERRE','Fuentes y evaluación de la entrega','Documentación primaria consultada y aplicada al diseño técnico. Fecha de consulta: 1 de diciembre de 2026.')
refs=[
 ('1','MDN. Making PWAs installable','https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable'),
 ('2','Supabase. Row Level Security y roles','https://supabase.com/docs/guides/database/postgres/row-level-security'),
 ('3','Supabase. Cron y funciones programadas','https://supabase.com/docs/guides/functions/schedule-functions'),
 ('4','Cloudflare. Turnstile: configuración','https://developers.cloudflare.com/turnstile/get-started/'),
 ('5','MDN. Uso de Service Workers','https://developer.mozilla.org/en-US/docs/Web/API/Service_Worker_API/Using_Service_Workers'),
 ('6','MDN. Background Synchronization API','https://developer.mozilla.org/en-US/docs/Web/API/Background_Synchronization_API'),
 ('7','Cámara de Diputados. LFPDPPP vigente','https://www.diputados.gob.mx/LeyesBiblio/pdf/LFPDPPP.pdf'),
 ('8','Chrome for Developers. Lighthouse','https://developer.chrome.com/docs/lighthouse/overview'),
 ('9','Chrome. Retiro de las auditorías PWA de Lighthouse','https://developer.chrome.com/docs/lighthouse/pwa/load-fast-enough-for-pwa'),
 ('10','Vercel. Node.js Runtime','https://vercel.com/docs/functions/runtimes/node-js'),
 ('11','Vercel. Condiciones del plan Hobby','https://vercel.com/docs/plans/hobby'),
 ('12','Supabase. Planes y límites','https://supabase.com/pricing'),
]
for n,title,url in refs:add(f'<b>[{n}] {title}.</b><br/><link href="{url}" color="#253e4d">{url}</link>','small')
sub('Conclusión')
add('Azora pasó del boceto a una primera versión web utilizable: conserva la relación entre cita, expediente y saldo, mantiene una copia local cifrada y separa las consultas en la base remota. La entrega aporta URL pública, historial de código, evidencia automática y pruebas manuales de Push y navegación offline en el teléfono.')
add('Quedan identificados los límites para una siguiente versión: correo y pagos en línea, automatización de copias externas, permisos de empleados y publicación en tiendas. La revisión de privacidad y los procedimientos de operación del responsable siguen siendo necesarios antes de tratar datos reales de salud a escala.')
add('Evidencia original: artifacts/lighthouse/azora-mobile.report.html y .json; artifacts/deployment/verification-staging.json; capturas en artifacts/screenshots/. Los artefactos están fuera de Git para evitar publicar documentos o datos privados por accidente.','small')

doc=SimpleDocTemplate(str(OUT),pagesize=A4,leftMargin=44,rightMargin=44,topMargin=53,bottomMargin=50,title='Azora 1.6 - Portafolio de ingeniería y despliegue',author='Proyecto Azora',subject='PWA: arquitectura, seguridad, QA, despliegue y manuales')
doc.build(story,onFirstPage=foot,onLaterPages=foot)
model_path=ROOT/'artifacts/documentos/portfolio-content.json'
model_path.parent.mkdir(parents=True,exist_ok=True)
model_path.write_text(json.dumps(content,ensure_ascii=False,indent=2),'utf-8')
from pypdf import PdfReader
reader=PdfReader(str(OUT))
print(json.dumps({'pdf':str(OUT),'pages':len(reader.pages),'bytes':OUT.stat().st_size},ensure_ascii=False))
