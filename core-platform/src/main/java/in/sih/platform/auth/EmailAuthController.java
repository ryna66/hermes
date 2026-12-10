package in.sih.platform.auth;

import static in.sih.platform.auth.IdentitySecrets.normalizeEmail;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.time.Clock;
import java.time.Duration;
import java.util.UUID;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/auth/email")
@ConditionalOnProperty(name = "auth.email.enabled", havingValue = "true")
public class EmailAuthController {
    private final EmailIdentityService identity;
    private final IdentityLimit limits;
    private final AuthService auth;
    private final Clock clock;

    public EmailAuthController(EmailIdentityService identity, IdentityLimit limits, AuthService auth, Clock clock) {
        this.identity = identity;
        this.limits = limits;
        this.auth = auth;
        this.clock = clock;
    }

    @PostMapping("/register") @ResponseStatus(HttpStatus.ACCEPTED)
    public void register(@Valid @RequestBody Registration input, HttpServletRequest request) {
        String email = normalizeEmail(input.email);
        limits.request("register", request.getRemoteAddr(), email, 30, 3);
        identity.register(input.name.strip(), email);
    }

    @PostMapping("/activation/request") @ResponseStatus(HttpStatus.ACCEPTED)
    public void activation(@Valid @RequestBody Address input, HttpServletRequest request) {
        String email = normalizeEmail(input.email);
        limits.request("activation", request.getRemoteAddr(), email, 30, 3);
        identity.resendActivation(email);
    }

    @PostMapping("/activation/complete") @ResponseStatus(HttpStatus.NO_CONTENT)
    public void activate(@Valid @RequestBody Link input, HttpServletRequest request) {
        limits.request("activate", request.getRemoteAddr(), null, 30, 0);
        identity.completeLink(input.token, input.password, false);
    }

    @PostMapping("/password-reset/request") @ResponseStatus(HttpStatus.ACCEPTED)
    public void reset(@Valid @RequestBody Address input, HttpServletRequest request) {
        String email = normalizeEmail(input.email);
        limits.request("reset", request.getRemoteAddr(), email, 30, 3);
        identity.requestReset(email);
    }

    @PostMapping("/password-reset/complete") @ResponseStatus(HttpStatus.NO_CONTENT)
    public void completeReset(@Valid @RequestBody Link input, HttpServletRequest request) {
        limits.request("reset-password", request.getRemoteAddr(), null, 30, 0);
        identity.completeLink(input.token, input.password, true);
    }

    @PostMapping("/login")
    public EmailIdentityService.ChallengeResponse login(@Valid @RequestBody Login input, HttpServletRequest request) {
        String email = normalizeEmail(input.email);
        limits.request("password", request.getRemoteAddr(), email, 60, 10);
        return identity.login(email, input.password);
    }

    @PostMapping("/login/resend")
    public EmailIdentityService.ChallengeResponse resend(@Valid @RequestBody Challenge input, HttpServletRequest request) {
        limits.request("resend", request.getRemoteAddr(), input.challengeId.toString(), 60, 20);
        return identity.resend(input.challengeId);
    }

    @PostMapping("/login/verify")
    public AuthService.TokenResponse verify(@Valid @RequestBody Verification input, HttpServletRequest request) {
        limits.request("verify", request.getRemoteAddr(), input.challengeId.toString(), 60, 10);
        return identity.verify(input.challengeId, input.code, auth);
    }

    @PostMapping("/link") @ResponseStatus(HttpStatus.ACCEPTED)
    public void link(@AuthenticationPrincipal Jwt jwt, @Valid @RequestBody Address input, HttpServletRequest request) {
        if (jwt.getIssuedAt() == null || !clock.instant().isBefore(jwt.getIssuedAt().plus(Duration.ofMinutes(5))))
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Sign in again before linking email");
        String email = normalizeEmail(input.email);
        limits.request("link", request.getRemoteAddr(), jwt.getSubject(), 30, 3);
        if (!identity.enrollLegacy(UUID.fromString(jwt.getSubject()), email))
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Email delivery unavailable");
    }

    private static final String SINGLE_ADDRESS = "[^\\s,;<>\\p{Cntrl}]+";
    public record Address(@NotBlank @Email @Size(max = 254) @Pattern(regexp = SINGLE_ADDRESS) String email) { }
    public record Registration(@NotBlank @Size(max = 200) String name,
            @NotBlank @Email @Size(max = 254) @Pattern(regexp = SINGLE_ADDRESS) String email) { }
    public record Login(@NotBlank @Email @Size(max = 254) @Pattern(regexp = SINGLE_ADDRESS) String email,
            @NotNull @Size(min = 1, max = 256) String password) { }
    public record Link(@NotNull @Pattern(regexp = "[A-Za-z0-9_-]{43}") String token,
            @NotNull @Size(min = 15, max = 256) String password) { }
    public record Challenge(@NotNull UUID challengeId) { }
    public record Verification(@NotNull UUID challengeId, @NotNull @Pattern(regexp = "[0-9]{6}") String code) { }
}
