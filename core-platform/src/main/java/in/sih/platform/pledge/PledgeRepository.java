package in.sih.platform.pledge;
import java.util.UUID;
import org.springframework.data.jpa.repository.*;
public interface PledgeRepository extends JpaRepository<Pledge, UUID> {
    java.util.Optional<Pledge> findByProjectIdAndIndustryOrganizationIdAndSubmissionKey(UUID projectId, UUID organizationId, UUID submissionKey);
    org.springframework.data.domain.Page<Pledge> findByProjectId(UUID id,org.springframework.data.domain.Pageable page);
    java.util.List<Pledge> findByProjectChallengeId(UUID challengeId);     java.util.List<Pledge> findByProjectId(UUID projectId);
org.springframework.data.domain.Page<Pledge> findByIndustryOrganizationId(UUID id, org.springframework.data.domain.Pageable pageable);

    interface SupportGroup {
        UUID getIndustry(); String getName(); SupportType getType(); String getCurrency();
        long getTotal(); java.math.BigDecimal getFunding();
    }
    @Query("""
        select p.industryOrganization.id as industry, p.industryOrganization.name as name, p.supportType as type,
        p.currency as currency, count(p) as total, sum(p.amount) as funding from Pledge p
        group by p.industryOrganization.id,p.industryOrganization.name,p.supportType,p.currency
        """)
    java.util.List<SupportGroup> supportGroups();
}
