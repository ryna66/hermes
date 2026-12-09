package in.sih.platform.challenge;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.util.UUID;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;

@RestController
public class PublicationController {
    private final PublicationService publication;

    public PublicationController(PublicationService publication) { this.publication = publication; }

    public record AudioChoice(@NotNull Boolean publish) { }
    public record Request(@NotNull PublicationEntry.Request type, @NotBlank @Size(max = 2000) String explanation) { }
    public record Moderation(UUID requestId, @NotNull PublicationEntry.Decision decision,
                             @NotBlank @Size(max = 2000) String reason) { }

    @PutMapping("/api/challenges/{id}/audio-publication") @PreAuthorize("hasRole('CITIZEN')")
    public ChallengeService.View audio(@PathVariable UUID id, @AuthenticationPrincipal Jwt jwt, @Valid @RequestBody AudioChoice choice) {
        return publication.audio(id, UUID.fromString(jwt.getSubject()), choice.publish());
    }

    @GetMapping("/api/challenges/{id}/publication") @PreAuthorize("hasAnyRole('CITIZEN','ADMIN')")
    public PublicationService.History history(@PathVariable UUID id, @AuthenticationPrincipal Jwt jwt,
            @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "20") int size) {
        return publication.history(id, UUID.fromString(jwt.getSubject()), page, size);
    }

    @PostMapping("/api/challenges/{id}/publication") @PreAuthorize("hasRole('CITIZEN')")
    public PublicationService.Entry request(@PathVariable UUID id, @AuthenticationPrincipal Jwt jwt, @Valid @RequestBody Request request) {
        return publication.request(id, UUID.fromString(jwt.getSubject()), request.type(), request.explanation());
    }

    @PostMapping("/api/admin/challenges/{id}/publication") @PreAuthorize("hasRole('ADMIN')")
    public PublicationService.Entry moderate(@PathVariable UUID id, @AuthenticationPrincipal Jwt jwt, @Valid @RequestBody Moderation input) {
        return publication.moderate(id, UUID.fromString(jwt.getSubject()), input.requestId(), input.decision(), input.reason());
    }
}
