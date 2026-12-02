package mx.azora.local;

import java.nio.charset.StandardCharsets;
import javax.crypto.Cipher;

/** Preparation is intentionally side-effect free: no Keystore update before auth. */
final class BiometricCipher {
    private final Cipher prepared;
    private final byte[] associated;
    BiometricCipher(Cipher prepared,String account,String digest) {
        this.prepared=prepared;
        associated=("Azora/biometric/v1/"+account+"/"+digest).getBytes(StandardCharsets.UTF_8);
    }
    Cipher forPrompt() { return prepared; }
    byte[] finish(Cipher authorized,byte[] input) throws Exception {
        if(authorized==null || authorized!=prepared) throw new SecurityException("El sistema no autorizó la operación preparada.");
        authorized.updateAAD(associated);
        return authorized.doFinal(input);
    }
}
