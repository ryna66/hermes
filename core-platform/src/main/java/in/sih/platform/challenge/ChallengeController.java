package in.sih.platform.challenge;

import in.sih.platform.config.ListOrder;

import in.sih.platform.workflow.*;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import java.util.UUID;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.data.domain.Page;
import org.springframework.http.*;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

@RestController
public class ChallengeController {
    private final ChallengeService challenges;
    private final WorkflowService workflow;
    public ChallengeController(ChallengeService challenges, WorkflowService workflow) {
        this.challenges = challenges; this.workflow = workflow;
    }
    @PostMapping(value = "/api/challenges", consumes = MediaType.APPLICATION_JSON_VALUE)
    @ResponseStatus(HttpStatus.CREATED) @PreAuthorize("hasRole('CITIZEN')")
    public ChallengeService.View submit(@AuthenticationPrincipal Jwt jwt, @Valid @RequestBody ChallengeInput input) {
        return challenges.submit(UUID.fromString(jwt.getSubject()), input, null, null);
    }
    @PostMapping(value = "/api/challenges", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @ResponseStatus(HttpStatus.CREATED) @PreAuthorize("hasRole('CITIZEN')")
    public ChallengeService.View upload(@AuthenticationPrincipal Jwt jwt,
            @Valid @RequestPart("challenge") ChallengeInput input,
            @RequestPart(value = "photo", required = false) MultipartFile photo,
            @RequestPart(value = "audio", required = false) MultipartFile audio) {
        return challenges.submit(UUID.fromString(jwt.getSubject()), input, photo, audio);
    }
    @GetMapping("/api/challenges")
    public Page<ChallengeService.View> explore(@RequestParam(required = false) String district,
            @RequestParam(required = false) Category category, @RequestParam(required = false) ChallengeStatus status, @RequestParam(defaultValue="false") boolean uncategorized,
            @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "20") int size, @RequestParam(defaultValue="NEWEST") ListOrder sort) {
        return challenges.explore(district, category, uncategorized, status, page, size, sort);
    }
    @GetMapping("/api/challenges/{id}")
    public ChallengeService.Detail detail(@PathVariable UUID id, @AuthenticationPrincipal Jwt jwt) { return challenges.detail(id, jwt==null ? null : UUID.fromString(jwt.getSubject())); }
    @GetMapping("/api/challenges/{id}/audio")
    public ResponseEntity<ByteArrayResource> audio(@PathVariable UUID id, @AuthenticationPrincipal Jwt jwt) {
        var audio = challenges.audio(id, jwt == null ? null : UUID.fromString(jwt.getSubject()));
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .contentType(MediaType.parseMediaType(audio.contentType())).body(new ByteArrayResource(audio.bytes()));
    }
    @GetMapping("/api/challenges/{id}/photo") @PreAuthorize("hasAnyRole('CITIZEN','ADMIN')")
    public ResponseEntity<ByteArrayResource> photo(@PathVariable UUID id, @AuthenticationPrincipal Jwt jwt) {
        var photo = challenges.photo(id, UUID.fromString(jwt.getSubject()));
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .contentType(MediaType.parseMediaType(photo.contentType())).body(new ByteArrayResource(photo.bytes()));
    }
    public record Transcript(@jakarta.validation.constraints.NotBlank @jakarta.validation.constraints.Size(max = 5000) String text,
                             @jakarta.validation.constraints.Size(max = 5000) String previous) { }
    @PutMapping("/api/challenges/{id}/transcript") @PreAuthorize("hasRole('CITIZEN')")
    public ChallengeService.View publishTranscript(@PathVariable UUID id, @AuthenticationPrincipal Jwt jwt,
                                                   @Valid @RequestBody Transcript input) {
        return challenges.publishTranscript(id, UUID.fromString(jwt.getSubject()), input.text(), input.previous());
    }

    public record Transition(@NotNull ChallengeStatus toState, String reason, Category category, String impactSummary) { }
    @PostMapping("/api/challenges/{id}/transitions")
    @PreAuthorize("hasAnyRole('ADMIN','UNIVERSITY','GOVERNMENT')")
    public ChallengeService.View transition(@PathVariable UUID id, @AuthenticationPrincipal Jwt jwt, @Valid @RequestBody Transition input) {
        var actor = challenges.actor(UUID.fromString(jwt.getSubject()));
        return ChallengeService.View.forReader(workflow.genericTransition(id, actor,
                new WorkflowService.Command(input.toState(), input.reason(), input.category(), null, input.impactSummary())), actor);
    }
    public record Assignment(@NotNull UUID universityId) { }
    @PostMapping("/api/admin/challenges/{id}/assignment") @PreAuthorize("hasRole('ADMIN')")
    public ChallengeService.View assign(@PathVariable UUID id, @AuthenticationPrincipal Jwt jwt, @Valid @RequestBody Assignment input) {
        return ChallengeService.View.forModerator(workflow.assign(id, challenges.actor(UUID.fromString(jwt.getSubject())), input.universityId()));
    }
    public record Response(@NotNull AssignmentResponse response, String reason) { }
    @PostMapping("/api/challenges/{id}/assignment-response") @PreAuthorize("hasRole('UNIVERSITY')")
    public ChallengeService.View respond(@PathVariable UUID id, @AuthenticationPrincipal Jwt jwt, @Valid @RequestBody Response input) {
        var actor = challenges.actor(UUID.fromString(jwt.getSubject()));
        return ChallengeService.View.forReader(workflow.respond(id, actor, input.response(), input.reason()), actor);
    }
    @PostMapping("/api/challenges/{id}/confirm-fixed") @PreAuthorize("hasRole('CITIZEN')")
    public ChallengeService.View confirmFixed(@PathVariable UUID id, @AuthenticationPrincipal Jwt jwt) {
        var actor = challenges.actor(UUID.fromString(jwt.getSubject()));
        return ChallengeService.View.forReader(workflow.confirmFixed(id, actor), actor);
    }
}
