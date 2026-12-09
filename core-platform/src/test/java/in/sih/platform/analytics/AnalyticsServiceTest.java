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
