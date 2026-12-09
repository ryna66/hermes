package in.sih.platform.workflow;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import in.sih.platform.ai.AiClient;
import in.sih.platform.challenge.*;
import in.sih.platform.notification.NotificationRepository;
import in.sih.platform.organization.*;
import in.sih.platform.pledge.*;
import in.sih.platform.project.*;
import in.sih.platform.user.*;
import java.util.*;
import java.util.concurrent.*;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.support.TransactionTemplate;

import static in.sih.platform.challenge.ChallengeStatus.*;
import static in.sih.platform.user.Role.*;
import static org.assertj.core.api.Assertions.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

// Run via scripts/postgres-workflow.sh against its fresh database.
@SpringBootTest(properties = {
    "spring.datasource.url=${WORKFLOW_PG_URL}", "spring.datasource.username=postgres",
    "spring.datasource.password=${POSTGRES_PASSWORD}", "auth.jwt-secret=postgres-workflow-integration-test-only"
})
@ActiveProfiles("prod")
@AutoConfigureMockMvc
@TestInstance(TestInstance.Lifecycle.PER_CLASS)
@TestMethodOrder(MethodOrderer.OrderAnnotation.class)
class PostgresWorkflowIT {
    @Autowired MockMvc http;
    @Autowired ObjectMapper json;
    @Autowired UserRepository users;
    @Autowired OrganizationRepository organizations;
    @Autowired ChallengeRepository challenges;
    @Autowired ChallengeService challengeService;
    @Autowired ChallengeEventRepository events;
    @Autowired NotificationRepository notifications;
    @Autowired PledgeRepository pledges;
    @Autowired ProjectRepository projects;
    @Autowired CollaborationService collaboration;
    @Autowired TransactionTemplate transactions;
    @MockBean AiClient ai;

    private final Map<Role, User> actors = new EnumMap<>(Role.class);
    private UUID original, duplicate, project;
    private List<UUID> committedEvents;

    @Test @Order(1) @DirtiesContext(methodMode = DirtiesContext.MethodMode.AFTER_METHOD)
    void concurrentWritesAndFullLifecycle() throws Exception {
        assertThat(users.count()).as("fresh production-profile database").isZero();
        for (Role role : Role.values()) {
            User u = new User();
            u.setName(role.name()); u.setRole(role); u.setActive(true); u.setPhone("800000000" + role.ordinal());
            if (role == UNIVERSITY || role == INDUSTRY) {
                Organization org = new Organization();
                org.setName(role.name()); org.setType(OrganizationType.valueOf(role.name()));
                org.setDescription("Workflow fixture"); org.setAddress("Gumla");
                u.setOrganization(organizations.save(org));
            }
            actors.put(role, users.save(u));
        }
        original = report(12);
        duplicate = report(3);
        challengeService.publishTranscript(original, actors.get(CITIZEN).getId(), "Reviewed voice note", null);
        race(() -> send("/admin/challenges/" + duplicate + "/merge", ADMIN, Map.of("originalId", original), 200),
             () -> send("/admin/challenges/" + duplicate + "/merge", ADMIN, Map.of("originalId", original), 200));
        assertThat(challenges.findById(original).orElseThrow().getAffectedPeople()).isEqualTo(15);

        transition(ADMIN, VALIDATED);
        transition(ADMIN, CATEGORIZED);
        send("/admin/challenges/" + original + "/assignment", ADMIN,
                Map.of("universityId", actors.get(UNIVERSITY).getOrganization().getId()), 200);
        send("/challenges/" + original + "/assignment-response", UNIVERSITY, Map.of("response", "ACCEPTED"), 200);
        project = id(send("/challenges/" + original + "/project", UNIVERSITY,
                Map.of("title", "Water pilot", "proposalText", "Test the water", "teamName", "Pilot team"), 201));

        // Abort after the pledge, lifecycle event and notifications have all been written.
        long eventCount = events.count(), noticeCount = notifications.count();
        assertThatThrownBy(() -> transactions.executeWithoutResult(tx -> {
            collaboration.pledge(project, actors.get(INDUSTRY),
                    new CollaborationService.Support(SupportType.EQUIPMENT, null, null, "Rolled back", null, null, UUID.randomUUID()));
            assertThat(pledges.count()).isOne();
            throw new IllegalStateException("abort test transaction");
        })).isInstanceOf(IllegalStateException.class).hasMessage("abort test transaction");
        assertThat(pledges.count()).isZero();
        assertThat(events.count()).isEqualTo(eventCount);
        assertThat(notifications.count()).isEqualTo(noticeCount);
        assertThat(challenges.findById(original).orElseThrow().getStatus()).isEqualTo(PROPOSAL_CREATED);

        String path = "/projects/" + project;
        UUID pledgeKey=UUID.randomUUID();
        var first=send(path + "/pledges", INDUSTRY, Map.of("supportType","FUNDING","amount","125.00","currency","INR","description","First funding","submissionKey",pledgeKey), 201);
        long firstNoticeCount=notifications.count();
        assertThat(send(path + "/pledges", INDUSTRY, Map.of("supportType","FUNDING","amount","125.0","currency","INR","description"," First funding ","submissionKey",pledgeKey), 200).get("id")).isEqualTo(first.get("id"));
        assertThat(pledges.count()).isOne();
        assertThat(events.count()).isEqualTo(eventCount+1);
        assertThat(notifications.count()).isEqualTo(firstNoticeCount).isEqualTo(noticeCount+4);
        assertThat(pledges.findByProjectId(project).getFirst().getAmount()).isEqualByComparingTo("125.00");
        race(() -> send(path + "/pledges", INDUSTRY, Map.of("supportType","EQUIPMENT","description","Filters","submissionKey",UUID.randomUUID()), 201),
             () -> send(path + "/pledges", INDUSTRY, Map.of("supportType","MENTORSHIP","description","Training","submissionKey",UUID.randomUUID()), 201));
        send(path + "/milestones", UNIVERSITY, Map.of("title","Bench test","description","Test filter","dueDate","2030-01-01",
                "status","COMPLETED","outcome","Filter tested"), 201);
        transition(UNIVERSITY, PROTOTYPE);
        transition(GOVERNMENT, PILOT);
        transition(GOVERNMENT, DEPLOYED);
        race(() -> { transition(GOVERNMENT, IMPACT_EVALUATED); return null; },
             () -> { assertThat(edit("Concurrent university assessment", null)).isIn(200, 409); return null; });
        assertThat(edit("Overwrite after evaluation", null)).isEqualTo(409);
        assertThat(edit("", null)).isEqualTo(409);
        assertThat(edit(null, "Revised proposal")).isEqualTo(200);
        assertThat(projects.findById(project).orElseThrow().getImpactSummary()).isEqualTo("Improved water quality");
        committedEvents = events.findByChallengeIdOrderByCreatedAtAsc(original).stream().map(ChallengeEvent::getId).toList();
    }

    @Test @Order(2)
    void reopenedApplicationReadsCommittedHistoryAndExactRecipients() {
        assertThat(challengeService.detail(original, null).challenge().publishedTranscript()).isEqualTo("Reviewed voice note");
        assertThat(challenges.findById(original).orElseThrow().getStatus()).isEqualTo(IMPACT_EVALUATED);
        assertThat(challenges.findById(original).orElseThrow().getAffectedPeople()).isEqualTo(15);
        assertThat(challenges.findById(duplicate).orElseThrow().getDuplicateOf().getId()).isEqualTo(original);
        assertThat(projects.findById(project).orElseThrow().getImpactSummary()).isEqualTo("Improved water quality");
        assertThat(projects.findById(project).orElseThrow().getProposalText()).isEqualTo("Revised proposal");
        assertThat(pledges.findByProjectId(project)).extracting(Pledge::getDescription)
                .containsExactlyInAnyOrder("First funding", "Filters", "Training");
        var history = events.findByChallengeIdOrderByCreatedAtAsc(original);
        assertThat(history).extracting(ChallengeEvent::getId).containsExactlyElementsOf(committedEvents);
        assertThat(history).extracting(ChallengeEvent::getToState).containsExactly(SUBMITTED, VALIDATED, CATEGORIZED,
                ASSIGNED, PROPOSAL_CREATED, INDUSTRY_CONNECTED, PROTOTYPE, PILOT, DEPLOYED, IMPACT_EVALUATED);
        var notices = notifications.findAll();
        var recipients = new ArrayList<>(List.of(actors.get(CITIZEN).getId(), actors.get(ADMIN).getId()));
        ChallengeStatus previous = null;
        for (var event : history) {
            assertThat(event.getFromState()).isEqualTo(previous);
            previous = event.getToState();
            if (previous == ASSIGNED) recipients.add(actors.get(UNIVERSITY).getId());
            if (previous == INDUSTRY_CONNECTED) recipients.add(actors.get(INDUSTRY).getId());
            assertThat(notices.stream().filter(n -> n.getChallengeEvent() != null &&
                    n.getChallengeEvent().getId().equals(event.getId())).map(n -> n.getRecipient().getId()).toList())
                    .as("recipients for %s", previous).containsExactlyInAnyOrderElementsOf(recipients);
        }
    }

    private UUID report(int affected) throws Exception {
        var input = Map.of("title","Unsafe water","description","Borewell test",
                "latitude",23,"longitude",84,"district","Gumla","category","WATER_SANITATION","affectedPeople",affected);
        var report = new org.springframework.mock.web.MockMultipartFile("challenge", "", "application/json",
                json.writeValueAsBytes(input));
        var photo = new org.springframework.mock.web.MockMultipartFile("photo", "sample.gif", "image/gif",
                Base64.getDecoder().decode("R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw=="));
        var auth = jwt().jwt(j -> j.subject(actors.get(CITIZEN).getId().toString()))
                .authorities(new SimpleGrantedAuthority("ROLE_CITIZEN"));
        var upload = org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart("/api/challenges").file(report).file(photo);
        if (affected == 12) upload.file(new org.springframework.mock.web.MockMultipartFile("audio", "sample.wav",
                "audio/wav", "RIFF1234WAVEfmt ".getBytes(java.nio.charset.StandardCharsets.US_ASCII)));
        var response = http.perform(upload.with(auth))
                .andExpect(status().isCreated()).andReturn().getResponse();
        return id(json.readTree(response.getContentAsByteArray()));
    }

    private void transition(Role actor, ChallengeStatus state) throws Exception {
        send("/challenges/" + original + "/transitions", actor,
                Map.of("toState", state, "reason", "Pilot verification", "impactSummary", "Improved water quality"), 200);
    }

    private JsonNode send(String path, Role role, Object body, int expected) throws Exception {
        var auth = jwt().jwt(j -> j.subject(actors.get(role).getId().toString()).claim("role", role.name()))
                .authorities(new SimpleGrantedAuthority("ROLE_" + role.name()));
        var response = http.perform(post("/api" + path).with(auth).contentType("application/json")
                .content(json.writeValueAsBytes(body))).andExpect(status().is(expected)).andReturn().getResponse();
        return json.readTree(response.getContentAsByteArray());
    }

    private int edit(String impact, String proposal) throws Exception {
        var auth = jwt().jwt(j -> j.subject(actors.get(UNIVERSITY).getId().toString()).claim("role", UNIVERSITY.name()))
                .authorities(new SimpleGrantedAuthority("ROLE_UNIVERSITY"));
        var body = new HashMap<String, String>();
        if (impact != null) body.put("impactSummary", impact);
        if (proposal != null) body.put("proposalText", proposal);
        return http.perform(patch("/api/projects/" + project).with(auth).contentType("application/json")
                .content(json.writeValueAsBytes(body))).andReturn().getResponse().getStatus();
    }

    private static UUID id(JsonNode response) { return UUID.fromString(response.required("id").asText()); }

    private static void race(Callable<JsonNode> first, Callable<JsonNode> second) throws Exception {
        var start = new CyclicBarrier(2);
        var pool = Executors.newFixedThreadPool(2);
        try {
            var results = new ArrayList<Future<JsonNode>>();
            for (var action : List.of(first, second)) {
                results.add(pool.submit(() -> { start.await(10, TimeUnit.SECONDS); return action.call(); }));
            }
            for (var result : results) result.get(30, TimeUnit.SECONDS);
        } finally {
            pool.shutdownNow();
        }
    }
}
