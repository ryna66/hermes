package in.sih.platform.auth;

import jakarta.persistence.EntityManager;
import jakarta.persistence.LockModeType;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
public class IdentityLimit {
    private final EntityManager entities;
    private final IdentitySecrets secrets;
    private final Clock clock;

    public IdentityLimit(EntityManager entities, IdentitySecrets secrets, Clock clock) {
        this.entities = entities;
        this.secrets = secrets;
        this.clock = clock;
    }

    public void lock() {
        // The migration creates this row so a limit applies even across first requests on different instances.
        entities.find(IdentityBucket.class, "lock", LockModeType.PESSIMISTIC_WRITE);
    }

    @Transactional(noRollbackFor = ResponseStatusException.class)
    public void request(String operation, String source, String account, int maxBySource, int maxByAccount) {
        lock();
        Instant now = clock.instant();
        hit(operation + ":source:" + source, maxBySource, now, Duration.ofMinutes(15));
        if (account != null) hit(operation + ":account:" + account, maxByAccount, now, Duration.ofMinutes(15));
    }

    @Transactional
    public void reserveDelivery(int quota) {
        lock();
        hit("mail", quota, clock.instant(), Duration.ofDays(1));
    }

    private void hit(String bucket, int limit, Instant now, Duration window) {
        String key = secrets.digest("rate", bucket);
        IdentityBucket state = entities.find(IdentityBucket.class, key);
        if (state == null) {
            entities.persist(new IdentityBucket(key, now.plus(window)));
        } else if (!now.isBefore(state.expiresAt)) {
            state.expiresAt = now.plus(window);
            state.hits = 1;
        } else if (state.hits >= limit) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "Please wait before trying again");
        } else {
            state.hits++;
        }
    }
}
