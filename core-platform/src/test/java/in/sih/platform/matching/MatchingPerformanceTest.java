package in.sih.platform.matching;

import in.sih.platform.ai.AiClient;
import in.sih.platform.analytics.AnalyticsService;
import in.sih.platform.challenge.*;
import in.sih.platform.config.ListOrder;
import in.sih.platform.notification.NotificationRepository;
import in.sih.platform.project.*;
import in.sih.platform.user.*;
import jakarta.persistence.EntityManager;
import org.hibernate.SessionFactory;
import org.hibernate.stat.Statistics;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.test.context.*;
import org.springframework.transaction.annotation.Transactional;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.Supplier;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

@SpringBootTest(properties={"spring.datasource.url=jdbc:h2:mem:matching_perf;MODE=PostgreSQL;DB_CLOSE_DELAY=-1",
    "spring.jpa.properties.hibernate.generate_statistics=true","logging.level.org.hibernate.engine.internal.StatisticalLoggingSessionEventListener=OFF",
    "workflow.deadline-check-interval=3600000","ai.ranking-embedding-budget=500ms"})
@ActiveProfiles("dev")
@Transactional
class MatchingPerformanceTest extends MatchingTestDatabase {
    @Autowired EntityManager em;
    @Autowired GeoService geo;
    @Autowired VectorSupport vectors;
    @Autowired MatchingService matching;
    @Autowired DuplicateService duplicates;
    @Autowired AssignmentDeadlineJob deadlines;
    @Autowired ChallengeRepository challenges;
    @Autowired CollaborationService collaboration;
    @Autowired AnalyticsService analytics;
    @Autowired UserRepository users;
    @Autowired NotificationRepository notices;
    @Autowired FacultyProfileRepository faculty;
    @MockBean AiClient ai;
    final AtomicInteger calls=new AtomicInteger();
    long sql,loaded;
    private <T> T measure(String label,Supplier<T> action) {
        em.flush(); em.clear();
        Statistics stats=em.getEntityManagerFactory().unwrap(SessionFactory.class).getStatistics();
        stats.clear(); calls.set(0);
        long start=System.nanoTime();
        T value=action.get();
        em.flush();
        sql=stats.getPrepareStatementCount(); loaded=stats.getEntityLoadCount();
        System.out.printf(Locale.ROOT,"PERF %-12s sql=%d entities=%d embed=%d ms=%.3f%n",
                label,sql,loaded,calls.get(),(System.nanoTime()-start)/1e6);
        return value;
    }
    @Test void seededReadPaths() {
        when(ai.embed(anyString())).thenAnswer(i->{calls.incrementAndGet();return new AiClient.Embedding(new float[]{1,0},"bench",2,1);});
        var reports=challenges.findAll(org.springframework.data.domain.Sort.by("createdAt","id"));
        assertThat(reports).hasSize(20);
        var original=reports.getFirst(); var source=reports.get(10);
        for(var c:List.of(source,original)){c.setEmbeddingText("[1,0]");c.setEmbeddingModel("bench");}
        source.setResponseDeadline(Instant.EPOCH);
        User industry=users.findWithOrganizationById(users.findByPhone("9000000003").orElseThrow().getId()).orElseThrow();
        long before=notices.count();

        var page=measure("discovery",()->collaboration.matched(industry,2,2));
        assertThat(sql).as("page and count queries").isEqualTo(2);
        assertThat(em.getEntityManagerFactory().unwrap(SessionFactory.class).getStatistics()
                .getEntityStatistics(Project.class.getName()).getLoadCount()).isEqualTo(2);
        assertThat(page.getTotalElements()).isEqualTo(8);
        assertThat(page.getContent()).hasSize(2).allMatch(p->p.proposalText()==null && !p.milestones().isEmpty());
        var dashboard=measure("analytics",analytics::dashboard);
        assertThat(sql).isEqualTo(3);
        assertThat(loaded).isZero();
        assertThat(dashboard.resolved()).isEqualTo(2);
        assertThat(dashboard.rejected()).isOne();
        assertThat(dashboard.byDistrict()).hasSize(10).allSatisfy((k,v)->assertThat(v).isEqualTo(2));
        assertThat(dashboard.stageSamples().get("SUBMITTED")).isEqualTo(15);
        assertThat(dashboard.uniqueIncidents()).isEqualTo(19);
        assertThat(dashboard.open()).isEqualTo(17);
        assertThat(dashboard.fundingByCurrency().get("INR")).isEqualByComparingTo("75000");
        var near=measure("duplicates",()->duplicates.candidates(source));
        assertThat(loaded).isOne();
        assertThat(near).extracting(DuplicateService.Candidate::id).containsExactly(original.getId());
        var rank=measure("rank-cold",()->matching.rank(source));
        assertThat(rank).extracting(MatchingService.UniversityMatch::name).containsExactly(
                "Eastwind College of Engineering","Silverleaf University of Science","Pinehill School of Public Innovation",
                "University 1","Bluecrest University of Applied Futures","Cedarfield Institute of Design",
                "Riverbend Institute of Technology","Meadowgate University","Suntrail University of Technology",
                "Stonebridge Institute of Community Studies");
        assertThat(measure("rank-repeat",()->matching.rank(source))).isEqualTo(rank);
        assertThat(sql).isEqualTo(4);
        assertThat(calls.get()).isZero();
        measure("deadline",()->{deadlines.flagOverdue();return null;});
        measure("deadline-idle",()->{deadlines.flagOverdue();return null;});
        assertThat(loaded).isZero();
        assertThat(notices.count()).isEqualTo(before+3);
    }

    @Test void discoveryPagesProjectsBeforeJoiningTheirMilestones() {
        var u=users.findByPhone("9000000003").orElseThrow();
        var page=collaboration.matched(u,2,2);
        var p=em.find(Project.class,page.getContent().getFirst().id());
        var extra=new Milestone();extra.setProject(p);extra.setTitle("Second checkpoint");extra.setDescription("Inspection");
        extra.setDueDate(java.time.LocalDate.of(2030,1,1));extra.setStatus(MilestoneStatus.PENDING);em.persist(extra);
        var repeated=collaboration.matched(u,2,2);
        assertThat(repeated.getContent()).extracting(CollaborationService.View::id)
                .containsExactlyElementsOf(page.map(CollaborationService.View::id).getContent());
        assertThat(repeated.getContent().getFirst().milestones()).hasSize(2);
        var empty=collaboration.matched(u,10,2);
        assertThat(empty.getContent()).isEmpty();
        assertThat(empty.getTotalElements()).isEqualTo(8);
    }

    @Test void supportDiscoveryAppliesSortBeforeSelectingProjects() {
        var industry = users.findByPhone("9000000003").orElseThrow();
        var byTitle = collaboration.matched(industry, 0, 100, ListOrder.OLDEST)
                .map(CollaborationService.View::title).getContent().stream().sorted(String.CASE_INSENSITIVE_ORDER).toList();
        assertThat(collaboration.matched(industry, 0, 3, ListOrder.TITLE).map(CollaborationService.View::title).getContent())
                .containsExactlyElementsOf(byTitle.subList(0, 3));
        assertThat(collaboration.matched(industry, 1, 3, ListOrder.TITLE).map(CollaborationService.View::title).getContent())
                .containsExactlyElementsOf(byTitle.subList(3, 6));
        var recent = collaboration.matched(industry, 0, 2, ListOrder.NEWEST).map(CollaborationService.View::id).getContent();
        var earliest = collaboration.matched(industry, 0, 2, ListOrder.OLDEST).map(CollaborationService.View::id).getContent();
        assertThat(recent).doesNotContainAnyElementsOf(earliest);
    }

    @Test void expertiseModelDimensionsAndOutage() {
        var source=challenges.findAll().getFirst();
        var model="cache-refresh";
        source.setEmbeddingModel(model); source.setEmbeddingText("[1,0]");
        when(ai.embed(anyString())).thenReturn(new AiClient.Embedding(new float[]{1,0},model,2,1));
        matching.rank(source);
        clearInvocations(ai);
        var edited=faculty.findAll().getFirst();
        edited.getExpertiseTags().add("new expertise");
        matching.rank(source);
        verify(ai,times(1)).embed(contains("new expertise"));
        verifyNoMoreInteractions(ai);
        source.setEmbeddingModel("updated");
        // The old provider response must not be reused under the new model key.
        var incompatible=matching.rank(source);
        assertRulesOnly(incompatible);
        when(ai.embed(anyString())).thenReturn(new AiClient.Embedding(new float[]{1,0},"updated",2,1));
        assertThat(matching.rank(source)).allMatch(u->u.faculty().getFirst().reasons().getFirst().startsWith("Embedding similarity"));
        source.setEmbeddingText("[1,0,0]");
        assertRulesOnly(matching.rank(source)); // same model label, wrong output dimensions
        when(ai.embed(anyString())).thenThrow(new IllegalStateException("unavailable"));
        clearInvocations(ai);
        assertRulesOnly(matching.rank(source));
        verify(ai,times(1)).embed(anyString());
        doReturn(new AiClient.Embedding(new float[]{1,0,0},"updated",3,1)).when(ai).embed(anyString());
        assertThat(matching.rank(source)).allMatch(u->u.faculty().getFirst().reasons().getFirst().startsWith("Embedding similarity"));
    }

    @Test void slowSuccessfulEmbeddingExhaustsBudgetButKeepsRulesAndCache() throws Exception {
        var source=challenges.findAll().getFirst();
        source.setEmbeddingModel("slow-budget"); source.setEmbeddingText("[1,0]");
        when(ai.embed(anyString())).thenAnswer(invocation -> {
            calls.incrementAndGet();
            Thread.sleep(650);
            return new AiClient.Embedding(new float[]{1,0},"slow-budget",2,1);
        });
        var ranked=measure("rank-slow",()->matching.rank(source));
        assertThat(ranked).hasSize(10);
        assertThat(ranked.stream().flatMap(u->u.faculty().stream())).hasSize(30);
        assertThat(calls.get()).isEqualTo(1);
        assertThat(ranked.stream().flatMap(u->u.faculty().stream()).map(f->f.reasons().getFirst()))
                .anyMatch(r->r.startsWith("Embedding similarity"))
                .anyMatch(r->r.contains("rules used"));
        clearInvocations(ai);
        when(ai.embed(anyString())).thenThrow(new IllegalStateException("unavailable"));
        var afterFailure=matching.rank(source);
        assertThat(afterFailure.stream().flatMap(u->u.faculty().stream()).map(f->f.reasons().getFirst()))
                .anyMatch(r->r.startsWith("Embedding similarity"))
                .anyMatch(r->r.contains("rules used"));
        verify(ai,times(1)).embed(anyString());
    }

    private void assertRulesOnly(List<MatchingService.UniversityMatch> ranked) {
        assertThat(ranked).hasSize(10);
        assertThat(ranked.stream().flatMap(u->u.faculty().stream())).allMatch(f ->
                Double.isFinite(f.score()) && f.reasons().getFirst().contains("rules used"));
    }

    @Test void radiusEdgeAcrossDateLine() {
        var reports=challenges.findAll(org.springframework.data.domain.Sort.by("createdAt","id"));
        var original=reports.getFirst(); var source=reports.getLast();
        original.setLatitude(89.5);original.setLongitude(179);
        source.setLatitude(89.55);source.setLongitude(-179);
        for (var c:List.of(source,original)) {c.setEmbeddingModel("edge");c.setEmbeddingText("[1,0]");}
        double km=geo.distanceKm(source.getLatitude(),source.getLongitude(),original.getLatitude(),original.getLongitude());
        var atLimit=new DuplicateService(challenges,vectors,geo,1,km);
        assertThat(atLimit.candidates(source)).extracting(DuplicateService.Candidate::id).containsExactly(original.getId());
        assertThat(new DuplicateService(challenges,vectors,geo,1,Math.nextDown(km)).candidates(source)).isEmpty();
    }
}
