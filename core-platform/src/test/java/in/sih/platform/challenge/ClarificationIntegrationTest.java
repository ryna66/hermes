package in.sih.platform.challenge;

import com.fasterxml.jackson.databind.*;
import in.sih.platform.ai.AiClient;
import in.sih.platform.matching.DuplicateService;
import in.sih.platform.notification.*;
import in.sih.platform.user.*;
import in.sih.platform.workflow.*;
import jakarta.persistence.EntityManager;
import java.util.*;
import org.hibernate.SessionFactory;
import org.junit.jupiter.api.*;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.mock.mockito.*;
import org.springframework.boot.test.system.*;
import org.springframework.context.annotation.Import;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.web.servlet.*;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.transaction.annotation.*;
import org.junit.jupiter.api.extension.ExtendWith;
import static in.sih.platform.user.Role.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(properties={"spring.datasource.url=jdbc:h2:mem:clarification;MODE=PostgreSQL;DB_CLOSE_DELAY=-1","spring.jpa.properties.hibernate.generate_statistics=true"})
@AutoConfigureMockMvc @Transactional @Import(ClarificationMigrationFixture.class)
@ExtendWith(OutputCaptureExtension.class)
class ClarificationIntegrationTest {
    @Autowired MockMvc http; @Autowired ObjectMapper json;
    @Autowired UserRepository users; @Autowired ChallengeRepository challenges; @Autowired ChallengeService intake;
    @Autowired ClarificationService service; @Autowired ClarificationRepository clarifications;
    @Autowired NotificationRepository notifications; @Autowired ChallengeEventRepository events;
    @Autowired WorkflowService workflow; @Autowired DuplicateService duplicates; @Autowired PlannedApiService planned;
    @Autowired EntityManager em;
    @MockBean AiClient ai; @SpyBean NotificationService notices;

    @BeforeEach void actors() {
        for(Role role:Role.values()) {
            String phone="900000000"+role.ordinal();
            if(users.findByPhone(phone).isEmpty()) {
                User user=new User();user.setName(role.name());user.setPhone(phone);user.setRole(role);user.setActive(true);users.save(user);
            }
        }
    }

    User actor(Role role) { return users.findByPhone("900000000"+role.ordinal()).orElseThrow(); }
    UUID report() { return intake.submit(actor(CITIZEN).getId(),new ChallengeInput("Private test report","Public report description",23.,84.,"Clarification test",null,1),null,null).id(); }
    JsonNode send(MockHttpServletRequestBuilder request,User user,Object body,int expected) throws Exception {
        if(user!=null) request.with(jwt().jwt(j->j.subject(user.getId().toString())).authorities(new SimpleGrantedAuthority("ROLE_"+user.getRole())));
        if(body!=null)request.contentType("application/json").content(json.writeValueAsBytes(body));
        String value=http.perform(request).andExpect(status().is(expected)).andReturn().getResponse().getContentAsString();
        return value.isBlank() ? null : json.readTree(value);
    }
    String history(UUID id) { return "/api/challenges/"+id+"/clarifications"; }
    JsonNode ask(UUID id,String text) throws Exception { return send(post("/api/admin/challenges/"+id+"/clarifications"),actor(ADMIN),Map.of("question",text),201); }
    JsonNode reply(UUID id,UUID question,String text) throws Exception { return send(post(history(id)+"/"+question+"/reply"),actor(CITIZEN),Map.of("reply",text),200); }
    Set<UUID> recipients(UUID id,String message) { return notifications.findAll().stream().filter(n->n.getChallenge()!=null && n.getChallenge().getId().equals(id) && n.getMessage().equals(message)).map(n->n.getRecipient().getId()).collect(java.util.stream.Collectors.toSet()); }

    @Test void completeExchangeFollowupAndResumePreserveHistoryAndExactRecipients(CapturedOutput output) throws Exception {
        UUID id=report();String question="Which privately reported tap?",answer="The tap beside the private courtyard.";
        long eventCount=events.count(),noticeCount=notifications.count();
        boolean review=challenges.findById(id).orElseThrow().getModerationRequired();
        User secondAdmin=new User();secondAdmin.setName("Second admin");secondAdmin.setPhone("8111111127");secondAdmin.setRole(ADMIN);secondAdmin.setActive(true);users.save(secondAdmin);
        clearInvocations(ai);
        var q=ask(id,"  "+question+"  ");UUID qid=UUID.fromString(q.get("id").asText());
        assertEquals(6,q.size());assertEquals(question,q.get("question").asText());assertFalse(q.get("canReply").asBoolean());
        assertEquals(Set.of(actor(CITIZEN).getId()),recipients(id,"Clarification requested; open My challenges"));
        assertEquals(noticeCount+1,notifications.count());
        var own=planned.own(actor(CITIZEN).getId(),0,100).stream().filter(c->c.id().equals(id)).findFirst().orElseThrow();
        assertTrue(own.clarificationPending());assertEquals(CITIZEN,own.nextAction().responsibleRole());
        assertTrue(send(get(history(id)),actor(CITIZEN),null,200).at("/history/content/0/canReply").asBoolean());
        var adminPage=send(get("/api/admin/challenges?size=100"),actor(ADMIN),null,200);
        assertTrue(adminPage.get("content").findValuesAsText("id").contains(id.toString()));
        send(post("/api/admin/challenges/"+id+"/clarifications"),actor(ADMIN),Map.of("question","Another?"),409);
        assertEquals(answer,reply(id,qid,"  "+answer+"  ").get("reply").asText());
        assertEquals(Set.of(actor(ADMIN).getId(),secondAdmin.getId()),recipients(id,"Citizen replied; open the validation queue"));
        assertEquals(noticeCount+3,notifications.count());assertEquals(eventCount,events.count());
        assertEquals(ChallengeStatus.SUBMITTED,challenges.findById(id).orElseThrow().getStatus());
        assertEquals(review,challenges.findById(id).orElseThrow().getModerationRequired());
        assertFalse(planned.own(actor(CITIZEN).getId(),0,100).stream().filter(c->c.id().equals(id)).findFirst().orElseThrow().clarificationPending());
        send(post(history(id)+"/"+qid+"/reply"),actor(CITIZEN),Map.of("reply","Overwrite"),409);
        var second=ask(id,"Follow-up detail?");
        var page=send(get(history(id)+"?size=1"),actor(ADMIN),null,200);
        assertEquals(2,page.at("/history/totalElements").asInt());assertFalse(page.get("canRequest").asBoolean());
        assertEquals(qid.toString(),page.at("/history/content/0/id").asText());
        assertEquals(second.get("id"),send(get(history(id)+"?size=1&page=1"),actor(ADMIN),null,200).at("/history/content/0/id"));
        assertEquals(0,send(get(history(id)+"?page=100"),actor(ADMIN),null,200).at("/history/content").size());
        workflow.genericTransition(id,actor(ADMIN),new WorkflowService.Command(ChallengeStatus.VALIDATED,null,null,null,null));
        assertEquals(eventCount+1,events.count());
        var closed=send(get(history(id)),actor(CITIZEN),null,200);
        for(var entry:closed.at("/history/content"))assertFalse(entry.get("canReply").asBoolean());
        verifyNoInteractions(ai);assertFalse(output.getAll().contains(question));assertFalse(output.getAll().contains(answer));
    }

    @ParameterizedTest @EnumSource(Role.class)
    void everyRoleHasOnlyItsPrivateCapabilities(Role role) throws Exception {
        UUID id=report();var q=ask(id,"Private details?");User user=actor(role);
        send(get(history(id)),user,null,role==ADMIN||role==CITIZEN ? 200 : 403);
        send(post("/api/admin/challenges/"+id+"/clarifications"),user,Map.of("question","Second?"),role==ADMIN ? 409 : 403);
        send(post(history(id)+"/"+q.get("id").asText()+"/reply"),user,Map.of("reply","Answer"),role==CITIZEN ? 200 : 403);
    }
    @Test void anonymousForeignCitizenInactiveAndMismatchedChildAreDenied() throws Exception {
        UUID id=report(),other=report();var q=ask(id,"Secret question?");
        send(get(history(id)),null,null,401);
        send(post("/api/admin/challenges/"+id+"/clarifications"),null,Map.of("question","?"),401);
        send(post(history(id)+"/"+q.get("id").asText()+"/reply"),null,Map.of("reply","!"),401);
        User foreign=new User();foreign.setName("Other citizen");foreign.setPhone("8222222227");foreign.setRole(CITIZEN);foreign.setActive(true);users.save(foreign);
        assertFalse(send(get(history(id)),foreign,null,403).toString().contains("Secret question"));
        send(post(history(id)+"/"+q.get("id").asText()+"/reply"),foreign,Map.of("reply","Foreign"),403);
        send(post(history(other)+"/"+q.get("id").asText()+"/reply"),actor(CITIZEN),Map.of("reply","Wrong parent"),404);
        send(get(history(UUID.randomUUID())),actor(ADMIN),null,404);
        actor(CITIZEN).setActive(false);
        send(get(history(id)),actor(CITIZEN),null,401);
        send(post(history(id)+"/"+q.get("id").asText()+"/reply"),actor(CITIZEN),Map.of("reply","Inactive"),401);
    }
    @Test void inputBoundariesAndPaginationAreValidated() throws Exception {
        UUID id=report();
        for(String value:List.of("","  \n\t","x".repeat(2001)))
            send(post("/api/admin/challenges/"+id+"/clarifications"),actor(ADMIN),Map.of("question",value),400);
        send(post("/api/admin/challenges/"+id+"/clarifications"),actor(ADMIN),Map.of(),400);
        var q=ask(id,"x".repeat(2000));
        for(String value:List.of("","  \n\t","x".repeat(5001)))
            send(post(history(id)+"/"+q.get("id").asText()+"/reply"),actor(CITIZEN),Map.of("reply",value),400);
        reply(id,UUID.fromString(q.get("id").asText()),"x".repeat(5000));
        for(String query:List.of("?size=0","?size=101","?page=-1"))send(get(history(id)+query),actor(ADMIN),null,400);
        send(get("/api/challenges/not-a-uuid/clarifications"),actor(ADMIN),null,400);
    }
    @ParameterizedTest @EnumSource(value=ChallengeStatus.class,names={"VALIDATED","REJECTED"})
    void progressedReportsRetainReadOnlyHistory(ChallengeStatus state) throws Exception {
        UUID id=report();var q=ask(id,"Private question");
        workflow.genericTransition(id,actor(ADMIN),new WorkflowService.Command(state,"Review decision",null,null,null));
        send(post(history(id)+"/"+q.get("id").asText()+"/reply"),actor(CITIZEN),Map.of("reply","Late"),409);
        send(post("/api/admin/challenges/"+id+"/clarifications"),actor(ADMIN),Map.of("question","Late?"),409);
        assertFalse(send(get(history(id)),actor(ADMIN),null,200).get("canRequest").asBoolean());
        assertEquals("Private question",send(get(history(id)),actor(CITIZEN),null,200).at("/history/content/0/question").asText());
    }
    @Test void mergingKeepsEachPrivateExchangeWithItsOriginalReporter() throws Exception {
        UUID original=report(),duplicate=report();var oq=ask(original,"Original question?");var dq=ask(duplicate,"Duplicate question?");
        duplicates.merge(duplicate,original,actor(ADMIN));
        send(post(history(duplicate)+"/"+dq.get("id").asText()+"/reply"),actor(CITIZEN),Map.of("reply","Late"),409);
        assertEquals(1,send(get(history(original)),actor(CITIZEN),null,200).at("/history/totalElements").asInt());
        assertEquals("Duplicate question?",send(get(history(duplicate)),actor(CITIZEN),null,200).at("/history/content/0/question").asText());
        reply(original,UUID.fromString(oq.get("id").asText()),"Original answer");
        assertFalse(clarifications.pendingIds(List.of(duplicate)).contains(duplicate));
    }
    @Test void publicAndOtherRoleResponsesNeverExposeClarification() throws Exception {
        UUID id=report();var q=ask(id,"Private sentinel question");reply(id,UUID.fromString(q.get("id").asText()),"Private sentinel answer");
        for(Role role:List.of(CITIZEN,ADMIN)) {
            var detail=send(get("/api/challenges/"+id),actor(role),null,200);
            assertFalse(detail.has("clarificationPending"));assertFalse(detail.toString().contains("Private sentinel"));
            assertEquals("ADMIN",detail.at("/nextAction/responsibleRole").asText());
        }
        for(Role role:List.of(UNIVERSITY,INDUSTRY,GOVERNMENT))
            assertFalse(send(get("/api/challenges/"+id),actor(role),null,404).toString().contains("Private sentinel"));
        assertFalse(send(get("/api/challenges/"+id),null,null,404).toString().contains("Private sentinel"));
        assertFalse(send(get("/api/challenges?size=100"),null,null,200).toString().contains("Private sentinel"));
        for(Role role:Role.values())assertFalse(send(get("/api/notifications?size=100"),actor(role),null,200).toString().contains("Private sentinel"));
        var notice=notifications.findAll().stream().filter(n->n.getMessage().startsWith("Clarification requested") && n.getChallenge().getId().equals(id)).findFirst().orElseThrow();
        send(patch("/api/notifications/"+notice.getId()+"/read"),actor(ADMIN),null,403);
        send(patch("/api/notifications/"+notice.getId()+"/read"),actor(CITIZEN),null,200);
    }
    @Test void summariesUseOneBoundedQueryForTheWholePage() {
        var ids=new ArrayList<UUID>();
        for(int i=0;i<3;i++){UUID id=report();ids.add(id);service.ask(id,actor(ADMIN).getId(),"Details?");}
        var stats=em.getEntityManagerFactory().unwrap(SessionFactory.class).getStatistics();em.flush();em.clear();stats.clear();
        assertEquals(3,clarifications.pendingIds(ids).size());assertEquals(1,stats.getPrepareStatementCount());
        assertEquals(0,stats.getEntityLoadCount());
        assertTrue(clarifications.pendingIds(List.of()).isEmpty());assertEquals(1,stats.getPrepareStatementCount());
    }
    @Test void v5ReportSurvivesUpgradeWithAnEmptyHistory() {
        assertEquals("Existing description",challenges.findById(ClarificationMigrationFixture.REPORT).orElseThrow().getDescription());
        assertEquals(0,service.history(ClarificationMigrationFixture.REPORT,ClarificationMigrationFixture.CITIZEN,0,20).history().getTotalElements());
    }
    @Test @Transactional(propagation=Propagation.NOT_SUPPORTED)
    void notificationFailureRollsBackBothQuestionAndReply() {
        UUID id=report();long count=clarifications.count(),noticeCount=notifications.count();
        doAnswer(invocation->{invocation.callRealMethod();throw new IllegalStateException("Notification failure");}).when(notices).clarificationRequested(any());
        assertThrows(IllegalStateException.class,()->service.ask(id,actor(ADMIN).getId(),"Rollback question"));
        assertEquals(count,clarifications.count());assertEquals(noticeCount,notifications.count());
        doCallRealMethod().when(notices).clarificationRequested(any());
        var q=service.ask(id,actor(ADMIN).getId(),"Persisted question");noticeCount=notifications.count();
        doAnswer(invocation->{invocation.callRealMethod();throw new IllegalStateException("Notification failure");}).when(notices).clarificationAnswered(any());
        assertThrows(IllegalStateException.class,()->service.reply(id,q.id(),actor(CITIZEN).getId(),"Rollback answer"));
        assertNull(clarifications.findById(q.id()).orElseThrow().getReply());assertEquals(noticeCount,notifications.count());
    }
}
