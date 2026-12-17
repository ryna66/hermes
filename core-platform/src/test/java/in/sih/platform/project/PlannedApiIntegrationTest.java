package in.sih.platform.project;

import com.fasterxml.jackson.databind.*;
import in.sih.platform.ai.AiClient;
import in.sih.platform.challenge.*;
import in.sih.platform.user.*;
import in.sih.platform.organization.*;
import in.sih.platform.notification.*;
import in.sih.platform.pledge.*;
import in.sih.platform.workflow.*;
import java.util.*;
import java.time.*;
import org.junit.jupiter.api.*;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.security.oauth2.jwt.*;
import org.springframework.security.oauth2.jose.jws.MacAlgorithm;
import org.springframework.test.web.servlet.*;
import org.springframework.transaction.annotation.Transactional;
import static org.mockito.Mockito.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest(properties="spring.datasource.url=jdbc:h2:mem:plannedapi;MODE=PostgreSQL;DB_CLOSE_DELAY=-1")
@AutoConfigureMockMvc
@Transactional
class PlannedApiIntegrationTest {
    @Autowired MockMvc http; @Autowired ObjectMapper json; @Autowired JwtEncoder encoder;
    @Autowired UserRepository users; @Autowired ChallengeRepository challenges; @Autowired ChallengeService intake;
    @Autowired WorkflowService workflow; @Autowired FacultyProfileRepository faculty; @Autowired OrganizationRepository organizations;
    @Autowired NotificationRepository notifications; @Autowired ChallengeEventRepository events; @Autowired PledgeRepository pledges;
    @Autowired ProjectRepository projects;
    @Autowired TeamRepository teams; @Autowired TeamMemberRepository members;
    @MockBean AiClient ai;
    User user(Role r){return users.findByPhone("900000000"+r.ordinal()).orElseThrow();}
    String token(Role r){return token(user(r));}
    String token(User u){var claims=JwtClaimsSet.builder().issuer("sih-platform").subject(u.getId().toString()).issuedAt(Instant.now()).expiresAt(Instant.now().plusSeconds(300)).claim("role",u.getRole().name()).build();return "Bearer "+encoder.encode(JwtEncoderParameters.from(JwsHeader.with(MacAlgorithm.HS256).build(),claims)).getTokenValue();}

    JsonNode send(org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder request,Role role,Object body,int expected) throws Exception {
        if(role!=null)request.header("Authorization",token(role));
        if(body!=null)request.contentType("application/json").content(json.writeValueAsBytes(body));
        String out=http.perform(request).andExpect(status().is(expected)).andReturn().getResponse().getContentAsString();
        return out.isBlank()?null:json.readTree(out);
    }
    Object audio(){return Map.of("audioBase64","YQ==","mimeType","audio/wav","language","en");}
    @Test void securityAndValidation() throws Exception {
        String[] paths={"/api/users/me/challenges","/api/challenges/transcription","/api/university/inbox","/api/users","/api/organizations/me/departments/New/faculty"};
        for(String path:paths){
            var request=path.endsWith("faculty")?put(path):path.endsWith("transcription")||path.equals("/api/users")?post(path):get(path);
            send(request,null,null,401);
            request=path.endsWith("faculty")?put(path):path.endsWith("transcription")||path.equals("/api/users")?post(path):get(path);
            send(request,Role.INDUSTRY,path.endsWith("transcription")?audio():path.equals("/api/users")?Map.of("name","Admin","phone","9888888888","role","ADMIN"):path.endsWith("faculty")?List.of():null,403);
        }
        send(get(paths[0]+"?size=0"),Role.CITIZEN,null,400);
        send(get(paths[2]+"?assignmentResponse=INVALID"),Role.UNIVERSITY,null,400);
        send(post(paths[1]),Role.CITIZEN,Map.of("audioBase64","!","mimeType","audio/wav","language","en"),400);
        send(post(paths[1]),Role.CITIZEN,Map.of("audioBase64","YQ==","mimeType","text/plain","language","en"),400);
        send(post(paths[1]),Role.CITIZEN,Map.of("audioBase64",Base64.getEncoder().encodeToString(new byte[1048577]),"mimeType","audio/wav","language","en"),400);
        send(post(paths[3]),Role.ADMIN,Map.of("name","","phone","bad","role","ADMIN"),400);
        send(put(paths[4]),Role.UNIVERSITY,List.of(Map.of("name","","bio","","expertiseTags",List.of())),400);
    }
    @Test void titleOrderIsAppliedBeforePaginationAcrossReportAndProjectLists() throws Exception {
        var lists = List.of(
                Map.entry("/api/challenges", Optional.<Role>empty()),
                Map.entry("/api/users/me/challenges", Optional.of(Role.CITIZEN)),
                Map.entry("/api/university/inbox", Optional.of(Role.UNIVERSITY)),
                Map.entry("/api/industry/projects", Optional.of(Role.INDUSTRY)),
                Map.entry("/api/government/projects", Optional.of(Role.GOVERNMENT)));
        for (var list : lists) {
            List<String> titles = new ArrayList<>();
            var all = send(get(list.getKey() + "?size=100"), list.getValue().orElse(null), null, 200);
            all.get("content").forEach(item -> titles.add(item.get("title").asText()));
            titles.sort(String.CASE_INSENSITIVE_ORDER);
            assertTrue(titles.size() >= 2, list.getKey());
            for (int index = 0; index < 2; index++) {
                var page = send(get(list.getKey() + "?sort=TITLE&size=1&page=" + index), list.getValue().orElse(null), null, 200);
                assertEquals(titles.get(index), page.at("/content/0/title").asText(), list.getKey());
                assertEquals(titles.size(), page.get("totalElements").asInt(), list.getKey());
            }
        }
        send(get("/api/challenges?sort=description"), null, null, 400);
        send(get("/api/notifications?sort=TITLE"), Role.CITIZEN, null, 400);
    }

    @Test void seededUniversityCanOpenTheWorkspaceFromItsReport() throws Exception {
        var inbox = send(get("/api/university/inbox?assignmentResponse=ACCEPTED"), Role.UNIVERSITY, null, 200);
        var demo = inbox.at("/content/0");
        assertTrue(demo.path("projectId").isTextual());
        String reportPath = "/api/challenges/" + demo.path("id").asText();
        var report = send(get(reportPath), Role.UNIVERSITY, null, 200);
        assertEquals(demo.path("projectId"), report.get("projectId"));
        assertFalse(send(get(reportPath), null, null, 200).has("projectId"));
        send(get("/api/projects/" + report.path("projectId").asText()), Role.UNIVERSITY, null, 200);
    }

    @Test void transcriptionSuccessAndFallback() throws Exception {
        when(ai.transcribe(anyString(),anyString(),anyString())).thenReturn(new AiClient.Transcription("Water problem",.95));
        assertEquals("TRANSCRIBED",send(post("/api/challenges/transcription"),Role.CITIZEN,audio(),200).get("status").asText());
        when(ai.transcribe(anyString(),anyString(),anyString())).thenThrow(new IllegalStateException("down"));
        var fallback=send(post("/api/challenges/transcription"),Role.CITIZEN,audio(),200);
        assertEquals("MANUAL_ENTRY",fallback.get("status").asText());assertTrue(fallback.get("text").isNull());
        doReturn(new AiClient.Transcription("uncertain",.1)).when(ai).transcribe(anyString(),anyString(),anyString());
        assertEquals("MANUAL_ENTRY",send(post("/api/challenges/transcription"),Role.CITIZEN,audio(),200).get("status").asText());
    }
    UUID submit(){return intake.submit(user(Role.CITIZEN).getId(),new ChallengeInput("Test report","Unsafe supply",20.,77.,"Test",null,3),null,null).id();}
    @Test void nextActionTracksAcceptanceAndProjectCreationWithoutAuthorizingOtherUniversities() throws Exception {
        UUID id=submit(); User admin=user(Role.ADMIN), university=user(Role.UNIVERSITY);
        workflow.transition(id,admin,new WorkflowService.Command(ChallengeStatus.VALIDATED,null,null,null,null));
        workflow.transition(id,admin,new WorkflowService.Command(ChallengeStatus.CATEGORIZED,null,Category.HEALTH,null,null));
        workflow.assign(id,admin,university.getOrganization().getId());
        Challenge c=challenges.findById(id).orElseThrow(); c.setModerationReason("Private moderation note");
        clearInvocations(ai);
        long eventCount=events.count(), notificationCount=notifications.count();
        var pending=send(get("/api/challenges/"+id),null,null,200);
        assertEquals(3,pending.get("nextAction").size());
        assertEquals("UNIVERSITY",pending.at("/nextAction/responsibleRole").asText());
        assertTrue(pending.at("/nextAction/instruction").asText().contains("accept or decline"));
        assertEquals(c.getResponseDeadline(),Instant.parse(pending.at("/nextAction/deadline").asText()));
        for(String field:List.of("submittedBy","assignedUniversityId","assignmentResponse","moderationReason","proposalText","phone"))
            assertFalse(pending.has(field),field);
        assertFalse(pending.toString().contains("Private moderation note"));
        for(Role role:Role.values())
            assertEquals(pending.get("nextAction"),send(get("/api/challenges/"+id),role,null,200).get("nextAction"));
        var own=send(get("/api/users/me/challenges?size=100"),Role.CITIZEN,null,200);
        var inbox=send(get("/api/university/inbox?size=100"),Role.UNIVERSITY,null,200);
        assertEquals(pending.get("nextAction"),find(own,id).get("nextAction"));
        assertEquals(pending.get("nextAction"),find(inbox,id).get("nextAction"));
        assertEquals(eventCount,events.count()); assertEquals(notificationCount,notifications.count()); verifyNoInteractions(ai);

        Organization assigned=university.getOrganization();
        university.setOrganization(organizations.findAll().stream().filter(o->o.getType()==OrganizationType.UNIVERSITY&&!o.getId().equals(assigned.getId())).findFirst().orElseThrow());
        assertFalse(send(get("/api/university/inbox?size=100"),Role.UNIVERSITY,null,200).toString().contains(id.toString()));
        send(post("/api/challenges/"+id+"/assignment-response"),Role.UNIVERSITY,Map.of("response","ACCEPTED"),403);
        university.setOrganization(assigned);
        send(post("/api/challenges/"+id+"/assignment-response"),Role.UNIVERSITY,Map.of("response","ACCEPTED"),200);
        c.setResponseDeadline(Instant.now().minusSeconds(60)); c.setReassignmentRequired(true);
        var accepted=send(get("/api/challenges/"+id),null,null,200);
        assertEquals("ASSIGNED",accepted.get("status").asText());
        assertTrue(accepted.at("/nextAction/instruction").asText().contains("proposal"));
        assertTrue(accepted.at("/nextAction/deadline").isNull());
        var acceptedInbox=find(send(get("/api/university/inbox?size=100"),Role.UNIVERSITY,null,200),id);
        assertFalse(acceptedInbox.get("overdue").asBoolean());
        assertEquals(accepted.get("nextAction"),acceptedInbox.get("nextAction"));
        send(post("/api/challenges/"+id+"/project"),Role.UNIVERSITY,Map.of("title","Reviewed project","proposalText","Survey and test","teamName","Faculty team"),201);
        var project=send(get("/api/challenges/"+id),null,null,200);
        assertEquals("PROPOSAL_CREATED",project.get("status").asText());
        assertEquals("INDUSTRY",project.at("/nextAction/responsibleRole").asText());
    }

    private JsonNode find(JsonNode page,UUID id) {
        for(var row:page.get("content")) if(row.get("id").asText().equals(id.toString())) return row;
        throw new AssertionError("Report missing from page: "+id);
    }

    @Test void expiredAndMergedGuidanceAgreeAcrossResponsesAndDoNotMutateTheReport() throws Exception {
        UUID id=submit(); Challenge c=challenges.findById(id).orElseThrow();
        c.setStatus(ChallengeStatus.ASSIGNED); c.setAssignedUniversity(user(Role.UNIVERSITY).getOrganization());
        c.setAssignmentResponse(AssignmentResponse.PENDING); c.setResponseDeadline(Instant.now().minusSeconds(60));
        c.setReassignmentRequired(false);
        long eventCount=events.count(), notificationCount=notifications.count();
        var detail=send(get("/api/challenges/"+id),null,null,200);
        var inbox=find(send(get("/api/university/inbox?size=100"),Role.UNIVERSITY,null,200),id);
        assertEquals("ADMIN",detail.at("/nextAction/responsibleRole").asText());
        assertEquals(detail.get("nextAction"),inbox.get("nextAction")); assertTrue(inbox.get("overdue").asBoolean());
        assertFalse(c.getReassignmentRequired());
        c.setDuplicateOf(challenges.findById(submit()).orElseThrow());
        c.setAssignedUniversity(null);
        send(get("/api/challenges/"+id),null,null,404);
        var merged=send(get("/api/challenges/"+id),Role.CITIZEN,null,200);
        assertTrue(merged.at("/nextAction/responsibleRole").isNull());
        assertTrue(merged.at("/nextAction/deadline").isNull());
        assertTrue(merged.at("/nextAction/instruction").asText().contains("original report"));
        var ownMerged=find(send(get("/api/users/me/challenges?size=100"),Role.CITIZEN,null,200),id);
        assertTrue(ownMerged.path("merged").asBoolean());
        assertEquals(merged.get("nextAction"),ownMerged.get("nextAction"));
        assertEquals(eventCount+1,events.count()); assertEquals(notificationCount+2,notifications.count());
    }
    @Test void ownIncludesPendingRejectedAndTimelineIsSanitized() throws Exception {
        UUID id=submit();
        assertTrue(send(get("/api/users/me/challenges"),Role.CITIZEN,null,200).toString().contains(id.toString()));
        workflow.transition(id,user(Role.ADMIN),new WorkflowService.Command(ChallengeStatus.REJECTED,"Outside scope",null,null,null));
        var own=send(get("/api/users/me/challenges"),Role.CITIZEN,null,200);
        assertTrue(own.toString().contains("Outside scope"));assertFalse(own.toString().contains("aiStatus"));
        send(get("/api/challenges/"+id),null,null,404);
        var detail=send(get("/api/challenges/"+id),Role.CITIZEN,null,200);
        for(var event:detail.get("timeline")){assertEquals(3,event.size());assertFalse(event.has("actorId"));assertFalse(event.has("reason"));}
        User citizen=user(Role.CITIZEN);citizen.setPhone("9999999999");users.flush();
        User other=new User();other.setPhone("9000000000");other.setName("Other");other.setRole(Role.CITIZEN);other.setActive(true);users.saveAndFlush(other);
        assertFalse(send(get("/api/users/me/challenges"),Role.CITIZEN,null,200).toString().contains(id.toString()));
    }
    @Test void departmentPublicAndReplacementScopeAndReferences() throws Exception {
        UUID org=user(Role.UNIVERSITY).getOrganization().getId();String path="/api/organizations/me/departments/New/faculty";
        var body=List.of(Map.of("name","New Faculty","bio","Water","expertiseTags",List.of("water")));
        var created=send(put(path),Role.UNIVERSITY,body,200);UUID id=UUID.fromString(created.get(0).get("id").asText());
        var publicView=send(get("/api/organizations/"+org+"/departments"),null,null,200);
        assertFalse(publicView.toString().contains("email"));assertFalse(publicView.toString().contains("user"));
        send(get("/api/organizations/invalid/departments"),null,null,400);
        send(get("/api/organizations/"+user(Role.INDUSTRY).getOrganization().getId()+"/departments"),null,null,404);
        var f=faculty.findById(id).orElseThrow();f.setUser(user(Role.UNIVERSITY));
        send(put(path),Role.UNIVERSITY,List.of(),409);f.setUser(null);
        send(put(path),Role.UNIVERSITY,List.of(Map.of("id",id,"name","Updated","bio","New","expertiseTags",List.of("health"))),200);
        var foreign=faculty.findAll().stream().filter(x->!x.getOrganization().getId().equals(org)).findFirst().orElseThrow();
        send(put(path),Role.UNIVERSITY,List.of(Map.of("id",foreign.getId(),"name","Foreign","bio","","expertiseTags",List.of())),403);
        Project project=new Project();project.setChallenge(challenges.findById(submit()).orElseThrow());project.setUniversity(user(Role.UNIVERSITY).getOrganization());project.setTitle("Project");project.setProposalText("Proposal");projects.save(project);
        Team team=new Team();team.setProject(project);team.setName("Team");teams.save(team);
        TeamMember member=new TeamMember();member.setTeam(team);member.setFacultyProfile(f);member.setRole(TeamRole.LEAD);members.saveAndFlush(member);
        var conflict=send(put(path),Role.UNIVERSITY,List.of(),409);assertTrue(conflict.toString().contains("Updated"));
        members.delete(member);members.flush();
        send(put(path),Role.UNIVERSITY,List.of(),200);assertFalse(faculty.existsById(id));
    }
    @Test void provisioningAndInboxScope() throws Exception {
        UUID org=user(Role.UNIVERSITY).getOrganization().getId();
        Object account=Map.of("name","New account","phone","9876543210","role","UNIVERSITY","organizationId",org);
        var response=send(post("/api/users"),Role.ADMIN,account,201);assertFalse(response.has("phone"));
        send(post("/api/users"),Role.ADMIN,account,409);
        send(post("/api/users"),Role.ADMIN,Map.of("name","Wrong","phone","9876543211","role","INDUSTRY","organizationId",org),400);
        UUID id=submit();Challenge c=challenges.findById(id).orElseThrow();c.setAssignedUniversity(user(Role.UNIVERSITY).getOrganization());c.setAssignmentResponse(AssignmentResponse.PENDING);c.setResponseDeadline(Instant.now().minusSeconds(1));
        var inbox=send(get("/api/university/inbox?assignmentResponse=PENDING"),Role.UNIVERSITY,null,200);
        assertTrue(inbox.toString().contains(id.toString()));assertTrue(inbox.get("content").get(0).get("overdue").asBoolean());
        user(Role.UNIVERSITY).setOrganization(organizations.findAll().stream().filter(o->o.getType()==OrganizationType.UNIVERSITY&&!o.getId().equals(org)).findFirst().orElseThrow());
        assertFalse(send(get("/api/university/inbox"),Role.UNIVERSITY,null,200).toString().contains(id.toString()));
    }
    @Test void directoriesRequireTheirRolesAndPageResults() throws Exception {
        var paths=Map.of("/api/government/projects",Role.GOVERNMENT,"/api/admin/organizations?type=INDUSTRY",Role.ADMIN,
                         "/api/university/departments",Role.UNIVERSITY);
        for (var entry:paths.entrySet()) {
            send(get(entry.getKey()),null,null,401);
            for (Role role:Role.values()) send(get(entry.getKey()),role,null,role==entry.getValue()?200:403);
        }
        var options=send(get("/api/admin/organizations?type=INDUSTRY&size=1"),Role.ADMIN,null,200);
        assertEquals(1,options.get("content").size());
        var first=options.at("/content/0");
        assertEquals(2,first.size());
        assertEquals(OrganizationType.INDUSTRY,organizations.findById(UUID.fromString(first.get("id").asText())).orElseThrow().getType());
        assertFalse(send(get("/api/admin/organizations?type=INDUSTRY&size=1&page=1"),Role.ADMIN,null,200).toString().contains(first.get("id").asText()));
        assertEquals(0,send(get("/api/admin/organizations?type=INDUSTRY&page=100"),Role.ADMIN,null,200).get("content").size());
        var entry=send(get("/api/government/projects?size=1"),Role.GOVERNMENT,null,200).at("/content/0");
        assertEquals(3,entry.size());
        assertEquals(entry.get("title"),send(get("/api/projects/"+entry.get("id").asText()),Role.GOVERNMENT,null,200).get("title"));
        assertEquals(0,send(get("/api/government/projects?page=100"),Role.GOVERNMENT,null,200).get("content").size());
    }

    @Test void ownFacultyAndDistrictDrillDown() throws Exception {
        UUID org=user(Role.UNIVERSITY).getOrganization().getId();
        assertEquals(org.toString(),send(get("/api/users/me"),Role.UNIVERSITY,null,200).get("organizationId").asText());
        assertTrue(send(get("/api/users/me"),Role.CITIZEN,null,200).get("organizationId").isNull());
        var own=send(get("/api/university/departments"),Role.UNIVERSITY,null,200);
        for(var f:faculty.findAll()) {
            if(org.equals(f.getOrganization().getId())) {
                assertTrue(own.toString().contains(f.getId().toString()));
                assertTrue(own.toString().contains(f.getEmail()));
            } else assertFalse(own.toString().contains(f.getId().toString()));
        }
        UUID original=submit(),duplicate=submit();
        workflow.transition(original,user(Role.ADMIN),new WorkflowService.Command(ChallengeStatus.VALIDATED,null,null,null,null));
        send(post("/api/admin/challenges/"+duplicate+"/merge"),Role.ADMIN,Map.of("originalId",original),200);
        var district=send(get("/api/government/analytics"),Role.GOVERNMENT,null,200);
        assertEquals(2,district.at("/byDistrict/Test").asInt());
        assertEquals(1,district.at("/uniqueIncidentsByDistrict/Test").asInt());
        var reports=send(get("/api/challenges?district=Test&uncategorized=true"),null,null,200);
        assertEquals(1,reports.get("totalElements").asInt());
        assertEquals(original.toString(),reports.at("/content/0/id").asText());
        challenges.findById(original).orElseThrow().setCategory(Category.HEALTH);
        assertEquals(0,send(get("/api/challenges?district=Test&uncategorized=true"),null,null,200).path("totalElements").asInt());
        send(get("/api/challenges?category=HEALTH&uncategorized=true"),null,null,400);
    }

    @Test void frontendContracts() throws Exception {
        var docs=send(get("/v3/api-docs"),null,null,200);
        assertEquals("bearer",docs.path("components").path("securitySchemes").path("bearerAuth").path("scheme").asText());
        http.perform(options("/api/users/me").header("Origin","http://localhost:5173").header("Access-Control-Request-Method","GET").header("Access-Control-Request-Headers","Authorization")).andExpect(status().isOk()).andExpect(header().string("Access-Control-Allow-Origin","http://localhost:5173"));
        http.perform(options("/api/users/me").header("Origin","https://other.example").header("Access-Control-Request-Method","GET")).andExpect(status().isForbidden());
        for(var error:List.of(send(get("/api/users/me"),null,null,401),send(get("/api/university/inbox"),Role.CITIZEN,null,403),send(get("/api/users/me/challenges?size=0"),Role.CITIZEN,null,400))) {
            assertTrue(error.has("timestamp"));assertTrue(error.has("status"));assertTrue(error.has("code"));assertTrue(error.has("message"));assertTrue(error.has("path"));assertFalse(error.has("trace"));
        }
        UUID id=submit();
        send(get("/api/challenges/"+id),null,null,404);
        assertEquals(2,send(get("/api/challenges/"+id),Role.ADMIN,null,200).path("allowedTransitions").size());
        assertEquals(0,send(get("/api/challenges/"+id),Role.CITIZEN,null,200).path("allowedTransitions").size());
        long before=send(get("/api/government/analytics"),Role.GOVERNMENT,null,200).path("uniqueIncidents").asLong();
        UUID duplicate=submit();challenges.findById(duplicate).orElseThrow().setDuplicateOf(challenges.findById(id).orElseThrow());
        assertEquals(before,send(get("/api/government/analytics"),Role.GOVERNMENT,null,200).path("uniqueIncidents").asLong());
    }
}
