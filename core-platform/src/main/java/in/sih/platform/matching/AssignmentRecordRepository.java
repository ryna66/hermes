package in.sih.platform.matching;
import java.util.*;
import org.springframework.data.jpa.repository.*;
public interface AssignmentRecordRepository extends JpaRepository<AssignmentRecord, UUID> {
    Optional<AssignmentRecord> findFirstByChallengeIdOrderByCreatedAtDesc(UUID challengeId);

    interface History { UUID getUniversity(); long getAccepted(); long getTotal(); }
    @Query("""
        select a.universityId as university, sum(case when a.response='ACCEPTED' then 1 else 0 end) as accepted,
        count(a) as total from AssignmentRecord a where a.response not in ('PENDING','RECALLED') group by a.universityId
        """)
    List<History> responseCounts();
}
