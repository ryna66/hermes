package in.sih.platform.project;

import in.sih.platform.config.ListOrder;

import in.sih.platform.challenge.ChallengeService;
import jakarta.validation.Valid;
import java.util.UUID;
import org.springframework.data.domain.Page;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;

@RestController @RequestMapping("/api/sponsor-pilots")
@PreAuthorize("hasAnyRole('ADMIN','UNIVERSITY','INDUSTRY')")
public class SponsorPilotController {
    private final SponsorPilotService pilots;
    private final ChallengeService challenges;
    SponsorPilotController(SponsorPilotService pilots, ChallengeService challenges) { this.pilots=pilots; this.challenges=challenges; }
    @GetMapping
    public Page<SponsorPilotService.View> inbox(@AuthenticationPrincipal Jwt jwt,@RequestParam(defaultValue="0") int page,
                                            @RequestParam(defaultValue="20") int size, @RequestParam(defaultValue="NEWEST") ListOrder sort) {
        return pilots.inbox(challenges.actor(UUID.fromString(jwt.getSubject())),page,size,sort);
    }
    @PostMapping("/{challengeId}")
    public SponsorPilotService.View update(@PathVariable UUID challengeId,@AuthenticationPrincipal Jwt jwt,
                                           @Valid @RequestBody SponsorPilotService.Input input) {
        return pilots.act(challengeId,challenges.actor(UUID.fromString(jwt.getSubject())),input);
    }
}
