package in.sih.platform.challenge;

import java.util.Optional;
import java.util.UUID;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;

interface PublicationEntryRepository extends JpaRepository<PublicationEntry, UUID> {
    Page<PublicationEntry> findByChallengeId(UUID challengeId, Pageable page);
    Optional<PublicationEntry> findByIdAndChallengeId(UUID id, UUID challengeId);
    Optional<PublicationEntry> findByChallengeIdAndReviewedAtIsNull(UUID challengeId);
    boolean existsByChallengeIdAndReviewedAtIsNull(UUID challengeId);
}
