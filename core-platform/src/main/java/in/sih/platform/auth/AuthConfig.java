package in.sih.platform.auth;

import in.sih.platform.user.Role;
import in.sih.platform.user.UserRepository;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.time.Clock;
import java.util.UUID;
import javax.crypto.spec.SecretKeySpec;
import com.nimbusds.jose.jwk.source.ImmutableSecret;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.env.Environment;
import org.springframework.core.env.Profiles;
import org.springframework.security.oauth2.jose.jws.MacAlgorithm;
import org.springframework.security.oauth2.core.*;
import org.springframework.security.oauth2.jwt.*;

@Configuration
public class AuthConfig {
    @Bean Clock authClock() { return Clock.systemUTC(); }

    @Bean SecretKeySpec jwtKey(@Value("${auth.jwt-secret:}") String secret, Environment environment) {
        byte[] bytes = secret.getBytes(StandardCharsets.UTF_8);
        if (bytes.length == 0 && environment.acceptsProfiles(Profiles.of("dev"))
                && !environment.acceptsProfiles(Profiles.of("prod"))) {
            bytes = new byte[32];
            new SecureRandom().nextBytes(bytes);
        }
        if (bytes.length < 32) throw new IllegalArgumentException("JWT_SECRET must contain at least 32 bytes");
        return new SecretKeySpec(bytes, "HmacSHA256");
    }

    @Bean JwtEncoder jwtEncoder(SecretKeySpec key) {
        return new NimbusJwtEncoder(new ImmutableSecret<>(key));
    }

    @Bean JwtDecoder jwtDecoder(SecretKeySpec key, Clock clock, UserRepository users) {
        NimbusJwtDecoder decoder = NimbusJwtDecoder.withSecretKey(key).macAlgorithm(MacAlgorithm.HS256).build();
        JwtTimestampValidator timestamps = new JwtTimestampValidator(java.time.Duration.ZERO);
        timestamps.setClock(clock);
        var claims = new DelegatingOAuth2TokenValidator<>(timestamps, new JwtIssuerValidator("sih-platform"));
        decoder.setJwtValidator(jwt -> {
            var result = claims.validate(jwt);
            return result.hasErrors() ? result : validateAccount(jwt, users);
        });
        return decoder;
    }

    private static OAuth2TokenValidatorResult validateAccount(Jwt jwt, UserRepository users) {
        if (jwt.getSubject() != null && jwt.getClaims().get("role") instanceof String role) {
            try {
                Object claim = jwt.getClaims().get("credentialVersion");
                int version = claim instanceof Number number ? number.intValue() : 0;
                if (users.existsByIdAndRoleAndCredentialVersionAndActiveTrue(
                        UUID.fromString(jwt.getSubject()), Role.valueOf(role), version))
                    return OAuth2TokenValidatorResult.success();
            } catch (IllegalArgumentException ignored) {
                // Invalid account claims use the same response as a disabled account.
            }
        }
        return OAuth2TokenValidatorResult.failure(new OAuth2Error("invalid_token", "Account is unavailable", null));
    }
}
