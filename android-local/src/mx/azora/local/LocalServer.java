package mx.azora.local;

import android.content.Context;
import android.content.ContentValues;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.net.Uri;
import android.util.Base64;
import org.json.*;
import javax.crypto.*;
import javax.crypto.spec.*;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.function.Consumer;

/** Private device backend. No Node runtime, cloud account or external address required. */
public final class LocalServer implements AutoCloseable {
    private static final int MAX_BODY = 8 * 1024 * 1024;
    private final Context context;
    private final SQLiteDatabase db;
    private final ServerSocket listener;
    private final String origin;
    private final ExecutorService workers = new ThreadPoolExecutor(2, 4, 30, TimeUnit.SECONDS, new ArrayBlockingQueue<>(24));
    private final Consumer<Export> exporter;
    private final BiometricAccess biometrics;
    private final Map<String, Export> exports = new HashMap<>();
    private final SecureRandom random = new SecureRandom();
    private final String appCapability = token();
    private volatile boolean closed;

    public LocalServer(Context ctx, Consumer<Export> exporter, BiometricAccess biometrics) throws Exception {
        this.context = ctx; this.exporter = exporter; this.biometrics=biometrics;
        db = ctx.openOrCreateDatabase("azora-local.sqlite", Context.MODE_PRIVATE, null);
        db.setForeignKeyConstraintsEnabled(true);
        db.execSQL("CREATE TABLE IF NOT EXISTS accounts (id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL, business TEXT NOT NULL, salt TEXT NOT NULL, verifier TEXT NOT NULL, vault TEXT NOT NULL)");
        db.execSQL("CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, account TEXT NOT NULL REFERENCES accounts(id), csrf TEXT NOT NULL, created INTEGER NOT NULL, touched INTEGER NOT NULL, expires INTEGER NOT NULL, fresh INTEGER NOT NULL)");
        db.execSQL("CREATE TABLE IF NOT EXISTS workspace (account TEXT PRIMARY KEY REFERENCES accounts(id), revision INTEGER NOT NULL, payload TEXT NOT NULL, updated TEXT NOT NULL)");
        db.execSQL("CREATE TABLE IF NOT EXISTS history (account TEXT NOT NULL REFERENCES accounts(id), revision INTEGER NOT NULL, payload TEXT NOT NULL, updated TEXT NOT NULL, PRIMARY KEY(account,revision))");
        db.execSQL("CREATE TABLE IF NOT EXISTS events (id INTEGER PRIMARY KEY AUTOINCREMENT, account TEXT NOT NULL, event TEXT NOT NULL, at TEXT NOT NULL)");
        db.execSQL("CREATE TABLE IF NOT EXISTS tickets (id TEXT PRIMARY KEY, account TEXT NOT NULL REFERENCES accounts(id), digest TEXT NOT NULL, expires INTEGER NOT NULL)");
        db.execSQL("CREATE TABLE IF NOT EXISTS throttle (id INTEGER PRIMARY KEY, failures INTEGER NOT NULL, blocked INTEGER NOT NULL)");
        int preferred = ctx.getSharedPreferences("azora", 0).getInt("port", 4187);
        listener = new ServerSocket();
        // The origin must stay stable: IndexedDB and cookies are scoped to its port.
        // If occupied, fail safely rather than selecting another existing app's data origin.
        listener.bind(new InetSocketAddress(InetAddress.getByName("127.0.0.1"), preferred), 16);
        origin = "http://127.0.0.1:" + preferred;
    }
    public String origin() { return origin; }
    public Map<String,String> entryHeaders() { return Collections.singletonMap("X-Azora-App",appCapability); }
    public boolean isOwnOrigin(Uri uri) { return "http".equals(uri.getScheme()) && "127.0.0.1".equals(uri.getHost()) && uri.getPort() == listener.getLocalPort(); }
    public void start() {
        new Thread(() -> {
            while (!closed) try {
                Socket socket = listener.accept(); socket.setSoTimeout(15000);
                try { workers.execute(() -> handle(socket)); } catch (RejectedExecutionException e) { socket.close(); }
            } catch (IOException e) { if (!closed) close(); }
        }, "azora-loopback").start();
    }
    @Override public void close() {
        closed = true;
        try { listener.close(); } catch (IOException ignored) { }
        workers.shutdownNow();
        synchronized (this) { for (Export item : exports.values()) item.finish("cancelled"); exports.clear(); db.close(); }
    }
    private static class Failure extends Exception {
        final int status; final String code;
        Failure(int status, String message) { this(status, message, ""); }
        Failure(int status, String message, String code) { super(message); this.status=status; this.code=code; }
    }
    private static final class Request {
        String method, path; Uri uri; JSONObject body; Map<String,String> headers = new HashMap<>();
    }
    private static final class Response {
        int status=200; byte[] bytes; String type="application/json; charset=utf-8", cookie;
        Response(Object value) { bytes=value.toString().getBytes(StandardCharsets.UTF_8); }
    }
    private String line(InputStream input, int limit) throws Exception {
        ByteArrayOutputStream out=new ByteArrayOutputStream(); int c;
        while ((c=input.read())!=-1) { if (c=='\n') break; if (c!='\r') out.write(c); if (out.size()>limit) throw new Failure(431,"La solicitud es demasiado grande."); }
        if (c==-1 && out.size()==0) throw new EOFException();
        return out.toString("US-ASCII");
    }
    private Request parse(InputStream input) throws Exception {
        Request r=new Request(); String[] first=line(input,4096).split(" ");
        if (first.length!=3 || !first[2].equals("HTTP/1.1") || !first[1].startsWith("/") || first[1].startsWith("//")) throw new Failure(400,"Solicitud no válida.");
        r.method=first[0]; r.uri=Uri.parse(first[1]); r.path=r.uri.getPath();
        int headerBytes=0; String field;
        while (!(field=line(input,8192)).isEmpty()) {
            headerBytes+=field.length(); if(headerBytes>16384) throw new Failure(431,"Cabeceras demasiado grandes.");
            int split=field.indexOf(':'); if(split<=0) throw new Failure(400,"Cabecera no válida.");
            String key=field.substring(0,split).toLowerCase(Locale.ROOT), val=field.substring(split+1).trim();
            if(r.headers.put(key,val)!=null) throw new Failure(400,"Cabecera duplicada.");
        }
        if(!("127.0.0.1:"+listener.getLocalPort()).equals(r.headers.get("host"))) throw new Failure(403,"Origen no permitido.");
        if(r.headers.containsKey("transfer-encoding")) throw new Failure(400,"Formato no admitido.");
        String suppliedOrigin=r.headers.get("origin");
        if(suppliedOrigin!=null && !origin.equals(suppliedOrigin)) throw new Failure(403,"Origen no permitido.");
        if(r.headers.containsKey("sec-fetch-site") && !Arrays.asList("same-origin","none").contains(r.headers.get("sec-fetch-site"))) throw new Failure(403,"Origen no permitido.");
        if(!Arrays.asList("GET","HEAD","POST","PUT").contains(r.method)) throw new Failure(405,"Método no permitido.");
        if(r.method.equals("POST") || r.method.equals("PUT")) {
            if(!r.headers.getOrDefault("content-type","").toLowerCase(Locale.ROOT).startsWith("application/json")) throw new Failure(415,"Se requiere JSON.");
            int length;
            try { length=Integer.parseInt(r.headers.getOrDefault("content-length","-1")); } catch(Exception e) { throw new Failure(400,"Tamaño no válido."); }
            int max=r.path.startsWith("/api/auth/")?65536:MAX_BODY;
            if(length<0 || length>max) throw new Failure(413,"La solicitud supera el límite permitido.");
            byte[] bytes=new byte[length]; int n=0;
            while(n<length) { int got=input.read(bytes,n,length-n); if(got<0) throw new EOFException(); n+=got; }
            try { r.body=new JSONObject(new String(bytes,StandardCharsets.UTF_8)); } catch(JSONException e) { throw new Failure(400,"El contenido JSON no es válido."); }
        } else r.body=new JSONObject();
        return r;
    }
    private void handle(Socket socket) {
        try(Socket connection=socket) {
            Response response; Request request=null;
            try { request=parse(new BufferedInputStream(connection.getInputStream())); response=route(request); }
            catch(Failure e) { response=new Response(json("error",e.getMessage(),"code",e.code)); response.status=e.status; }
            catch(Exception e) { response=new Response(json("error","No se pudo completar la operación. No se borraron tus datos.")); response.status=500; }
            OutputStream out=connection.getOutputStream();
            String headers="HTTP/1.1 "+response.status+" "+(response.status<400?"OK":"Error")+"\r\nContent-Type: "+response.type+"\r\nContent-Length: "+response.bytes.length+"\r\nConnection: close\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nReferrer-Policy: no-referrer\r\nX-Frame-Options: DENY\r\nContent-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'\r\n";
            if(response.cookie!=null) headers+="Set-Cookie: "+response.cookie+"\r\n";
            out.write((headers+"\r\n").getBytes(StandardCharsets.US_ASCII));
            if(request==null || !request.method.equals("HEAD")) out.write(response.bytes); out.flush();
        } catch(Exception ignored) { /* Never log records, passwords, codes or exported content. */ }
    }
    private Response route(Request r) throws Exception {
        if(r.path.startsWith("/api/")) { synchronized(this) { return api(r); } }
        if(!r.method.equals("GET") && !r.method.equals("HEAD")) throw new Failure(405,"Método no permitido.");
        String file=r.path.equals("/")?"index.html":r.path.substring(1);
        // The APK contains only a build-time allowlist. Never serve app-private files.
        if(!file.matches("(?:[a-z][a-z0-9-]*\\.(?:html|js|css|webmanifest)|icons/icon(?:-maskable)?(?:-192|-512)?\\.(?:png|svg))")) throw new Failure(404,"Recurso no encontrado.");
        try(InputStream in=context.getAssets().open("web/"+file); ByteArrayOutputStream out=new ByteArrayOutputStream()) {
            byte[] buffer=new byte[8192]; int n; while((n=in.read(buffer))!=-1) out.write(buffer,0,n);
            Response response=new Response(""); response.bytes=out.toByteArray();
            if(file.equals("index.html") && equal(appCapability,r.headers.getOrDefault("x-azora-app",""))) response.cookie="azora_app="+appCapability+"; Path=/; HttpOnly; SameSite=Strict";
            response.type=file.endsWith(".js")?"text/javascript; charset=utf-8":file.endsWith(".css")?"text/css; charset=utf-8":file.endsWith(".png")?"image/png":file.endsWith(".svg")?"image/svg+xml":file.endsWith(".webmanifest")?"application/manifest+json":"text/html; charset=utf-8";
            return response;
        } catch(FileNotFoundException e) { throw new Failure(404,"Recurso no encontrado."); }
    }
    private JSONObject one(String sql, String... values) throws Exception {
        try(Cursor cursor=db.rawQuery(sql,values)) {
            if(!cursor.moveToFirst()) return null;
            JSONObject row=new JSONObject();
            for(int i=0;i<cursor.getColumnCount();i++) row.put(cursor.getColumnName(i),cursor.isNull(i)?JSONObject.NULL:cursor.getType(i)==Cursor.FIELD_TYPE_INTEGER?cursor.getLong(i):cursor.getString(i));
            return row;
        }
    }
    private JSONArray rows(String sql, String... values) throws Exception {
        JSONArray rows=new JSONArray();
        try(Cursor c=db.rawQuery(sql,values)) { while(c.moveToNext()) { JSONObject row=new JSONObject(); for(int i=0;i<c.getColumnCount();i++) row.put(c.getColumnName(i),c.getType(i)==Cursor.FIELD_TYPE_INTEGER?c.getLong(i):c.getString(i)); rows.put(row); } }
        return rows;
    }
    private static JSONObject json(Object... pairs) {
        JSONObject value=new JSONObject(); try { for(int i=0;i<pairs.length;i+=2) value.put((String)pairs[i],pairs[i+1]==null?JSONObject.NULL:pairs[i+1]); } catch(JSONException e) { throw new IllegalArgumentException(e); } return value;
    }
    private static String now() { return java.time.Instant.now().toString(); }
    private String token() { byte[] value=new byte[32]; random.nextBytes(value); return hex(value); }
    private static String hex(byte[] value) { StringBuilder out=new StringBuilder(); for(byte b:value) out.append(String.format(Locale.ROOT,"%02x",b&255)); return out.toString(); }
    private static String digest(String value) throws Exception { return hex(MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8))); }
    private static boolean equal(String left,String right) { return MessageDigest.isEqual(left.getBytes(StandardCharsets.UTF_8),right.getBytes(StandardCharsets.UTF_8)); }
    private static byte[] b64(String value) throws Exception { if(value.length()>MAX_BODY || !value.matches("[A-Za-z0-9+/]*={0,2}") || value.length()%4!=0) throw new Failure(400,"Cifrado no válido."); return Base64.decode(value,Base64.NO_WRAP); }
    private static byte[] derive(String password, byte[] salt) throws Exception {
        PBEKeySpec spec=new PBEKeySpec(password.toCharArray(),salt,600000,256);
        try { return SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).getEncoded(); } finally { spec.clearPassword(); }
    }
    private static void sealed(JSONObject value,String id) throws Exception {
        if(!"azora-aes-gcm-v1".equals(value.optString("format")) || !id.equals(value.optString("accountId")) || b64(value.getString("iv")).length!=12 || b64(value.getString("ciphertext")).length<16) throw new Failure(400,"El registro cifrado no corresponde a esta cuenta.");
    }
    private static Object decrypt(JSONObject value,byte[] key,String id,String purpose) throws Exception {
        sealed(value,id); Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE,new SecretKeySpec(key,"AES"),new GCMParameterSpec(128,b64(value.getString("iv"))));
        cipher.updateAAD(("Azora/v1/"+id+"/"+purpose).getBytes(StandardCharsets.UTF_8));
        return new JSONTokener(new String(cipher.doFinal(b64(value.getString("ciphertext"))),StandardCharsets.UTF_8)).nextValue();
    }
    private static byte[] unlock(String password,JSONObject vault) throws Exception {
        String id=vault.getString("id");
        if(vault.optInt("version")!=2 || !id.matches("[A-Za-z0-9_-]{1,100}") || vault.optInt("iterations")!=600000 || b64(vault.getString("salt")).length!=32) throw new Failure(400,"La protección de la cuenta no es válida.");
        JSONObject recovery=vault.getJSONObject("recovery");
        if(!recovery.getString("verifier").matches("[a-f0-9]{64}") || b64(recovery.getString("salt")).length!=32) throw new Failure(400,"La recuperación no es válida.");
        sealed(recovery.getJSONObject("wrappedKey"),id);
        byte[] wrap=derive(password,b64(vault.getString("salt"))), material=null;
        try {
            material=b64((String)decrypt(vault.getJSONObject("wrappedKey"),wrap,id,"key-password"));
            if(material.length!=32) throw new Failure(400,"Clave no válida.");
            JSONObject check=(JSONObject)decrypt(vault.getJSONObject("check"),material,id,"check");
            if(!id.equals(check.optString("accountId")) || !"unlock".equals(check.optString("purpose"))) throw new Failure(400,"Clave no válida.");
            return material;
        } catch(Exception e) { if(material!=null) Arrays.fill(material,(byte)0); throw e; }
        finally { Arrays.fill(wrap,(byte)0); }
    }
    private void audit(String account,String event) { db.execSQL("INSERT INTO events(account,event,at) VALUES (?,?,?)",new Object[]{account,event,now()}); db.execSQL("DELETE FROM events WHERE account=? AND id NOT IN (SELECT id FROM events WHERE account=? ORDER BY id DESC LIMIT 100)",new Object[]{account,account}); }
    private void limit() throws Exception { JSONObject row=one("SELECT * FROM throttle WHERE id=1"); if(row!=null && row.getLong("blocked")>System.currentTimeMillis()) throw new Failure(429,"Demasiados intentos. Espera un minuto."); }
    private void rejected() throws Exception {
        JSONObject row=one("SELECT * FROM throttle WHERE id=1"); int failures=row==null?1:row.getInt("failures")+1;
        db.execSQL("INSERT OR REPLACE INTO throttle VALUES (1,?,?)",new Object[]{failures,failures>=5?System.currentTimeMillis()+60000:0});
        throw new Failure(401,"El correo, la contraseña o la clave de recuperación no coinciden.");
    }
    private JSONObject account(String id) throws Exception { return one("SELECT * FROM accounts WHERE id=?",id); }
    private JSONObject publicAccount(JSONObject row) throws Exception {
        return json("id",row.getString("id"),"email",row.getString("email"),"name",row.getString("name"),"role",row.getString("role"),"businessName",row.getString("business"),"companySlug",null,"legacy",false,"remote",false,"mfaEnabled",false,"mfaAvailable",false,"vault",new JSONObject(row.getString("vault")),"device",true);
    }
    private String cookie(String token,int seconds) { return "azora_device="+token+"; Path=/; HttpOnly; SameSite=Strict; Max-Age="+seconds; }
    private Response issue(JSONObject row) throws Exception {
        return issue(row,true);
    }
    private Response issue(JSONObject row,boolean passwordVerified) throws Exception {
        biometrics.rememberAccount(row.getString("id"));
        String token=token(),csrf=token(); long stamp=System.currentTimeMillis(),expiry=stamp+8*3600000;
        long fresh=passwordVerified?stamp+5*60000:0;
        db.execSQL("INSERT INTO sessions VALUES (?,?,?,?,?,?,?)",new Object[]{digest(token),row.getString("id"),csrf,stamp,stamp,expiry,fresh});
        db.execSQL("DELETE FROM sessions WHERE expires<=?",new Object[]{stamp});
        Response result=new Response(json("account",publicAccount(row),"csrf",csrf,"expiresAt",expiry,"freshUntil",fresh)); result.cookie=cookie(token,8*3600); return result;
    }
    private JSONObject session(Request r,boolean required) throws Exception {
        String cookie=r.headers.getOrDefault("cookie",""); String token="";
        for(String pair:cookie.split(";")) if(pair.trim().startsWith("azora_device=")) token=pair.trim().substring(13);
        JSONObject session=token.matches("[a-f0-9]{64}")?one("SELECT * FROM sessions WHERE id=?",digest(token)):null;
        long stamp=System.currentTimeMillis();
        if(session!=null && (session.getLong("expires")<=stamp || session.getLong("touched")<stamp-30*60000)) { db.execSQL("DELETE FROM sessions WHERE id=?",new Object[]{session.getString("id")}); session=null; }
        if(session==null) { if(required) throw new Failure(401,"Inicia sesión para continuar."); return null; }
        if(!r.method.equals("GET") && !r.method.equals("HEAD") && !equal(session.getString("csrf"),r.headers.getOrDefault("x-csrf-token",""))) throw new Failure(403,"La solicitud no tiene una protección de sesión válida.");
        db.execSQL("UPDATE sessions SET touched=? WHERE id=?",new Object[]{stamp,session.getString("id")}); return session;
    }
    private static void requireMethod(Request r,String method) throws Failure { if(!r.method.equals(method)) throw new Failure(405,"Método no permitido."); }
    private static String text(JSONObject body,String field,int max) throws Failure { Object raw=body.opt(field); if(!(raw instanceof String) || ((String)raw).length()>max) throw new Failure(400,"Revisa el campo "+field+"."); return (String)raw; }
    private static String password(JSONObject b,String field) throws Failure {
        String value=text(b,field,128); if(value.codePointCount(0,value.length())<15 || value.trim().length()<15 || value.matches("(.)\\1+")) throw new Failure(400,"Usa una frase de contraseña de 15 a 128 caracteres."); return value;
    }
    private static String email(JSONObject b) throws Failure { String value=text(b,"email",150).trim().toLowerCase(Locale.ROOT); if(!value.matches("[^\\s@]+@[^\\s@]+\\.[^\\s@]+")) throw new Failure(400,"Escribe un correo válido."); return value; }
    private boolean nativeClient(Request r) {
        String capability="";
        for(String pair:r.headers.getOrDefault("cookie","").split(";")) if(pair.trim().startsWith("azora_app=")) capability=pair.trim().substring(10);
        return equal(appCapability,capability);
    }
    private void verifyPassword(JSONObject row,String value) throws Exception {
        limit(); byte[] derived=derive(value,b64(row.getString("salt")));
        try { if(!equal(hex(derived),row.getString("verifier"))) { audit(row.getString("id"),"login_rejected"); rejected(); } } finally { Arrays.fill(derived,(byte)0); }
        db.execSQL("DELETE FROM throttle");
    }
    private Response api(Request r) throws Exception {
        String path=r.path; JSONObject b=r.body;
        if(path.startsWith("/api/device/biometric/")) {
            // Only the native WebView receives this capability during loadUrl.
            // Other phone apps cannot relay a biometric prompt to steal a login.
            if(!nativeClient(r)) throw new Failure(403,"La biometría solo se puede usar dentro de la aplicación Azora.");
        }
        if(path.equals("/api/device/biometric/last")) {
            requireMethod(r,"GET"); JSONObject row=account(biometrics.lastAccount());
            if(row==null) return new Response(json("email",null,"enabled",false,"available",biometrics.available()));
            JSONObject status=biometrics.status(row.getString("id"),digest(row.getString("vault"))); status.put("email",row.getString("email"));
            return new Response(status);
        }
        if(path.equals("/api/device/biometric/hint")) {
            requireMethod(r,"POST"); JSONObject row=one("SELECT * FROM accounts WHERE email=?",email(b));
            if(row==null) return new Response(json("available",false,"enabled",false));
            return new Response(biometrics.status(row.getString("id"),digest(row.getString("vault"))));
        }
        if(path.equals("/api/device/biometric/login")) {
            requireMethod(r,"POST"); limit(); JSONObject row=one("SELECT * FROM accounts WHERE email=?",email(b));
            if(row==null) throw new Failure(400,"Entra con contraseña y activa la biometría desde tu cuenta.");
            JSONObject status=biometrics.status(row.getString("id"),digest(row.getString("vault")));
            if(!status.optBoolean("enabled") || !status.optBoolean("available")) throw new Failure(400,"Entra con contraseña y activa la biometría desde Acceso y respaldos.");
            try { return new Response(json("operation",biometrics.begin(row.getString("id"),digest(row.getString("vault")),row.getString("email"),null))); }
            catch(IllegalStateException e) { throw new Failure(400,e.getMessage()); }
        }
        if(path.equals("/api/device/biometric/result")) {
            requireMethod(r,"POST"); String token=text(b,"operation",64);
            BiometricAccess.Operation operation=token.matches("[a-f0-9]{64}")?biometrics.operation(token):null;
            if(operation==null) throw new Failure(401,"La comprobación biométrica terminó. Vuelve a intentarlo.");
            JSONObject row=account(operation.account);
            if(row==null || !equal(operation.digest,digest(row.getString("vault")))) { biometrics.consume(operation); throw new Failure(401,"El acceso cambió. Usa tu contraseña."); }
            if(operation.enroll) {
                JSONObject current=session(r,true);
                if(!operation.account.equals(current.getString("account"))) throw new Failure(403,"La comprobación corresponde a otra cuenta.");
            }
            if(operation.state.equals("pending")) return new Response(json("status","pending"));
            if(operation.state.equals("ready") && !operation.enroll) {
                byte[] material=operation.material;
                try {
                    // The CryptoObject must have unwrapped the same account key.
                    decrypt(new JSONObject(row.getString("vault")).getJSONObject("check"),material,row.getString("id"),"check");
                    Response response=issue(row,false);
                    JSONObject packet=new JSONObject(new String(response.bytes,StandardCharsets.UTF_8));
                    packet.put("status","ready").put("material",Base64.encodeToString(material,Base64.NO_WRAP));
                    response.bytes=packet.toString().getBytes(StandardCharsets.UTF_8);
                    audit(row.getString("id"),"biometric_login"); return response;
                } finally { biometrics.consume(operation); }
            }
            String state=operation.state,error=operation.error,code=operation.code; biometrics.consume(operation);
            if(state.equals("enabled")) audit(row.getString("id"),"biometric_enabled");
            return new Response(json("status",state,"error",error,"code",code));
        }
        if(path.equals("/api/auth/status")) { requireMethod(r,"GET"); return new Response(json("platform",true,"configured",one("SELECT id FROM accounts LIMIT 1")!=null,"registrationOpen",true,"remote",false,"requiresTotp",false,"turnstileSiteKey",null,"device",true,"biometricHardwareAvailable",biometrics.available())); }
        if(path.equals("/api/auth/register")) {
            requireMethod(r,"POST"); limit(); String email=email(b),pass=password(b,"password"),name=text(b,"name",120).trim(),role=text(b,"role",20),business=text(b,"businessName",100).trim();
            boolean enableBiometrics=b.optBoolean("enableBiometrics",false);
            if(enableBiometrics && !nativeClient(r)) throw new Failure(403,"Activa la huella dentro de la aplicación Android.");
            if(name.isEmpty() || !Arrays.asList("business","client").contains(role) || (role.equals("business") && business.isEmpty())) throw new Failure(400,"Completa tu nombre y el tipo de cuenta.");
            if(one("SELECT id FROM accounts WHERE email=?",email)!=null) throw new Failure(409,"Ya existe una cuenta con ese correo en este teléfono.");
            JSONObject vault=b.getJSONObject("vault"); byte[] material=unlock(pass,vault);
            try {
            String id=vault.getString("id"); if(account(id)!=null) throw new Failure(409,"La cuenta ya existe.");
            byte[] salt=new byte[32]; random.nextBytes(salt); byte[] verifier=derive(pass,salt);
            try { db.execSQL("INSERT INTO accounts VALUES (?,?,?,?,?,?,?,?)",new Object[]{id,email,name,role,business,Base64.encodeToString(salt,Base64.NO_WRAP),hex(verifier),vault.toString()}); } finally { Arrays.fill(verifier,(byte)0); }
            audit(id,"owner_created"); Response response=issue(account(id));
            if(enableBiometrics) {
                JSONObject packet=new JSONObject(new String(response.bytes,StandardCharsets.UTF_8));
                try { packet.put("biometricOperation",biometrics.begin(id,digest(vault.toString()),email,material)); material=null; }
                catch(Exception e) { packet.put("biometricError","La cuenta ya está creada. No se pudo activar la huella; podrás hacerlo desde Acceso y respaldos."); }
                response.bytes=packet.toString().getBytes(StandardCharsets.UTF_8);
            }
            return response;
            } finally { if(material!=null) Arrays.fill(material,(byte)0); }
        }
        if(path.equals("/api/auth/login")) {
            requireMethod(r,"POST"); limit(); String mail=email(b),pass=text(b,"password",128); JSONObject row=one("SELECT * FROM accounts WHERE email=?",mail);
            if(b.optBoolean("enableBiometrics",false) && !nativeClient(r)) throw new Failure(403,"Activa la huella dentro de la aplicación Android.");
            if(row==null) { byte[] dummy=derive(pass,new byte[32]); Arrays.fill(dummy,(byte)0); rejected(); }
            verifyPassword(row,pass); audit(row.getString("id"),"login_accepted"); Response response=issue(row);
            if(b.optBoolean("enableBiometrics",false)) {
                byte[] material=unlock(pass,new JSONObject(row.getString("vault")));
                try {
                    JSONObject packet=new JSONObject(new String(response.bytes,StandardCharsets.UTF_8));
                    try { packet.put("biometricOperation",biometrics.begin(row.getString("id"),digest(row.getString("vault")),row.getString("email"),material)); material=null; }
                    catch(Exception e) { packet.put("biometricError","Ya iniciaste sesión. No se pudo activar la huella; podrás intentarlo desde Acceso y respaldos."); }
                    response.bytes=packet.toString().getBytes(StandardCharsets.UTF_8);
                } finally { if(material!=null) Arrays.fill(material,(byte)0); }
            }
            return response;
        }
        if(path.equals("/api/auth/recovery/start")) {
            requireMethod(r,"POST"); limit(); String mail=email(b),code=text(b,"code",200).trim().toUpperCase(Locale.ROOT).replaceAll("[\\s-]","");
            JSONObject row=one("SELECT * FROM accounts WHERE email=?",mail);
            if(row==null || !code.matches("AZR[A-F0-9]{64}") || !equal(digest(code),new JSONObject(row.getString("vault")).getJSONObject("recovery").getString("verifier"))) rejected();
            String ticket=token(); db.execSQL("DELETE FROM tickets WHERE expires<=?",new Object[]{System.currentTimeMillis()});
            db.execSQL("INSERT INTO tickets VALUES (?,?,?,?)",new Object[]{digest(ticket),row.getString("id"),digest(row.getString("vault")),System.currentTimeMillis()+5*60000});
            db.execSQL("DELETE FROM throttle"); audit(row.getString("id"),"recovery_started"); return new Response(json("ticket",ticket,"account",publicAccount(row)));
        }
        if(path.equals("/api/auth/recovery/finish")) {
            requireMethod(r,"POST"); limit(); String ticket=text(b,"ticket",64); JSONObject t=one("SELECT * FROM tickets WHERE id=?",digest(ticket));
            if(t==null || t.getLong("expires")<=System.currentTimeMillis()) throw new Failure(401,"La recuperación terminó. Vuelve a comenzar.");
            JSONObject row=account(t.getString("account")); if(!equal(t.getString("digest"),digest(row.getString("vault")))) throw new Failure(401,"El acceso cambió. Vuelve a comenzar.");
            return changePassword(row,password(b,"newPassword"),b.getJSONObject("vault"),"access_recovered");
        }
        if(path.equals("/api/auth/logout")) {
            requireMethod(r,"POST"); JSONObject s=session(r,false);
            if(s!=null) biometrics.cancelPending();
            if(s!=null) { db.execSQL("DELETE FROM sessions WHERE id=?",new Object[]{s.getString("id")}); audit(s.getString("account"),"session_closed"); }
            Response out=new Response(json("ok",true)); out.cookie=cookie("",0); return out;
        }
        JSONObject s=session(r,true),row=account(s.getString("account")); String id=row.getString("id");
        if(path.equals("/api/device/biometric/status")) { requireMethod(r,"GET"); return new Response(biometrics.status(id,digest(row.getString("vault")))); }
        if(path.equals("/api/device/biometric/enable") || path.equals("/api/device/biometric/disable")) {
            requireMethod(r,"POST"); String pass=text(b,"currentPassword",128); verifyPassword(row,pass);
            if(path.endsWith("disable")) { biometrics.disable(id); audit(id,"biometric_disabled"); return new Response(json("ok",true)); }
            byte[] material=unlock(pass,new JSONObject(row.getString("vault")));
            try { return new Response(json("operation",biometrics.begin(id,digest(row.getString("vault")),row.getString("email"),material))); }
            catch(Exception e) { Arrays.fill(material,(byte)0); throw new Failure(400,e.getMessage()==null?"No se pudo activar la biometría.":e.getMessage()); }
        }
        if(path.equals("/api/auth/session")) { requireMethod(r,"GET"); return new Response(json("account",publicAccount(row),"csrf",s.getString("csrf"),"expiresAt",s.getLong("expires"),"freshUntil",s.getLong("fresh"))); }
        if(path.equals("/api/auth/reauth") || path.equals("/api/auth/password") || path.equals("/api/auth/recovery-key")) {
            requireMethod(r,"POST"); String pass=text(b,"currentPassword",128); verifyPassword(row,pass);
            if(path.endsWith("reauth")) { long until=System.currentTimeMillis()+5*60000; db.execSQL("UPDATE sessions SET fresh=? WHERE id=?",new Object[]{until,s.getString("id")}); audit(id,"identity_confirmed"); return new Response(json("freshUntil",until)); }
            return changePassword(row,path.endsWith("password")?password(b,"newPassword"):pass,b.getJSONObject("vault"),path.endsWith("password")?"password_changed":"recovery_configured");
        }
        if(path.equals("/api/auth/sessions")) {
            requireMethod(r,"GET"); JSONArray result=new JSONArray(); JSONArray active=rows("SELECT * FROM sessions WHERE account=? AND expires>? ORDER BY created DESC",id,String.valueOf(System.currentTimeMillis()));
            for(int i=0;i<active.length();i++) { JSONObject a=active.getJSONObject(i); result.put(json("id",a.getString("id"),"current",a.getString("id").equals(s.getString("id")),"createdAt",a.getLong("created"),"lastActiveAt",a.getLong("touched"),"expiresAt",a.getLong("expires"),"device","Azora Android · este teléfono")); }
            return new Response(json("sessions",result));
        }
        if(path.equals("/api/auth/events")) { requireMethod(r,"GET"); return new Response(json("events",rows("SELECT event,at AS created_at FROM events WHERE account=? ORDER BY id DESC LIMIT 100",id))); }
        if(path.equals("/api/auth/revoke") || path.equals("/api/auth/revoke-others")) {
            requireMethod(r,"POST"); if(s.getLong("fresh")<=System.currentTimeMillis()) throw new Failure(403,"Confirma tu identidad para continuar.","REAUTH_REQUIRED");
            if(path.endsWith("revoke-others")) db.execSQL("DELETE FROM sessions WHERE account=? AND id<>?",new Object[]{id,s.getString("id")});
            else { String target=text(b,"sessionId",64); if(target.equals(s.getString("id"))) throw new Failure(400,"Usa el candado para cerrar esta sesión."); db.execSQL("DELETE FROM sessions WHERE account=? AND id=?",new Object[]{id,target}); }
            audit(id,"sessions_revoked"); return new Response(json("ok",true));
        }
        if(path.equals("/api/device/export")) {
            requireMethod(r,"POST"); String name=text(b,"name",120),content=text(b,"content",MAX_BODY),type=text(b,"type",100).split(";")[0];
            if(!name.matches("[a-zA-Z0-9._-]{1,120}") || !Arrays.asList("application/json","text/plain","text/csv").contains(type)) throw new Failure(400,"Tipo de archivo no admitido.");
            cleanExports(); for(Export item:exports.values()) if(item.status.equals("pending")) throw new Failure(409,"Termina de guardar el archivo anterior.");
            Export item=new Export(token(),id,name,type,content.getBytes(StandardCharsets.UTF_8)); exports.put(item.id,item); exporter.accept(item); return new Response(json("id",item.id));
        }
        if(path.equals("/api/device/export-status")) {
            requireMethod(r,"GET"); cleanExports(); Export item=exports.get(r.uri.getQueryParameter("id"));
            if(item==null || !item.account.equals(id)) throw new Failure(404,"La descarga terminó. Vuelve a comenzar."); return new Response(json("status",item.status));
        }
        if(!row.getString("role").equals("business")) throw new Failure(403,"Esta función requiere una cuenta de empresa.");
        if(path.equals("/api/migration")) { requireMethod(r,"GET"); return new Response(json("records",new JSONArray(),"finishRequired",false)); }
        if(path.equals("/api/state")) {
            JSONObject current=one("SELECT * FROM workspace WHERE account=?",id); int revision=current==null?0:current.getInt("revision");
            if(r.method.equals("GET")) return new Response(json("revision",revision,"data",current==null?null:new JSONObject(current.getString("payload")),"updatedAt",current==null?null:current.getString("updated")));
            requireMethod(r,"PUT"); Object proposed=b.opt("revision"); if(!(proposed instanceof Number) || ((Number)proposed).doubleValue()!=revision) throw new Failure(409,"Otro acceso guardó cambios. Conservamos la copia local.");
            JSONObject payload=b.getJSONObject("data"); sealed(payload,id); String stamp=now();
            db.beginTransaction(); try {
                if(current!=null) db.execSQL("INSERT OR REPLACE INTO history VALUES (?,?,?,?)",new Object[]{id,revision,current.getString("payload"),current.getString("updated")});
                db.execSQL("INSERT OR REPLACE INTO workspace VALUES (?,?,?,?)",new Object[]{id,revision+1,payload.toString(),stamp});
                db.execSQL("DELETE FROM history WHERE account=? AND revision<?",new Object[]{id,revision-19}); db.setTransactionSuccessful();
            } finally { db.endTransaction(); }
            return new Response(json("revision",revision+1,"updatedAt",stamp));
        }
        if(path.equals("/api/backups/status")) { requireMethod(r,"GET"); return new Response(json("configured",false,"intervalHours",24,"retain",0,"lastBackup",null,"lastError",null)); }
        throw new Failure(404,"Esta función no está disponible en la edición Android local.");
    }
    private Response changePassword(JSONObject row,String pass,JSONObject vault,String event) throws Exception {
        String id=row.getString("id"); if(!id.equals(vault.optString("id"))) throw new Failure(400,"La nueva protección no corresponde a esta cuenta.");
        byte[] material=unlock(pass,vault);
        try { decrypt(new JSONObject(row.getString("vault")).getJSONObject("check"),material,id,"check"); } finally { Arrays.fill(material,(byte)0); }
        byte[] salt=new byte[32]; random.nextBytes(salt); byte[] verifier=derive(pass,salt);
        db.beginTransaction(); try {
            db.execSQL("UPDATE accounts SET salt=?,verifier=?,vault=? WHERE id=?",new Object[]{Base64.encodeToString(salt,Base64.NO_WRAP),hex(verifier),vault.toString(),id});
            db.execSQL("DELETE FROM sessions WHERE account=?",new Object[]{id}); db.execSQL("DELETE FROM tickets WHERE account=?",new Object[]{id}); db.execSQL("DELETE FROM throttle"); db.setTransactionSuccessful();
        } finally { Arrays.fill(verifier,(byte)0); db.endTransaction(); }
        biometrics.disable(id);
        audit(id,event); return issue(account(id));
    }
    public static final class Export {
        public final String id,account,name,mime; public volatile byte[] bytes; public volatile String status="pending";
        final long created=System.currentTimeMillis();
        Export(String id,String account,String name,String mime,byte[] bytes) { this.id=id; this.account=account; this.name=name; this.mime=mime; this.bytes=bytes; }
        public synchronized void finish(String result) { if(status.equals("pending")) { Arrays.fill(bytes,(byte)0); bytes=new byte[0]; status=result; } }
    }
    private void cleanExports() {
        Iterator<Export> items=exports.values().iterator(); while(items.hasNext()) { Export item=items.next(); if(item.created<System.currentTimeMillis()-10*60000) { item.finish("cancelled"); items.remove(); } }
    }
}
