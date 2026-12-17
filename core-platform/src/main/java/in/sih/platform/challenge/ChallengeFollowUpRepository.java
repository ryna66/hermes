package in.sih.platform.challenge;

import java.util.*;
import org.springframework.data.domain.*;
import org.springframework.data.jpa.repository.*;

public interface ChallengeFollowUpRepository extends JpaRepository<ChallengeFollowUp,UUID> {
    Page<ChallengeFollowUp> findByChallengeId(UUID challengeId,Pageable page);
    Optional<ChallengeFollowUp> findByIdAndChallengeId(UUID id,UUID challengeId);
    Optional<ChallengeFollowUp> findByChallengeIdAndSubmissionKey(UUID challengeId,UUID submissionKey);
    boolean existsByChallengeIdAndReviewedAtIsNull(UUID challengeId);
    boolean existsByChallengeId(UUID challengeId);
    interface Pending {
        UUID getId(); UUID getChallengeId(); String getTitle(); String getDistrict(); java.time.Instant getCreatedAt();
    }
    @Query("""
        select f.id as id, f.challenge.id as challengeId, f.challenge.title as title,
        f.challenge.district as district, f.createdAt as createdAt from ChallengeFollowUp f where f.reviewedAt is null
        """)
    Page<Pending> pending(Pageable page);

    @Query("select distinct f.challenge.id from ChallengeFollowUp f where f.challenge.id in :ids and f.reviewedAt is null")
    Set<UUID> findPendingChallengeIds(Collection<UUID> ids);
    default Set<UUID> pendingIds(Collection<UUID> ids) {
        return ids.isEmpty() ? Set.of() : findPendingChallengeIds(ids);
    }
}
