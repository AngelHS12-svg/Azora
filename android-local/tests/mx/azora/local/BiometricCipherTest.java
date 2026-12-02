package mx.azora.local;

import java.nio.ByteBuffer;
import java.security.*;
import java.security.spec.AlgorithmParameterSpec;
import java.util.Arrays;
import javax.crypto.*;
import javax.crypto.spec.*;

/** Regression provider: behaves like a per-use key that rejects updates before auth.
 * This tests ordering and real AES-GCM, not a physical fingerprint sensor. */
public final class BiometricCipherTest {
    static boolean authenticated;
    public static final class GuardedCipher extends CipherSpi {
        private Cipher delegate; private boolean poisoned;
        public GuardedCipher() { try { delegate=Cipher.getInstance("AES/GCM/NoPadding","SunJCE"); } catch(Exception e) { throw new IllegalStateException(e); } }
        protected void engineSetMode(String mode) { }
        protected void engineSetPadding(String padding) { }
        protected int engineGetBlockSize() { return delegate.getBlockSize(); }
        protected int engineGetOutputSize(int size) { return delegate.getOutputSize(size); }
        protected byte[] engineGetIV() { return delegate.getIV(); }
        protected AlgorithmParameters engineGetParameters() { return delegate.getParameters(); }
        protected void engineInit(int mode,Key key,SecureRandom random) throws InvalidKeyException { delegate.init(mode,key,random); }
        protected void engineInit(int mode,Key key,AlgorithmParameterSpec params,SecureRandom random) throws InvalidKeyException,InvalidAlgorithmParameterException { delegate.init(mode,key,params,random); }
        protected void engineInit(int mode,Key key,AlgorithmParameters params,SecureRandom random) throws InvalidKeyException,InvalidAlgorithmParameterException { delegate.init(mode,key,params,random); }
        protected void engineUpdateAAD(byte[] input,int offset,int length) {
            if(!authenticated) { poisoned=true; return; }
            delegate.updateAAD(input,offset,length);
        }
        protected void engineUpdateAAD(ByteBuffer input) { byte[] bytes=new byte[input.remaining()]; input.get(bytes); engineUpdateAAD(bytes,0,bytes.length); }
        protected byte[] engineUpdate(byte[] input,int offset,int length) { return delegate.update(input,offset,length); }
        protected int engineUpdate(byte[] input,int offset,int length,byte[] output,int outputOffset) throws ShortBufferException { return delegate.update(input,offset,length,output,outputOffset); }
        protected byte[] engineDoFinal(byte[] input,int offset,int length) throws IllegalBlockSizeException,BadPaddingException {
            if(!authenticated || poisoned) throw new IllegalBlockSizeException("User not authenticated before update");
            return delegate.doFinal(input,offset,length);
        }
        protected int engineDoFinal(byte[] input,int offset,int length,byte[] output,int outputOffset) throws IllegalBlockSizeException,BadPaddingException,ShortBufferException { byte[] result=engineDoFinal(input,offset,length); if(output.length-outputOffset<result.length) throw new ShortBufferException(); System.arraycopy(result,0,output,outputOffset,result.length); return result.length; }
    }
    private static Cipher prepare(int mode,SecretKey key,byte[] iv) throws Exception {
        Cipher cipher=Cipher.getInstance("GuardedAES","AzoraQA");
        if(iv==null) cipher.init(mode,key); else cipher.init(mode,key,new GCMParameterSpec(128,iv));
        return cipher;
    }
    public static void main(String[] args) throws Exception {
        Provider provider=new Provider("AzoraQA",1.0,"QA authentication ordering") { };
        provider.put("Cipher.GuardedAES",GuardedCipher.class.getName()); Security.addProvider(provider);
        SecretKey key=new SecretKeySpec(new byte[32],"AES"); byte[] value=new byte[32]; new SecureRandom().nextBytes(value);
        authenticated=false; Cipher old=prepare(Cipher.ENCRYPT_MODE,key,null);
        old.updateAAD(new byte[]{1}); authenticated=true;
        try { old.doFinal(value); throw new AssertionError("La secuencia anterior debía fallar."); } catch(IllegalBlockSizeException expected) { }
        authenticated=false; Cipher encrypt=prepare(Cipher.ENCRYPT_MODE,key,null);
        BiometricCipher enrollment=new BiometricCipher(encrypt,"account","vault");
        if(enrollment.forPrompt()!=encrypt) throw new AssertionError();
        authenticated=true; byte[] sealed=enrollment.finish(encrypt,value);
        authenticated=false; Cipher decrypt=prepare(Cipher.DECRYPT_MODE,key,encrypt.getIV());
        BiometricCipher access=new BiometricCipher(decrypt,"account","vault");
        authenticated=true; byte[] opened=access.finish(decrypt,sealed);
        if(!Arrays.equals(opened,value)) throw new AssertionError("La clave no se conservó.");
        Cipher different=prepare(Cipher.DECRYPT_MODE,key,encrypt.getIV());
        try { new BiometricCipher(different,"account","vault").finish(decrypt,sealed); throw new AssertionError(); } catch(SecurityException expected) { }
        Cipher crossAccount=prepare(Cipher.DECRYPT_MODE,key,encrypt.getIV());
        try { new BiometricCipher(crossAccount,"other-account","vault").finish(crossAccount,sealed); throw new AssertionError(); } catch(AEADBadTagException expected) { }
        System.out.println("Orden biometrico: fallo anterior reproducido; activacion y apertura AES-GCM correctas tras autorizar; otra operacion y otra cuenta rechazadas.");
    }
}
