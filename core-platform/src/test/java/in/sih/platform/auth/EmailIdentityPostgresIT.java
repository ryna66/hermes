package in.sih.platform.auth;

import static org.assertj.core.api.Assertions.*;

import in.sih.platform.PlatformApplication;
import in.sih.platform.user.UserRepository;
import org.junit.jupiter.api.Test;
import org.springframework.boot.builder.SpringApplicationBuilder;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

class EmailIdentityPostgresIT {
    @Test void registrationAndSignInSurviveRestartAndLimitsAreShared() {
        String email = "email-restart@example.invalid";
        String password = "Restart check long passphrase";
        EmailIdentityService.ChallengeResponse pending;
        String code;
        java.util.UUID accountId;
        try (var first = start(); var second = start()) {
            var firstIdentity = first.getBean(EmailIdentityService.class);
            var secondIdentity = second.getBean(EmailIdentityService.class);
            firstIdentity.register("Restart fixture", email);
            String link = first.getBean(EmailIdentityIntegrationTest.Mail.class).link(email);
            assertThatThrownBy(() -> second.getBean(IdentityLimit.class).reserveDelivery(1))
                    .isInstanceOfSatisfying(ResponseStatusException.class,
                            ex -> assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS));
            first.getBean(IdentityLimit.class).request("shared-probe", "first", email, 2, 1);
            assertThatThrownBy(() -> second.getBean(IdentityLimit.class).request("shared-probe", "second", email, 2, 1))
                    .isInstanceOfSatisfying(ResponseStatusException.class,
                            ex -> assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS));
            secondIdentity.completeLink(link, password, false);
            accountId = first.getBean(UserRepository.class).findByEmailAndActiveTrue(email).orElseThrow().getId();
            pending = secondIdentity.login(email, password);
            code = second.getBean(EmailIdentityIntegrationTest.Mail.class).code(email);
        }
        try (var reopened = start()) {
            var identity = reopened.getBean(EmailIdentityService.class);
            var auth = reopened.getBean(AuthService.class);
            var jwt = identity.verify(pending.challengeId(), code, auth).accessToken();
            assertThat(reopened.getBean(org.springframework.security.oauth2.jwt.JwtDecoder.class).decode(jwt).getSubject())
                    .isEqualTo(accountId.toString());
            assertThatThrownBy(() -> identity.verify(pending.challengeId(), code, auth)).isInstanceOf(ResponseStatusException.class);
        }
    }

    private ConfigurableApplicationContext start() {
        return new SpringApplicationBuilder(PlatformApplication.class, EmailIdentityIntegrationTest.Fixtures.class)
                .profiles("prod").run("--server.port=0", "--auth.email.enabled=true", "--auth.email.from=pilot@example.invalid",
                        "--auth.email.origin=https://pilot.example.invalid", "--auth.jwt-secret=disposable-email-restart-test-secret",
                        "--spring.flyway.default-schema=email_identity_restart",
                        "--spring.jpa.properties.hibernate.default_schema=email_identity_restart");
    }
}
