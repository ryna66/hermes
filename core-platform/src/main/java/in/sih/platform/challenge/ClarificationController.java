package in.sih.platform.challenge;

import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;

@RestController
public class ClarificationController {
    private final ClarificationService service;
    public ClarificationController(ClarificationService service) { this.service=service; }
    public record Question(String question) { }
    public record Reply(String reply) { }
    @GetMapping("/api/challenges/{id}/clarifications") @PreAuthorize("hasAnyRole('ADMIN','CITIZEN')")
    public ClarificationService.History history(@PathVariable UUID id,@AuthenticationPrincipal Jwt jwt,
            @RequestParam(defaultValue="0") int page,@RequestParam(defaultValue="20") int size) {
        return service.history(id,UUID.fromString(jwt.getSubject()),page,size);
    }
    @PostMapping("/api/admin/challenges/{id}/clarifications") @PreAuthorize("hasRole('ADMIN')") @ResponseStatus(HttpStatus.CREATED)
    public ClarificationService.Entry ask(@PathVariable UUID id,@AuthenticationPrincipal Jwt jwt,@RequestBody Question input) {
        return service.ask(id,UUID.fromString(jwt.getSubject()),input.question());
    }
    @PostMapping("/api/challenges/{id}/clarifications/{clarificationId}/reply") @PreAuthorize("hasRole('CITIZEN')")
    public ClarificationService.Entry reply(@PathVariable UUID id,@PathVariable UUID clarificationId,@AuthenticationPrincipal Jwt jwt,@RequestBody Reply input) {
        return service.reply(id,clarificationId,UUID.fromString(jwt.getSubject()),input.reply());
    }
}
