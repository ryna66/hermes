package in.sih.platform.matching;

import static in.sih.platform.project.CollaborationService.paging;
import in.sih.platform.config.ListOrder;

import in.sih.platform.challenge.*;
import in.sih.platform.workflow.WorkflowService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import java.util.*;
import org.springframework.data.domain.*;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/admin/challenges")
@PreAuthorize("hasRole('ADMIN')")
@Transactional
public class AdminMatchingController {
    private final ChallengeRepository challenges;
    private final ChallengeService service;
    private final WorkflowService workflow;
    private final DuplicateService duplicates;
    private final MatchingService matching;
    private final ClarificationRepository clarifications;
    public AdminMatchingController(ChallengeRepository challenges, ChallengeService service, WorkflowService workflow, DuplicateService duplicates, MatchingService matching, ClarificationRepository clarifications) {
        this.challenges=challenges; this.service=service; this.workflow=workflow; this.duplicates=duplicates; this.matching=matching;this.clarifications=clarifications;
    }
    public record Review(ChallengeService.View challenge, Category suggestedCategory, Double confidence, boolean moderationRequired,
                         String moderationReason, boolean duplicateCandidate, UUID duplicateOfId, UUID assignedUniversityId,
                         java.time.Instant responseDeadline, AssignmentResponse assignmentResponse, boolean reassignmentRequired, boolean clarificationPending, in.sih.platform.project.SponsorPilot.Stage pilotStage) {
        static Review of(Challenge c,boolean pending) { return new Review(ChallengeService.View.forModerator(c),c.getSuggestedCategory(),c.getClassificationConfidence(),c.getModerationRequired(),c.getModerationReason(),c.getDuplicateCandidate(),c.getDuplicateOf()==null?null:c.getDuplicateOf().getId(),c.getAssignedUniversity()==null?null:c.getAssignedUniversity().getId(),c.getResponseDeadline(),c.getAssignmentResponse(),c.getReassignmentRequired(),pending,c.getSponsorPilot()==null ? null : c.getSponsorPilot().stage()); }
    }
    @GetMapping
    public Page<Review> queue(@RequestParam(defaultValue="moderation") String queue,
            @RequestParam(defaultValue="false") boolean duplicatesOnly, @RequestParam(defaultValue="0") int page, @RequestParam(defaultValue="20") int size, @RequestParam(defaultValue="OLDEST") ListOrder sort) {
        WorkflowService.require(Set.of("moderation","allocation","overdue","publication").contains(queue),"Unknown queue");
        Specification<Challenge> filter = queue.equals("moderation") ? ModerationQueue.pending() : (root,q,cb) -> {
            if (queue.equals("publication")) {
                var pending = q.subquery(UUID.class);
                var entry = pending.from(PublicationEntry.class);
                pending.select(entry.get("id")).where(cb.equal(entry.get("challenge"), root), cb.isNull(entry.get("reviewedAt")));
                return cb.exists(pending);
            }
            return cb.and(cb.isNull(root.get("duplicateOf")), queue.equals("allocation")
                    ? cb.equal(root.get("status"),ChallengeStatus.CATEGORIZED) : cb.isTrue(root.get("reassignmentRequired")));
        };
        if (duplicatesOnly) filter = filter.and((root, q, cb) -> cb.isTrue(root.get("duplicateCandidate")));
        var result=challenges.findAll(filter,paging(page,size,sort.byTitleOrDate()));
        var pending=clarifications.pendingIds(result.getContent().stream().map(Challenge::getId).toList());
        return result.map(c->Review.of(c,pending.contains(c.getId())));
    }
    @GetMapping("/{id}/duplicates") public List<DuplicateService.Candidate> duplicates(@PathVariable UUID id) { return duplicates.candidates(workflow.requireChallenge(id)); }
    @GetMapping("/{id}/university-matches") public List<MatchingService.UniversityMatch> matches(@PathVariable UUID id) { return matching.rank(workflow.requireChallenge(id)); }
    @DeleteMapping("/{id}/duplicate-flag") public Review keepSeparate(@PathVariable UUID id) {
        Challenge c = workflow.requireLockedChallenge(id);
        WorkflowService.require(c.getDuplicateOf() == null, "This report was already merged");
        c.setDuplicateCandidate(false);
        return review(c);
    }
    public record Merge(@NotNull UUID originalId) { }
    @PostMapping("/{id}/merge") public Review merge(@PathVariable UUID id, @AuthenticationPrincipal Jwt jwt, @Valid @RequestBody Merge input) {
        Challenge c=duplicates.merge(id,input.originalId(),service.actor(UUID.fromString(jwt.getSubject())));
        return review(c);
    }
    private Review review(Challenge c) { return Review.of(c,clarifications.pendingIds(List.of(c.getId())).contains(c.getId())); }
    public record Classification(@NotNull Category category) { }
    @PatchMapping("/{id}/classification") public Review classify(@PathVariable UUID id, @Valid @RequestBody Classification input) {
        Challenge c=workflow.requireLockedChallenge(id);
        WorkflowService.require(c.getDuplicateOf()==null,"Continue work on the original report");
        WorkflowService.require(c.getStatus()==ChallengeStatus.SUBMITTED || c.getStatus()==ChallengeStatus.VALIDATED,"Classification can only change before categorization");
        WorkflowService.require(!c.isCategoryConfirmed() || c.getCategory()==input.category(),"The category is already confirmed");
        if (!c.isCategoryConfirmed()) {
            c.confirmCategory(input.category());
            c.setModerationRequired(false);
            c.setModerationReason(null);
        }
        return review(c);
    }
}
