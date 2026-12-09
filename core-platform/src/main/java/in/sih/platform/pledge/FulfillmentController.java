package in.sih.platform.pledge;

import in.sih.platform.challenge.ChallengeService;
import jakarta.validation.Valid;
import java.util.UUID;
import org.springframework.data.domain.Page;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;

@RestController
public class FulfillmentController {
    private final FulfillmentService service;
    private final ChallengeService users;
    public FulfillmentController(FulfillmentService service,ChallengeService users) {this.service=service;this.users=users;}
    @GetMapping("/api/projects/{id}/pledges") @PreAuthorize("hasAnyRole('UNIVERSITY','ADMIN','GOVERNMENT')")
    public Page<FulfillmentService.Summary> project(@PathVariable UUID id,@AuthenticationPrincipal Jwt jwt,
            @RequestParam(defaultValue="0") int page,@RequestParam(defaultValue="20") int size) {
        return service.project(id,users.actor(UUID.fromString(jwt.getSubject())),page,size);
    }
    @GetMapping("/api/pledges/{id}/entries") @PreAuthorize("hasAnyRole('UNIVERSITY','INDUSTRY','ADMIN','GOVERNMENT')")
    public Page<FulfillmentService.Entry> history(@PathVariable UUID id,@AuthenticationPrincipal Jwt jwt,
            @RequestParam(defaultValue="0") int page,@RequestParam(defaultValue="20") int size) {
        return service.history(id,users.actor(UUID.fromString(jwt.getSubject())),page,size);
    }
    @PutMapping("/api/pledges/{id}/measure") @PreAuthorize("hasRole('INDUSTRY')")
    public FulfillmentService.Summary measure(@PathVariable UUID id,@AuthenticationPrincipal Jwt jwt,@Valid @RequestBody FulfillmentService.Measure input) {
        return service.measure(id,users.actor(UUID.fromString(jwt.getSubject())),input);
    }
    @PostMapping("/api/pledges/{id}/deliveries") @PreAuthorize("hasRole('INDUSTRY')")
    public FulfillmentService.Entry deliver(@PathVariable UUID id,@AuthenticationPrincipal Jwt jwt,@Valid @RequestBody FulfillmentService.Input input) {
        return service.record(id,null,users.actor(UUID.fromString(jwt.getSubject())),input);
    }
    @PostMapping("/api/pledges/{id}/deliveries/{delivery}/receipts") @PreAuthorize("hasRole('UNIVERSITY')")
    public FulfillmentService.Entry receive(@PathVariable UUID id,@PathVariable UUID delivery,@AuthenticationPrincipal Jwt jwt,@Valid @RequestBody FulfillmentService.Input input) {
        return service.record(id,delivery,users.actor(UUID.fromString(jwt.getSubject())),input);
    }
}
