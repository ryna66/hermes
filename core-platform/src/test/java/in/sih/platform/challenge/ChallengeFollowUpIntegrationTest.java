package in.sih.platform.challenge;

import com.fasterxml.jackson.databind.*;
import in.sih.platform.ai.AiClient;
import in.sih.platform.notification.*;
import in.sih.platform.user.*;
import in.sih.platform.workflow.*;
import jakarta.persistence.EntityManager;
import java.util.*;
import org.hibernate.SessionFactory;
import org.junit.jupiter.api.*;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.mock.mockito.*;
import org.springframework.boot.test.system.*;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.web.servlet.*;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.transaction.annotation.*;
import static in.sih.platform.user.Role.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;

@SpringBootTest(properties={"spring.datasource.url=jdbc:h2:mem:followup;MODE=PostgreSQL;DB_CLOSE_DELAY=-1","spring.jpa.properties.hibernate.generate_statistics=true"})
@AutoConfigureMockMvc @Transactional @Import(FollowUpMigrationFixture.class) @ExtendWith(OutputCaptureExtension.class)
class ChallengeFollowUpIntegrationTest {
    @Autowired MockMvc http; @Autowired ObjectMapper json;
    @Autowired ChallengeFollowUpService service; @Autowired ChallengeFollowUpRepository followUps;
    @Autowired ChallengeService intake; @Autowired ChallengeRepository challenges; @Autowired UserRepository users;
    @Autowired NotificationRepository notifications; @Autowired ChallengeEventRepository events;
    @Autowired WorkflowService workflow; @Autowired PlannedApiService planned; @Autowired EntityManager em; @Autowired JdbcTemplate sql;
    @Autowired in.sih.platform.analytics.AnalyticsService analytics;
    @MockBean AiClient ai; @SpyBean NotificationService notices;
    User actor(Role role) { return users.findById(FollowUpMigrationFixture.actor(role)).orElseThrow(); }
    UUID deployed() {
        UUID id=intake.submit(actor(CITIZEN).getId(),new ChallengeInput("Follow-up report","Public description",23.,84.,"Gumla",null,1),null,null).id();
        challenges.findById(id).orElseThrow().setStatus(ChallengeStatus.DEPLOYED);return id;
    }
    record Result(int status,JsonNode body) {
        JsonNode expect(int code) { assertEquals(code,status,()->String.valueOf(body));return body; }
    }
    Result send(MockHttpServletRequestBuilder request,User actor,Object body) throws Exception {
        if(actor!=null)request.with(jwt().jwt(j->j.subject(actor.getId().toString())).authorities(new SimpleGrantedAuthority("ROLE_"+actor.getRole())));
        if(body!=null)request.contentType("application/json").content(json.writeValueAsBytes(body));
        var r=http.perform(request).andReturn().getResponse();
        return new Result(r.getStatus(),json.readTree(r.getContentAsByteArray()));
    }
    String path(UUID id) { return "/api/challenges/"+id+"/follow-ups"; }
    Result report(UUID id,UUID key,String text) throws Exception {return send(post(path(id)),actor(CITIZEN),Map.of("explanation",text,"submissionKey",key));}
    Result review(UUID id,UUID child,String note) throws Exception {return send(post(path(id)+"/"+child+"/review"),actor(GOVERNMENT),Map.of("reviewNote",note));}
    User extra(Role role,String phone,boolean active) {
        var u=new User();u.setName("Extra "+role);u.setRole(role);u.setPhone(phone);u.setActive(active);return users.save(u);
    }
    @Test void completeRoundsPreserveConfirmationDeploymentAndAccounting(CapturedOutput output) throws Exception {
        UUID id=FollowUpMigrationFixture.EVALUATED,key=UUID.randomUUID();
        var before=challenges.findById(id).orElseThrow();var confirmation=before.getFixedConfirmedAt();
        long eventCount=events.count(),noticeCount=notifications.count();
        var dashboard=analytics.dashboard();
        var second=extra(GOVERNMENT,"8111111130",true);extra(GOVERNMENT,"8222222230",false);
        clearInvocations(ai);
        var saved=report(id,key,"  Private recurring leak  ").expect(201);UUID child=UUID.fromString(saved.get("id").asText());
        assertEquals(6,saved.size());assertEquals("Private recurring leak",saved.get("explanation").asText());
        assertEquals(1,service.pending(actor(GOVERNMENT).getId(),0,1).getTotalPages());
        assertEquals(1,service.pending(actor(GOVERNMENT).getId(),0,20).getTotalElements());
        assertTrue(planned.own(actor(CITIZEN).getId(),0,100).stream().filter(c->c.id().equals(id)).findFirst().orElseThrow().followUpPending());
        assertEquals(Set.of(actor(GOVERNMENT).getId(),second.getId()),notifications.findAll().stream()
            .filter(n->n.getChallengeEvent()==null && n.getChallenge().getId().equals(id)).map(n->n.getRecipient().getId()).collect(java.util.stream.Collectors.toSet()));
        assertEquals(saved,report(id,key,"Private recurring leak").expect(200));
        report(id,key,"Changed text").expect(409);report(id,UUID.randomUUID(),"Second report").expect(409);
        var reviewed=review(id,child,"  Private inspection scheduled  ").expect(200);
        assertEquals("Private inspection scheduled",reviewed.get("reviewNote").asText());assertFalse(reviewed.get("canReview").asBoolean());
        assertEquals(Set.of(actor(CITIZEN).getId()),notifications.findAll().stream()
            .filter(n->n.getMessage().equals("Government review recorded; open challenge follow-up") && n.getChallenge().getId().equals(id))
            .map(n->n.getRecipient().getId()).collect(java.util.stream.Collectors.toSet()));
        assertEquals(0,service.pending(actor(GOVERNMENT).getId(),0,20).getTotalElements());
        report(id,key,"Private recurring leak").expect(200);review(id,child,"Overwrite").expect(409);
        assertFalse(planned.own(actor(CITIZEN).getId(),0,100).stream().filter(c->c.id().equals(id)).findFirst().orElseThrow().followUpPending());
        report(id,UUID.randomUUID(),"Private second recurrence").expect(201);
        var history=send(get(path(id)+"?size=1"),actor(CITIZEN),null).expect(200);
        assertEquals(2,history.at("/history/totalElements").asInt());assertFalse(history.get("canReport").asBoolean());
        assertEquals(child.toString(),history.at("/history/content/0/id").asText());
        assertEquals("Private second recurrence",send(get(path(id)+"?size=1&page=1"),actor(ADMIN),null).expect(200).at("/history/content/0/explanation").asText());
        workflow.confirmFixed(id,actor(CITIZEN));
        assertEquals(confirmation,before.getFixedConfirmedAt());assertEquals(ChallengeStatus.IMPACT_EVALUATED,before.getStatus());
        assertEquals(eventCount,events.count());assertEquals(noticeCount+5,notifications.count());
        assertEquals("Existing impact summary",sql.queryForObject("select impact_summary from project where id=?",String.class,FollowUpMigrationFixture.PROJECT));
        assertEquals(2,sql.queryForObject("select count(*) from pledge_entry",Integer.class));
        assertEquals(dashboard,analytics.dashboard());
        verifyNoInteractions(ai);assertFalse(output.getAll().contains("Private recurring leak"));assertFalse(output.getAll().contains("Private inspection scheduled"));
    }
    @Test void reportSurvivesWithoutAnActiveGovernmentAccountAndIsDiscoverableLater() throws Exception {
        UUID id=deployed();actor(GOVERNMENT).setActive(false);long count=notifications.count();
        report(id,UUID.randomUUID(),"Awaiting a future reviewer").expect(201);
        assertEquals(count,notifications.count());assertTrue(followUps.pendingIds(List.of(id)).contains(id));
        actor(GOVERNMENT).setActive(true);
        assertTrue(service.pending(actor(GOVERNMENT).getId(),0,100).stream().anyMatch(f->f.challengeId().equals(id)));
    }
    @ParameterizedTest @EnumSource(Role.class)
    void rolesAndCapabilities(Role role) throws Exception {
        UUID id=deployed();var saved=report(id,UUID.randomUUID(),"Private report").expect(201);UUID child=UUID.fromString(saved.get("id").asText());
        var history=send(get(path(id)),actor(role),null);history.expect(role==CITIZEN||role==ADMIN||role==GOVERNMENT?200:403);
        if(history.status()==200){assertFalse(history.body().get("canReport").asBoolean());assertEquals(role==GOVERNMENT,history.body().at("/history/content/0/canReview").asBoolean());}
        send(get("/api/government/follow-ups"),actor(role),null).expect(role==GOVERNMENT?200:403);
        send(post(path(id)),actor(role),Map.of("explanation","Another","submissionKey",UUID.randomUUID())).expect(role==CITIZEN?409:403);
        send(post(path(id)+"/"+child+"/review"),actor(role),Map.of("reviewNote","Reviewed")).expect(role==GOVERNMENT?200:403);
    }
    @Test void anonymousForeignInactiveAndWrongParentCannotReadOrWrite() throws Exception {
        UUID id=deployed(),other=deployed();var saved=report(id,UUID.randomUUID(),"Secret explanation").expect(201);UUID child=UUID.fromString(saved.get("id").asText());
        var foreign=extra(CITIZEN,"8333333330",true);
        for(User user:Arrays.asList(null,foreign)) {
            int code=user==null?401:403;
            assertFalse(send(get(path(id)),user,null).expect(code).toString().contains("Secret explanation"));
            send(post(path(id)),user,Map.of("explanation","Denied","submissionKey",UUID.randomUUID())).expect(code);
            send(post(path(id)+"/"+child+"/review"),user,Map.of("reviewNote","Denied")).expect(code);
        }
        send(get("/api/government/follow-ups"),null,null).expect(401);
        review(other,child,"Wrong parent").expect(404);review(id,UUID.randomUUID(),"Missing").expect(404);
        send(get(path(UUID.randomUUID())),actor(ADMIN),null).expect(404);
        actor(CITIZEN).setActive(false);send(get(path(id)),actor(CITIZEN),null).expect(401);
        send(post(path(id)),actor(CITIZEN),Map.of("explanation","Inactive","submissionKey",UUID.randomUUID())).expect(401);
        actor(GOVERNMENT).setActive(false);review(id,child,"Inactive").expect(401);
    }
    @Test void validationAndStateBoundaries() throws Exception {
        UUID id=deployed();
        for(String value:List.of(""," \n\t","x".repeat(5001)))report(id,UUID.randomUUID(),value).expect(400);
        for(Object body:List.of(Map.of(),Map.of("explanation","Text"),Map.of("explanation","Text","submissionKey","bad")))send(post(path(id)),actor(CITIZEN),body).expect(400);
        var f=report(id,UUID.randomUUID(),"x".repeat(5000)).expect(201);UUID child=UUID.fromString(f.get("id").asText());
        for(String value:List.of(""," \t","x".repeat(5001)))review(id,child,value).expect(400);
        send(post(path(id)+"/"+child+"/review"),actor(GOVERNMENT),Map.of()).expect(400);
        review(id,child,"x".repeat(5000)).expect(200);
        for(String query:List.of("?size=0","?size=101","?page=-1")) {
            send(get(path(id)+query),actor(CITIZEN),null).expect(400);
            send(get("/api/government/follow-ups"+query),actor(GOVERNMENT),null).expect(400);
        }
        send(get("/api/challenges/bad/follow-ups"),actor(ADMIN),null).expect(400);
        for(ChallengeStatus state:ChallengeStatus.values()) {
            challenges.findById(id).orElseThrow().setStatus(state);
            report(id,UUID.randomUUID(),"State report").expect(state==ChallengeStatus.DEPLOYED||state==ChallengeStatus.IMPACT_EVALUATED?201:409);
            if(state==ChallengeStatus.DEPLOYED||state==ChallengeStatus.IMPACT_EVALUATED) {
                var last=followUps.findByChallengeId(id,org.springframework.data.domain.Pageable.unpaged()).stream().filter(e->e.reviewedAt==null).findFirst().orElseThrow();
                review(id,last.getId(),"Reviewed").expect(200);
            }
        }
        var c=challenges.findById(id).orElseThrow();c.setStatus(ChallengeStatus.DEPLOYED);c.setDuplicateOf(challenges.findById(FollowUpMigrationFixture.DEPLOYED).orElseThrow());
        report(id,UUID.randomUUID(),"Merged").expect(409);
    }
    @Test void followUpControlRequiresPermissionAndDeploymentOrHistory() throws Exception {
        UUID id=deployed();
        var challenge=challenges.findById(id).orElseThrow();
        challenge.setStatus(ChallengeStatus.VALIDATED);
        for(var role:List.of(ADMIN,GOVERNMENT,CITIZEN))
            assertFalse(intake.detail(id,actor(role).getId()).followUpAvailable());
        challenge.setStatus(ChallengeStatus.DEPLOYED);
        assertTrue(intake.detail(id,actor(ADMIN).getId()).followUpAvailable());
        var saved=report(id,UUID.randomUUID(),"A private issue").expect(201);
        review(id,UUID.fromString(saved.get("id").asText()),"Reviewed").expect(200);
        challenge.setStatus(ChallengeStatus.VALIDATED);
        assertTrue(intake.detail(id,actor(GOVERNMENT).getId()).followUpAvailable());
        assertFalse(intake.detail(id,null).followUpAvailable());
        assertFalse(intake.detail(id,actor(INDUSTRY).getId()).followUpAvailable());
    }
    @Test void publicResponsesAndNotificationsNeverExposePrivateText() throws Exception {
        UUID id=deployed();var f=report(id,UUID.randomUUID(),"Private sentinel explanation").expect(201);review(id,UUID.fromString(f.get("id").asText()),"Private sentinel note").expect(200);
        for(Role role:Role.values()) {
            var detail=send(get("/api/challenges/"+id),actor(role),null).expect(200);
            assertFalse(detail.has("followUpPending"));assertFalse(detail.toString().contains("Private sentinel"));
            assertFalse(send(get("/api/notifications?size=100"),actor(role),null).expect(200).toString().contains("Private sentinel"));
        }
        assertFalse(send(get("/api/challenges/"+id),null,null).expect(200).toString().contains("Private sentinel"));
        assertFalse(send(get("/api/challenges?size=100"),null,null).expect(200).toString().contains("Private sentinel"));
        var notice=notifications.findAll().stream().filter(n->n.getChallengeEvent()==null && n.getChallenge().getId().equals(id)).findFirst().orElseThrow();
        send(patch("/api/notifications/"+notice.getId()+"/read"),actor(ADMIN),null).expect(403);
        send(patch("/api/notifications/"+notice.getId()+"/read"),users.findById(notice.getRecipient().getId()).orElseThrow(),null).expect(200);
    }
    @Test void pendingLookupsAndQueueAreBoundedAndEmptyPagesWork() throws Exception {
        List<UUID> ids=new ArrayList<>();for(int i=0;i<3;i++){UUID id=deployed();ids.add(id);report(id,UUID.randomUUID(),"Issue").expect(201);}
        var stats=em.getEntityManagerFactory().unwrap(SessionFactory.class).getStatistics();em.flush();em.clear();stats.clear();
        assertEquals(3,followUps.pendingIds(ids).size());assertEquals(1,stats.getPrepareStatementCount());assertEquals(0,stats.getEntityLoadCount());
        assertTrue(followUps.pendingIds(List.of()).isEmpty());assertEquals(1,stats.getPrepareStatementCount());
        User government=actor(GOVERNMENT);stats.clear();
        var queue=service.pending(government.getId(),0,1);assertEquals(1,queue.getContent().size());assertEquals(3,queue.getTotalElements());
        assertEquals(3,stats.getPrepareStatementCount());assertEquals(0,stats.getEntityLoadCount()); // Active actor lookup, page and count.
        assertTrue(service.pending(government.getId(),99,20).isEmpty());
        assertTrue(service.history(ids.getFirst(),actor(CITIZEN).getId(),99,20).history().isEmpty());
    }
    @Test void v8UpgradePreservesExistingReportsConfirmationAndReceiptHistory() {
        var c=challenges.findById(FollowUpMigrationFixture.EVALUATED).orElseThrow();assertNotNull(c.getFixedConfirmedAt());assertEquals("Existing description",c.getDescription());
        assertEquals(0,service.history(c.getId(),actor(CITIZEN).getId(),0,20).history().getTotalElements());
        assertEquals(7,sql.queryForObject("select sum(entry_value) from pledge_entry where delivery_id is not null",Integer.class));
        assertTrue(sql.queryForList("select index_name from information_schema.indexes where lower(table_name)='challenge_follow_up'").size()>=3);
    }
    @Test @Transactional(propagation=Propagation.NOT_SUPPORTED)
    void notificationFailureRollsBackReportAndReview() {
        UUID id=FollowUpMigrationFixture.DEPLOYED;long rows=followUps.count(),count=notifications.count();
        doAnswer(i->{i.callRealMethod();throw new IllegalStateException("Notice failure");}).when(notices).issueReported(any());
        assertThrows(IllegalStateException.class,()->service.report(id,actor(CITIZEN).getId(),"Aborted",UUID.randomUUID()));
        assertEquals(rows,followUps.count());assertEquals(count,notifications.count());
        doCallRealMethod().when(notices).issueReported(any());var f=service.report(id,actor(CITIZEN).getId(),"Saved",UUID.randomUUID()).entry();count=notifications.count();
        doAnswer(i->{i.callRealMethod();throw new IllegalStateException("Notice failure");}).when(notices).issueReviewed(any());
        assertThrows(IllegalStateException.class,()->service.review(id,f.id(),actor(GOVERNMENT).getId(),"Aborted review"));
        assertNull(followUps.findById(f.id()).orElseThrow().reviewedAt);assertEquals(count,notifications.count());
        doCallRealMethod().when(notices).issueReviewed(any());service.review(id,f.id(),actor(GOVERNMENT).getId(),"Cleanup review");
    }
}
