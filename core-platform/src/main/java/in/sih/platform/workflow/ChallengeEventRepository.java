package in.sih.platform.workflow;
import java.util.UUID;
import org.springframework.data.jpa.repository.*;
public interface ChallengeEventRepository extends JpaRepository<ChallengeEvent, UUID> {     java.util.List<ChallengeEvent> findByChallengeIdOrderByCreatedAtAsc(UUID challengeId);

    interface StageAverage {
        in.sih.platform.challenge.ChallengeStatus getStage(); double getNanos(); long getSamples();
    }
    @Query("""
        select v.stage as stage, avg(timestampdiff(nanosecond,v.entered,v.finished)) as nanos, count(*) as samples
        from (select e.fromState as stage, e.createdAt as finished,
              lag(e.createdAt) over (partition by e.challenge.id order by e.createdAt,e.id) as entered,
              lag(e.toState) over (partition by e.challenge.id order by e.createdAt,e.id) as previous
              from ChallengeEvent e where e.fromState is null or e.fromState <> e.toState) v
        where v.previous = v.stage group by v.stage
        """)
    java.util.List<StageAverage> completedStages();
}
