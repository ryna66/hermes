package in.sih.platform.challenge;

import in.sih.platform.config.ListOrder;

import java.util.UUID;
import org.springframework.data.domain.Page;
import org.springframework.http.*;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;

@RestController
public class ChallengeFollowUpController {
    private final ChallengeFollowUpService service;
    public ChallengeFollowUpController(ChallengeFollowUpService service) { this.service=service; }
    public record Report(String explanation,UUID submissionKey) { }
    public record Review(String reviewNote) { }
    @GetMapping("/api/challenges/{id}/follow-ups") @PreAuthorize("hasAnyRole('CITIZEN','ADMIN','GOVERNMENT')")
    public ChallengeFollowUpService.History history(@PathVariable UUID id,@AuthenticationPrincipal Jwt jwt,
            @RequestParam(defaultValue="0") int page,@RequestParam(defaultValue="20") int size) {
        return service.history(id,UUID.fromString(jwt.getSubject()),page,size);
    }
    @GetMapping("/api/government/follow-ups") @PreAuthorize("hasRole('GOVERNMENT')")
    public Page<ChallengeFollowUpService.Pending> pending(@AuthenticationPrincipal Jwt jwt,
            @RequestParam(defaultValue="0") int page,@RequestParam(defaultValue="20") int size, @RequestParam(defaultValue="OLDEST") ListOrder sort) {
        return service.pending(UUID.fromString(jwt.getSubject()),page,size,sort);
    }
    @PostMapping("/api/challenges/{id}/follow-ups") @PreAuthorize("hasRole('CITIZEN')")
    public ResponseEntity<ChallengeFollowUpService.Entry> report(@PathVariable UUID id,@AuthenticationPrincipal Jwt jwt,@RequestBody Report input) {
        var result=service.report(id,UUID.fromString(jwt.getSubject()),input.explanation(),input.submissionKey());
        return ResponseEntity.status(result.created() ? HttpStatus.CREATED : HttpStatus.OK).body(result.entry());
    }
    @PostMapping("/api/challenges/{id}/follow-ups/{followUpId}/review") @PreAuthorize("hasRole('GOVERNMENT')")
    public ChallengeFollowUpService.Entry review(@PathVariable UUID id,@PathVariable UUID followUpId,@AuthenticationPrincipal Jwt jwt,@RequestBody Review input) {
        return service.review(id,followUpId,UUID.fromString(jwt.getSubject()),input.reviewNote());
    }
}
