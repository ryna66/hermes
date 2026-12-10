package in.sih.platform.auth;

import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.SecureRandom;
import java.util.Base64;
import java.util.HexFormat;
import java.util.Locale;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.stereotype.Component;

@Component
public class IdentitySecrets {
    private final SecretKeySpec key;
    private final SecureRandom random = new SecureRandom();

    public IdentitySecrets(SecretKeySpec jwtKey) {
        key = new SecretKeySpec(mac(jwtKey, "sih-platform/email-identity/v1"), "HmacSHA256");
    }

    public String digest(String purpose, String value) {
        return HexFormat.of().formatHex(mac(key, purpose + ':' + value));
    }

    public String token() {
        byte[] bytes = new byte[32];
        random.nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    String code() {
        return String.format(Locale.ROOT, "%06d", random.nextInt(1_000_000));
    }

    public static String normalizeEmail(String email) {
        return email.strip().toLowerCase(Locale.ROOT);
    }

    private static byte[] mac(SecretKeySpec key, String value) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(key);
            return mac.doFinal(value.getBytes(StandardCharsets.UTF_8));
        } catch (GeneralSecurityException ex) {
            throw new IllegalStateException("Unable to authenticate identity data", ex);
        }
    }
}
