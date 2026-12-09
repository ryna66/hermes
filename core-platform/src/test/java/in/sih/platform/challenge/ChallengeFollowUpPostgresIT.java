package in.sih.platform.challenge;

import com.fasterxml.jackson.databind.*;
import in.sih.platform.ai.AiClient;
import in.sih.platform.notification.*;
import in.sih.platform.user.*;
import in.sih.platform.workflow.*;
import java.util.*;
import java.util.concurrent.*;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.mock.mockito.SpyBean;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.transaction.support.TransactionTemplate;
import static in.sih.platform.user.Role.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;

@SpringBootTest(properties={"spring.datasource.url=${WORKFLOW_PG_URL}","spring.datasource.username=postgres",
    "spring.datasource.password=${POSTGRES_PASSWORD}","auth.jwt-secret=follow-up-postgres-integration-test-secret"})
@ActiveProfiles("prod") @AutoConfigureMockMvc @Import(FollowUpMigrationFixture.class)
@TestInstance(TestInstance.Lifecycle.PER_CLASS) @TestMethodOrder(MethodOrderer.OrderAnnotation.class)
class ChallengeFollowUpPostgresIT {
    @Autowired MockMvc http; @Autowired ObjectMapper json; @Autowired UserRepository users;
    @Autowired ChallengeService intake; @Autowired ChallengeRepository challenges; @Autowired WorkflowService workflow;
    @Autowired ChallengeFollowUpService service; @Autowired ChallengeFollowUpRepository followUps;
    @Autowired NotificationRepository notifications; @Autowired ChallengeEventRepository events;
    @Autowired TransactionTemplate transactions; @Autowired JdbcTemplate sql;
    @MockBean AiClient ai; @SpyBean NotificationService notices;
    UUID retained,retainedChild,retainedKey;String retainedReview;long rowCount,noticeCount,eventCount;
    UUID actor(Role role) { return FollowUpMigrationFixture.actor(role); }
    record Result(int status,JsonNode body) {
        JsonNode expect(int code) {assertEquals(code,status,()->String.valueOf(body));return body;}
    }
    Result send(MockHttpServletRequestBuilder request,Role role,Object body) throws Exception {
        request.with(jwt().jwt(j->j.subject(actor(role).toString())).authorities(new SimpleGrantedAuthority("ROLE_"+role)));
        if(body!=null)request.contentType("application/json").content(json.writeValueAsBytes(body));
        var r=http.perform(request).andReturn().getResponse();return new Result(r.getStatus(),json.readTree(r.getContentAsByteArray()));
    }
    String path(UUID id) {return "/api/challenges/"+id+"/follow-ups";}
    UUID deployed() {
        UUID id=intake.submit(actor(CITIZEN),new ChallengeInput("Committed follow-up","Public description",23.,84.,"Gumla",null,1),null,null).id();
        transactions.executeWithoutResult(tx->challenges.findById(id).orElseThrow().setStatus(ChallengeStatus.DEPLOYED));return id;
    }
    Result report(UUID id,UUID key,String text) throws Exception {return send(post(path(id)),CITIZEN,Map.of("submissionKey",key,"explanation",text));}
    Result review(UUID id,UUID child,String note) throws Exception {return send(post(path(id)+"/"+child+"/review"),GOVERNMENT,Map.of("reviewNote",note));}
    List<Result> race(Callable<Result> first,Callable<Result> second) throws Exception {
        var start=new CyclicBarrier(2);var pool=Executors.newFixedThreadPool(2);
        try {
            var a=pool.submit(()->{start.await(10,TimeUnit.SECONDS);return first.call();});
            var b=pool.submit(()->{start.await(10,TimeUnit.SECONDS);return second.call();});
            return List.of(a.get(30,TimeUnit.SECONDS),b.get(30,TimeUnit.SECONDS));
        } finally {pool.shutdownNow();}
    }
    @Test @Order(1) @DirtiesContext(methodMode=DirtiesContext.MethodMode.AFTER_METHOD)
    void upgradeCommittedRacesRetriesAndNoticeRollback() throws Exception {
        assertEquals(0,service.history(FollowUpMigrationFixture.EVALUATED,actor(CITIZEN),0,20).history().getTotalElements());
        assertNotNull(challenges.findById(FollowUpMigrationFixture.EVALUATED).orElseThrow().getFixedConfirmedAt());
        assertEquals(7,sql.queryForObject("select sum(entry_value) from pledge_entry where delivery_id is not null",Integer.class));
        assertEquals(3,sql.queryForObject("select count(*) from pg_indexes where tablename='challenge_follow_up' and indexname in ('ix_follow_up_history','ix_follow_up_pending','challenge_follow_up_pkey')",Integer.class));
        retained=deployed();retainedKey=UUID.randomUUID();long before=notifications.count(),beforeEvents=events.count();
        var duplicates=race(()->report(retained,retainedKey,"Recurring water problem"),()->report(retained,retainedKey,"Recurring water problem"));
        assertEquals(List.of(200,201),duplicates.stream().map(Result::status).sorted().toList());
        retainedChild=UUID.fromString(duplicates.getFirst().body().get("id").asText());
        assertEquals(duplicates.getFirst().body().get("id"),duplicates.getLast().body().get("id"));
        assertEquals(before+1,notifications.count());assertEquals(beforeEvents,events.count());
        var reviews=race(()->review(retained,retainedChild,"Inspect the pump"),()->review(retained,retainedChild,"Inspect the pipe"));
        assertEquals(List.of(200,409),reviews.stream().map(Result::status).sorted().toList());
        retainedReview=reviews.stream().filter(r->r.status()==200).findFirst().orElseThrow().body().get("reviewNote").asText();
        assertEquals(before+2,notifications.count());report(retained,retainedKey,"Recurring water problem").expect(200);
        report(retained,retainedKey,"Changed").expect(409);

        UUID another=deployed();long rows=followUps.count(),count=notifications.count();
        var competing=race(()->report(another,UUID.randomUUID(),"First issue"),()->report(another,UUID.randomUUID(),"Second issue"));
        assertEquals(List.of(201,409),competing.stream().map(Result::status).sorted().toList());
        assertEquals(rows+1,followUps.count());assertEquals(count+1,notifications.count());
        var confirms=race(()->send(post("/api/challenges/"+another+"/confirm-fixed"),CITIZEN,null),()->send(post("/api/challenges/"+another+"/confirm-fixed"),CITIZEN,null));
        assertEquals(List.of(200,200),confirms.stream().map(Result::status).toList());
        assertEquals(beforeEvents+2,events.count()); // The second report's submission and one confirmation.
        assertNotNull(challenges.findById(another).orElseThrow().getFixedConfirmedAt());
        assertEquals(1,service.pending(actor(GOVERNMENT),0,20).getTotalElements());

        for(boolean evaluate:List.of(false,true)) {
            UUID id=deployed();
            if(evaluate)transactions.executeWithoutResult(tx->{
                var p=new in.sih.platform.project.Project();p.setChallenge(challenges.findById(id).orElseThrow());
                p.setUniversity(users.findWithOrganizationById(actor(UNIVERSITY)).orElseThrow().getOrganization());p.setTitle("Race project");p.setProposalText("Saved proposal");
                // The impact transition requires an existing project.
                projects.save(p);
            });
            var results=race(()->report(id,UUID.randomUUID(),"Race issue"),()->evaluate
                ? send(post("/api/challenges/"+id+"/transitions"),GOVERNMENT,Map.of("toState","IMPACT_EVALUATED","impactSummary","Observed outcomes"))
                : send(post("/api/challenges/"+id+"/confirm-fixed"),CITIZEN,null));
            results.getFirst().expect(201);results.getLast().expect(200);
            assertEquals(evaluate?ChallengeStatus.IMPACT_EVALUATED:ChallengeStatus.DEPLOYED,challenges.findById(id).orElseThrow().getStatus());
        }
        UUID aborted=deployed();rows=followUps.count();count=notifications.count();
        doAnswer(i->{i.callRealMethod();throw new IllegalStateException("Notice failure");}).when(notices).issueReported(any());
        assertThrows(IllegalStateException.class,()->service.report(aborted,actor(CITIZEN),"Aborted",UUID.randomUUID()));
        assertEquals(rows,followUps.count());assertEquals(count,notifications.count());
        doCallRealMethod().when(notices).issueReported(any());
        var f=service.report(aborted,actor(CITIZEN),"Retained pending issue",UUID.randomUUID()).entry();count=notifications.count();
        doAnswer(i->{i.callRealMethod();throw new IllegalStateException("Notice failure");}).when(notices).issueReviewed(any());
        assertThrows(IllegalStateException.class,()->service.review(aborted,f.id(),actor(GOVERNMENT),"Aborted note"));
        assertNull(service.history(aborted,actor(CITIZEN),0,20).history().getContent().getFirst().reviewedAt());assertEquals(count,notifications.count());
        doCallRealMethod().when(notices).issueReviewed(any());
        rowCount=followUps.count();noticeCount=notifications.count();eventCount=events.count();
    }
    @Autowired in.sih.platform.project.ProjectRepository projects;
    @Test @Order(2)
    void freshContextRetainsPrivateHistoryPendingQueueAndV8Evidence() throws Exception {
        assertEquals(rowCount,followUps.count());assertEquals(noticeCount,notifications.count());assertEquals(eventCount,events.count());
        var saved=service.history(retained,actor(CITIZEN),0,20).history().getContent().getFirst();
        assertEquals(retainedChild,saved.id());assertEquals(retainedReview,saved.reviewNote());assertNotNull(saved.reviewedAt());
        assertEquals(4,service.pending(actor(GOVERNMENT),0,20).getTotalElements());
        report(retained,retainedKey,"Recurring water problem").expect(200);assertEquals(rowCount,followUps.count());assertEquals(noticeCount,notifications.count());
        assertEquals("Existing description",challenges.findById(FollowUpMigrationFixture.EVALUATED).orElseThrow().getDescription());
        assertEquals(7,sql.queryForObject("select sum(entry_value) from pledge_entry where delivery_id is not null",Integer.class));
        assertFalse(send(get("/api/challenges/"+retained),GOVERNMENT,null).expect(200).toString().contains("Recurring water problem"));
    }
}
