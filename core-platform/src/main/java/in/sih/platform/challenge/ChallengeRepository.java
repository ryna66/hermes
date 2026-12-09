package in.sih.platform.challenge;
import java.util.List;
import java.util.UUID;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.*;
public interface ChallengeRepository extends JpaRepository<Challenge, UUID>, JpaSpecificationExecutor<Challenge> {
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    List<Challenge> findByIdInOrderByIdAsc(List<UUID> ids);

    List<Challenge> findByStatusAndAssignmentResponseAndReassignmentRequiredFalseAndResponseDeadlineLessThanEqual(
            ChallengeStatus status, AssignmentResponse response, java.time.Instant now);
    boolean existsBySponsorPilotFacultyId(UUID id);
    boolean existsByDuplicateOfId(UUID id);

    @Query("""
        from Challenge c where c.duplicateOf is null and c.status <> REJECTED and c.id <> :id
        and c.embeddingModel = :model and c.embeddingText is not null and c.createdAt <= :created
        and c.latitude between :south and :north
        """)
    List<Challenge> nearby(UUID id, String model, java.time.Instant created, double south, double north);

    interface Workload { UUID getUniversity(); long getTotal(); }
    @Query("""
        select c.assignedUniversity.id as university, count(c) as total from Challenge c
        where c.assignedUniversity is not null and c.status not in (IMPACT_EVALUATED,REJECTED)
        group by c.assignedUniversity.id
        """)
    List<Workload> workloads();

    interface ReportGroup {
        ChallengeStatus getStatus(); Category getCategory(); String getDistrict(); UUID getUniversity();
        long getTotal(); long getMerged();
    }
    @Query("""
        select c.status as status, c.category as category, c.district as district,
        c.assignedUniversity.id as university, count(c) as total, count(c.duplicateOf.id) as merged
        from Challenge c group by c.status,c.category,c.district,c.assignedUniversity.id
        """)
    List<ReportGroup> reportGroups();
}
