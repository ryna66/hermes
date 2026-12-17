package in.sih.platform.organization;
import java.util.UUID;
import org.springframework.data.domain.*;
import org.springframework.data.jpa.repository.*;
public interface OrganizationRepository extends JpaRepository<Organization, UUID> {
    boolean existsByTypeAndNameIgnoreCase(OrganizationType type, String name);
    Page<Organization> findByType(OrganizationType type, Pageable pageable);
    java.util.List<Organization> findByType(OrganizationType type);
    java.util.List<Organization> findByTypeAndName(OrganizationType type, String name);
}
