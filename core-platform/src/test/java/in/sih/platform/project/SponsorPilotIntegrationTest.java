package in.sih.platform.project;

import com.fasterxml.jackson.databind.*;
import in.sih.platform.ai.AiClient;
import in.sih.platform.challenge.*;
import in.sih.platform.notification.*;
import in.sih.platform.pledge.PledgeRepository;
import in.sih.platform.user.*;
import in.sih.platform.workflow.*;
import java.util.*;
import java.util.concurrent.*;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.autoconfigure.flyway.FlywayMigrationStrategy;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.*;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.context.annotation.Bean;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.web.servlet.*;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;

@SpringBootTest(properties={"spring.datasource.url=${WORKFLOW_PG_URL:jdbc:h2:mem:pilot;MODE=PostgreSQL;DB_CLOSE_DELAY=-1}",
        "spring.datasource.username=${PILOT_DB_USER:sa}","spring.datasource.password=${POSTGRES_PASSWORD:}",
        "spring.datasource.driver-class-name=${PILOT_DRIVER:org.h2.Driver}"})
@AutoConfigureMockMvc @TestInstance(TestInstance.Lifecycle.PER_CLASS) @TestMethodOrder(MethodOrderer.OrderAnnotation.class)
class SponsorPilotIntegrationTest {
    static final UUID university=UUID.randomUUID(), sponsor=UUID.randomUUID(), lead=UUID.randomUUID(),
            otherUniversity=UUID.randomUUID(),otherSponsor=UUID.randomUUID(),legacy=UUID.randomUUID();
    static final Map<Role,UUID> actors=new EnumMap<>(Role.class);
    static { for(Role role:Role.values()) actors.put(role,UUID.randomUUID()); }
    @TestConfiguration static class Upgrade {
        @Bean FlywayMigrationStrategy pilotUpgrade() {
            return flyway->{
                if(flyway.info().current()==null) {
                    Flyway.configure().configuration(flyway.getConfiguration()).target("6").load().migrate();
                    var sql=new JdbcTemplate(flyway.getConfiguration().getDataSource());
                    for(UUID id:List.of(university,sponsor,otherUniversity,otherSponsor))
                        sql.update("insert into organization values (?,current_timestamp,current_timestamp,?,?, 'test','district',23,84)",id,"Fixture "+id,
                                id.equals(university)||id.equals(otherUniversity)?"UNIVERSITY":"INDUSTRY");
                    for(Role role:Role.values())
                        sql.update("insert into app_user (id,created_at,updated_at,name,phone,role,organization_id,active) values (?,current_timestamp,current_timestamp,?,?,?,?,true)",
                                actors.get(role),"Synthetic "+role,"800000002"+role.ordinal(),role.name(),role==Role.UNIVERSITY?university:role==Role.INDUSTRY?sponsor:null);
                    sql.update("insert into faculty_profile values (?,current_timestamp,current_timestamp,?,null,'Synthetic lead','Engineering','Water systems','')",lead,university);
                    var id=UUID.randomUUID();
                    sql.update("insert into challenge (id,created_at,updated_at,submitted_by_id,title,description,latitude,longitude,status,moderation_required,version) values (?,current_timestamp,current_timestamp,?,'Legacy report','Water',23,84,'PROPOSAL_CREATED',false,0)",id,actors.get(Role.CITIZEN));
                    sql.update("insert into project values (?,current_timestamp,current_timestamp,?,?,'Legacy project','Existing proposal',null,0)",legacy,id,university);
                }
                flyway.migrate();
            };
        }
    }
    @Autowired MockMvc http; @Autowired ObjectMapper json; @Autowired WorkflowService workflow;
    @Autowired ChallengeService intake; @Autowired ChallengeRepository challenges; @Autowired UserRepository users;
    @Autowired PledgeRepository pledges; @Autowired NotificationRepository notices; @Autowired ChallengeEventRepository events;
    @MockBean AiClient ai;
    UUID completed, pledgeId;
    record Result(int code, JsonNode body) {
        JsonNode expect(int expected) {assertEquals(expected,code,()->String.valueOf(body));return body;}
    }
    Result send(MockHttpServletRequestBuilder req,Role role,UUID actor,Object body) throws Exception {
        if(role!=null)req.with(jwt().jwt(j->j.subject(actor.toString())).authorities(new SimpleGrantedAuthority("ROLE_"+role)));
        if(body!=null)req.contentType("application/json").content(json.writeValueAsBytes(body));
        var r=http.perform(req).andReturn().getResponse();
        return new Result(r.getStatus(),json.readTree(r.getContentAsByteArray()));
    }
    Result send(MockHttpServletRequestBuilder req,Role role,Object body) throws Exception {return send(req,role,actors.get(role),body);}
    UUID invite() throws Exception {
        var admin=intake.actor(actors.get(Role.ADMIN));
        UUID id=intake.submit(actors.get(Role.CITIZEN),new ChallengeInput("Synthetic water sensor design","Design a water monitor",23.,84.,"Gumla",Category.WATER_SANITATION,1),null,null).id();
        for(var status:List.of(ChallengeStatus.VALIDATED,ChallengeStatus.CATEGORIZED))
            workflow.transition(id,admin,new WorkflowService.Command(status,null,null,null,null));
        action(id,Role.ADMIN,Map.of("action","INVITE","universityId",university,"sponsorId",sponsor)).expect(200);
        return id;
    }
    Result action(UUID id, Role role,Object body) throws Exception {return send(post("/api/sponsor-pilots/"+id),role,body);}
    Result estimate(UUID id) throws Exception {return action(id,Role.UNIVERSITY,Map.of("action","ESTIMATE","facultyId",lead,"amount",50000,"minutes",30,"text","Private field sampling plan"));}
    Result offer(UUID id,int amount) throws Exception {return action(id,Role.INDUSTRY,Map.of("action","OFFER","amount",amount,"text","Synthetic budget review"));}
    void assign(UUID id) {
        workflow.assign(id,intake.actor(actors.get(Role.ADMIN)),university);
        workflow.respond(id,intake.actor(actors.get(Role.UNIVERSITY)),AssignmentResponse.ACCEPTED,null);
    }
    Result project(UUID id) throws Exception {
        return send(post("/api/challenges/"+id+"/project"),Role.UNIVERSITY,
                Map.of("title","Water monitor","teamName","Sensor team","proposalText","Measure water quality at two sites","proposalMinutes",90));
    }
    List<Result> race(Callable<Result> a,Callable<Result> b) throws Exception {
        var start=new CyclicBarrier(2);
        try(var pool=Executors.newFixedThreadPool(2)) {
            var first=pool.submit(()->{start.await(10,TimeUnit.SECONDS);return a.call();});
            var second=pool.submit(()->{start.await(10,TimeUnit.SECONDS);return b.call();});
            return List.of(first.get(30,TimeUnit.SECONDS),second.get(30,TimeUnit.SECONDS));
        }
    }
    @Test @Order(1) @DirtiesContext(methodMode=DirtiesContext.MethodMode.AFTER_METHOD)
    void partialOfferProjectAndRacingConfirmations() throws Exception {
        completed=invite();
        estimate(completed).expect(200);
        assertEquals("PARTIAL",offer(completed,40000).expect(200).path("stage").asText());
        assertThrows(org.springframework.web.server.ResponseStatusException.class,()->workflow.assign(completed,intake.actor(actors.get(Role.ADMIN)),university));
        action(completed,Role.ADMIN,Map.of("action","ACCEPT_PARTIAL","text","Override")).expect(403);
        action(completed,Role.UNIVERSITY,Map.of("action","ACCEPT_PARTIAL","text","Two sites within the budget")).expect(200);
        assign(completed);
        var oldCount=events.count();
        send(post("/api/challenges/"+completed+"/project"),Role.UNIVERSITY,Map.of("title","Water","proposalText","test","teamName","Team")).expect(400);
        assertEquals(oldCount,events.count());
        var created=project(completed).expect(201);
        assertEquals(lead.toString(),created.at("/team/members/0/facultyProfileId").asText());
        var funding=Map.of("supportType","FUNDING","amount",40000,"currency","INR","description","Ordinary pledge","submissionKey",UUID.randomUUID());
        send(post("/api/projects/"+created.path("id").asText()+"/pledges"),Role.INDUSTRY,funding).expect(409);
        assertEquals(0,send(get("/api/government/analytics"),Role.GOVERNMENT,null).expect(200).path("fundingByCurrency").path("INR").asInt());
        var before=pledges.count();var timeline=events.count();
        var results=race(()->action(completed,Role.INDUSTRY,Map.of("action","CONFIRM")),()->action(completed,Role.INDUSTRY,Map.of("action","CONFIRM")));
        var view=results.getFirst().expect(200);
        assertEquals(view.path("pledgeId"),results.getLast().expect(200).path("pledgeId"));
        pledgeId=UUID.fromString(view.path("pledgeId").asText());
        assertEquals(before+1,pledges.count());assertEquals(timeline+1,events.count());
        assertEquals(40000,pledges.findById(pledgeId).orElseThrow().getAmount().intValueExact());
        assertEquals(40000,send(get("/api/government/analytics"),Role.GOVERNMENT,null).expect(200).at("/fundingByCurrency/INR").asInt());
        assertEquals(50000,new java.math.BigDecimal(view.path("estimate").asText()).intValueExact());
        var times=view.get("decisions").findValuesAsText("decidedAt").stream().map(java.time.Instant::parse).toList();
        assertEquals(times.stream().sorted().toList(),times);
        assertEquals(30,view.path("estimateMinutes").asInt());assertEquals(90,view.path("proposalMinutes").asInt());
        assertEquals(List.of("INVITE","ESTIMATE","OFFER","ACCEPT_PARTIAL","PROJECT_CREATED","CONFIRM"),
                view.get("decisions").findValuesAsText("action"));
    }
    @Test @Order(2) void reopenAndCheckScopedRecords() throws Exception {
        var view=send(get("/api/sponsor-pilots"),Role.UNIVERSITY,null).expect(200).at("/content/0");
        assertEquals(pledgeId.toString(),view.path("pledgeId").asText());
        assertEquals("Existing proposal",send(get("/api/projects/"+legacy),Role.UNIVERSITY,null).expect(200).path("proposalText").asText());
        for(Role role:List.of(Role.CITIZEN,Role.GOVERNMENT)) send(get("/api/sponsor-pilots"),role,null).expect(403);
        send(get("/api/sponsor-pilots"),null,null,null).expect(401);
        var publicDetail=send(get("/api/challenges/"+completed),null,null,null).expect(200).toString();
        assertFalse(publicDetail.contains("Private field"));assertFalse(publicDetail.contains("40000"));
        for(Role role:List.of(Role.UNIVERSITY,Role.INDUSTRY)) {
            var org=intake.actor(actors.get(role)).getOrganization();
            var foreign=new User();foreign.setRole(role);foreign.setActive(true);foreign.setName("Synthetic other");foreign.setPhone("800000003"+role.ordinal());
            var other=organizations.findById(role==Role.UNIVERSITY?otherUniversity:otherSponsor).orElseThrow();
            assertNotEquals(org.getId(),other.getId());foreign.setOrganization(other);users.save(foreign);
            assertEquals(0,send(get("/api/sponsor-pilots"),role,foreign.getId(),null).expect(200).path("totalElements").asInt());
            send(post("/api/sponsor-pilots/"+completed),role,foreign.getId(),Map.of("action",role==Role.UNIVERSITY?"ESTIMATE":"CONFIRM")).expect(403);
        }
        var recipients=notices.findAll().stream().filter(n->n.getMessage().startsWith("Sponsor pilot")).map(n->n.getRecipient().getId()).collect(java.util.stream.Collectors.toSet());
        assertEquals(Set.of(actors.get(Role.ADMIN),actors.get(Role.INDUSTRY),actors.get(Role.UNIVERSITY)),recipients);
    }
    @Autowired in.sih.platform.organization.OrganizationRepository organizations;
    @Test @Order(3) void withdrawalAndCreationSerialize() throws Exception {
        var id=invite();estimate(id).expect(200);offer(id,50000).expect(200);assign(id);
        var results=race(()->project(id),()->action(id,Role.INDUSTRY,Map.of("action","WITHDRAW","text","Funding unavailable")));
        assertTrue(List.of(List.of(201,409),List.of(409,200)).contains(results.stream().map(Result::code).toList()));
        var withdrawn=invite();estimate(withdrawn).expect(200);offer(withdrawn,50000).expect(200);assign(withdrawn);
        action(withdrawn,Role.INDUSTRY,Map.of("action","WITHDRAW","text","Funding unavailable")).expect(200);
        action(withdrawn,Role.ADMIN,Map.of("action","RELEASE")).expect(409);
        project(withdrawn).expect(409);send(post("/api/challenges/"+withdrawn+"/proposal-draft"),Role.UNIVERSITY,null).expect(409);
        workflow.genericTransition(withdrawn,intake.actor(actors.get(Role.ADMIN)),new WorkflowService.Command(ChallengeStatus.CATEGORIZED,"Recall",null,null,null));
        action(withdrawn,Role.ADMIN,Map.of("action","RELEASE")).expect(200);assign(withdrawn);
        send(post("/api/challenges/"+withdrawn+"/project"),Role.UNIVERSITY,Map.of("title","Ordinary","proposalText","Ordinary proposal","teamName","Team")).expect(201);
    }
    @Test @Order(4) void declinesAndInvalidEstimates() throws Exception {
        for(Role role:List.of(Role.UNIVERSITY,Role.INDUSTRY)) {
            var id=invite();
            action(id,Role.UNIVERSITY,Map.of("action","ESTIMATE","facultyId",lead,"amount",-1,"minutes",-1,"text","Approach")).expect(400);
            estimate(id).expect(200);
            if(role==Role.UNIVERSITY)offer(id,20000).expect(200);
            var view=action(id,role,Map.of("action","DECLINE","text","Cannot deliver the scope")).expect(200);
            assertEquals("CLOSED",view.path("stage").asText());assertTrue(view.toString().contains("Cannot deliver the scope"));
        }
    }
}
