package in.sih.platform.auth;

import jakarta.persistence.LockModeType;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

public interface EmailChallengeRepository extends JpaRepository<EmailChallenge, UUID> {
    Optional<EmailChallenge> findByDigest(String digest);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    Optional<EmailChallenge> findLockedById(UUID id);

    @Query("select e.userId from EmailChallenge e where e.id = :id and e.purpose = in.sih.platform.auth.EmailChallenge.Purpose.LOGIN")
    Optional<UUID> findLoginUser(UUID id);

    @Modifying
    @Query("update EmailChallenge e set e.digest = null where e.userId = :userId and e.purpose = :purpose")
    void invalidate(UUID userId, EmailChallenge.Purpose purpose);

    @Modifying
    @Query("update EmailChallenge e set e.digest = null where e.userId = :userId and e.digest is not null")
    void invalidateAllForUser(UUID userId);

    List<EmailChallenge> findTop200ByExpiresAtLessThanEqualOrderByExpiresAt(Instant now);
}
