package in.sih.platform.user;

import in.sih.platform.config.ListOrder;

import static in.sih.platform.auth.IdentitySecrets.normalizeEmail;
import static in.sih.platform.user.PartnerApplication.Status.*;

import in.sih.platform.auth.EmailIdentityService;
import in.sih.platform.auth.IdentityLimit;
import in.sih.platform.organization.OrganizationRepository;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Clock;
import java.time.Instant;
import java.util.HexFormat;
import java.util.Objects;
import java.util.UUID;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

@Service
class PartnerApplicationService {
    private final PartnerApplicationRepository applications;
    private final UserRepository users;
    private final OrganizationRepository organizations;
    private final IdentityLimit limits;
    private final EmailIdentityService identity;
    private final Clock clock;
    private final TransactionTemplate transaction;

    PartnerApplicationService(PartnerApplicationRepository applications, UserRepository users, OrganizationRepository organizations,
            IdentityLimit limits, EmailIdentityService identity, Clock clock,
            PlatformTransactionManager transactionManager) {
        this.applications = applications;
        this.users = users;
        this.organizations = organizations;
        this.limits = limits;
        this.identity = identity;
        this.clock = clock;
        transaction = new TransactionTemplate(transactionManager);
    }

    @Transactional
    Submission submit(PartnerApplicationController.Application input) {
        if (input.role() != Role.UNIVERSITY && input.role() != Role.INDUSTRY)
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Choose University or Industry");
        limits.lock();
        String email = normalizeEmail(input.email());
        String digest = referenceDigest(input.referenceCode());
        var existing = applications.findByReferenceDigest(digest).orElse(null);
        if (existing != null) {
            if (existing.role != input.role() || !existing.name.equals(input.name().strip())
                    || !existing.organizationName.equals(input.organizationName().strip())
                    || !existing.jobTitle.equals(input.jobTitle().strip()) || !existing.email.equals(email)) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "This reference already belongs to another application");
            }
            return new Submission(publicView(existing), false);
        }
        var application = new PartnerApplication();
        application.name = input.name().strip();
        application.role = input.role();
        application.organizationName = input.organizationName().strip();
        application.jobTitle = input.jobTitle().strip();
        application.email = email;
        application.referenceDigest = digest;
        application.submittedAt = clock.instant();
        applications.save(application);
        return new Submission(publicView(application), true);
    }

    PublicView status(String code) {
        if (code == null || !code.matches("[A-Za-z0-9_-]{43}")) throw missing();
        return applications.findByReferenceDigest(referenceDigest(code))
                .map(PartnerApplicationService::publicView).orElseThrow(PartnerApplicationService::missing);
    }

    Page<Review> list(PartnerApplication.Status status, int page, int size, ListOrder sort) {
        if (page < 0 || size < 1 || size > 100) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid page or size");
        return applications.findByStatus(status, PageRequest.of(page, size, sort.byDateOrTitle("submittedAt", "name")))
                .map(PartnerApplicationService::review);
    }

    DecisionResult decide(UUID actor, UUID id, PartnerApplicationController.Decision input) {
        boolean approve = input.decision() == APPROVED;
        String note = clean(input.verificationNote());
        String message = clean(input.applicantMessage());
        if (input.decision() == PENDING || (approve && (input.organizationId() == null || note == null))
                || (!approve && input.organizationId() != null)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Approval requires an organization and verification note");
        }
        SavedDecision decision = transaction.execute(status -> {
            limits.lock();
            if (!users.existsByIdAndRoleAndActiveTrue(actor, Role.ADMIN))
                throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Administrator access required");
            var application = applications.findLockedById(id).orElseThrow(PartnerApplicationService::missing);
            if (application.status != PENDING) {
                if (input.decision() != application.status || !Objects.equals(input.organizationId(), application.organizationId)
                        || !Objects.equals(note, application.verificationNote) || !Objects.equals(message, application.applicantMessage)) {
                    throw new ResponseStatusException(HttpStatus.CONFLICT, "This application already has a different decision. Reload and review it.");
                }
                return new SavedDecision(review(application), false);
            }
            if (approve) {
                var organization = organizations.findById(input.organizationId())
                        .filter(org -> org.getType().name().equals(application.role.name()))
                        .orElseThrow(() -> new ResponseStatusException(HttpStatus.BAD_REQUEST, "Choose an organization matching the application's role"));
                if (users.existsByEmail(application.email))
                    throw new ResponseStatusException(HttpStatus.CONFLICT, "Email belongs to an existing account. Verify ownership before proceeding.");
                var user = new User();
                user.setName(application.name);
                user.setEmail(application.email);
                user.setRole(application.role);
                user.setOrganization(organization);
                user.setActive(true);
                application.accountId = users.saveAndFlush(user).getId();
                application.organizationId = organization.getId();
            }
            application.status = input.decision();
            application.decidedById = actor;
            application.decidedAt = clock.instant();
            application.verificationNote = note;
            application.applicantMessage = message;
            return new SavedDecision(review(application), approve);
        });
        String delivery = "NOT_ATTEMPTED";
        if (decision.sendActivation) delivery = identity.activatePartner(decision.review.accountId) ? "SENT" : "FAILED";
        return new DecisionResult(decision.review, delivery);
    }

    private static String clean(String text) {
        return text == null || text.isBlank() ? null : text.strip();
    }

    private static String referenceDigest(String code) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(code.getBytes(StandardCharsets.US_ASCII)));
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException("SHA-256 unavailable", ex);
        }
    }

    private static ResponseStatusException missing() {
        return new ResponseStatusException(HttpStatus.NOT_FOUND, "Application unavailable");
    }

    private static PublicView publicView(PartnerApplication application) {
        return new PublicView(application.status, application.submittedAt, application.decidedAt, application.applicantMessage);
    }

    private static Review review(PartnerApplication application) {
        return new Review(application.id, application.name, application.role, application.organizationName, application.jobTitle,
                application.email, application.status, application.submittedAt, application.decidedAt, application.applicantMessage,
                application.verificationNote, application.decidedById, application.organizationId, application.accountId);
    }

    record Submission(PublicView view, boolean created) { }
    record PublicView(PartnerApplication.Status status, Instant submittedAt, Instant decidedAt, String applicantMessage) { }
    record Review(UUID id, String name, Role role, String organizationName, String jobTitle, String email,
            PartnerApplication.Status status, Instant submittedAt, Instant decidedAt, String applicantMessage,
            String verificationNote, UUID decidedById, UUID organizationId, UUID accountId) { }
    private record SavedDecision(Review review, boolean sendActivation) { }
    record DecisionResult(Review decision, String activationDelivery) { }
}
