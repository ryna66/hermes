package in.sih.platform.auth;

import in.sih.platform.user.*;
import java.time.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.security.oauth2.jose.jws.MacAlgorithm;
import org.springframework.security.oauth2.jwt.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
public class AuthService {
    private final UserRepository users;
    private final OtpService otps;
    private final JwtEncoder encoder;
    private final Clock clock;
    private final Duration jwtTtl;
    @Value("${auth.email.enabled}") private boolean emailIdentityEnabled;

    public AuthService(UserRepository users, OtpService otps, JwtEncoder encoder, Clock clock,
            @Value("${auth.jwt-ttl}") Duration jwtTtl) {
        if (jwtTtl.isNegative() || jwtTtl.isZero()) throw new IllegalArgumentException("Invalid JWT TTL");
        this.users = users; this.otps = otps; this.encoder = encoder; this.clock = clock; this.jwtTtl = jwtTtl;
    }

    @Transactional
    public OtpService.OtpResponse register(String name, String phone) {
        if (emailIdentityEnabled) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Use email to register a citizen account");
        if (users.existsByPhone(phone)) throw new ResponseStatusException(HttpStatus.CONFLICT, "Phone is already registered");
        User user = new User();
        user.setName(name.strip()); user.setPhone(phone); user.setRole(Role.CITIZEN); user.setActive(true);
        users.saveAndFlush(user);
        return otps.issue(phone);
    }

    public OtpService.OtpResponse requestOtp(String phone) {
        return otps.issue(phone);
    }

    public TokenResponse login(String phone, String otp) {
        return token(otps.verify(phone, otp));
    }

    TokenResponse token(User user) {
        Instant now = clock.instant();
        Instant expiresAt = now.plus(jwtTtl);
        JwtClaimsSet claims = JwtClaimsSet.builder().issuer("sih-platform").subject(user.getId().toString())
                .issuedAt(now).expiresAt(expiresAt).claim("role", user.getRole().name())
                .claim("credentialVersion", user.getCredentialVersion()).build();
        String token = encoder.encode(JwtEncoderParameters.from(JwsHeader.with(MacAlgorithm.HS256).build(), claims)).getTokenValue();
        return new TokenResponse(token, "Bearer", expiresAt);
    }

    public record TokenResponse(String accessToken, String tokenType, Instant expiresAt) { }
}
