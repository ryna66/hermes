package in.sih.platform.challenge;
import in.sih.platform.config.MutableEntity;
import in.sih.platform.organization.Organization;
import in.sih.platform.user.User;
import in.sih.platform.user.Role;
import jakarta.persistence.*;
import java.math.BigDecimal;
import java.time.*;
import java.util.*;
@Entity
@Table(name = "challenge")
public class Challenge extends MutableEntity {
    @ManyToOne(fetch = FetchType.LAZY, optional = false) @JoinColumn(name = "submitted_by_id", nullable = false)
    private User submittedBy;
    @Column(name = "title", nullable = false)
    private String title;
    @Column(name = "description", nullable = false, columnDefinition = "text")
    private String description;
    @Column(name = "latitude", nullable = false)
    private double latitude;
    @Column(name = "longitude", nullable = false)
    private double longitude;
    @Enumerated(EnumType.STRING) @Column(name = "category", nullable = true)
    private Category category;
    @Column(name = "category_confirmed", nullable = false)
    private boolean categoryConfirmed;
    @Enumerated(EnumType.STRING) @Column(name = "suggested_category", nullable = true)
    private Category suggestedCategory;
    @Column(name = "classification_confidence", nullable = true)
    private Double classificationConfidence;
    @Column(name = "embedding_text", nullable = true, columnDefinition = "text")
    private String embeddingText;
    @Column(name = "embedding_model", nullable = true)
    private String embeddingModel;
    @ManyToOne(fetch = FetchType.LAZY, optional = true) @JoinColumn(name = "duplicate_of_id", nullable = true)
    private Challenge duplicateOf;
    @Enumerated(EnumType.STRING) @Column(name = "status", nullable = false)
    private ChallengeStatus status;
    @Column(name = "moderation_required", nullable = false)
    private boolean moderationRequired;
    @Column(name = "moderation_reason", nullable = true, columnDefinition = "text")
    private String moderationReason;
    @ManyToOne(fetch = FetchType.LAZY, optional = true) @JoinColumn(name = "assigned_university_id", nullable = true)
    private Organization assignedUniversity;
    @Column(name = "assigned_at", nullable = true)
    private Instant assignedAt;
    @Column(name = "response_deadline", nullable = true)
    private Instant responseDeadline;
    @Enumerated(EnumType.STRING) @Column(name = "assignment_response", nullable = true)
    private AssignmentResponse assignmentResponse;
    @Column(name = "duplicate_candidate", nullable = false)
    private boolean duplicateCandidate;
    @Column(name = "reassignment_required", nullable = false)
    private boolean reassignmentRequired;
    public boolean getDuplicateCandidate() { return duplicateCandidate; }
    public void setDuplicateCandidate(boolean value) { duplicateCandidate = value; }
    public boolean getReassignmentRequired() { return reassignmentRequired; }
    public void setReassignmentRequired(boolean value) { reassignmentRequired = value; }
    @OneToOne @JoinColumn(name="sponsor_pilot_id")
    private in.sih.platform.project.SponsorPilot sponsorPilot;
    public in.sih.platform.project.SponsorPilot getSponsorPilot() { return sponsorPilot; }
    public void setSponsorPilot(in.sih.platform.project.SponsorPilot value) { sponsorPilot = value; }
    public boolean pilotProposal() { return sponsorPilot != null && !sponsorPilot.released(); }
    @Version @Column(name = "version", nullable = false)
    private long version;
    @Column(name = "district", nullable = false)
    private String district = "Unknown";
    @Column(name = "affected_people", nullable = false)
    private int affectedPeople = 1;
    @Column(name = "photo_path", columnDefinition = "text")
    private String photoPath;
    @Column(name = "audio_path", columnDefinition = "text")
    private String audioPath;
    @Column(nullable = false) boolean audioPublic;
    @Column(nullable = false) boolean publicationHidden;
    @Column(nullable = false) boolean audioHidden;
    @Column(nullable = false) boolean transcriptHidden;

    public static final Set<ChallengeStatus> UNPUBLISHED_STATUSES = Set.of(ChallengeStatus.SUBMITTED, ChallengeStatus.REJECTED);

    boolean eligibleForPublication() {
        return !publicationHidden && duplicateOf == null && status != ChallengeStatus.REJECTED;
    }

    public boolean publiclyVisible() {
        return eligibleForPublication() && status != ChallengeStatus.SUBMITTED;
    }

    public boolean publicAudio() {
        return publiclyVisible() && audioPublic && !audioHidden && audioPath != null;
    }

    public String publicTranscript() {
        return publiclyVisible() && !transcriptHidden ? publishedTranscript : null;
    }

    boolean ownedBy(User user) {
        return user != null && user.getRole() == Role.CITIZEN && submittedBy.getId().equals(user.getId());
    }

    boolean assignedTo(User user) {
        return user != null && user.getRole() == Role.UNIVERSITY && user.getOrganization() != null
                && assignedUniversity != null && assignedUniversity.getId().equals(user.getOrganization().getId());
    }
    @Column(name = "published_transcript", length = 5000)
    private String publishedTranscript;
    public String getPublishedTranscript() { return publishedTranscript; }
    public void setPublishedTranscript(String text) { publishedTranscript = text; }
    @Column(name = "fixed_confirmed_at")
    private Instant fixedConfirmedAt;
    public String getDistrict() { return district; }
    public void setDistrict(String value) { district = value; }
    public int getAffectedPeople() { return affectedPeople; }
    public void setAffectedPeople(int value) { affectedPeople = value; }
    public String getPhotoPath() { return photoPath; }
    public void setPhotoPath(String value) { photoPath = value; }
    public String getAudioPath() { return audioPath; }
    public void setAudioPath(String value) { audioPath = value; }
    public Instant getFixedConfirmedAt() { return fixedConfirmedAt; }
    public void setFixedConfirmedAt(Instant value) { fixedConfirmedAt = value; }
    public User getSubmittedBy() { return submittedBy; }
    public void setSubmittedBy(User submittedBy) { this.submittedBy = submittedBy; }
    public String getTitle() { return title; }
    public void setTitle(String title) { this.title = title; }
    public String getDescription() { return description; }
    public void setDescription(String description) { this.description = description; }
    public double getLatitude() { return latitude; }
    public void setLatitude(double latitude) { this.latitude = latitude; }
    public double getLongitude() { return longitude; }
    public void setLongitude(double longitude) { this.longitude = longitude; }
    public Category getCategory() { return category; }
    public void setCategory(Category category) { this.category = category; }
    public boolean isCategoryConfirmed() { return categoryConfirmed; }
    public void confirmCategory(Category category) {
        this.category = category;
        this.categoryConfirmed = true;
    }
    public Category getSuggestedCategory() { return suggestedCategory; }
    public void setSuggestedCategory(Category suggestedCategory) { this.suggestedCategory = suggestedCategory; }
    public Double getClassificationConfidence() { return classificationConfidence; }
    public void setClassificationConfidence(Double classificationConfidence) { this.classificationConfidence = classificationConfidence; }
    public String getEmbeddingText() { return embeddingText; }
    public void setEmbeddingText(String embeddingText) { this.embeddingText = embeddingText; }
    public String getEmbeddingModel() { return embeddingModel; }
    public void setEmbeddingModel(String embeddingModel) { this.embeddingModel = embeddingModel; }
    public Challenge getDuplicateOf() { return duplicateOf; }
    public void setDuplicateOf(Challenge duplicateOf) { this.duplicateOf = duplicateOf; }
    public ChallengeStatus getStatus() { return status; }
    public void setStatus(ChallengeStatus status) { this.status = status; }
    public boolean getModerationRequired() { return moderationRequired; }
    public void setModerationRequired(boolean moderationRequired) { this.moderationRequired = moderationRequired; }
    public String getModerationReason() { return moderationReason; }
    public void setModerationReason(String moderationReason) { this.moderationReason = moderationReason; }
    public Organization getAssignedUniversity() { return assignedUniversity; }
    public void setAssignedUniversity(Organization assignedUniversity) { this.assignedUniversity = assignedUniversity; }
    public Instant getAssignedAt() { return assignedAt; }
    public void setAssignedAt(Instant assignedAt) { this.assignedAt = assignedAt; }
    public Instant getResponseDeadline() { return responseDeadline; }
    public void setResponseDeadline(Instant responseDeadline) { this.responseDeadline = responseDeadline; }
    public AssignmentResponse getAssignmentResponse() { return assignmentResponse; }
    public void setAssignmentResponse(AssignmentResponse assignmentResponse) { this.assignmentResponse = assignmentResponse; }
    public long getVersion() { return version; }
    public void setVersion(long version) { this.version = version; }
}
