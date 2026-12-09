package in.sih.platform.challenge;

import java.util.*;
import org.springframework.data.domain.*;
import org.springframework.data.jpa.repository.*;

public interface ClarificationRepository extends JpaRepository<Clarification,UUID> {
    Page<Clarification> findByChallengeId(UUID challengeId,Pageable page);
    Optional<Clarification> findByIdAndChallengeId(UUID id,UUID challengeId);
    boolean existsByChallengeIdAndReplyIsNull(UUID challengeId);

    @Query("""
        select distinct q.challenge.id from Clarification q
        where q.challenge.id in :ids and q.reply is null
        and q.challenge.status = SUBMITTED and q.challenge.duplicateOf is null
        """)
    Set<UUID> findPendingChallengeIds(Collection<UUID> ids);

    default Set<UUID> pendingIds(Collection<UUID> ids) {
        return ids.isEmpty() ? Set.of() : findPendingChallengeIds(ids);
    }
}
