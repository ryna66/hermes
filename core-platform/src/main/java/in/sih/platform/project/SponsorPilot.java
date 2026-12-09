package in.sih.platform.project;

import in.sih.platform.config.BaseEntity;
import in.sih.platform.challenge.*;
import in.sih.platform.user.User;
import jakarta.persistence.*;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

@Entity
public class SponsorPilot extends BaseEntity {
    public enum Stage { INVITED, ESTIMATED, PARTIAL, APPROVED, CLOSED, RELEASED, PROJECT_CREATED, CONFIRMED }
    @Enumerated(EnumType.STRING) Stage stage;
    UUID universityId, sponsorId, facultyId, projectId, pledgeId;
    @Column(columnDefinition="text") String approach;
    @Column(precision=19, scale=2) BigDecimal estimate;
    @Column(precision=19, scale=2) BigDecimal offer;
    Integer estimateMinutes, proposalMinutes;
    @ElementCollection @CollectionTable(name="pilot_decision",joinColumns=@JoinColumn(name="pilot_id"))
    @OrderColumn(name="sequence_number")
    List<Decision> decisions = new ArrayList<>();

    @Embeddable
    public record Decision(String action, UUID actorId, Instant decidedAt, @Column(columnDefinition="text") String reason) {}
    public UUID university() { return universityId; }
    public UUID sponsor() { return sponsorId; }
    public Stage stage() { return stage; }
    public boolean released() { return stage == Stage.RELEASED; }
    public void record(String action, User actor, Instant at, String reason) {
        decisions.add(new Decision(action, actor.getId(), at, reason));
    }
    public void close(User actor, Instant at, String reason) {
        if (stage != Stage.CLOSED && !released()) {
            stage = Stage.CLOSED;
            record("CLOSED",actor,at,reason);
        }
    }
    public static void check(boolean condition, String message) {
        if (!condition) throw new ResponseStatusException(HttpStatus.CONFLICT,message);
    }
    public void requireApproved(UUID university) {
        check(released() || (stage == Stage.APPROVED && universityId.equals(university)),
                "Funding approval for the invited university or release to ordinary allocation is required");
    }
    public boolean blocksProposal() { return stage != Stage.APPROVED && !released(); }
}
