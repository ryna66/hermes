package in.sih.platform.challenge;

import static in.sih.platform.project.CollaborationService.paging;
import in.sih.platform.config.ListOrder;
import com.fasterxml.jackson.annotation.JsonInclude;

import in.sih.platform.user.*;
import in.sih.platform.project.*;
import in.sih.platform.workflow.*;
import java.time.Instant;
import java.time.Clock;
import java.util.*;
import org.springframework.data.domain.*;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

@Service
public class ChallengeService {
    private final ChallengeRepository challenges;
    private final UserRepository users;
    private final WorkflowService workflow;
    private final LocalAttachmentStorage storage;
    private final in.sih.platform.ai.ChallengeEnrichment enrichment;
    private final in.sih.platform.matching.DuplicateService duplicates;
    private final Clock clock;
    private final TransactionTemplate writes;
    public ChallengeService(ChallengeRepository challenges, UserRepository users, WorkflowService workflow, LocalAttachmentStorage storage, in.sih.platform.ai.ChallengeEnrichment enrichment, in.sih.platform.matching.DuplicateService duplicates, Clock clock, TransactionTemplate writes) {
        this.challenges = challenges; this.users = users; this.workflow = workflow; this.storage = storage; this.enrichment = enrichment; this.duplicates = duplicates;
        this.clock = clock;
        this.writes = writes;
    }
    @Transactional(readOnly = true)
    public User actor(UUID id) {
        return users.findWithOrganizationById(id).filter(User::getActive)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Account is unavailable"));
    }
    public record Publication(boolean eligible, boolean audioOptIn, boolean reportHidden, boolean audioHidden, boolean transcriptHidden) { }
    public record View(UUID id, String title, String description, Double latitude, Double longitude,
                       String district, Category category, boolean categoryConfirmed, int affectedPeople, ChallengeStatus status,
                       boolean hasPhoto, boolean hasAudio, boolean publicAudio, String publishedTranscript,
                       Instant fixedConfirmedAt, Instant createdAt, String aiStatus, boolean publicReport,
                       @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL) Publication publication) {
        public static View forReader(Challenge c, User user) {
            return view(c, c.ownedBy(user) || isAdmin(user), c.assignedTo(user));
        }
        public static View forModerator(Challenge c) {
            return view(c, true, false);
        }
        private static View view(Challenge c, boolean privateMedia, boolean assigned) {
            boolean exact = privateMedia || assigned;
            boolean publicReport = c.publiclyVisible();
            boolean readable = exact || publicReport;
            return new View(c.getId(), readable ? c.getTitle() : "Report withheld", readable ? c.getDescription() : "",
                    exact ? c.getLatitude() : null, exact ? c.getLongitude() : null,
                    readable ? c.getDistrict() : "", c.getCategory(), c.isCategoryConfirmed(), readable ? c.getAffectedPeople() : 0, c.getStatus(),
                    privateMedia && c.getPhotoPath() != null, c.publicAudio() || privateMedia && c.getAudioPath() != null,
                    c.publicAudio(), privateMedia ? c.getPublishedTranscript() : c.publicTranscript(), c.getFixedConfirmedAt(),
                    c.getCreatedAt(), c.getModerationRequired() ? "MANUAL_REVIEW" : "ENRICHED", publicReport,
                    privateMedia ? new Publication(c.eligibleForPublication(), c.audioPublic, c.publicationHidden, c.audioHidden, c.transcriptHidden) : null);
        }
    }
    private static boolean isAdmin(User user) { return user != null && user.getRole() == Role.ADMIN; }
    public View submit(UUID userId, ChallengeInput input, MultipartFile photo, MultipartFile audio) {
        WorkflowService.requireRole(actor(userId), Role.CITIZEN);
        WorkflowService.require(Double.isFinite(input.latitude()) && Double.isFinite(input.longitude()), "Coordinates must be finite");
        if (input.title().trim().length() + 1 + input.description().trim().length() > 10000)
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Title and description together must be at most 10000 characters");
        Challenge c = new Challenge(); c.setTitle(input.title().trim());
        c.setDescription(input.description().trim()); c.setLatitude(input.latitude()); c.setLongitude(input.longitude());
        c.setDistrict(input.district().trim()); c.setCategory(input.category());
        c.setAffectedPeople(input.affectedPeople() == null ? 1 : input.affectedPeople());
        c.setStatus(ChallengeStatus.SUBMITTED); c.setModerationRequired(true);
        c.setModerationReason("Awaiting manual moderation");
        byte[] photoBytes = storage.readUpload(photo, "photo");
        byte[] audioBytes = storage.readUpload(audio, "audio");
        enrichment.enrich(c);
        return writes.execute(transaction -> {
            User actor = actor(userId);
            WorkflowService.requireRole(actor, Role.CITIZEN);
            c.setSubmittedBy(actor);
            c.setPhotoPath(storage.store(photoBytes, "photo"));
            c.setAudioPath(storage.store(audioBytes, "audio"));
            c.audioPublic = audioBytes != null && input.publishAudio();
            challenges.save(c); duplicates.flag(c); workflow.submitted(c, actor);
            return View.forReader(c, actor);
        });
    }
    @Transactional(readOnly = true)
    public Page<View> explore(String district, Category category, boolean uncategorized, ChallengeStatus status, int page, int size, ListOrder sort) {
        Specification<Challenge> filter = (root, query, cb) -> cb.and(cb.isFalse(root.get("publicationHidden")),
                cb.isNull(root.get("duplicateOf")), cb.not(root.get("status").in(Challenge.UNPUBLISHED_STATUSES)));
        if (district != null && !district.isBlank()) filter = filter.and((r, q, cb) -> cb.equal(cb.lower(r.get("district")), district.trim().toLowerCase(Locale.ROOT)));
        WorkflowService.require(!uncategorized || category == null, "Choose either a category or uncategorized reports");
        if (uncategorized) filter = filter.and((r,q,cb) -> cb.isNull(r.get("category")));
        if (category != null) filter = filter.and((r, q, cb) -> cb.equal(r.get("category"), category));
        if (status != null) filter = filter.and((r, q, cb) -> cb.equal(r.get("status"), status));
        return challenges.findAll(filter, paging(page, size, sort.byTitleOrDate()))
                .map(c -> View.forReader(c, null));
    }
    @Transactional(readOnly = true)
    public LocalAttachmentStorage.Attachment audio(UUID id, UUID userId) {
        Challenge challenge = challenges.findById(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Audio not found"));
        User user = userId == null ? null : actor(userId);
        if (!challenge.publicAudio() && !challenge.ownedBy(user) && !isAdmin(user))
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Audio not found");
        return storage.readAudio(challenge.getAudioPath());
    }

    @Transactional(readOnly = true)
    public LocalAttachmentStorage.Attachment photo(UUID id, UUID userId) {
        User user = actor(userId);
        if (user.getRole() != Role.ADMIN && user.getRole() != Role.CITIZEN)
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Photo access denied");
        Challenge challenge = workflow.requireChallenge(id);
        if (user.getRole() == Role.CITIZEN && !challenge.getSubmittedBy().getId().equals(userId))
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Photo access denied");
        return storage.readPhoto(challenge.getPhotoPath());
    }

    @Transactional
    public View publishTranscript(UUID id, UUID userId, String text, String previous) {
        User actor = actor(userId);
        WorkflowService.requireRole(actor, Role.CITIZEN);
        Challenge challenge = workflow.requireLockedChallenge(id);
        if (!challenge.getSubmittedBy().getId().equals(userId))
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Only the submitter may publish a transcript");
        if (challenge.getAudioPath() == null)
            throw new ResponseStatusException(HttpStatus.CONFLICT, "This report has no voice note");
        if (challenge.transcriptHidden || !challenge.eligibleForPublication())
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Transcript publication is unavailable for this report");
        String reviewed = text.strip();
        String published = challenge.getPublishedTranscript();
        if (!Objects.equals(published, previous) && !reviewed.equals(published))
            throw new ResponseStatusException(HttpStatus.CONFLICT, "The published transcript changed. Reload to review it.");
        challenge.setPublishedTranscript(reviewed);
        return View.forReader(challenge, actor);
    }

    public record Timeline(ChallengeStatus fromState, ChallengeStatus toState, Instant createdAt) { }
    public record Detail(@com.fasterxml.jackson.annotation.JsonUnwrapped View challenge, List<Timeline> timeline,
                         List<ChallengeStatus> allowedTransitions, @JsonInclude(JsonInclude.Include.NON_NULL) UUID projectId,
                         NextAction nextAction, boolean pilotProposal, boolean followUpAvailable,
                         @JsonInclude(JsonInclude.Include.NON_NULL) UUID duplicateOfId,
                         @JsonInclude(JsonInclude.Include.NON_NULL) AssignmentResponse assignmentResponse) { }
    @org.springframework.beans.factory.annotation.Autowired private ChallengeEventRepository events;
    @org.springframework.beans.factory.annotation.Autowired private ProjectRepository projects;
    @org.springframework.beans.factory.annotation.Autowired private ChallengeFollowUpRepository followUps;
    @Transactional(readOnly = true)
    public Detail detail(UUID id, UUID actorId) {
        var challenge = workflow.requireChallenge(id);
        User user = actorId==null ? null : actor(actorId);
        UUID projectId = user==null || user.getRole()==Role.CITIZEN ? null :
                projects.findByChallengeId(id).filter(p -> p.readableBy(user)).map(Project::getId).orElse(null);
        if (!challenge.publiclyVisible() && !challenge.ownedBy(user) && !isAdmin(user) && !challenge.assignedTo(user) && projectId == null)
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Challenge not found");
        var actions = availableActions(challenge, user, projectId);
        var next = NextAction.of(challenge, clock.instant());
        var original = challenge.getDuplicateOf();
        UUID originalId = null;
        if (original != null) {
            if (isAdmin(user) || challenge.ownedBy(user) && (original.ownedBy(user) || original.publiclyVisible()))
                originalId = original.getId();
            else if (challenge.ownedBy(user))
                next = new NextAction(null, "This report was merged. The original report is private. Check back here for a link if it becomes public.", null);
        }
        boolean followUpAvailable = ChallengeFollowUpService.canRead(challenge, user)
                && (ChallengeFollowUpService.eligible(challenge) || followUps.existsByChallengeId(id));
        if (challenge.assignedTo(user) && challenge.getStatus() == ChallengeStatus.INDUSTRY_CONNECTED
                && !actions.contains(ChallengeStatus.PROTOTYPE)) {
            next = new NextAction(Role.UNIVERSITY, "Complete a milestone and enter its outcome before recording the prototype.", null);
        }
        return new Detail(View.forReader(challenge, user), events.findByChallengeIdOrderByCreatedAtAsc(id).stream()
            .map(e -> new Timeline(e.getFromState(), e.getToState(), e.getCreatedAt())).toList(),
            actions, projectId, next, challenge.pilotProposal(), followUpAvailable, originalId,
            challenge.assignedTo(user) ? challenge.getAssignmentResponse() : null);
    }

    private List<ChallengeStatus> availableActions(Challenge challenge, User user, UUID projectId) {
        if (user == null || challenge.getDuplicateOf() != null) return List.of();
        if (user.getRole() == Role.UNIVERSITY && !challenge.assignedTo(user)) return List.of();
        var pilot = challenge.pilotProposal() ? challenge.getSponsorPilot() : null;
        return TransitionPolicy.targets(challenge.getStatus(), user.getRole()).stream().filter(target -> switch (target) {
            case ASSIGNED -> pilot == null || !pilot.blocksProposal();
            case PROPOSAL_CREATED -> challenge.getAssignmentResponse() == AssignmentResponse.ACCEPTED
                    && (pilot == null || !pilot.blocksProposal() && pilot.university().equals(user.getOrganization().getId()));
            case CATEGORIZED -> user.getRole() != Role.UNIVERSITY || challenge.getAssignmentResponse() == AssignmentResponse.ACCEPTED;
            case PROTOTYPE -> projectId != null && workflow.hasPrototypeEvidence(projectId);
            case INDUSTRY_CONNECTED, REJECTED -> pilot == null;
            default -> true;
        }).toList();
    }
}
