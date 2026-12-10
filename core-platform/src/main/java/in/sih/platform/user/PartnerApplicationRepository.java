package in.sih.platform.user;

import jakarta.persistence.LockModeType;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;

interface PartnerApplicationRepository extends JpaRepository<PartnerApplication, UUID> {
    Optional<PartnerApplication> findByReferenceDigest(String digest);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    Optional<PartnerApplication> findLockedById(UUID id);

    Page<PartnerApplication> findByStatus(PartnerApplication.Status status, Pageable page);
}
