package in.sih.platform.auth;

import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;

@Entity
@Table(name = "identity_limit")
class IdentityBucket {
    @Id String bucket;
    Instant expiresAt;
    int hits;

    protected IdentityBucket() { }

    IdentityBucket(String bucket, Instant expiresAt) {
        this.bucket = bucket;
        this.expiresAt = expiresAt;
        hits = 1;
    }
}
