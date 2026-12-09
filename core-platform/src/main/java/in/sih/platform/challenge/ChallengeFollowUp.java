package in.sih.platform.challenge;

import in.sih.platform.config.MutableEntity;
import in.sih.platform.user.User;
import jakarta.persistence.*;
import java.time.Instant;
import java.util.UUID;

@Entity @Table(name="challenge_follow_up",uniqueConstraints=@UniqueConstraint(columnNames={"challenge_id","submission_key"}))
public class ChallengeFollowUp extends MutableEntity {
    @ManyToOne(fetch=FetchType.LAZY,optional=false) @JoinColumn(name="challenge_id",nullable=false)
    Challenge challenge;
    @Column(nullable=false,length=5000) String explanation;
    @Column(nullable=false) UUID submissionKey;
    @Column(length=5000) String reviewNote;
    @ManyToOne(fetch=FetchType.LAZY) @JoinColumn(name="reviewed_by_id") User reviewedBy;
    Instant reviewedAt;
}
