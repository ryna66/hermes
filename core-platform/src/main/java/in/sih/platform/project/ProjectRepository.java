package in.sih.platform.project;
import java.util.UUID;
import org.springframework.data.jpa.repository.*;
public interface ProjectRepository extends JpaRepository<Project, UUID> {     java.util.Optional<Project> findByChallengeId(UUID challengeId);

    interface SupportRow { Project getProject(); Milestone getMilestone(); }
    @Query("""
        select p as project, m as milestone from Project p join fetch p.challenge left join Milestone m on m.project=p
        where p.id in (select item.id from Project item where item.challenge.status in :statuses
                       order by case when :byTitle = true then lower(item.title) end,
                                case when :newest = true then item.createdAt end desc,
                                case when :newest = false and :byTitle = false then item.createdAt end,
                                item.id limit :size offset :start)
        order by case when :byTitle = true then lower(p.title) end,
                 case when :newest = true then p.createdAt end desc,
                 case when :newest = false and :byTitle = false then p.createdAt end,
                 p.id,m.createdAt,m.id
        """)
    java.util.List<SupportRow> supportPage(java.util.Set<in.sih.platform.challenge.ChallengeStatus> statuses, int size, long start, boolean newest, boolean byTitle);
    long countByChallengeStatusIn(java.util.Set<in.sih.platform.challenge.ChallengeStatus> statuses);
}
