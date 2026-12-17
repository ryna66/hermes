package in.sih.platform.user;

import static in.sih.platform.project.CollaborationService.paging;
import in.sih.platform.config.ListOrder;

import static in.sih.platform.auth.IdentitySecrets.normalizeEmail;
import static in.sih.platform.user.PartnerApplication.Status.*;

import in.sih.platform.auth.EmailIdentityService;
import in.sih.platform.auth.IdentityLimit;
import in.sih.platform.organization.Organization;
import in.sih.platform.organization.OrganizationRepository;
import in.sih.platform.organization.OrganizationType;
import in.sih.platform.user.PartnerApplicationController.NewOrganization;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Clock;
import java.time.Instant;
import java.util.HexFormat;
import java.util.Objects;
import java.util.UUID;
import org.springframework.data.domain.Page;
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
        return applications.findByStatus(status, paging(page, size, sort.byDateOrTitle("submittedAt", "name")))
                .map(PartnerApplicationService::review);
    }

    private void lockForAdmin(UUID actor) {
        limits.lock();
        if (!users.existsByIdAndRoleAndActiveTrue(actor, Role.ADMIN))
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Administrator access required");
    }

    RegistrationResult register(UUID actor, PartnerApplicationController.Registration input) {
        UUID accountId = transaction.execute(status -> {
            lockForAdmin(actor);
            if (input.role() != Role.UNIVERSITY && input.role() != Role.INDUSTRY)
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Choose University or Industry");
            return createPartner(input.name().strip(), normalizeEmail(input.email()), input.role(),
                    input.organizationId(), input.newOrganization()).getId();
        });
        return new RegistrationResult(accountId, identity.activatePartner(accountId) ? "SENT" : "FAILED");
    }

    private User createPartner(String name, String email, Role role, UUID organizationId, NewOrganization details) {
        if (users.existsByEmail(email))
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Email belongs to an existing account. Verify ownership before proceeding.");
        if ((organizationId == null) == (details == null))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Choose an existing organization or enter a new one");
        var type = OrganizationType.valueOf(role.name());
        Organization organization;
        if (details == null) {
            organization = organizations.findById(organizationId).filter(org -> org.getType() == type)
                    .orElseThrow(() -> new ResponseStatusException(HttpStatus.BAD_REQUEST, "Choose an organization matching the role"));
        } else {
            String orgName = details.name().strip();
            if (organizations.existsByTypeAndNameIgnoreCase(type, orgName))
                throw new ResponseStatusException(HttpStatus.CONFLICT, "Organization already exists. Select it from the directory.");
            organization = new Organization();
            organization.setName(orgName);
            organization.setType(type);
            organization.setAddress(details.address().strip());
            organization.setDescription(details.description().strip());
            organization.setLatitude(details.latitude());
            organization.setLongitude(details.longitude());
            organizations.save(organization);
        }
        var user = new User();
        user.setName(name);
        user.setEmail(email);
        user.setRole(role);
        user.setOrganization(organization);
        user.setActive(true);
        return users.saveAndFlush(user);
    }

    private boolean sameOrganization(UUID savedId, PartnerApplicationController.Decision input) {
        var details = input.newOrganization();
        if (details == null) return Objects.equals(input.organizationId(), savedId);
        return savedId != null && organizations.findById(savedId).filter(org ->
                org.getName().equals(details.name().strip()) && org.getAddress().equals(details.address().strip())
                && org.getDescription().equals(details.description().strip())
                && org.getLatitude() == details.latitude() && org.getLongitude() == details.longitude()).isPresent();
    }

    DecisionResult decide(UUID actor, UUID id, PartnerApplicationController.Decision input) {
        boolean approve = input.decision() == APPROVED;
        String note = clean(input.verificationNote());
        String message = clean(input.applicantMessage());
        boolean hasOrganization = input.organizationId() != null || input.newOrganization() != null;
        if (input.decision() == PENDING || approve != hasOrganization || (approve && note == null)
                || (input.organizationId() != null && input.newOrganization() != null)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Approval requires an organization and verification note");
        }
        SavedDecision decision = transaction.execute(status -> {
            lockForAdmin(actor);
            var application = applications.findLockedById(id).orElseThrow(PartnerApplicationService::missing);
            if (application.status != PENDING) {
                if (input.decision() != application.status || !sameOrganization(application.organizationId, input)
                        || !Objects.equals(note, application.verificationNote) || !Objects.equals(message, application.applicantMessage)) {
                    throw new ResponseStatusException(HttpStatus.CONFLICT, "This application already has a different decision. Reload and review it.");
                }
                return new SavedDecision(review(application), false);
            }
            if (approve) {
                var user = createPartner(application.name, application.email, application.role,
                        input.organizationId(), input.newOrganization());
                application.accountId = user.getId();
                application.organizationId = user.getOrganization().getId();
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
    record RegistrationResult(UUID accountId, String activationDelivery) { }
}
