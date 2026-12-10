package in.sih.platform.auth;

import jakarta.persistence.*;
import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "email_challenge")
class EmailChallenge {
    enum Purpose { REGISTER, ACTIVATE, RESET, LINK, LOGIN }

    @Id UUID id = UUID.randomUUID();
    UUID userId;
    String email;
    String name;
    @Enumerated(EnumType.STRING) Purpose purpose;
    String digest;
    Instant expiresAt;
    Instant resendAfter;
    UUID generation;
    int attempts;
    int credentialVersion;
}
