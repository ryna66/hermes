package in.sih.platform.matching;

import in.sih.platform.challenge.Challenge;
import in.sih.platform.challenge.ChallengeRepository;
import in.sih.platform.challenge.ChallengeStatus;
import io.micrometer.core.instrument.Gauge;
import io.micrometer.core.instrument.MeterRegistry;
import io.micrometer.core.instrument.binder.MeterBinder;
import java.time.Clock;
import java.time.Duration;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Component;

@Component
public class ModerationQueue implements MeterBinder {
    private final ChallengeRepository challenges;
    private final Clock clock;

    public ModerationQueue(ChallengeRepository challenges, Clock clock) {
        this.challenges = challenges;
        this.clock = clock;
    }

    static Specification<Challenge> pending() {
        return (root, query, cb) -> cb.and(cb.isNull(root.get("duplicateOf")), cb.or(
                root.get("status").in(ChallengeStatus.SUBMITTED, ChallengeStatus.VALIDATED),
                cb.and(cb.equal(root.get("status"), ChallengeStatus.CATEGORIZED),
                        cb.or(cb.isTrue(root.get("moderationRequired")), cb.isTrue(root.get("duplicateCandidate"))))));
    }

    private double oldestPendingSeconds() {
        return challenges.findBy(pending(), query -> query.sortBy(Sort.by("createdAt")).first())
                .map(report -> Math.max(0, Duration.between(report.getCreatedAt(), clock.instant()).toSeconds()))
                .orElse(0L);
    }

    @Override
    public void bindTo(MeterRegistry registry) {
        Gauge.builder("platform.moderation.oldest.pending", this, ModerationQueue::oldestPendingSeconds)
                .baseUnit("seconds")
                .description("Age of the oldest report in the admin moderation queue")
                .register(registry);
    }
}
