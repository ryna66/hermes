package in.sih.platform.challenge;

import in.sih.platform.config.MutableEntity;
import in.sih.platform.user.User;
import jakarta.persistence.*;
import java.time.Instant;

@Entity
@Table(name = "challenge_publication_entry")
public class PublicationEntry extends MutableEntity {
    public enum Request { CORRECTION, WITHDRAWAL }
    public enum Decision { NO_CHANGE, HIDE_REPORT, HIDE_AUDIO, HIDE_TRANSCRIPT }

    @ManyToOne(fetch = FetchType.LAZY, optional = false) @JoinColumn(name = "challenge_id", nullable = false)
    Challenge challenge;
    @Enumerated(EnumType.STRING) @Column(length = 20) Request requestType;
    @Column(length = 2000) String explanation;
    @Enumerated(EnumType.STRING) @Column(length = 20) Decision decision;
    @Column(length = 2000) String reason;
    @ManyToOne(fetch = FetchType.LAZY) @JoinColumn(name = "reviewed_by_id") User reviewedBy;
    Instant reviewedAt;
}
