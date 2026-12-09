package in.sih.platform.auth;

import jakarta.persistence.*;
import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name="account_otp")
class AccountOtp {
    @Id @Column(name="user_id") UUID userId;
    @Column(length=64) String digest;
    @Column(nullable=false) Instant expiresAt;
    @Column(nullable=false) Instant resendAfter;
    @Column(nullable=false) int attempts;

    protected AccountOtp() {}
    AccountOtp(UUID userId) { this.userId=userId; }
}
