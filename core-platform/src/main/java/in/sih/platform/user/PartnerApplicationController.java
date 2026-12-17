package in.sih.platform.user;

import in.sih.platform.config.ListOrder;

import in.sih.platform.auth.IdentityLimit;
import in.sih.platform.auth.IdentitySecrets;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.util.UUID;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.data.domain.Page;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;

@RestController
@ConditionalOnProperty(name = "auth.email.enabled", havingValue = "true")
class PartnerApplicationController {
    private final PartnerApplicationService applications;
    private final IdentityLimit limits;

    PartnerApplicationController(PartnerApplicationService applications, IdentityLimit limits) {
        this.applications = applications;
        this.limits = limits;
    }

    @PostMapping("/api/partner-applications")
    ResponseEntity<PartnerApplicationService.PublicView> submit(@Valid @RequestBody Application input, HttpServletRequest request) {
        limits.request("application", request.getRemoteAddr(), IdentitySecrets.normalizeEmail(input.email), 30, 5);
        var result = applications.submit(input);
        return ResponseEntity.status(result.created() ? HttpStatus.CREATED : HttpStatus.OK).body(result.view());
    }

    @PostMapping("/api/partner-applications/status")
    PartnerApplicationService.PublicView status(@RequestBody Reference input, HttpServletRequest request) {
        limits.request("application-status", request.getRemoteAddr(), null, 60, 0);
        return applications.status(input.referenceCode);
    }

    @GetMapping("/api/admin/partner-applications") @PreAuthorize("hasRole('ADMIN')")
    Page<PartnerApplicationService.Review> list(@RequestParam(defaultValue = "PENDING") PartnerApplication.Status status,
            @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "20") int size, @RequestParam(defaultValue="OLDEST") ListOrder sort) {
        return applications.list(status, page, size, sort);
    }

    @PostMapping("/api/admin/partner-applications/{id}/decision") @PreAuthorize("hasRole('ADMIN')")
    PartnerApplicationService.DecisionResult decide(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id,
            @Valid @RequestBody Decision input) {
        return applications.decide(UUID.fromString(jwt.getSubject()), id, input);
    }

    @PostMapping("/api/admin/partners") @PreAuthorize("hasRole('ADMIN')")
    @ResponseStatus(HttpStatus.CREATED)
    PartnerApplicationService.RegistrationResult register(@AuthenticationPrincipal Jwt jwt,
            @Valid @RequestBody Registration input) {
        return applications.register(UUID.fromString(jwt.getSubject()), input);
    }

    record Registration(@NotBlank @Size(max = 200) String name, @NotNull Role role,
            @NotBlank @Email @Size(max = 254) @Pattern(regexp = "[^\\s,;<>\\p{Cntrl}]+") String email,
            UUID organizationId, @Valid NewOrganization newOrganization) { }
    record NewOrganization(@NotBlank @Size(max = 255) String name, @NotBlank @Size(max = 255) String address,
            @NotBlank @Size(max = 2000) String description,
            @NotNull @DecimalMin("-90") @DecimalMax("90") Double latitude,
            @NotNull @DecimalMin("-180") @DecimalMax("180") Double longitude) { }

    record Application(@NotBlank @Size(max = 200) String name, @NotNull Role role,
            @NotBlank @Size(max = 200) String organizationName, @NotBlank @Size(max = 120) String jobTitle,
            @NotBlank @Email @Size(max = 254) @Pattern(regexp = "[^\\s,;<>\\p{Cntrl}]+") String email,
            @NotNull @Pattern(regexp = "[A-Za-z0-9_-]{43}") String referenceCode) { }
    record Reference(String referenceCode) { }
    record Decision(@NotNull PartnerApplication.Status decision, UUID organizationId, @Valid NewOrganization newOrganization,
            @Size(max = 1000) String verificationNote, @Size(max = 1000) String applicantMessage) { }
}
