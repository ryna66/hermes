package in.sih.platform.auth;

import jakarta.persistence.EntityManager;
import java.time.Clock;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

@Component
@ConditionalOnProperty(name = "auth.email.enabled", havingValue = "true")
class IdentityCleanup {
    private final Clock clock;
    private final EmailChallengeRepository challenges;
    private final EntityManager entities;
    private final IdentityLimit limits;

    IdentityCleanup(Clock clock, EmailChallengeRepository challenges, EntityManager entities, IdentityLimit limits) {
        this.clock = clock;
        this.challenges = challenges;
        this.entities = entities;
        this.limits = limits;
    }

    @Scheduled(fixedDelay = 60_000)
    @Transactional
    void cleanExpiredIdentityData() {
        limits.lock();
        var now = clock.instant();
        challenges.deleteAllInBatch(challenges.findTop200ByExpiresAtLessThanEqualOrderByExpiresAt(now));
        entities.createQuery("select b from IdentityBucket b where b.bucket <> 'lock' and b.expiresAt <= :now order by b.expiresAt",
                IdentityBucket.class).setParameter("now", now).setMaxResults(200).getResultList().forEach(entities::remove);
    }
}
