package in.sih.platform.user;
import java.util.UUID;
import org.springframework.data.jpa.repository.*;
public interface FacultyProfileRepository extends JpaRepository<FacultyProfile, UUID> {
    java.util.List<FacultyProfile> findByOrganizationIdOrderByDepartmentAscNameAsc(UUID id);
    @Query("select distinct f from FacultyProfile f left join fetch f.expertiseTags where f.organization.id = ?1")
    java.util.List<FacultyProfile> draftingProfiles(UUID organizationId);
    @Query("select distinct f from FacultyProfile f left join fetch f.expertiseTags")
    java.util.List<FacultyProfile> matchingProfiles();
}
