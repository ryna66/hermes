package in.sih.platform.auth;

import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

interface AccountOtpRepository extends JpaRepository<AccountOtp, UUID> {}
