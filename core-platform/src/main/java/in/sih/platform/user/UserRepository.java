package in.sih.platform.user;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
public interface UserRepository extends JpaRepository<User, UUID> {
    @org.springframework.data.jpa.repository.EntityGraph(attributePaths="organization")
    java.util.Optional<User> findWithOrganizationById(UUID id);
    java.util.Optional<User> findByPhone(String phone);
    @org.springframework.data.jpa.repository.Lock(jakarta.persistence.LockModeType.PESSIMISTIC_WRITE)
    java.util.Optional<User> findLockedByPhoneAndActiveTrue(String phone);
    java.util.Optional<User> findByEmailAndActiveTrue(String email);
    @org.springframework.data.jpa.repository.Lock(jakarta.persistence.LockModeType.PESSIMISTIC_WRITE)
    java.util.Optional<User> findLockedById(UUID id);
    boolean existsByEmail(String email);
    boolean existsByPhone(String phone);
    boolean existsByIdAndRoleAndActiveTrue(UUID id, Role role);
    boolean existsByIdAndRoleAndCredentialVersionAndActiveTrue(UUID id, Role role, int credentialVersion);
    boolean existsByRoleAndActiveTrue(Role role);
    java.util.List<User> findByRoleAndActiveTrue(Role role);
    java.util.List<User> findByOrganizationIdAndActiveTrue(UUID organizationId);
}
