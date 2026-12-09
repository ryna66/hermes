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
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.context.annotation.Import;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.*;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.transaction.support.TransactionTemplate;
import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;

@SpringBootTest(properties={"spring.datasource.url=${WORKFLOW_PG_URL}","spring.datasource.username=postgres",
    "spring.datasource.password=${POSTGRES_PASSWORD}","auth.jwt-secret=clarification-postgres-integration-test"})
@ActiveProfiles("prod") @AutoConfigureMockMvc @Import(ClarificationMigrationFixture.class)
@TestInstance(TestInstance.Lifecycle.PER_CLASS) @TestMethodOrder(MethodOrderer.OrderAnnotation.class)
class ClarificationPostgresIT {
    @Autowired MockMvc http; @Autowired ObjectMapper json;
    @Autowired UserRepository users; @Autowired ChallengeRepository challenges;
    @Autowired ClarificationService service; @Autowired ClarificationRepository clarifications;
    @Autowired NotificationRepository notifications; @Autowired ChallengeEventRepository events;
    @Autowired TransactionTemplate transactions;
    @MockBean AiClient ai;
    private UUID citizen,admin,report,question;
    private String committedReply;
    private long committedNotices,committedQuestions;

    record Response(int status,JsonNode body) { }
    Response send(MockHttpServletRequestBuilder request,UUID actor,Role role,Object body) throws Exception {
        request.with(jwt().jwt(j->j.subject(actor.toString())).authorities(new SimpleGrantedAuthority("ROLE_"+role)));
        if(body!=null)request.contentType("application/json").content(json.writeValueAsBytes(body));
        var response=http.perform(request).andReturn().getResponse();
        return new Response(response.getStatus(),json.readTree(response.getContentAsByteArray()));
    }
    UUID user(Role role,String phone) {
        User u=new User();u.setName("Clarification "+role);u.setPhone(phone);u.setRole(role);u.setActive(true);return users.save(u).getId();
    }
    UUID report() throws Exception {
        var result=send(post("/api/challenges"),citizen,Role.CITIZEN,Map.of("title","Clarification race","description","Public text","latitude",23,"longitude",84,"district","Gumla"));
        assertEquals(201,result.status());return UUID.fromString(result.body().get("id").asText());
    }
    Response ask(UUID id,String text) throws Exception { return send(post("/api/admin/challenges/"+id+"/clarifications"),admin,Role.ADMIN,Map.of("question",text)); }
    Response reply(UUID id,UUID q,String text) throws Exception { return send(post("/api/challenges/"+id+"/clarifications/"+q+"/reply"),citizen,Role.CITIZEN,Map.of("reply",text)); }
    List<Response> race(Callable<Response> first,Callable<Response> second) throws Exception {
        var start=new CyclicBarrier(2);var pool=Executors.newFixedThreadPool(2);
        try {
            var a=pool.submit(()->{start.await(10,TimeUnit.SECONDS);return first.call();});
            var b=pool.submit(()->{start.await(10,TimeUnit.SECONDS);return second.call();});
            return List.of(a.get(30,TimeUnit.SECONDS),b.get(30,TimeUnit.SECONDS));
        } finally {pool.shutdownNow();}
    }
    @Test @Order(1) @DirtiesContext(methodMode=DirtiesContext.MethodMode.AFTER_METHOD)
    void committedConcurrentWritesAndClosuresAreAtomic() throws Exception {
        citizen=user(Role.CITIZEN,"8333333327");admin=user(Role.ADMIN,"8444444427");
        assertEquals("Existing description",challenges.findById(ClarificationMigrationFixture.REPORT).orElseThrow().getDescription());
        assertEquals(0,service.history(ClarificationMigrationFixture.REPORT,ClarificationMigrationFixture.CITIZEN,0,20).history().getTotalElements());
        report=report();long count=notifications.count(),eventCount=events.count();
        var asks=race(()->ask(report,"First private question"),()->ask(report,"Competing private question"));
        assertEquals(List.of(201,409),asks.stream().map(Response::status).sorted().toList());
        question=UUID.fromString(asks.stream().filter(r->r.status()==201).findFirst().orElseThrow().body().get("id").asText());
        assertEquals(1,service.history(report,admin,0,20).history().getTotalElements());assertEquals(count+1,notifications.count());
        var answers=race(()->reply(report,question,"First private answer"),()->reply(report,question,"Competing private answer"));
        assertEquals(List.of(200,409),answers.stream().map(Response::status).sorted().toList());
        committedReply=answers.stream().filter(r->r.status()==200).findFirst().orElseThrow().body().get("reply").asText();
        assertEquals(count+2,notifications.count());assertEquals(eventCount,events.count());
        assertEquals(ChallengeStatus.SUBMITTED,challenges.findById(report).orElseThrow().getStatus());
        var requestNotices=notifications.findAll().stream().filter(n->n.getChallenge()!=null && n.getChallenge().getId().equals(report) && n.getChallengeEvent()==null).toList();
        assertEquals(Set.of(citizen,admin),requestNotices.stream().map(n->n.getRecipient().getId()).collect(java.util.stream.Collectors.toSet()));

        for(boolean answering:List.of(false,true))for(String close:List.of("VALIDATED","REJECTED","MERGED")) {
            UUID id=report(),original=close.equals("MERGED") ? report() : null;
            UUID q=answering ? UUID.fromString(ask(id,"Before closure").body().get("id").asText()) : null;
            long before=notifications.count();
            var results=race(()->answering ? reply(id,q,"Race answer") : ask(id,"Race question"),()->{
                if(close.equals("MERGED"))return send(post("/api/admin/challenges/"+id+"/merge"),admin,Role.ADMIN,Map.of("originalId",original));
                return send(post("/api/challenges/"+id+"/transitions"),admin,Role.ADMIN,Map.of("toState",close,"reason","Review decision"));
            });
            assertEquals(200,results.get(1).status(),results.toString());
            int writtenStatus=answering ? 200 : 201;
            assertTrue(results.getFirst().status()==writtenStatus || results.getFirst().status()==409,results.toString());
            boolean written=results.getFirst().status()==writtenStatus;
            assertEquals(before+(close.equals("MERGED") ? 0 : 2)+(written ? 1 : 0),notifications.count());
            var history=service.history(id,citizen,0,20);
            assertFalse(history.canRequest());assertTrue(history.history().stream().noneMatch(ClarificationService.Entry::canReply));
            assertFalse(clarifications.pendingIds(List.of(id)).contains(id));
            if(answering)assertEquals(written ? "Race answer" : null,history.history().getContent().getFirst().reply());
            else assertEquals(written ? 1 : 0,history.history().getTotalElements());
        }
        UUID rollback=report();long rows=clarifications.count(),notices=notifications.count();
        assertThrows(IllegalStateException.class,()->transactions.executeWithoutResult(tx->{
            service.ask(rollback,admin,"Aborted question");throw new IllegalStateException("Rollback");
        }));
        assertEquals(rows,clarifications.count());assertEquals(notices,notifications.count());
        committedNotices=notifications.count();committedQuestions=clarifications.count();
    }
    @Test @Order(2)
    void reopenedContextPreservesPrivateHistoryRecipientsAndUpgradeFixture() {
        assertEquals(committedNotices,notifications.count());assertEquals(committedQuestions,clarifications.count());
        var saved=service.history(report,citizen,0,20).history().getContent().getFirst();
        assertEquals(question,saved.id());assertEquals(committedReply,saved.reply());assertNotNull(saved.repliedAt());assertFalse(saved.canReply());
        assertEquals(0,service.history(ClarificationMigrationFixture.REPORT,ClarificationMigrationFixture.CITIZEN,0,20).history().getTotalElements());
    }
}
