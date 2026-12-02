package mx.azora.qa;

import android.app.Activity;
import android.app.Instrumentation;
import android.content.Intent;
import android.os.Bundle;
import android.webkit.CookieManager;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import org.json.*;

/** Signed QA-only instrumentation. Never packaged in the distributed APK.
 * Exercises the real native WebView bootstrap and optional enrollment fallback.
 * It does not fake a fingerprint or claim to test a physical sensor. */
public final class BiometricFlowInstrumentation extends Instrumentation {
    private String cookies="";
    @Override public void onCreate(Bundle args) { super.onCreate(args); start(); }
    private static final class Reply { int status; JSONObject body; }
    private Reply request(String path,JSONObject body) throws Exception {
        HttpURLConnection connection=(HttpURLConnection)new URL("http://127.0.0.1:4187"+path).openConnection();
        connection.setConnectTimeout(10000); connection.setReadTimeout(90000);
        connection.setRequestProperty("Cookie",cookies); connection.setRequestProperty("Origin","http://127.0.0.1:4187");
        if(body!=null) { connection.setRequestMethod("POST"); connection.setDoOutput(true); connection.setRequestProperty("Content-Type","application/json"); }
        if(csrf!=null) connection.setRequestProperty("X-CSRF-Token",csrf);
        if(body!=null) try(OutputStream out=connection.getOutputStream()) { out.write(body.toString().getBytes(StandardCharsets.UTF_8)); }
        Reply reply=new Reply(); reply.status=connection.getResponseCode();
        String cookie=connection.getHeaderField("Set-Cookie"); if(cookie!=null) {
            String app=""; for(String part:cookies.split(";")) if(part.trim().startsWith("azora_app=")) app=part.trim();
            cookies=app+"; "+cookie.split(";",2)[0];
        }
        try(InputStream in=reply.status>=400?connection.getErrorStream():connection.getInputStream()) { reply.body=new JSONObject(read(in)); }
        finally { connection.disconnect(); }
        return reply;
    }
    private String csrf;
    private static String read(InputStream in) throws Exception { ByteArrayOutputStream out=new ByteArrayOutputStream(); byte[] buffer=new byte[4096]; int n; while((n=in.read(buffer))!=-1) out.write(buffer,0,n); return out.toString("UTF-8"); }
    private static void check(boolean value,String message) { if(!value) throw new AssertionError(message); }
    private static JSONObject data(Reply reply,int status) throws Exception { check(reply.status==status,"Respuesta inesperada: "+reply.status+" · "+reply.body.optString("error")); return reply.body; }
    @Override public void onStart() {
        Bundle result=new Bundle();
        try {
            Intent intent=new Intent().setClassName("mx.azora.local","mx.azora.local.MainActivity").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            Activity activity=startActivitySync(intent);
            long deadline=System.currentTimeMillis()+30000;
            while(true) {
                final String[] stored={null}; runOnMainSync(() -> stored[0]=CookieManager.getInstance().getCookie("http://127.0.0.1:4187"));
                cookies=""; if(stored[0]!=null) for(String part:stored[0].split(";")) if(part.trim().startsWith("azora_app=")) cookies=part.trim();
                try { if(request("/api/device/biometric/last",null).status==200) break; } catch(Exception ignored) { }
                if(System.currentTimeMillis()>deadline) throw new AssertionError("El WebView no recibió el acceso nativo para biometría.");
                Thread.sleep(250);
            }
            JSONObject status=data(request("/api/auth/status",null),200);
            check(!status.optBoolean("biometricHardwareAvailable"),"Este ensayo usa exclusivamente el emulador sin huella registrada.");
            JSONObject fixture; try(InputStream in=getContext().getAssets().open("qa-account.json")) { fixture=new JSONObject(read(in)); }
            JSONObject registration=new JSONObject(fixture.toString()).put("name","Persona ficticia QA").put("role","business").put("businessName","Consulta ficticia QA").put("enableBiometrics",true);
            JSONObject created=data(request("/api/auth/register",registration),200); csrf=created.getString("csrf");
            check(created.has("biometricError") && !created.has("biometricOperation"),"La biometría no disponible debe ser opcional, sin simular éxito.");
            check(created.getJSONObject("account").getString("email").equals(fixture.getString("email")),"La cuenta debe conservarse tras no activar huella.");
            JSONObject hint=data(request("/api/device/biometric/hint",new JSONObject().put("email",fixture.getString("email"))),200);
            check(!hint.optBoolean("enabled") && !hint.optBoolean("available"),"No debe habilitarse huella sin sensor configurado.");
            check(!hint.optString("reason").isEmpty(),"Debe explicar por qué no está disponible.");
            JSONObject last=data(request("/api/device/biometric/last",null),200);
            check(last.getString("email").equals(fixture.getString("email")),"Debe recordar la cuenta para la próxima apertura.");
            data(request("/api/device/biometric/status",null),200);
            data(request("/api/device/biometric/result",new JSONObject().put("operation","0".repeat(64))),401);
            String saved=cookies; cookies=""; data(request("/api/device/biometric/status",null),403); cookies=saved;
            data(request("/api/auth/logout",new JSONObject()),200); csrf=null;
            JSONObject login=data(request("/api/auth/login",new JSONObject().put("email",fixture.getString("email")).put("password",fixture.getString("password"))),200); csrf=login.getString("csrf");
            data(request("/api/device/biometric/status",null),200);
            data(request("/api/auth/logout",new JSONObject()),200);
            result.putString("stream","WebView nativo: canal biometrico correcto; cuenta recordada; registro opcional sin sensor conserva la cuenta; contraseña alternativa y rechazo de operaciones inválidas correctos.\n");
            finish(Activity.RESULT_OK,result);
        } catch(Throwable error) { result.putString("stream","Fallo QA: "+error.getClass().getSimpleName()+" · "+error.getMessage()+"\n"); finish(Activity.RESULT_CANCELED,result); }
    }
}
