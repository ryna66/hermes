package in.sih.platform.challenge;

import in.sih.platform.notification.NotificationService;
import in.sih.platform.user.Role;
import in.sih.platform.user.User;
import in.sih.platform.workflow.WorkflowService;
import java.time.Clock;
import java.time.Instant;
import java.util.UUID;
import org.springframework.data.domain.*;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
@Transactional
public class PublicationService {
    private final PublicationEntryRepository entries;
    private final ChallengeService challenges;
    private final WorkflowService workflow;
    private final NotificationService notifications;
    private final Clock clock;

    public PublicationService(PublicationEntryRepository entries, ChallengeService challenges, WorkflowService workflow,
                              NotificationService notifications, Clock clock) {
        this.entries = entries;
        this.challenges = challenges;
        this.workflow = workflow;
        this.notifications = notifications;
        this.clock = clock;
    }

    public record Entry(UUID id, PublicationEntry.Request request, String explanation, Instant createdAt,
                        PublicationEntry.Decision decision, String reason, Instant reviewedAt,
                        UUID moderatorId) {
        static Entry of(PublicationEntry entry, User actor) {
            return new Entry(entry.getId(), entry.requestType, entry.explanation, entry.getCreatedAt(),
                    entry.decision, entry.reason, entry.reviewedAt,
                    actor.getRole() == Role.ADMIN && entry.reviewedBy != null ? entry.reviewedBy.getId() : null);
        }
    }
    public record History(boolean canRequest, Page<Entry> entries) { }

    @Transactional(readOnly = true)
    public History history(UUID id, UUID actorId, int page, int size) {
        User actor = challenges.actor(actorId);
        Challenge challenge = workflow.requireChallenge(id);
        if (actor.getRole() != Role.ADMIN) requireOwner(challenge, actor);
        WorkflowService.require(page >= 0 && size >= 1 && size <= 100, "Page must be nonnegative and size between 1 and 100");
        var paging = PageRequest.of(page, size, Sort.by(Sort.Order.desc("createdAt"), Sort.Order.asc("id")));
        return new History(challenge.ownedBy(actor) && !entries.existsByChallengeIdAndReviewedAtIsNull(id),
                entries.findByChallengeId(id, paging).map(entry -> Entry.of(entry, actor)));
    }

    public ChallengeService.View audio(UUID id, UUID actorId, boolean publish) {
        User actor = challenges.actor(actorId);
        Challenge challenge = workflow.requireLockedChallenge(id);
        requireOwner(challenge, actor);
        if (challenge.getAudioPath() == null || publish && (challenge.audioHidden || !challenge.eligibleForPublication()))
            throw new ResponseStatusException(HttpStatus.CONFLICT, "This voice note cannot be published");
        challenge.audioPublic = publish;
        return ChallengeService.View.forReader(challenge, actor);
    }

    public Entry request(UUID id, UUID actorId, PublicationEntry.Request type, String explanation) {
        User actor = challenges.actor(actorId);
        Challenge challenge = workflow.requireLockedChallenge(id);
        requireOwner(challenge, actor);
        String text = explanation.strip();
        var pending = entries.findByChallengeIdAndReviewedAtIsNull(id);
        if (pending.isPresent()) {
            var entry = pending.get();
            if (entry.requestType == type && entry.explanation.equals(text)) return Entry.of(entry, actor);
            throw new ResponseStatusException(HttpStatus.CONFLICT, "A publication request is already awaiting review");
        }
        var entry = new PublicationEntry();
        entry.challenge = challenge;
        entry.requestType = type;
        entry.explanation = text;
        entries.save(entry);
        notifications.publicationRequested(challenge);
        return Entry.of(entry, actor);
    }

    public Entry moderate(UUID id, UUID actorId, UUID requestId, PublicationEntry.Decision decision, String reason) {
        User actor = challenges.actor(actorId);
        WorkflowService.requireRole(actor, Role.ADMIN);
        Challenge challenge = workflow.requireLockedChallenge(id);
        var entry = requestId == null ? new PublicationEntry() : entries.findByIdAndChallengeId(requestId, id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Publication request not found"));
        if (entry.reviewedAt != null)
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Publication request was already reviewed");
        switch (decision) {
            case NO_CHANGE -> WorkflowService.require(requestId != null, "Choose content to hide");
            case HIDE_REPORT -> challenge.publicationHidden = true;
            case HIDE_AUDIO -> challenge.audioHidden = true;
            case HIDE_TRANSCRIPT -> challenge.transcriptHidden = true;
        }
        entry.challenge = challenge;
        entry.decision = decision;
        entry.reason = reason.strip();
        entry.reviewedBy = actor;
        entry.reviewedAt = clock.instant();
        entries.save(entry);
        notifications.publicationReviewed(challenge);
        return Entry.of(entry, actor);
    }

    private static void requireOwner(Challenge challenge, User actor) {
        if (!challenge.ownedBy(actor))
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Only the submitter may manage publication");
    }
}
