package in.sih.operator;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import in.sih.platform.PlatformApplication;
import in.sih.platform.auth.OtpDelivery;
import in.sih.platform.organization.OrganizationRepository;
import in.sih.platform.user.UserRepository;
import java.io.ByteArrayInputStream;
import java.nio.file.Path;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.boot.WebApplicationType;
import org.springframework.boot.builder.SpringApplicationBuilder;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;
import static org.assertj.core.api.Assertions.*;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

class ProductionOnboardingIT {
    private final ObjectMapper json = new ObjectMapper();
    private MockMvc http;

    @Test void bootstrapProvisionRecoverAndDeactivateOnCleanPostgres() throws Exception {
        String url = System.getenv("WORKFLOW_PG_URL");
        assertThat(url).matches("jdbc:postgresql://127[.]0[.]0[.]1:[0-9]+/sih_workflow_test");
        String adminPhone = "9000010040";
        String industryPhone = "9000010041";
        String citizenPhone = "9000010042";
        var adminInput = Map.of("name", "Pilot admin", "phone", adminPhone);
        var replacement = Map.of("name", "Replacement admin", "phone", "9000010043");
        var organizationIds = new HashMap<String, UUID>();
        List<String> roles = List.of("UNIVERSITY", "INDUSTRY", "GOVERNMENT");
        try (var operator = start(new SpringApplicationBuilder(ProductionOnboarding.class).web(WebApplicationType.NONE))) {
            assertThat(operator.getBean(UserRepository.class).count()).isZero();
            assertThat(operator.getBean(OrganizationRepository.class).count()).isZero();
            UUID admin = run(operator, "bootstrap-admin", adminInput);
            assertThat(run(operator, "bootstrap-admin", adminInput)).isEqualTo(admin);
            assertThatThrownBy(() -> run(operator, "bootstrap-admin", replacement))
                    .isInstanceOf(ProductionOnboarding.Rejected.class);
            for (String role : roles) {
                UUID id = run(operator, "add-organization", organization(role, role));
                assertThat(run(operator, "add-organization", organization(role, role))).isEqualTo(id);
                organizationIds.put(role, id);
            }
            UUID otherUniversity = run(operator, "add-organization", organization("UNIVERSITY", "Other university"));

            try (var platform = start(new SpringApplicationBuilder(PlatformApplication.class).sources(Fixtures.class),
                    "--server.port=0", "--auth.jwt-secret=disposable-onboarding-test-secret",
                    "--storage.upload-dir=" + Path.of(System.getenv("UPLOAD_DIR")), "--ai.base-url=http://127.0.0.1:1")) {
                http = MockMvcBuilders.webAppContextSetup((WebApplicationContext) platform).apply(springSecurity()).build();
                var delivery = platform.getBean(Capture.class);
                var clock = platform.getBean(TestClock.class);
                String adminToken = login(adminPhone, delivery);
                request(get("/actuator/metrics"), adminToken, null, 200);
                provision(adminToken, industryPhone, "INDUSTRY", organizationIds.get("UNIVERSITY"), 400);
                var industry = provision(adminToken, industryPhone, "INDUSTRY", organizationIds.get("INDUSTRY"), 201);
                provision(adminToken, "9000010044", "UNIVERSITY", organizationIds.get("UNIVERSITY"), 201);
                provision(adminToken, "9000010045", "GOVERNMENT", organizationIds.get("GOVERNMENT"), 201);
                provision(adminToken, "9000010046", "UNIVERSITY", otherUniversity, 201);
                assertThatThrownBy(() -> run(operator, "bootstrap-admin", Map.of("name", "Existing partner", "phone", industryPhone)))
                        .isInstanceOf(ProductionOnboarding.Rejected.class);
                assertThat(run(operator, "bootstrap-admin", adminInput)).isEqualTo(admin);
                assertThat(run(operator, "add-organization", organization("INDUSTRY", "INDUSTRY")))
                        .isEqualTo(organizationIds.get("INDUSTRY"));
                String industryToken = login(industryPhone, delivery);
                assertMembership(industryToken, "INDUSTRY", organizationIds.get("INDUSTRY"));
                String universityToken = login("9000010044", delivery);
                assertMembership(universityToken, "UNIVERSITY", organizationIds.get("UNIVERSITY"));
                assertMembership(login("9000010045", delivery), "GOVERNMENT", organizationIds.get("GOVERNMENT"));
                String foreignToken = login("9000010046", delivery);

                var registration = Map.of("name", "Pilot citizen", "phone", citizenPhone);
                delivery.fail = true;
                request(post("/api/auth/register"), null, registration, 503);
                delivery.fail = false;
                request(post("/api/auth/register"), null, registration, 201);
                String code = delivery.codes.get(citizenPhone);
                verify(citizenPhone, code.equals("000000") ? "111111" : "000000", 401);
                clock.now = clock.now.plus(Duration.ofMinutes(5));
                verify(citizenPhone, code, 401);
                String citizenToken = login(citizenPhone, delivery);
                verify(citizenPhone, delivery.codes.get(citizenPhone), 401);
                var report = request(post("/api/challenges"), citizenToken,
                        Map.of("title", "Synthetic water report", "description", "Pilot test intake", "district", "Gumla",
                                "latitude", 23.0, "longitude", 84.0, "affectedPeople", 3), 201).path("id").asText();
                clock.now = clock.now.plusSeconds(30);
                var own = request(get("/api/users/me/challenges"), login(citizenPhone, delivery), null, 200);
                assertThat(own.path("content").get(0).path("id").asText()).isEqualTo(report);
                String transitions = "/api/challenges/" + report + "/transitions";
                request(post(transitions), adminToken, Map.of("toState", "VALIDATED"), 200);
                request(post(transitions), adminToken, Map.of("toState", "CATEGORIZED", "category", "WATER_SANITATION"), 200);
                request(post("/api/admin/challenges/" + report + "/assignment"), adminToken,
                        Map.of("universityId", organizationIds.get("UNIVERSITY")), 200);
                var accept = Map.of("response", "ACCEPTED");
                request(post("/api/challenges/" + report + "/assignment-response"), foreignToken, accept, 403);
                request(post("/api/challenges/" + report + "/assignment-response"), universityToken, accept, 200);

                var industryId = UUID.fromString(industry.path("id").asText());
                assertThat(run(operator, "deactivate", Map.of("id", industryId))).isEqualTo(industryId);
                assertThat(run(operator, "deactivate", Map.of("id", industryId))).isEqualTo(industryId);
                request(get("/api/industry/projects"), industryToken, null, 401);
                request(post("/api/auth/otp/request"), null, Map.of("phone", industryPhone), 401);
                run(operator, "deactivate", Map.of("id", admin));
                request(get("/actuator/metrics"), adminToken, null, 401);
                assertThatThrownBy(() -> run(operator, "bootstrap-admin", adminInput)).isInstanceOf(ProductionOnboarding.Rejected.class);
                assertThat(run(operator, "bootstrap-admin", replacement)).isNotEqualTo(admin);
                request(get("/actuator/metrics"), login(replacement.get("phone"), delivery), null, 200);
                request(get("/actuator/metrics"), adminToken, null, 401);
            }
        }
    }

    private ConfigurableApplicationContext start(SpringApplicationBuilder builder, String... extra) {
        var arguments = new ArrayList<>(List.of("--spring.profiles.active=prod",
                "--spring.datasource.url=" + System.getenv("WORKFLOW_PG_URL"), "--spring.datasource.username=postgres",
                "--spring.datasource.password=" + System.getenv("POSTGRES_PASSWORD"), "--spring.main.banner-mode=off",
                "--logging.level.root=ERROR"));
        arguments.addAll(List.of(extra));
        return builder.run(arguments.toArray(String[]::new));
    }

    private Map<String, Object> organization(String role, String name) {
        return Map.of("type", role, "name", name, "description", "Synthetic partner", "address", "Gumla",
                "latitude", 23.0, "longitude", 84.0);
    }

    private UUID run(ConfigurableApplicationContext context, String command, Object fields) throws Exception {
        var input = ProductionOnboarding.read(command, new ByteArrayInputStream(json.writeValueAsBytes(fields)));
        return ProductionOnboarding.execute(context, input);
    }

    private JsonNode request(MockHttpServletRequestBuilder request, String token, Object fields, int expected) throws Exception {
        if (token != null) request.header("Authorization", "Bearer " + token);
        if (fields != null) request.contentType("application/json").content(json.writeValueAsBytes(fields));
        var response = http.perform(request).andExpect(status().is(expected)).andReturn().getResponse();
        return json.readTree(response.getContentAsByteArray());
    }

    private JsonNode provision(String token, String phone, String role, UUID organizationId, int expected) throws Exception {
        return request(post("/api/users"), token, Map.of("name", "Pilot partner", "phone", phone,
                "role", role, "organizationId", organizationId), expected);
    }

    private void assertMembership(String token, String role, UUID organizationId) throws Exception {
        var account = request(get("/api/users/me"), token, null, 200);
        assertThat(account.path("role").asText()).isEqualTo(role);
        assertThat(account.path("organizationId").asText()).isEqualTo(organizationId.toString());
    }

    private String login(String phone, Capture delivery) throws Exception {
        request(post("/api/auth/otp/request"), null, Map.of("phone", phone), 200);
        return verify(phone, delivery.codes.get(phone), 200).path("accessToken").asText();
    }

    private JsonNode verify(String phone, String code, int expected) throws Exception {
        return request(post("/api/auth/otp/verify"), null, Map.of("phone", phone, "otp", code), expected);
    }

    @TestConfiguration(proxyBeanMethods = false)
    static class Fixtures {
        @Bean @Primary Capture capture() { return new Capture(); }
        @Bean @Primary TestClock clock() { return new TestClock(); }
    }

    static class Capture implements OtpDelivery {
        final Map<String, String> codes = new HashMap<>();
        boolean fail;
        @Override public void send(String phone, String code) {
            if (fail) throw new IllegalStateException("Synthetic delivery failure");
            codes.put(phone, code);
        }
    }

    static class TestClock extends Clock {
        Instant now = Instant.now();
        @Override public Instant instant() { return now; }
        @Override public ZoneId getZone() { return ZoneOffset.UTC; }
        @Override public Clock withZone(ZoneId zone) { return Clock.fixed(now, zone); }
    }
}
