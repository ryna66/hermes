package in.sih.platform.user;

import jakarta.persistence.*;
import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "partner_application")
class PartnerApplication {
    enum Status { PENDING, APPROVED, REJECTED }

    @Id UUID id = UUID.randomUUID();
    String name;
    @Enumerated(EnumType.STRING) Role role;
    String organizationName;
    String jobTitle;
    String email;
    String referenceDigest;
    @Enumerated(EnumType.STRING) Status status = Status.PENDING;
    Instant submittedAt;
    UUID decidedById;
    Instant decidedAt;
    String applicantMessage;
    String verificationNote;
    UUID organizationId;
    UUID accountId;
}
