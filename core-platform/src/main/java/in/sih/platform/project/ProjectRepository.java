package in.sih.platform.project;
import java.util.UUID;
import org.springframework.data.jpa.repository.*;
public interface ProjectRepository extends JpaRepository<Project, UUID> {     java.util.Optional<Project> findByChallengeId(UUID challengeId);

    interface SupportRow { Project getProject(); Milestone getMilestone(); }
    @Query("""
        select p as project, m as milestone from Project p join fetch p.challenge left join Milestone m on m.project=p
        where p.id in (select item.id from Project item where item.challenge.status in :statuses
                       order by item.createdAt,item.id limit :size offset :start)
        order by p.createdAt,p.id,m.createdAt,m.id
        """)
    java.util.List<SupportRow> supportPage(java.util.Set<in.sih.platform.challenge.ChallengeStatus> statuses, int size, long start);
    long countByChallengeStatusIn(java.util.Set<in.sih.platform.challenge.ChallengeStatus> statuses);
}
