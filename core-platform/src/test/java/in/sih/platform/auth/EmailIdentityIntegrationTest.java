package in.sih.platform.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import in.sih.platform.organization.Organization;
import in.sih.platform.organization.OrganizationRepository;
import in.sih.platform.organization.OrganizationType;
import in.sih.platform.user.Role;
import in.sih.platform.user.User;
import in.sih.platform.user.UserRepository;
import java.time.*;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.*;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.mail.MailSendException;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSenderImpl;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ActiveProfilesResolver;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

@SpringBootTest(properties = {"auth.email.enabled=true", "auth.email.from=pilot@example.invalid",
        "auth.email.origin=https://pilot.example.invalid", "auth.jwt-secret=disposable-email-identity-test-secret"})
@AutoConfigureMockMvc
@ActiveProfiles(resolver = EmailIdentityIntegrationTest.Profile.class)
class EmailIdentityIntegrationTest {
    private static final String PASSWORD = "long passphrase ".repeat(5);
    private static final String REPLACEMENT = "replacement passphrase for recovery";

    @Autowired MockMvc http;
    @Autowired ObjectMapper json;
    @Autowired Mail outgoing;
    @Autowired TestClock clock;
    @Autowired AuthService auth;
    @Autowired UserRepository users;
    @Autowired OrganizationRepository organizations;

    @DynamicPropertySource
    static void isolateDatabase(DynamicPropertyRegistry properties) {
        if (System.getenv("EMAIL_TEST_POSTGRES") == null)
            properties.add("spring.datasource.url", () -> "jdbc:h2:mem:email_identity;MODE=PostgreSQL;DB_CLOSE_DELAY=-1");
    }

    @Test void citizenRegistersVerifiesResetsAndKeepsReportWithSameAccount() throws Exception {
        String email = "citizen-email@example.invalid";
        request(post("/api/auth/email/register"), Map.of("name", "Email Citizen", "email", email.toUpperCase(java.util.Locale.ROOT)), null, 202);
        assertThat(users.existsByEmail(email)).isFalse();
        String link = outgoing.link(email);
        request(post("/api/auth/email/password-reset/complete"), Map.of("token", link, "password", PASSWORD), null, 400);
        request(post("/api/auth/email/activation/complete"), Map.of("token", link, "password", PASSWORD), null, 204);
        request(post("/api/auth/email/activation/complete"), Map.of("token", link, "password", PASSWORD), null, 400);

        outgoing.messages.remove(email);
        login(email, "incorrect password", 401);
        assertThat(outgoing.messages).doesNotContainKey(email);
        String id = login(email, PASSWORD, 200).path("challengeId").asText();
        String code = outgoing.code(email);
        request(post("/api/auth/email/login/resend"), Map.of("challengeId", id), null, 429);
        clock.advance(31);
        request(post("/api/auth/email/login/resend"), Map.of("challengeId", id), null, 200);
        assertThat(outgoing.code(email)).isNotEqualTo(code);
        verify(id, code, 401);
        String token = verify(id, outgoing.code(email), 200);
        verify(id, outgoing.code(email), 401);
        String account = request(get("/api/users/me"), null, token, 200).path("id").asText();
        String report = request(post("/api/challenges"), Map.of("title", "Synthetic email identity report", "description", "Water interrupted",
                "district", "Gumla", "latitude", 23, "longitude", 84, "affectedPeople", 1), token, 201).path("id").asText();

        request(post("/api/auth/email/password-reset/request"), Map.of("email", "unknown@example.invalid"), null, 202);
        assertThat(outgoing.messages).doesNotContainKey("unknown@example.invalid");
        request(post("/api/auth/email/password-reset/request"), Map.of("email", email), null, 202);
        String pending = login(email, PASSWORD, 200).path("challengeId").asText();
        String pendingCode = outgoing.code(email);
        String reset = outgoing.resetLink;
        request(post("/api/auth/email/password-reset/complete"), Map.of("token", reset, "password", REPLACEMENT), null, 204);
        request(post("/api/auth/email/password-reset/complete"), Map.of("token", reset, "password", PASSWORD), null, 400);
        verify(pending, pendingCode, 401);
        request(get("/api/users/me"), null, token, 401);
        login(email, PASSWORD, 401);
        String next = login(email, REPLACEMENT, 200).path("challengeId").asText();
        String newToken = verify(next, outgoing.code(email), 200);
        assertThat(request(get("/api/users/me"), null, newToken, 200).path("id").asText()).isEqualTo(account);
        assertThat(request(get("/api/users/me/challenges"), null, newToken, 200).path("content").get(0).path("id").asText()).isEqualTo(report);
    }

    @Test void administratorCanRegisterPartnersDirectly() throws Exception {
        String endpoint = "/api/admin/partners";
        String admin = auth.token(user(Role.ADMIN, "9000080040")).accessToken();
        String email = "manual-partner@example.invalid";
        var details = Map.of("name", "New College", "address", "Ranchi", "description", "Teaching",
                "latitude", 23.3, "longitude", 85.3);
        var input = Map.of("role", "UNIVERSITY", "name", "Dean", "email", email, "newOrganization", details);
        request(post(endpoint), input, auth.token(user(Role.CITIZEN, "9000080041")).accessToken(), 403);
        request(post(endpoint), Map.of("role", "ADMIN", "name", "Dean", "email", email, "newOrganization", details), admin, 400);
        var created = request(post(endpoint), input, admin, 201);
        assertThat(created.path("activationDelivery").asText()).isEqualTo("SENT");
        request(post(endpoint), input, admin, 409);
        request(post(endpoint), Map.of("role", "UNIVERSITY", "name", "Other", "email", "other@example.invalid",
                "newOrganization", details), admin, 409);
        var university = organizations.findByTypeAndName(OrganizationType.UNIVERSITY, "New College").getFirst();
        request(post("/api/auth/email/activation/complete"), Map.of("token", outgoing.link(email), "password", PASSWORD), null, 204);
        String challenge = login(email, PASSWORD, 200).path("challengeId").asText();
        var account = request(get("/api/users/me"), null, verify(challenge, outgoing.code(email), 200), 200);
        assertThat(account.path("organizationId").asText()).isEqualTo(university.getId().toString());
        var industry = organization(OrganizationType.INDUSTRY);
        request(post(endpoint), Map.of("role", "INDUSTRY", "name", "Director", "email", "manual-industry@example.invalid",
                "organizationId", industry.getId()), admin, 201);
    }

    @Test void partnerDecisionIsScopedRetryableAndKeepsApprovalAfterDeliveryFails() throws Exception {
        String email = "partner-email@example.invalid";
        User admin = user(Role.ADMIN, "9000030040");
        String adminToken = auth.token(admin).accessToken();
        String citizenToken = auth.token(user(Role.CITIZEN, "9000030041")).accessToken();
        var university = organization(OrganizationType.UNIVERSITY);
        var industry = organization(OrganizationType.INDUSTRY);
        String reference = "a".repeat(43);
        var input = Map.of("referenceCode", reference, "email", email, "name", "Pilot faculty",
                "role", "UNIVERSITY", "organizationName", "Claimed university", "jobTitle", "Faculty lead");
        request(post("/api/partner-applications"), input, null, 201);
        request(post("/api/partner-applications"), input, null, 200);
        var changed = new java.util.HashMap<>(input);
        changed.put("jobTitle", "Different role");
        request(post("/api/partner-applications"), changed, null, 409);
        assertThat(users.existsByEmail(email)).isFalse();
        request(get("/api/admin/partner-applications"), null, null, 401);
        request(get("/api/admin/partner-applications"), null, citizenToken, 403);
        var row = request(get("/api/admin/partner-applications"), null, adminToken, 200).path("content").get(0);
        assertThat(row.has("referenceDigest")).isFalse();
        String decisionUrl = "/api/admin/partner-applications/" + row.path("id").asText() + "/decision";
        request(post(decisionUrl), Map.of("decision", "APPROVED", "organizationId", industry.getId(), "verificationNote", "Checked"), adminToken, 400);
        request(post("/api/users"), Map.of("role", "UNIVERSITY", "organizationId", university.getId(), "name", "Bypass", "phone", "9000030042"), adminToken, 400);

        outgoing.failRecipient = email;
        var approval = Map.of("decision", "APPROVED", "organizationId", university.getId(), "verificationNote", "Checked affiliation");
        String userId;
        try (var pool = Executors.newFixedThreadPool(2)) {
            var ready = new CyclicBarrier(2);
            Callable<JsonNode> approve = () -> {
                ready.await(10, TimeUnit.SECONDS);
                return request(post(decisionUrl), approval, adminToken, 200);
            };
            var first = pool.submit(approve);
            var second = pool.submit(approve);
            var firstResult = first.get(10, TimeUnit.SECONDS);
            var secondResult = second.get(10, TimeUnit.SECONDS);
            userId = firstResult.path("decision").path("accountId").asText();
            assertThat(secondResult.path("decision").path("accountId").asText()).isEqualTo(userId);
            assertThat(java.util.List.of(firstResult.path("activationDelivery").asText(), secondResult.path("activationDelivery").asText()))
                    .containsExactlyInAnyOrder("FAILED", "NOT_ATTEMPTED");
        }
        assertThat(request(post(decisionUrl), approval, adminToken, 200).path("activationDelivery").asText()).isEqualTo("NOT_ATTEMPTED");
        request(post(decisionUrl), Map.of("decision", "REJECTED"), adminToken, 409);
        var status = request(post("/api/partner-applications/status"), Map.of("referenceCode", reference), null, 200);
        assertThat(status.path("status").asText()).isEqualTo("APPROVED");
        assertThat(status.has("verificationNote")).isFalse();
        assertThat(status.has("accountId")).isFalse();
        outgoing.failRecipient = null;
        request(post("/api/auth/email/activation/request"), Map.of("email", email), null, 202);
        request(post("/api/auth/email/activation/complete"), Map.of("token", outgoing.link(email), "password", PASSWORD), null, 204);
        String signIn = login(email, PASSWORD, 200).path("challengeId").asText();
        String token = verify(signIn, outgoing.code(email), 200);
        var account = request(get("/api/users/me"), null, token, 200);
        assertThat(account.path("id").asText()).isEqualTo(userId);
        assertThat(account.path("organizationId").asText()).isEqualTo(university.getId().toString());

        String rejectedEmail = "industry-denied@example.invalid";
        String rejectedReference = "b".repeat(43);
        request(post("/api/partner-applications"), Map.of("referenceCode", rejectedReference, "email", rejectedEmail,
                "name", "Applicant", "role", "INDUSTRY", "organizationName", "Company", "jobTitle", "Lead"), null, 201);
        var pending = request(get("/api/admin/partner-applications"), null, adminToken, 200).path("content").get(0);
        request(post("/api/admin/partner-applications/" + pending.path("id").asText() + "/decision"),
                Map.of("decision", "REJECTED", "applicantMessage", "Affiliation could not be verified"), adminToken, 200);
        assertThat(users.existsByEmail(rejectedEmail)).isFalse();
        assertThat(request(post("/api/partner-applications/status"), Map.of("referenceCode", rejectedReference), null, 200)
                .path("status").asText()).isEqualTo("REJECTED");
    }

    @Test void legacyCutoverPreservesUuidAndSingleUseCodeAcrossConcurrentRequests() throws Exception {
        String email = "legacy-email@example.invalid";
        User legacy = user(Role.CITIZEN, "9000030043");
        String oldToken = auth.token(legacy).accessToken();
        request(post("/api/auth/email/link"), Map.of("email", email), oldToken, 202);
        request(post("/api/auth/email/activation/complete"), Map.of("token", outgoing.link(email), "password", PASSWORD), null, 204);
        request(get("/api/users/me"), null, oldToken, 401);
        request(post("/api/auth/otp/request"), Map.of("phone", legacy.getPhone()), null, 401);
        outgoing.failRecipient = email;
        login(email, PASSWORD, 503);
        outgoing.failRecipient = null;
        String challenge = login(email, PASSWORD, 200).path("challengeId").asText();
        String code = outgoing.code(email);
        try (var pool = Executors.newFixedThreadPool(2)) {
            var ready = new CyclicBarrier(2);
            Callable<Integer> verify = () -> {
                ready.await(10, TimeUnit.SECONDS);
                return http.perform(post("/api/auth/email/login/verify").contentType("application/json")
                        .content(json.writeValueAsString(Map.of("challengeId", challenge, "code", code))))
                        .andReturn().getResponse().getStatus();
            };
            var first = pool.submit(verify);
            var second = pool.submit(verify);
            assertThat(java.util.List.of(first.get(10, TimeUnit.SECONDS), second.get(10, TimeUnit.SECONDS)))
                    .containsExactlyInAnyOrder(200, 401);
        }
        String expired = login(email, PASSWORD, 200).path("challengeId").asText();
        clock.advance(300);
        verify(expired, outgoing.code(email), 401);
        String limited = login(email, PASSWORD, 200).path("challengeId").asText();
        var validCode = outgoing.code(email);
        var wrong = validCode.equals("000000") ? "111111" : "000000";
        for (int attempt = 0; attempt < 5; attempt++) verify(limited, wrong, 401);
        verify(limited, validCode, 401);
        String fresh = login(email, PASSWORD, 200).path("challengeId").asText();
        String freshToken = verify(fresh, outgoing.code(email), 200);
        assertThat(request(get("/api/users/me"), null, freshToken, 200).path("id").asText())
                .isEqualTo(legacy.getId().toString());
        request(post("/api/auth/email/password-reset/request"), Map.of("email", email), null, 202);
        var inactive = users.findById(legacy.getId()).orElseThrow();
        inactive.setActive(false);
        users.saveAndFlush(inactive);
        request(get("/api/users/me"), null, freshToken, 401);
        request(post("/api/auth/email/password-reset/complete"), Map.of("token", outgoing.resetLink, "password", REPLACEMENT), null, 400);
    }

    @Test void aLateSendFailureLeavesTheNewerResentCodeUsable() throws Exception {
        String email = "late-failure@example.invalid";
        request(post("/api/auth/email/register"), Map.of("name", "Synthetic late send", "email", email), null, 202);
        request(post("/api/auth/email/activation/complete"), Map.of("token", outgoing.link(email), "password", PASSWORD), null, 204);
        var challenge = login(email, PASSWORD, 200);
        var input = Map.of("challengeId", challenge.path("challengeId").asText());
        var failure = new DelayedFailure(email, new CountDownLatch(1), new CountDownLatch(1));
        clock.advance(31);
        outgoing.delayedFailure.set(failure);
        try (var pool = Executors.newSingleThreadExecutor()) {
            var first = pool.submit(() -> request(post("/api/auth/email/login/resend"), input, null, 503));
            try {
                assertThat(failure.started.await(10, TimeUnit.SECONDS)).isTrue();
                clock.advance(31);
                var newer = request(post("/api/auth/email/login/resend"), input, null, 200);
                assertThat(newer.path("expiresAt")).isEqualTo(challenge.path("expiresAt"));
            } finally {
                failure.release.countDown();
            }
            first.get(10, TimeUnit.SECONDS);
        }
        verify(challenge.path("challengeId").asText(), outgoing.code(email), 200);
    }

    private JsonNode login(String email, String password, int expected) throws Exception {
        return request(post("/api/auth/email/login"), Map.of("email", email, "password", password), null, expected);
    }

    private String verify(String challenge, String code, int expected) throws Exception {
        return request(post("/api/auth/email/login/verify"), Map.of("challengeId", challenge, "code", code), null, expected)
                .path("accessToken").asText();
    }

    private JsonNode request(MockHttpServletRequestBuilder request, Map<String, ?> input, String token, int expected) throws Exception {
        if (input != null) request.contentType("application/json").content(json.writeValueAsString(input));
        if (token != null) request.header("Authorization", "Bearer " + token);
        var response = http.perform(request).andReturn().getResponse();
        assertThat(response.getStatus()).as(request.buildRequest(new org.springframework.mock.web.MockServletContext()).getRequestURI()).isEqualTo(expected);
        assertThat(response.getHeader("Cache-Control")).contains("no-store");
        return response.getContentAsString().isBlank() ? json.createObjectNode() : json.readTree(response.getContentAsString());
    }

    private User user(Role role, String phone) {
        var user = new User();
        user.setName("Synthetic " + role);
        user.setActive(true);
        user.setRole(role);
        user.setPhone(phone);
        return users.saveAndFlush(user);
    }

    private Organization organization(OrganizationType type) {
        var organization = new Organization();
        organization.setType(type);
        organization.setName("Synthetic " + type);
        organization.setDescription("test organization");
        organization.setAddress("Test district");
        return organizations.saveAndFlush(organization);
    }

    public static class Profile implements ActiveProfilesResolver {
        @Override public String[] resolve(Class<?> testClass) {
            return new String[]{System.getenv("EMAIL_TEST_POSTGRES") == null ? "dev" : "prod"};
        }
    }

    @TestConfiguration
    static class Fixtures {
        @Bean @Primary TestClock emailClock() { return new TestClock(); }
        @Bean @Primary Mail emailCapture() { return new Mail(); }
    }

    static class TestClock extends Clock {
        private volatile Instant now = Instant.now();
        @Override public ZoneId getZone() { return ZoneOffset.UTC; }
        @Override public Clock withZone(ZoneId zone) { return Clock.fixed(now, zone); }
        @Override public Instant instant() { return now; }
        void advance(long seconds) { now = now.plusSeconds(seconds); }
    }

    static class Mail extends JavaMailSenderImpl {
        final Map<String, String> messages = new ConcurrentHashMap<>();
        final java.util.concurrent.atomic.AtomicReference<DelayedFailure> delayedFailure = new java.util.concurrent.atomic.AtomicReference<>();
        volatile String failRecipient;
        volatile String resetLink;

        @Override public void send(SimpleMailMessage message) {
            String address = message.getTo()[0];
            if (address.equals(failRecipient)) throw new MailSendException("Fixture delivery failed");
            var failure = delayedFailure.get();
            if (failure != null && address.equals(failure.email) && delayedFailure.compareAndSet(failure, null)) {
                failure.started.countDown();
                try { failure.release.await(10, TimeUnit.SECONDS); }
                catch (InterruptedException ex) { Thread.currentThread().interrupt(); }
                throw new MailSendException("Fixture delivery timed out");
            }
            String text = message.getText();
            messages.put(address, text);
            if (text.contains("/reset-password#")) resetLink = text.substring(text.indexOf('#') + 1);
        }

        String link(String email) { return messages.get(email).split("#")[1]; }
        String code(String email) { return messages.get(email).replaceAll("\\D", ""); }
    }

    private record DelayedFailure(String email, CountDownLatch started, CountDownLatch release) { }
}
