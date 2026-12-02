package mx.azora.local;

import android.app.Activity;
import android.content.SharedPreferences;
import android.hardware.biometrics.BiometricManager;
import android.hardware.biometrics.BiometricPrompt;
import android.hardware.fingerprint.FingerprintManager;
import android.os.Build;
import android.os.CancellationSignal;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import org.json.JSONObject;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.*;

/** Every unwrap requires a Class 3 biometric-authorized Keystore operation. */
final class BiometricAccess implements AutoCloseable {
    private final Activity activity;
    private final SharedPreferences preferences;
    private final SharedPreferences selection;
    private final Map<String, Operation> operations = new HashMap<>();
    private CancellationSignal cancellation;
    private volatile boolean hostResumed;
    void hostResumed(boolean resumed) { hostResumed=resumed; }
    BiometricAccess(Activity activity) {
        this.activity=activity;
        preferences=activity.getSharedPreferences("azora-biometric",0);
        selection=activity.getSharedPreferences("azora-biometric-selection",0);
    }
    synchronized JSONObject status(String account,String digest) throws Exception {
        JSONObject record=record(account);
        if(record!=null && !digest.equals(record.optString("digest"))) { disable(account); record=null; }
        int available=availability();
        return new JSONObject().put("available",available==0).put("enabled",record!=null).put("code",available).put("reason",availabilityReason(available));
    }
    private int availability() {
        if(Build.VERSION.SDK_INT<28) return -1;
        try {
            if(Build.VERSION.SDK_INT>=30) return activity.getSystemService(BiometricManager.class).canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_STRONG);
            // On API 28/29 fingerprint is the reliably detectable strong modality.
            FingerprintManager manager=activity.getSystemService(FingerprintManager.class);
            if(manager==null || !manager.isHardwareDetected()) return 12;
            return manager.hasEnrolledFingerprints()?0:11;
        } catch(Exception e) { return 1; }
    }
    private static String availabilityReason(int code) {
        switch(code) {
            case 0: return "";
            case -1: return "El acceso con huella requiere Android 9 o posterior. Puedes usar tu contraseña.";
            case 11: return "Primero registra una huella en los ajustes de seguridad de Android. Después vuelve a Azora.";
            case 12: return "Este teléfono no dispone de biometría fuerte compatible. Entra con tu contraseña.";
            case 15: return "Android requiere una actualización de seguridad para usar la biometría. Entra con contraseña.";
            default: return "El sensor no está disponible temporalmente. Vuelve a intentarlo o usa tu contraseña.";
        }
    }
    synchronized boolean available() { return availability()==0; }
    synchronized void rememberAccount(String account) { selection.edit().putString("last",account).commit(); }
    synchronized String lastAccount() { return selection.getString("last",""); }
    private JSONObject record(String account) throws Exception {
        String raw=preferences.getString(account,null);
        if(raw==null) return null;
        try { return new JSONObject(raw); } catch(Exception e) { preferences.edit().remove(account).commit(); return null; }
    }
    synchronized boolean hasEnrollments() { return !preferences.getAll().isEmpty(); }
    synchronized boolean pending() { return operations.values().stream().anyMatch(item -> item.state.equals("pending")); }
    synchronized void disable(String account) {
        try {
            JSONObject previous=record(account);
            if(previous!=null) { KeyStore store=KeyStore.getInstance("AndroidKeyStore"); store.load(null); store.deleteEntry(previous.getString("alias")); }
        } catch(Exception ignored) { }
        preferences.edit().remove(account).commit();
        for(Operation item:operations.values()) if(item.account.equals(account)) {
            if(item.enroll && item.state.equals("pending")) deleteAlias(item.alias);
            item.fail("cancelled","El acceso biométrico cambió. Usa tu contraseña.");
        }
    }
    synchronized String begin(String account,String digest,String email,byte[] material) throws Exception {
        clean();
        if(availability()!=0) { if(material!=null) Arrays.fill(material,(byte)0); throw new IllegalStateException("No hay biometría fuerte disponible. Usa tu contraseña."); }
        if(pending()) { if(material!=null) Arrays.fill(material,(byte)0); throw new IllegalStateException("Termina la comprobación biométrica anterior."); }
        Operation item=new Operation(account,digest,material);
        operations.put(item.id,item);
        new android.os.Handler(android.os.Looper.getMainLooper()).postDelayed(() -> expire(item),120100);
        activity.runOnUiThread(() -> prompt(item,email));
        return item.id;
    }
    private void prompt(Operation item,String email) {
        if(!hostResumed && !activity.isFinishing() && item.state.equals("pending") && item.expires>System.currentTimeMillis()) {
            new android.os.Handler(android.os.Looper.getMainLooper()).postDelayed(() -> prompt(item,email),150);
            return;
        }
        String candidate=null;
        try {
            if(activity.isFinishing() || !item.state.equals("pending")) throw new IllegalStateException();
            Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
            if(item.enroll) {
                candidate="azora.biometric."+UUID.randomUUID(); item.alias=candidate;
                KeyGenParameterSpec.Builder spec=new KeyGenParameterSpec.Builder(candidate,KeyProperties.PURPOSE_ENCRYPT|KeyProperties.PURPOSE_DECRYPT)
                    .setKeySize(256).setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                    .setUserAuthenticationRequired(true).setInvalidatedByBiometricEnrollment(true);
                if(Build.VERSION.SDK_INT>=30) spec.setUserAuthenticationParameters(0,KeyProperties.AUTH_BIOMETRIC_STRONG);
                else spec.setUserAuthenticationValidityDurationSeconds(-1);
                KeyGenerator generator=KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES,"AndroidKeyStore");
                generator.init(spec.build()); SecretKey key=generator.generateKey(); cipher.init(Cipher.ENCRYPT_MODE,key);
            } else {
                JSONObject record=record(item.account);
                if(record==null || !item.digest.equals(record.getString("digest"))) throw new IllegalStateException();
                item.alias=record.getString("alias"); item.ciphertext=Base64.decode(record.getString("ciphertext"),Base64.NO_WRAP);
                KeyStore store=KeyStore.getInstance("AndroidKeyStore"); store.load(null);
                SecretKey key=(SecretKey)store.getKey(item.alias,null);
                cipher.init(Cipher.DECRYPT_MODE,key,new GCMParameterSpec(128,Base64.decode(record.getString("iv"),Base64.NO_WRAP)));
            }
            cancellation=new CancellationSignal();
            item.crypto=new BiometricCipher(cipher,item.account,item.digest);
            BiometricPrompt.Builder builder=new BiometricPrompt.Builder(activity).setTitle(item.enroll?"Activar acceso biométrico":"Entrar a Azora")
                .setSubtitle(email).setDescription("Confirma con la biometría de este teléfono.")
                .setNegativeButton("Usar contraseña",activity.getMainExecutor(),(dialog,which)->cancel(item));
            if(Build.VERSION.SDK_INT>=30) builder.setAllowedAuthenticators(BiometricManager.Authenticators.BIOMETRIC_STRONG);
            builder.build().authenticate(new BiometricPrompt.CryptoObject(item.crypto.forPrompt()),cancellation,activity.getMainExecutor(),new BiometricPrompt.AuthenticationCallback() {
                @Override public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult result) { complete(item,result); }
                @Override public void onAuthenticationError(int code,CharSequence message) {
                    if(code==5 || code==10 || code==13) cancel(item);
                    else {
                        item.code="BIO_ANDROID_"+code;
                        fail(item,code==7 || code==9?"Android bloqueó temporalmente el sensor por varios intentos. Usa tu contraseña.":code==11?availabilityReason(11):"Android no pudo completar la comprobación. Vuelve a intentarlo o usa tu contraseña.");
                    }
                }
                // A failed sample keeps the OS prompt active; it never unlocks Azora.
            });
        } catch(Exception e) {
            if(!item.enroll && (e instanceof android.security.keystore.KeyPermanentlyInvalidatedException || e instanceof java.security.UnrecoverableKeyException)) disable(item.account);
            item.code="BIO_PREPARE";
            fail(item,"No se pudo usar esta clave biométrica. Entra con contraseña y vuelve a activarla.");
        }
    }
    private synchronized void complete(Operation item,BiometricPrompt.AuthenticationResult result) {
        if(!item.state.equals("pending") || item.expires<System.currentTimeMillis()) { cancel(item); return; }
        try {
            Cipher authorized=result.getCryptoObject()==null?null:result.getCryptoObject().getCipher();
            if(authorized==null) throw new IllegalStateException();
            // Per-operation Keystore keys cannot process AAD before the prompt
            // has authorized this exact Cipher. Early updateAAD can poison it.
            if(item.enroll) {
                byte[] sealed=item.crypto.finish(authorized,item.material);
                JSONObject payload=new JSONObject().put("alias",item.alias).put("digest",item.digest)
                    .put("iv",Base64.encodeToString(authorized.getIV(),Base64.NO_WRAP)).put("ciphertext",Base64.encodeToString(sealed,Base64.NO_WRAP));
                JSONObject previous=record(item.account);
                if(!preferences.edit().putString(item.account,payload.toString()).commit()) throw new IllegalStateException();
                if(previous!=null && !previous.optString("alias").equals(item.alias)) deleteAlias(previous.optString("alias"));
                rememberAccount(item.account);
                item.erase(); item.state="enabled";
            } else {
                item.material=item.crypto.finish(authorized,item.ciphertext);
                if(item.material.length!=32) throw new IllegalStateException();
                item.state="ready";
            }
        } catch(Exception e) { item.code="BIO_CRYPTO"; fail(item,"La comprobación no pudo abrir la clave. Entra con contraseña y vuelve a activar la huella."); }
    }
    private synchronized void cancel(Operation item) { if(item.state.equals("pending")) fail(item,"Comprobación cancelada. Puedes entrar con contraseña.","cancelled"); }
    private void fail(Operation item,String message) { fail(item,message,"failed"); }
    private synchronized void fail(Operation item,String message,String state) { if(item.enroll) deleteAlias(item.alias); item.fail(state,message); }
    private void deleteAlias(String alias) { try { if(alias!=null) { KeyStore store=KeyStore.getInstance("AndroidKeyStore"); store.load(null); store.deleteEntry(alias); } } catch(Exception ignored) { } }
    synchronized Operation operation(String id) { clean(); return operations.get(id); }
    synchronized void consume(Operation item) { operations.remove(item.id); item.erase(); }
    private synchronized void expire(Operation item) {
        if(operations.get(item.id)!=item) return;
        if(item.state.equals("pending") && cancellation!=null) cancellation.cancel();
        if(item.enroll && !item.state.equals("enabled")) deleteAlias(item.alias);
        operations.remove(item.id); item.erase(); item.state="cancelled";
    }
    synchronized void cancelPending() {
        if(cancellation!=null) cancellation.cancel();
        for(Operation item:operations.values()) if(item.state.equals("pending") || item.state.equals("ready")) {
            if(item.enroll) deleteAlias(item.alias);
            item.fail("cancelled","Confirma tu acceso al volver a Azora.");
        }
    }
    private void clean() {
        Iterator<Operation> iterator=operations.values().iterator();
        while(iterator.hasNext()) { Operation item=iterator.next(); if(item.expires<System.currentTimeMillis()) { if(item.enroll && !item.state.equals("enabled")) deleteAlias(item.alias); item.erase(); iterator.remove(); } }
    }
    @Override public synchronized void close() {
        if(cancellation!=null) cancellation.cancel();
        for(Operation item:operations.values()) { if(item.enroll && !item.state.equals("enabled")) deleteAlias(item.alias); item.erase(); }
        operations.clear();
    }
    static final class Operation {
        final String id,account,digest; final boolean enroll; final long expires=System.currentTimeMillis()+120000;
        volatile String state="pending",error="",code=""; String alias; byte[] material,ciphertext; BiometricCipher crypto;
        Operation(String account,String digest,byte[] material) { byte[] random=new byte[32]; new java.security.SecureRandom().nextBytes(random); StringBuilder id=new StringBuilder(); for(byte b:random) id.append(String.format(Locale.ROOT,"%02x",b&255)); this.id=id.toString(); this.account=account; this.digest=digest; this.material=material; enroll=material!=null; }
        void erase() { if(material!=null) Arrays.fill(material,(byte)0); if(ciphertext!=null) Arrays.fill(ciphertext,(byte)0); material=null; ciphertext=null; }
        void fail(String state,String error) { erase(); this.error=error; this.state=state; }
    }
}
