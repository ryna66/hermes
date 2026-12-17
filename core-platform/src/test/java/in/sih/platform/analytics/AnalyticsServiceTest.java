package in.sih.platform.analytics;

import in.sih.platform.challenge.*;
import in.sih.platform.workflow.*;
import jakarta.persistence.EntityManager;
import java.time.Instant;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.transaction.annotation.Transactional;
import static in.sih.platform.challenge.ChallengeStatus.*;
import static org.junit.jupiter.api.Assertions.*;

@SpringBootTest(properties="spring.datasource.url=jdbc:h2:mem:stage-visits;MODE=PostgreSQL;DB_CLOSE_DELAY=-1")
@Transactional
class AnalyticsServiceTest extends in.sih.platform.matching.MatchingTestDatabase {
    @Autowired AnalyticsService analytics;
    @Autowired ChallengeRepository challenges;
    @Autowired ChallengeEventRepository events;
    @Autowired EntityManager em;

    @Test void explorerLinksOnlyCoverGroupsWithPublicReports() {
        var reports=challenges.findAll();
        var visible=reports.getFirst();
        for(var report:reports) {
            report.setStatus(VALIDATED);
            report.setCategory(Category.HEALTH);
            report.setDistrict("Hidden district");
            report.setDuplicateOf(null);
        }
        em.createQuery("update Challenge c set c.publicationHidden=true where c.id<>:id")
                .setParameter("id",visible.getId()).executeUpdate();
        em.clear();
        visible=challenges.findById(visible.getId()).orElseThrow();
        visible.setDistrict("Visible district");
        visible.setCategory(null);
        var d=analytics.dashboard();
        assertEquals(Set.of("VALIDATED"),d.publicStatuses());
        assertEquals(Set.of("UNCATEGORIZED"),d.publicCategories());
        assertEquals(Set.of("Visible district"),d.publicDistricts());
        assertEquals(reports.size()-1L,d.byDistrict().get("Hidden district"));
        visible.setStatus(SUBMITTED);
        assertTrue(analytics.dashboard().publicStatuses().isEmpty());
        visible.setStatus(VALIDATED);
        visible.setDuplicateOf(challenges.getReferenceById(reports.getLast().getId()));
        assertTrue(analytics.dashboard().publicDistricts().isEmpty());
    }

    @Test void averagesCompletedVisitsAndExcludesSameStateFeedbackAndCurrentStage() {
        // Keep reports and other dashboard groups while isolating the stage-duration fixture.
        em.createQuery("update Notification n set n.challengeEvent=null").executeUpdate();
        events.deleteAllInBatch();
        var challenge=challenges.findAll().getFirst();
        var states=List.of(SUBMITTED,VALIDATED,CATEGORIZED,ASSIGNED,CATEGORIZED,ASSIGNED,ASSIGNED,DEPLOYED);
        int[] times={0,10,30,60,100,110,120,130};
        for(int i=0;i<states.size();i++) {
            var event=new ChallengeEvent();
            event.setChallenge(challenge);event.setActor(challenge.getSubmittedBy());
            event.setFromState(i==0?null:states.get(i-1));event.setToState(states.get(i));
            events.saveAndFlush(event);
            em.createQuery("update ChallengeEvent e set e.createdAt=:time where e.id=:id")
                    .setParameter("time",Instant.EPOCH.plusSeconds(times[i]).plusMillis(i==1 ? 250 : 0)).setParameter("id",event.getId()).executeUpdate();
        }
        var d=analytics.dashboard();
        assertEquals(Map.of("SUBMITTED",10.25,"VALIDATED",19.75,"CATEGORIZED",20.,"ASSIGNED",30.),d.averageStageSeconds());
        assertEquals(Map.of("SUBMITTED",1L,"VALIDATED",1L,"CATEGORIZED",2L,"ASSIGNED",2L),d.stageSamples());
    }
}
