package in.sih.platform.matching;
import in.sih.platform.config.OperationalMetrics;
import in.sih.platform.challenge.*;
import in.sih.platform.notification.NotificationService;
import java.time.Clock;
import org.springframework.scheduling.annotation.*;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;
@Component
@EnableScheduling
public class AssignmentDeadlineJob {
    private final ChallengeRepository challenges;
    private final AssignmentRecordRepository assignments;
    private final NotificationService notifications;
    private final Clock clock;
    public AssignmentDeadlineJob(ChallengeRepository challenges, AssignmentRecordRepository assignments, NotificationService notifications, Clock clock) {
        this.challenges=challenges; this.assignments=assignments; this.notifications=notifications; this.clock=clock;
    }
    @Scheduled(fixedDelayString="${workflow.deadline-check-interval:60000}")
    @Transactional
    public void flagOverdue() {
        challenges.findByStatusAndAssignmentResponseAndReassignmentRequiredFalseAndResponseDeadlineLessThanEqual(
                ChallengeStatus.ASSIGNED, AssignmentResponse.PENDING, clock.instant()).forEach(c -> {
            long started = System.nanoTime();
            c.setReassignmentRequired(true);
            assignments.findFirstByChallengeIdOrderByCreatedAtDesc(c.getId()).ifPresent(a -> a.setResponse("OVERDUE"));
            notifications.notify(c,null,null,"Assignment overdue; admin reassignment required");
            org.springframework.transaction.support.TransactionSynchronizationManager.registerSynchronization(
                    new org.springframework.transaction.support.TransactionSynchronization() {
                        @Override public void afterCommit() {
                            OperationalMetrics.record("assignments.overdue", "flag", started);
                        }
                    });
        });
    }
}
