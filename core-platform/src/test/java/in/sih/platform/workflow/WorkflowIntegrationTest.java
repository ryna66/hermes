package in.sih.platform.workflow;

import com.fasterxml.jackson.databind.ObjectMapper;
import in.sih.platform.challenge.*;
import in.sih.platform.notification.*;
import in.sih.platform.user.*;
import java.nio.file.*;
import java.time.*;
import java.util.*;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.security.oauth2.jose.jws.MacAlgorithm;
import org.springframework.security.oauth2.jwt.*;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.transaction.PlatformTransactionManager;
import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest(properties = {"ai.base-url=http://127.0.0.1:1", "ai.timeout=100ms", "spring.datasource.url=jdbc:h2:mem:workflow;MODE=PostgreSQL;DB_CLOSE_DELAY=-1;DB_CLOSE_ON_EXIT=FALSE"})
@AutoConfigureMockMvc
@Transactional
class WorkflowIntegrationTest {
    static final Path UPLOADS = Path.of(System.getProperty("java.io.tmpdir"), "sih-workflow-" + UUID.randomUUID());
    @DynamicPropertySource static void storage(DynamicPropertyRegistry registry) { registry.add("storage.upload-dir", UPLOADS::toString); }
    @Autowired MockMvc http;
    @Autowired ObjectMapper json;
    @Autowired ChallengeRepository challenges;
    @Autowired UserRepository users;
    @Autowired ChallengeEventRepository events;
    @Autowired NotificationRepository notifications;
    @Autowired WorkflowService workflow;
    @Autowired ChallengeService service;
    @Autowired JwtEncoder encoder;
    @Autowired PlatformTransactionManager transactions;

    @Test void explorerRejectsOffsetsBeyondTheJpaLimit() throws Exception {
        http.perform(get("/api/challenges").param("page", "107374183").param("size", "20"))
                .andExpect(status().isBadRequest());
    }
    @Test void jsonSubmissionDefaultsAndPublicExplorerAreSanitized() throws Exception {
        long eventCount = events.count(), notificationCount = notifications.count();
        UUID id = submit(null);
        Challenge c = challenges.findById(id).orElseThrow();
        assertEquals(1, c.getAffectedPeople()); assertNull(c.getCategory()); assertEquals(ChallengeStatus.SUBMITTED, c.getStatus());
        assertTrue(c.getModerationRequired()); assertNull(c.getClassificationConfidence());
        assertEquals(eventCount + 1, events.count()); assertEquals(notificationCount + 2, notifications.count());
        var event = events.findByChallengeIdOrderByCreatedAtAsc(id).getFirst();
        assertNull(event.getFromState()); assertEquals(ChallengeStatus.SUBMITTED, event.getToState());
        assertEquals(2, notifications.findAll().stream().filter(n -> n.getChallengeEvent().getId().equals(event.getId())).count());
        http.perform(get("/api/challenges").param("district", "test district").param("status", "SUBMITTED"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.totalElements").value(0));
        http.perform(get("/api/challenges/" + id)).andExpect(status().isNotFound());
        http.perform(get("/api/challenges/" + id).header("Authorization", token(Role.CITIZEN)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.nextAction.responsibleRole").value("ADMIN"))
                .andExpect(jsonPath("$.nextAction.instruction").isNotEmpty()).andExpect(jsonPath("$.nextAction.deadline").isEmpty());
        workflow.transition(id, user(Role.ADMIN), new WorkflowService.Command(ChallengeStatus.VALIDATED, null, null, null, null));
        http.perform(get("/api/challenges").param("district", "test district").param("status", "VALIDATED"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.totalElements").value(1))
                .andExpect(jsonPath("$.content[0].id").value(id.toString()))
                .andExpect(jsonPath("$.content[0].latitude").isEmpty())
                .andExpect(jsonPath("$.content[0].longitude").isEmpty())
                .andExpect(jsonPath("$.content[0].moderationReason").doesNotExist())
                .andExpect(jsonPath("$.content[0].submittedBy").doesNotExist());
        http.perform(get("/api/challenges").param("district", "Test District").param("category", "HEALTH"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.totalElements").value(0));
        http.perform(get("/api/challenges/" + id)).andExpect(status().isOk()).andExpect(jsonPath("$.phone").doesNotExist());
        http.perform(get("/api/challenges").param("size", "101")).andExpect(status().isBadRequest());
    }
    @Test void uploadsStoreBytesAndDoNotExposeLocalPaths() throws Exception {
        byte[] photo = png(), audio = "RIFF1234WAVEfmt ".getBytes(java.nio.charset.StandardCharsets.US_ASCII);
        String body = http.perform(multipart("/api/challenges")
                .file(new MockMultipartFile("challenge", "", "application/json", json.writeValueAsBytes(input(Category.HEALTH))))
                .file(new MockMultipartFile("photo", "../../photo.png", "image/png", photo))
                .file(new MockMultipartFile("audio", "audio.wav", "audio/wav", audio))
                .header("Authorization", token(Role.CITIZEN)))
                .andExpect(status().isCreated()).andExpect(jsonPath("$.hasPhoto").value(true))
                .andExpect(jsonPath("$.hasAudio").value(true)).andExpect(jsonPath("$.photoPath").doesNotExist())
                .andReturn().getResponse().getContentAsString();
        Challenge c = challenges.findById(UUID.fromString(json.readTree(body).get("id").asText())).orElseThrow();
        assertEquals(UPLOADS.toAbsolutePath(), Path.of(c.getPhotoPath()).getParent());
        assertArrayEquals(photo, Files.readAllBytes(Path.of(c.getPhotoPath())));
        assertArrayEquals(audio, Files.readAllBytes(Path.of(c.getAudioPath())));
        String url = "/api/challenges/" + c.getId() + "/audio";
        for (Role role : List.of(Role.CITIZEN,Role.ADMIN)) {
            http.perform(get(url).header("Authorization", token(role))).andExpect(status().isOk())
                    .andExpect(content().contentType("audio/wav")).andExpect(content().bytes(audio));
        }
        http.perform(get(url)).andExpect(status().isNotFound()).andExpect(jsonPath("$.message").value("Audio not found"));
        http.perform(get("/api/challenges/" + UUID.randomUUID() + "/audio"))
                .andExpect(status().isNotFound()).andExpect(jsonPath("$.message").value("Audio not found"));
        http.perform(put(url + "-publication").header("Authorization", token(Role.CITIZEN))
                .contentType(MediaType.APPLICATION_JSON).content("{\"publish\":true}")).andExpect(status().isOk());
        http.perform(get(url)).andExpect(status().isNotFound());
        workflow.transition(c.getId(), user(Role.ADMIN), new WorkflowService.Command(ChallengeStatus.VALIDATED, null, null, null, null));
        http.perform(get(url)).andExpect(status().isOk()).andExpect(content().bytes(audio)).andExpect(header().string("Cache-Control", "no-store"));
        http.perform(get(url).header("Range", "bytes=0-3")).andExpect(status().isPartialContent())
                .andExpect(content().bytes(Arrays.copyOf(audio, 4)));
        http.perform(put(url + "-publication").header("Authorization", token(Role.CITIZEN))
                .contentType(MediaType.APPLICATION_JSON).content("{\"publish\":false}")).andExpect(status().isOk());
        http.perform(get(url).header("Range", "bytes=0-3")).andExpect(status().isNotFound());
        http.perform(get("/api/challenges/" + submit(null) + "/audio")).andExpect(status().isNotFound());
    }
    @Test void photoRetrievalRequiresActiveOwnerOrAdminAndSafeImageFile() throws Exception {
        byte[] photo = png();
        String body = http.perform(multipart("/api/challenges")
                .file(new MockMultipartFile("challenge", "", "application/json", json.writeValueAsBytes(input(null))))
                .file(new MockMultipartFile("photo", "photo.png", "image/png", photo))
                .header("Authorization", token(Role.CITIZEN)))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString();
        Challenge challenge = challenges.findById(UUID.fromString(json.readTree(body).get("id").asText())).orElseThrow();
        String url = "/api/challenges/" + challenge.getId() + "/photo";
        http.perform(get(url).header("Authorization", token(Role.CITIZEN)))
                .andExpect(status().isOk()).andExpect(content().contentType("image/png"))
                .andExpect(content().bytes(photo)).andExpect(header().string("Cache-Control", "no-store"));
        http.perform(get(url).header("Authorization", token(Role.ADMIN)))
                .andExpect(status().isOk()).andExpect(content().bytes(photo));
        http.perform(get(url)).andExpect(status().isUnauthorized());
        User other = new User(); other.setName("Other"); other.setPhone("9888800032"); other.setRole(Role.CITIZEN); other.setActive(true); users.save(other);
        http.perform(get(url).header("Authorization", token(other))).andExpect(status().isForbidden());
        for (Role role : List.of(Role.UNIVERSITY, Role.INDUSTRY, Role.GOVERNMENT))
            http.perform(get(url).header("Authorization", token(role))).andExpect(status().isForbidden());
        User owner = user(Role.CITIZEN); owner.setActive(false);
        http.perform(get(url).header("Authorization", token(owner))).andExpect(status().isUnauthorized());
        owner.setActive(true);

        Path stored = Path.of(challenge.getPhotoPath());
        Files.write(stored, new byte[]{1, 2, 3});
        http.perform(get(url).header("Authorization", token(Role.ADMIN))).andExpect(status().isNotFound());
        Files.delete(stored);
        http.perform(get(url).header("Authorization", token(Role.ADMIN))).andExpect(status().isNotFound());
        Path outside = Files.createTempFile("sih-photo-outside-", ".png");
        Path link = UPLOADS.resolve("linked-photo");
        try {
            Files.write(outside, photo);
            challenge.setPhotoPath(outside.toString());
            http.perform(get(url).header("Authorization", token(Role.ADMIN))).andExpect(status().isNotFound());
            challenge.setPhotoPath(UPLOADS.resolve("../" + outside.getFileName()).toString());
            http.perform(get(url).header("Authorization", token(Role.ADMIN))).andExpect(status().isNotFound());
            Files.createSymbolicLink(link, outside);
            challenge.setPhotoPath(link.toString());
            http.perform(get(url).header("Authorization", token(Role.ADMIN))).andExpect(status().isNotFound());
        } finally {
            Files.deleteIfExists(link);
            Files.deleteIfExists(outside);
        }
        challenge.setPhotoPath(null);
        http.perform(get(url).header("Authorization", token(Role.ADMIN))).andExpect(status().isNotFound());
    }
    @Test void onlyOwnerCanPublishReviewedAudioTranscript() throws Exception {
        UUID id = submit(null);
        String path = "/api/challenges/" + id;
        String endpoint = path + "/transcript";
        String payload = json.writeValueAsString(Map.of("text", " Reviewed words "));
        var write = put(endpoint).contentType(MediaType.APPLICATION_JSON).content(payload);
        http.perform(write).andExpect(status().isUnauthorized());
        http.perform(put(endpoint).header("Authorization", token(Role.ADMIN)).contentType(MediaType.APPLICATION_JSON).content(payload))
            .andExpect(status().isForbidden());
        String citizen = token(Role.CITIZEN);
        http.perform(put(endpoint).header("Authorization", citizen).contentType(MediaType.APPLICATION_JSON).content(payload))
            .andExpect(status().isConflict());
        Challenge c = challenges.findById(id).orElseThrow();
        c.setAudioPath("voice-note");
        http.perform(get(path)).andExpect(status().isNotFound());
        User other = new User(); other.setName("Other"); other.setPhone("9888800031"); other.setRole(Role.CITIZEN); other.setActive(true); users.save(other);
        http.perform(put(endpoint).header("Authorization", token(other)).contentType(MediaType.APPLICATION_JSON).content(payload))
            .andExpect(status().isForbidden());
        for (String invalid : List.of("  ", "a".repeat(5001))) {
            http.perform(put(endpoint).header("Authorization", citizen).contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsBytes(Map.of("text", invalid)))).andExpect(status().isBadRequest());
        }
        for (int attempt = 0; attempt < 2; attempt++) {
            http.perform(put(endpoint).header("Authorization", citizen).contentType(MediaType.APPLICATION_JSON).content(payload))
                .andExpect(status().isOk()).andExpect(jsonPath("$.publishedTranscript").value("Reviewed words"));
        }
        http.perform(put(endpoint).header("Authorization", citizen).contentType(MediaType.APPLICATION_JSON)
            .content(json.writeValueAsBytes(Map.of("text", "stale")))).andExpect(status().isConflict());
        http.perform(put(endpoint).header("Authorization", citizen).contentType(MediaType.APPLICATION_JSON)
            .content(json.writeValueAsBytes(Map.of("text", "Correction", "previous", "Reviewed words")))).andExpect(status().isOk());
        workflow.transition(id, user(Role.ADMIN), new WorkflowService.Command(ChallengeStatus.VALIDATED, null, null, null, null));
        http.perform(get(path)).andExpect(jsonPath("$.publishedTranscript").value("Correction"))
            .andExpect(jsonPath("$.description").value("Unsafe supply")).andExpect(jsonPath("$.hasAudio").value(false));
    }
    @Test void httpEnforcesRolesAndClearTransitionErrors() throws Exception {
        UUID id = submit(Category.HEALTH);
        http.perform(post("/api/challenges/" + id + "/transitions").header("Authorization", token(Role.CITIZEN))
                .contentType(MediaType.APPLICATION_JSON).content("{\"toState\":\"VALIDATED\"}")).andExpect(status().isForbidden());
        http.perform(post("/api/challenges/" + id + "/transitions").header("Authorization", token(Role.ADMIN))
                .contentType(MediaType.APPLICATION_JSON).content("{\"toState\":\"DEPLOYED\"}"))
                .andExpect(status().isConflict()).andExpect(jsonPath("$.message").value("Illegal transition from SUBMITTED to DEPLOYED"));
        long eventCount = events.count(), notificationCount = notifications.count();
        http.perform(post("/api/challenges/" + id + "/transitions").header("Authorization", token(Role.ADMIN))
                .contentType(MediaType.APPLICATION_JSON).content("{\"toState\":\"VALIDATED\"}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("VALIDATED"));
        assertEquals(eventCount + 1, events.count()); assertEquals(notificationCount + 2, notifications.count());
        http.perform(post("/api/challenges").header("Authorization", token(Role.ADMIN)).contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsBytes(input(null)))).andExpect(status().isForbidden());
        http.perform(post("/api/challenges").contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsBytes(input(null))))
                .andExpect(status().isUnauthorized());
    }
    @Test void assignedUniversityAndPrivatePublicationReviewUseSeparateAccessRules() throws Exception {
        UUID id = submit(Category.HEALTH);
        String path = "/api/challenges/" + id;
        String adminPath = "/api/admin/challenges/" + id + "/publication";
        String ownerToken = token(Role.CITIZEN), adminToken = token(Role.ADMIN), universityToken = token(Role.UNIVERSITY);
        User other = new User(); other.setName("Other"); other.setPhone("9888800033"); other.setRole(Role.CITIZEN); other.setActive(true); users.save(other);
        http.perform(get(path).header("Authorization", token(other))).andExpect(status().isNotFound());
        User admin = user(Role.ADMIN);
        workflow.transition(id, admin, new WorkflowService.Command(ChallengeStatus.VALIDATED, null, null, null, null));
        http.perform(get(path).header("Authorization", universityToken)).andExpect(jsonPath("$.latitude").isEmpty());
        workflow.transition(id, admin, new WorkflowService.Command(ChallengeStatus.CATEGORIZED, null, null, null, null));
        workflow.assign(id, admin, user(Role.UNIVERSITY).getOrganization().getId());
        http.perform(get(path).header("Authorization", universityToken)).andExpect(jsonPath("$.latitude").value(20.1))
                .andExpect(header().string("Cache-Control", org.hamcrest.Matchers.containsString("no-store")))
                .andExpect(jsonPath("$.publication").doesNotExist());
        http.perform(get(path).header("Authorization", token(other))).andExpect(jsonPath("$.latitude").isEmpty());
        http.perform(get(path + "/publication").header("Authorization", token(other))).andExpect(status().isForbidden());
        http.perform(get(path + "/publication").header("Authorization", universityToken)).andExpect(status().isForbidden());
        http.perform(get(path + "/publication").header("Authorization", adminToken))
                .andExpect(jsonPath("$.availableDecisions.length()").value(1))
                .andExpect(jsonPath("$.availableDecisions[0]").value("HIDE_REPORT"));
        http.perform(post(adminPath).header("Authorization", adminToken).contentType(MediaType.APPLICATION_JSON)
                .content("{\"decision\":\"HIDE_AUDIO\",\"reason\":\"No recording\"}")).andExpect(status().isConflict());

        String request = "{\"type\":\"WITHDRAWAL\",\"explanation\":\"Private correction detail\"}";
        var saved = http.perform(post(path + "/publication").header("Authorization", ownerToken).contentType(MediaType.APPLICATION_JSON).content(request))
                .andExpect(status().isOk()).andReturn().getResponse();
        String requestId = json.readTree(saved.getContentAsString()).get("id").asText();
        http.perform(post(path + "/publication").header("Authorization", ownerToken).contentType(MediaType.APPLICATION_JSON).content(request))
                .andExpect(jsonPath("$.id").value(requestId));
        http.perform(get("/api/admin/challenges").param("queue", "publication").header("Authorization", adminToken))
                .andExpect(jsonPath("$.totalElements").value(1)).andExpect(jsonPath("$.content[0].challenge.id").value(id.toString()));
        String decision = json.writeValueAsString(Map.of("requestId", requestId, "decision", "HIDE_REPORT", "reason", "Contains a private detail"));
        long before = events.count();
        http.perform(post(adminPath).header("Authorization", adminToken).contentType(MediaType.APPLICATION_JSON).content(decision))
                .andExpect(status().isOk()).andExpect(jsonPath("$.moderatorId").value(admin.getId().toString()))
                .andExpect(jsonPath("$.reviewedAt").isNotEmpty());
        http.perform(post(adminPath).header("Authorization", adminToken).contentType(MediaType.APPLICATION_JSON).content(decision))
                .andExpect(status().isConflict());
        http.perform(get(path)).andExpect(status().isNotFound());
        http.perform(get(path + "/publication").header("Authorization", adminToken))
                .andExpect(jsonPath("$.availableDecisions").isEmpty());
        http.perform(get("/api/challenges").param("district", "Test District").param("status", "ASSIGNED"))
                .andExpect(jsonPath("$.totalElements").value(0));
        http.perform(get(path).header("Authorization", ownerToken)).andExpect(status().isOk()).andExpect(jsonPath("$.status").value("ASSIGNED"));
        http.perform(get(path + "/publication").header("Authorization", ownerToken))
                .andExpect(jsonPath("$.entries.content[0].reason").value("Contains a private detail"))
                .andExpect(jsonPath("$.entries.content[0].moderatorId").isEmpty());
        http.perform(get("/api/admin/challenges").param("queue", "publication").header("Authorization", adminToken))
                .andExpect(jsonPath("$.totalElements").value(0));
        assertEquals(before, events.count());
    }
    @Test void invalidSubmissionDoesNotCreateRecords() throws Exception {
        long count = challenges.count();
        var input = new HashMap<>(input(null)); input.put("latitude", 91); input.put("affected_people", 0);
        http.perform(post("/api/challenges").header("Authorization", token(Role.CITIZEN)).contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsBytes(input))).andExpect(status().isBadRequest());
        assertEquals(count, challenges.count());
    }
    @Test void assignmentAcceptAndDeclineEnforceOrganizationAndNotifyUniversity() throws Exception {
        UUID id = submit(Category.HEALTH);
        User admin = user(Role.ADMIN), university = user(Role.UNIVERSITY);
        workflow.transition(id, admin, new WorkflowService.Command(ChallengeStatus.VALIDATED, null, null, null, null));
        workflow.transition(id, admin, new WorkflowService.Command(ChallengeStatus.CATEGORIZED, null, null, null, null));
        long notificationCount = notifications.count();
        http.perform(post("/api/admin/challenges/" + id + "/assignment").header("Authorization", token(Role.ADMIN))
                .contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsBytes(Map.of("universityId", university.getOrganization().getId()))))
                .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("ASSIGNED"));
        assertEquals(notificationCount + 3, notifications.count());
        Challenge c = challenges.findById(id).orElseThrow(); assertNotNull(c.getResponseDeadline());
        http.perform(post("/api/challenges/" + id + "/assignment-response").header("Authorization", token(Role.UNIVERSITY))
                .contentType(MediaType.APPLICATION_JSON).content("{\"response\":\"ACCEPTED\"}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("ASSIGNED"));
        assertEquals(AssignmentResponse.ACCEPTED, c.getAssignmentResponse());
        workflow.transition(id, admin, new WorkflowService.Command(ChallengeStatus.CATEGORIZED, "Recall", null, null, null));
        workflow.assign(id, admin, university.getOrganization().getId());
        notificationCount = notifications.count();
        http.perform(post("/api/challenges/" + id + "/assignment-response").header("Authorization", token(Role.UNIVERSITY))
                .contentType(MediaType.APPLICATION_JSON).content("{\"response\":\"DECLINED\",\"reason\":\"No capacity\"}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("CATEGORIZED"));
        assertNull(c.getAssignedUniversity()); assertNull(c.getAssignmentResponse());
        assertEquals(notificationCount + 3, notifications.count());
    }
    @Test void confirmFixedIsOwnedIdempotentFeedbackWithoutAnExtraState() throws Exception {
        UUID id = submit(null); String path = "/api/challenges/" + id + "/confirm-fixed";
        http.perform(post(path).header("Authorization", token(Role.CITIZEN))).andExpect(status().isConflict());
        Challenge c = challenges.findById(id).orElseThrow(); c.setStatus(ChallengeStatus.DEPLOYED);
        User other = new User(); other.setName("Other"); other.setPhone("9888888888"); other.setRole(Role.CITIZEN); other.setActive(true); users.save(other);
        assertEquals(403, assertThrows(org.springframework.web.server.ResponseStatusException.class,
                () -> workflow.confirmFixed(id, other)).getStatusCode().value());
        long count = events.count(), notificationCount = notifications.count();
        http.perform(post(path).header("Authorization", token(Role.CITIZEN)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.fixedConfirmedAt").isNotEmpty()).andExpect(jsonPath("$.status").value("DEPLOYED"));
        http.perform(post(path).header("Authorization", token(Role.CITIZEN))).andExpect(status().isOk());
        assertEquals(count + 1, events.count()); assertEquals(notificationCount + 2, notifications.count());
    }
    @Test @Transactional(propagation = org.springframework.transaction.annotation.Propagation.NOT_SUPPORTED)
    void rollbackRemovesUploadsEventsNotificationsAndChallenge() throws Exception {
        long count = challenges.count(), eventCount = events.count(), notificationCount = notifications.count();
        new TransactionTemplate(transactions).executeWithoutResult(tx -> {
            var submitted = service.submit(user(Role.CITIZEN).getId(), new ChallengeInput("Issue", "Text", 20.0, 77.0, "Rollback", null, null),
                    new MockMultipartFile("photo", "p.png", "image/png", png()), null);
            workflow.transition(submitted.id(), user(Role.ADMIN),
                    new WorkflowService.Command(ChallengeStatus.VALIDATED, null, null, null, null));
            challenges.flush();
            tx.setRollbackOnly();
        });
        assertEquals(count, challenges.count()); assertEquals(eventCount, events.count()); assertEquals(notificationCount, notifications.count());
        if (Files.exists(UPLOADS)) try (var files = Files.list(UPLOADS)) { assertEquals(0, files.count()); }
    }
    @Test @Transactional(propagation = org.springframework.transaction.annotation.Propagation.NOT_SUPPORTED)
    void invalidSecondUploadRemovesFirstFileAndLeavesDatabaseUnchanged() throws Exception {
        long count = challenges.count(), eventCount = events.count(), notificationCount = notifications.count();
        assertThrows(org.springframework.web.server.ResponseStatusException.class, () ->
            service.submit(user(Role.CITIZEN).getId(), new ChallengeInput("Issue", "Text", 20.0, 77.0, "Rollback", null, null),
                    new MockMultipartFile("photo", "p.png", "image/png", png()),
                    new MockMultipartFile("audio", "bad.txt", "text/plain", new byte[]{2})));
        assertEquals(count, challenges.count()); assertEquals(eventCount, events.count()); assertEquals(notificationCount, notifications.count());
        if (Files.exists(UPLOADS)) try (var files = Files.list(UPLOADS)) { assertEquals(0, files.count()); }
    }
    private byte[] png() {
        return java.util.Base64.getDecoder().decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l1sAAAAASUVORK5CYII=");
    }
    @Test void invalidContentsAndOversizedPartsAreRejected() throws Exception {
        for(byte[] bytes:java.util.List.of(new byte[]{1,2,3},new byte[1048577])) {
            http.perform(multipart("/api/challenges")
                    .file(new MockMultipartFile("challenge","","application/json",json.writeValueAsBytes(input(null))))
                    .file(new MockMultipartFile("photo","p.png","image/png",bytes))
                    .header("Authorization",token(Role.CITIZEN)))
                    .andExpect(status().is(bytes.length>1048576 ? 413 : 400));
        }
    }
    private UUID submit(Category category) throws Exception {
        String body = http.perform(post("/api/challenges").header("Authorization", token(Role.CITIZEN))
                .contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsBytes(input(category))))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString();
        return UUID.fromString(json.readTree(body).get("id").asText());
    }
    private Map<String, Object> input(Category category) {
        Map<String, Object> result = new HashMap<>(Map.of("title", "Water issue", "description", "Unsafe supply", "latitude", 20.1,
                "longitude", 77.1, "district", "Test District"));
        if (category != null) result.put("category", category.name()); return result;
    }
    private User user(Role role) { return users.findByPhone("900000000" + role.ordinal()).orElseThrow(); }
    private String token(Role role) {
        return token(user(role));
    }
    private String token(User user) {
        Role role = user.getRole(); Instant now = Instant.now();
        JwtClaimsSet claims = JwtClaimsSet.builder().issuer("sih-platform").subject(user.getId().toString())
                .issuedAt(now).expiresAt(now.plusSeconds(300)).claim("role", role.name()).build();
        return "Bearer " + encoder.encode(JwtEncoderParameters.from(JwsHeader.with(MacAlgorithm.HS256).build(), claims)).getTokenValue();
    }
    @AfterAll static void removeUploadDirectory() throws Exception {
        if (Files.exists(UPLOADS)) {
            try (var files = Files.list(UPLOADS)) { for (Path file : files.toList()) Files.deleteIfExists(file); }
            Files.deleteIfExists(UPLOADS);
        }
    }
}
