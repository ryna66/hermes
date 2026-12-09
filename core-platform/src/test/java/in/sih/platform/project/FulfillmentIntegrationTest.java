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

@SpringBootTest(properties={"spring.datasource.url=${WORKFLOW_PG_URL:jdbc:h2:mem:fulfillment;MODE=PostgreSQL;DB_CLOSE_DELAY=-1}",
        "spring.datasource.username=${PILOT_DB_USER:sa}","spring.datasource.password=${POSTGRES_PASSWORD:}",
        "spring.datasource.driver-class-name=${PILOT_DRIVER:org.h2.Driver}"})
@AutoConfigureMockMvc @TestInstance(TestInstance.Lifecycle.PER_CLASS) @TestMethodOrder(MethodOrderer.OrderAnnotation.class)
class FulfillmentIntegrationTest {
    static final UUID university=UUID.randomUUID(), sponsor=UUID.randomUUID(), lead=UUID.randomUUID(),
            otherUniversity=UUID.randomUUID(),otherSponsor=UUID.randomUUID(),legacy=UUID.randomUUID();
    static final UUID oldFunds=UUID.randomUUID(),oldEquipment=UUID.randomUUID(),legacyChallenge=UUID.randomUUID();
    static final Map<Role,UUID> actors=new EnumMap<>(Role.class);
    static { for(Role role:Role.values()) actors.put(role,UUID.randomUUID()); }
    @TestConfiguration static class Upgrade {
        @Bean FlywayMigrationStrategy pilotUpgrade() {
            return flyway->{
                if(flyway.info().current()==null) {
                    Flyway.configure().configuration(flyway.getConfiguration()).target("7").load().migrate();
                    var sql=new JdbcTemplate(flyway.getConfiguration().getDataSource());
                    for(UUID id:List.of(university,sponsor,otherUniversity,otherSponsor))
                        sql.update("insert into organization values (?,current_timestamp,current_timestamp,?,?, 'test','district',23,84)",id,"Fixture "+id,
                                id.equals(university)||id.equals(otherUniversity)?"UNIVERSITY":"INDUSTRY");
                    for(Role role:Role.values())
                        sql.update("insert into app_user (id,created_at,updated_at,name,phone,role,organization_id,active) values (?,current_timestamp,current_timestamp,?,?,?,?,true)",
                                actors.get(role),"Synthetic "+role,"800000002"+role.ordinal(),role.name(),role==Role.UNIVERSITY?university:role==Role.INDUSTRY?sponsor:null);
                    sql.update("insert into faculty_profile values (?,current_timestamp,current_timestamp,?,null,'Synthetic lead','Engineering','Water systems','')",lead,university);
                    sql.update("insert into challenge (id,created_at,updated_at,submitted_by_id,title,description,latitude,longitude,status,moderation_required,version) values (?,current_timestamp,current_timestamp,?,'Legacy report','Water',23,84,'PROPOSAL_CREATED',false,0)",legacyChallenge,actors.get(Role.CITIZEN));
                    sql.update("insert into project values (?,current_timestamp,current_timestamp,?,?,'Legacy project','Existing proposal',null,0)",legacy,legacyChallenge,university);
                    for(UUID pledge:List.of(oldFunds,oldEquipment))
                        sql.update("insert into pledge (id,created_at,project_id,industry_organization_id,created_by_id,support_type,amount,currency,description) values (?,current_timestamp,?,?,?,?,?,?,?)",
                            pledge,legacy,sponsor,actors.get(Role.INDUSTRY),pledge.equals(oldFunds)?"FUNDING":"EQUIPMENT",
                            pledge.equals(oldFunds)?100:null,pledge.equals(oldFunds)?"USD":null,"V7 pledge");


                }
                flyway.migrate();
            };
        }
    }
    @Autowired MockMvc http; @Autowired ObjectMapper json; @Autowired WorkflowService workflow;
    @Autowired ChallengeService intake; @Autowired ChallengeRepository challenges; @Autowired UserRepository users;
    @Autowired PledgeRepository pledges; @Autowired NotificationRepository notices; @Autowired ChallengeEventRepository events;
    @MockBean AiClient ai;
    @Autowired in.sih.platform.pledge.PledgeEntryRepository entries;
    @Autowired in.sih.platform.organization.OrganizationRepository organizations;
    UUID completed, pledgeId,delivery,retryKey,retryPledge;long retryRows,retryNotices,retryEvents;
    UUID pledge(String type) throws Exception {
        return UUID.fromString(send(post("/api/projects/"+legacy+"/pledges"),Role.INDUSTRY,
            type.equals("FUNDING") ? Map.of("supportType",type,"description","Synthetic funds","amount","40000.00","currency","INR","submissionKey",UUID.randomUUID()) :
            Map.of("supportType",type,"description","Sensors","submissionKey",UUID.randomUUID())).expect(201).path("id").asText());
    }
    Result entry(UUID pledge,UUID parent,String amount,UUID key) throws Exception {
        return send(post("/api/pledges/"+pledge+"/deliveries"+(parent==null?"":"/"+parent+"/receipts")),parent==null?Role.INDUSTRY:Role.UNIVERSITY,Map.of("value",amount,"submissionKey",key));
    }
    JsonNode summary(UUID pledge) throws Exception {
        for(var p:send(get("/api/projects/"+legacy+"/pledges"),Role.GOVERNMENT,null).expect(200).get("content"))
            if(p.path("id").asText().equals(pledge.toString()))return p;
        throw new AssertionError("Missing pledge");
    }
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
    List<Result> race(Callable<Result> a,Callable<Result> b) throws Exception {
        var start=new CyclicBarrier(2);
        try(var pool=Executors.newFixedThreadPool(2)) {
            var first=pool.submit(()->{start.await(10,TimeUnit.SECONDS);return a.call();});
            var second=pool.submit(()->{start.await(10,TimeUnit.SECONDS);return b.call();});
            return List.of(first.get(30,TimeUnit.SECONDS),second.get(30,TimeUnit.SECONDS));
        }
    }
    @Test @Order(1) @DirtiesContext(methodMode=DirtiesContext.MethodMode.AFTER_METHOD)
    void partialReceiptsAndDurableTotals() throws Exception {
        assertEquals("100.00",summary(oldFunds).path("promised").asText());
        assertTrue(summary(oldEquipment).path("promised").isNull());
        pledgeId=pledge("FUNDING");
        long count=pledges.count(), eventCount=events.count();
        var key=UUID.randomUUID();
        var first=entry(pledgeId,null,"15000",key).expect(200);
        delivery=UUID.fromString(first.path("id").asText());
        assertEquals(first.path("id"),entry(pledgeId,null,"15000.00",key).expect(200).path("id"));
        entry(pledgeId,null,"14000",key).expect(409);
        entry(pledgeId,delivery,"12000",UUID.randomUUID()).expect(200);
        var row=summary(pledgeId);
        assertEquals("40000.00",row.path("promised").asText());
        assertEquals("15000.00",row.path("delivered").asText());
        assertEquals("12000.00",row.path("received").asText());
        assertEquals("25000.00",row.path("remaining").asText());
        assertEquals("3000.00",row.path("awaitingReceipt").asText());
        assertEquals("25000.00",row.path("remaining").asText());
        assertEquals("3000.00",row.path("awaitingReceipt").asText());
        entry(pledgeId,delivery,"3000",UUID.randomUUID()).expect(200);
        entry(pledgeId,delivery,"0.01",UUID.randomUUID()).expect(409);
        entry(pledgeId,null,"25000.01",UUID.randomUUID()).expect(409);
        entry(pledgeId,null,"-1",UUID.randomUUID()).expect(400);
        assertEquals(count,pledges.count());assertEquals(eventCount,events.count());
    }
    @Test @Order(2) void reopenAndRaceRemainingDeliveryAndReceipt() throws Exception {
        assertEquals("15000.00",summary(pledgeId).path("received").asText());
        var result=race(()->entry(pledgeId,null,"25000",UUID.randomUUID()),()->entry(pledgeId,null,"25000",UUID.randomUUID()));
        assertEquals(List.of(200,409),result.stream().map(Result::code).sorted().toList());
        var id=UUID.fromString(result.stream().filter(r->r.code()==200).findFirst().orElseThrow().body().path("id").asText());
        var key=UUID.randomUUID();
        var receipts=race(()->entry(pledgeId,id,"25000",key),()->entry(pledgeId,id,"25000",key));
        assertEquals(receipts.getFirst().expect(200).path("id"),receipts.getLast().expect(200).path("id"));
        assertEquals("40000.00",summary(pledgeId).path("received").asText());
        var second=pledge("FUNDING");
        var secondDelivery=UUID.fromString(entry(second,null,"1",UUID.randomUUID()).expect(200).path("id").asText());
        var receiptsRace=race(()->entry(second,secondDelivery,"1",UUID.randomUUID()),()->entry(second,secondDelivery,"1",UUID.randomUUID()));
        assertEquals(List.of(200,409),receiptsRace.stream().map(Result::code).sorted().toList());
    }
    @Test @Order(3) void legacyMeasureQuantityAndPermissions() throws Exception {
        assertEquals("USD",summary(oldFunds).path("unit").asText());
        assertEquals("0",summary(oldFunds).path("received").asText());
        assertTrue(summary(oldEquipment).path("promised").isNull());
        UUID equipment=pledge("EQUIPMENT");
        assertTrue(summary(equipment).path("promised").isNull());
        entry(equipment,null,"4",UUID.randomUUID()).expect(409);
        send(put("/api/pledges/"+equipment+"/measure"),Role.INDUSTRY,Map.of("quantity","10","unit","sensors")).expect(200);
        send(put("/api/pledges/"+equipment+"/measure"),Role.INDUSTRY,Map.of("quantity","20","unit","sensors")).expect(409);
        var d=UUID.fromString(entry(equipment,null,"4",UUID.randomUUID()).expect(200).path("id").asText());
        entry(equipment,d,"3",UUID.randomUUID()).expect(200);
        entry(pledgeId,d,"1",UUID.randomUUID()).expect(409);
        assertEquals("3.00",summary(equipment).path("received").asText());
        for(Role role:List.of(Role.UNIVERSITY,Role.INDUSTRY)) {
            var foreign=new User();foreign.setRole(role);foreign.setActive(true);foreign.setName("Other "+role);foreign.setPhone("800000004"+role.ordinal());
            foreign.setOrganization(organizations.findById(role==Role.UNIVERSITY?otherUniversity:otherSponsor).orElseThrow());users.save(foreign);
            send(get("/api/pledges/"+equipment+"/entries"),role,foreign.getId(),null).expect(403);
            var path="/api/pledges/"+equipment+"/deliveries"+(role==Role.UNIVERSITY?"/"+d+"/receipts":"");
            send(post(path),role,foreign.getId(),Map.of("submissionKey",UUID.randomUUID(),"value","1")).expect(403);
        }
        for(Role role:List.of(Role.CITIZEN,Role.GOVERNMENT,Role.UNIVERSITY))
            send(post("/api/pledges/"+equipment+"/deliveries"),role,Map.of("value","1","submissionKey",UUID.randomUUID())).expect(403);
        for(Role role:List.of(Role.CITIZEN,Role.INDUSTRY,Role.GOVERNMENT))
            send(post("/api/pledges/"+equipment+"/deliveries/"+d+"/receipts"),role,Map.of("value","1","submissionKey",UUID.randomUUID())).expect(403);
        send(get("/api/pledges/"+equipment+"/entries"),null,null,null).expect(401);
        assertFalse(send(get("/api/challenges/"+legacyChallenge),null,null,null).expect(200).toString().contains("received"));
    }
    Result ordinary(UUID key,String amount,String description) throws Exception {
        return send(post("/api/projects/"+legacy+"/pledges"),Role.INDUSTRY,
            Map.of("supportType","FUNDING","amount",amount,"currency","INR","description",description,"submissionKey",key));
    }
    @Test @Order(4) @DirtiesContext(methodMode=DirtiesContext.MethodMode.AFTER_METHOD)
    void ordinaryPledgeLostResponseRaceAndScopedKeys() throws Exception {
        assertNull(pledges.findById(oldFunds).orElseThrow().getSubmissionKey());
        retryKey=UUID.randomUUID();long before=pledges.count(), noticesBefore=notices.count(), eventsBefore=events.count();
        var fundingBefore=send(get("/api/government/analytics"),Role.GOVERNMENT,null).expect(200).path("fundingByCurrency").path("INR").decimalValue();
        var raced=race(()->ordinary(retryKey,"125.0","  Retry funding  "),
                       ()->ordinary(retryKey,"125.00","Retry funding"));
        assertEquals(List.of(200,201),raced.stream().map(Result::code).sorted().toList());
        retryPledge=UUID.fromString(raced.getFirst().body().path("id").asText());
        assertEquals(raced.getFirst().body().path("id"),raced.getLast().body().path("id"));
        assertEquals(before+1,pledges.count());assertEquals(noticesBefore+3,notices.count());assertEquals(eventsBefore,events.count());
        var fundingAfter=send(get("/api/government/analytics"),Role.GOVERNMENT,null).expect(200).path("fundingByCurrency").path("INR").decimalValue();
        assertEquals(0,fundingBefore.add(new java.math.BigDecimal("125")).compareTo(fundingAfter));
        ordinary(retryKey,"125","Changed funding").expect(409);
        ordinary(retryKey,"126","Retry funding").expect(409);
        assertEquals(retryPledge,UUID.fromString(ordinary(retryKey,"125.00"," Retry funding ").expect(200).path("id").asText()));
        var second=ordinary(UUID.randomUUID(),"25","Additional support").expect(201);
        assertNotEquals(retryPledge,UUID.fromString(second.path("id").asText()));
        var foreign=new User();foreign.setRole(Role.INDUSTRY);foreign.setActive(true);foreign.setName("Second sponsor");foreign.setPhone("8000000099");
        foreign.setOrganization(organizations.findById(otherSponsor).orElseThrow());users.saveAndFlush(foreign);
        var scoped=send(post("/api/projects/"+legacy+"/pledges"),Role.INDUSTRY,foreign.getId(),
            Map.of("supportType","FUNDING","amount","5","currency","INR","description","Second sponsor","submissionKey",retryKey)).expect(201);
        assertNotEquals(retryPledge,UUID.fromString(scoped.path("id").asText()));
        assertEquals(otherSponsor.toString(),scoped.path("industryOrganizationId").asText());
        send(post("/api/projects/"+legacy+"/pledges"),Role.INDUSTRY,Map.of("supportType","MENTORSHIP","description","No key")).expect(400);
        retryRows=pledges.count();retryNotices=notices.count();retryEvents=events.count();
    }
    @Test @Order(5) void replaySurvivesFreshContext() throws Exception {
        assertEquals(retryRows,pledges.count());assertEquals(retryNotices,notices.count());assertEquals(retryEvents,events.count());
        assertEquals(retryPledge,UUID.fromString(ordinary(retryKey,"125.00","Retry funding").expect(200).path("id").asText()));
        assertEquals(retryRows,pledges.count());assertEquals(retryNotices,notices.count());assertEquals(retryEvents,events.count());
    }
}
