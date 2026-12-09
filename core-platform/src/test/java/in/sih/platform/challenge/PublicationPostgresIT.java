package in.sih.platform.challenge;

import in.sih.platform.user.Role;
import in.sih.platform.user.User;
import in.sih.platform.user.UserRepository;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.UUID;
import java.util.concurrent.*;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.flyway.FlywayMigrationStrategy;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.RequestPostProcessor;
import org.springframework.web.server.ResponseStatusException;
import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest(properties = {"spring.datasource.url=${WORKFLOW_PG_URL}", "spring.datasource.username=postgres",
        "spring.datasource.password=${POSTGRES_PASSWORD}", "auth.jwt-secret=publication-postgres-integration-test"})
@ActiveProfiles("prod") @AutoConfigureMockMvc @Import(PublicationPostgresIT.LegacyFixture.class)
@TestMethodOrder(MethodOrderer.OrderAnnotation.class) @TestInstance(TestInstance.Lifecycle.PER_CLASS)
class PublicationPostgresIT {
    private static final UUID CITIZEN = UUID.fromString("00000000-0000-0000-0000-000000000041");
    private static final UUID REPORT = UUID.fromString("00000000-0000-0000-0000-000000000042");
    private static final byte[] AUDIO = "RIFF1234WAVEfmt ".getBytes(StandardCharsets.US_ASCII);
    private static final byte[] PHOTO = {(byte) 137, 'P', 'N', 'G', 13, 10, 26, 10};
    private static final String PATH = "/api/challenges/" + REPORT;

    @Autowired MockMvc http;
    @Autowired PublicationService service;
    @Autowired UserRepository users;
    UUID moderator;

    @Test @Order(1) @DirtiesContext(methodMode = DirtiesContext.MethodMode.AFTER_METHOD)
    void conservativeUpgradeAndCompetingAudioDecisions() throws Exception {
        http.perform(get(PATH)).andExpect(status().isOk()).andExpect(jsonPath("$.district").value("Gumla"))
                .andExpect(jsonPath("$.latitude").isEmpty()).andExpect(jsonPath("$.hasAudio").value(false))
                .andExpect(jsonPath("$.publishedTranscript").value("Already reviewed transcript"));
        http.perform(get(PATH + "/audio")).andExpect(status().isNotFound());
        http.perform(get(PATH + "/audio").with(as(CITIZEN, Role.CITIZEN))).andExpect(content().bytes(AUDIO));
        http.perform(get(PATH + "/photo").with(as(CITIZEN, Role.CITIZEN))).andExpect(content().bytes(PHOTO));
        service.audio(REPORT, CITIZEN, true);
        http.perform(get(PATH + "/audio")).andExpect(status().isOk()).andExpect(content().bytes(AUDIO));

        User admin = new User(); admin.setRole(Role.ADMIN); admin.setName("Publication moderator");
        admin.setPhone("8000000041"); admin.setActive(true); moderator = users.save(admin).getId();
        var request = service.request(REPORT, CITIZEN, PublicationEntry.Request.CORRECTION, "Restrict the recording");
        var start = new CyclicBarrier(2);
        try (var pool = Executors.newFixedThreadPool(2)) {
            var publish = pool.submit(() -> {
                start.await(10, TimeUnit.SECONDS);
                try { service.audio(REPORT, CITIZEN, true); return 200; }
                catch (ResponseStatusException ex) { return ex.getStatusCode().value(); }
            });
            var review = pool.submit(() -> {
                start.await(10, TimeUnit.SECONDS);
                return service.moderate(REPORT, moderator, request.id(), PublicationEntry.Decision.HIDE_AUDIO, "Sensitive recording");
            });
            int status = publish.get(30, TimeUnit.SECONDS);
            assertTrue(status == 200 || status == 409);
            assertEquals(moderator, review.get(30, TimeUnit.SECONDS).moderatorId());
        }
        http.perform(get(PATH + "/audio").header("Range", "bytes=0-3")).andExpect(status().isNotFound());
        http.perform(get(PATH)).andExpect(jsonPath("$.publishedTranscript").value("Already reviewed transcript"));
    }

    @Test @Order(2)
    void restartRetainsTheDecisionAndSeparateMediaViews() throws Exception {
        http.perform(get(PATH + "/audio")).andExpect(status().isNotFound());
        http.perform(get(PATH + "/audio").with(as(CITIZEN, Role.CITIZEN))).andExpect(content().bytes(AUDIO));
        var reviewed = service.history(REPORT, moderator, 0, 20).entries().getContent().getFirst();
        assertEquals("Sensitive recording", reviewed.reason());
        assertEquals(moderator, reviewed.moderatorId());
        service.moderate(REPORT, moderator, null, PublicationEntry.Decision.HIDE_TRANSCRIPT, "Sensitive wording");
        http.perform(get(PATH)).andExpect(jsonPath("$.publishedTranscript").isEmpty());
        http.perform(get(PATH).with(as(CITIZEN, Role.CITIZEN)))
                .andExpect(jsonPath("$.publishedTranscript").value("Already reviewed transcript"));
        assertEquals(409, assertThrows(ResponseStatusException.class, () -> service.audio(REPORT, CITIZEN, true)).getStatusCode().value());
    }

    private static RequestPostProcessor as(UUID user, Role role) {
        return jwt().jwt(j -> j.subject(user.toString())).authorities(new SimpleGrantedAuthority("ROLE_" + role));
    }

    @TestConfiguration
    static class LegacyFixture {
        @Bean FlywayMigrationStrategy publicationUpgrade(@Value("${storage.upload-dir}") Path uploads) {
            return flyway -> {
                if (flyway.info().current() == null) {
                    Flyway.configure().configuration(flyway.getConfiguration()).target("11").load().migrate();
                    Path voice = uploads.resolve("legacy-audio"), photo = uploads.resolve("legacy-photo");
                    try { Files.write(voice, AUDIO); Files.write(photo, PHOTO); }
                    catch (java.io.IOException ex) { throw new java.io.UncheckedIOException(ex); }
                    var sql = new JdbcTemplate(flyway.getConfiguration().getDataSource());
                    sql.update("INSERT INTO app_user (id,created_at,updated_at,name,phone,role,active) VALUES (?,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP,?,?,?,true)",
                            CITIZEN, "V11 citizen", "8000000040", "CITIZEN");
                    sql.update("""
                            INSERT INTO challenge (id,created_at,updated_at,submitted_by_id,title,description,latitude,longitude,status,
                            moderation_required,version,district,audio_path,photo_path,published_transcript)
                            VALUES (?,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP,?,?,?,?,?,'VALIDATED',false,0,'Gumla',?,?,?)
                            """, REPORT, CITIZEN, "V11 report", "Existing description", 23.1, 84.2, voice.toString(), photo.toString(), "Already reviewed transcript");
                }
                flyway.migrate();
            };
        }
    }
}
