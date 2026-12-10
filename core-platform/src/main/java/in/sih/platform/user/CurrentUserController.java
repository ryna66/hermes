package in.sih.platform.user;

import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
public class CurrentUserController {
    private final UserRepository users;
    public CurrentUserController(UserRepository users) { this.users = users; }
    public record Account(UUID id, String name, Role role, UUID organizationId, boolean emailEnrollmentAvailable) {
        static Account of(User u) {
            boolean canEnroll = u.getEmail() == null && u.getPhone() != null
                    && (u.getRole() == Role.CITIZEN || u.getRole() == Role.UNIVERSITY || u.getRole() == Role.INDUSTRY);
            return new Account(u.getId(), u.getName(), u.getRole(), u.getOrganization()==null ? null : u.getOrganization().getId(), canEnroll);
        }
    }

    @GetMapping("/api/users/me")
    @PreAuthorize("isAuthenticated()")
    public Account me(@AuthenticationPrincipal Jwt jwt) {
        User user = users.findById(UUID.fromString(jwt.getSubject())).filter(User::getActive)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Account is unavailable"));
        return Account.of(user);
    }
}
