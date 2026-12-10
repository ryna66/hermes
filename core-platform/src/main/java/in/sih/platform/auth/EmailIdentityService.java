package in.sih.platform.auth;

import static in.sih.platform.auth.EmailChallenge.Purpose.*;

import in.sih.platform.user.Role;
import in.sih.platform.user.User;
import in.sih.platform.user.UserRepository;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.EnumSet;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.Pbkdf2PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

@Service
public class EmailIdentityService {
    private static final Duration LINK_TTL = Duration.ofHours(24);
    private static final Duration RESET_TTL = Duration.ofMinutes(30);
    private static final Duration CODE_TTL = Duration.ofMinutes(5);
    private static final Duration COOLDOWN = Duration.ofSeconds(30);
    private static final int MAX_ATTEMPTS = 5;

    private final UserRepository users;
    private final EmailChallengeRepository challenges;
    private final AccountOtpRepository phoneCodes;
    private final IdentitySecrets secrets;
    private final IdentityLimit limits;
    private final EmailMail mail;
    private final Clock clock;
    private final TransactionTemplate transaction;
    private final Pbkdf2PasswordEncoder passwords = Pbkdf2PasswordEncoder.defaultsForSpringSecurity_v5_8();
    private final String unknownPassword = passwords.encode(UUID.randomUUID().toString());

    public EmailIdentityService(UserRepository users, EmailChallengeRepository challenges, AccountOtpRepository phoneCodes,
            IdentitySecrets secrets, IdentityLimit limits, EmailMail mail, Clock clock,
            PlatformTransactionManager transactionManager) {
        this.users = users;
        this.challenges = challenges;
        this.phoneCodes = phoneCodes;
        this.secrets = secrets;
        this.limits = limits;
        this.mail = mail;
        this.clock = clock;
        transaction = new TransactionTemplate(transactionManager);
    }

    void register(String name, String email) {
        if (!users.existsByEmail(email)) sendLink(email, name, null, REGISTER);
    }

    public boolean activatePartner(UUID userId) {
        User user = users.findById(userId).filter(EmailIdentityService::pendingActivation).orElse(null);
        return user != null && sendLink(user.getEmail(), null, user, ACTIVATE);
    }

    void resendActivation(String email) {
        users.findByEmailAndActiveTrue(email).filter(EmailIdentityService::pendingActivation)
                .ifPresent(user -> sendLink(email, null, user, ACTIVATE));
    }

    void requestReset(String email) {
        users.findByEmailAndActiveTrue(email).filter(EmailIdentityService::hasPassword)
                .ifPresent(user -> sendLink(email, null, user, RESET));
    }

    private boolean sendLink(String email, String name, User user, EmailChallenge.Purpose purpose) {
        String token = secrets.token();
        var challenge = newChallenge(email, user, purpose, purpose == RESET ? RESET_TTL : LINK_TTL);
        challenge.name = name;
        challenge.digest = secrets.digest("link", token);
        challenges.save(challenge);
        return mail.link(email, token, purpose == RESET);
    }

    public boolean enrollLegacy(UUID userId, String email) {
        String token = secrets.token();
        transaction.executeWithoutResult(status -> {
            limits.lock();
            User user = lockUser(userId);
            if (user.getPhone() == null || user.getEmail() != null || users.existsByEmail(email))
                throw new ResponseStatusException(HttpStatus.CONFLICT, "Account or email is unavailable");
            challenges.invalidate(userId, LINK);
            var challenge = newChallenge(email, user, LINK, LINK_TTL);
            challenge.digest = secrets.digest("link", token);
            challenges.save(challenge);
        });
        return mail.link(email, token, false);
    }

    void completeLink(String token, String password, boolean reset) {
        String digest = secrets.digest("link", token);
        var purposes = reset ? EnumSet.of(RESET) : EnumSet.of(REGISTER, ACTIVATE, LINK);
        var candidate = challenges.findByDigest(digest)
                .filter(challenge -> purposes.contains(challenge.purpose) && usable(challenge))
                .orElseThrow(EmailIdentityService::badLink);
        String hash = passwords.encode(password);
        transaction.executeWithoutResult(status -> {
            limits.lock();
            User user = candidate.userId == null ? null : users.findLockedById(candidate.userId)
                    .filter(User::getActive).filter(account -> usesEmail(account.getRole())).orElseThrow(EmailIdentityService::badLink);
            var challenge = challenges.findLockedById(candidate.id).orElseThrow(EmailIdentityService::badLink);
            if (!digest.equals(challenge.digest) || !usable(challenge)
                    || (user != null && user.getCredentialVersion() != challenge.credentialVersion)) throw badLink();

            switch (challenge.purpose) {
                case REGISTER -> {
                    if (users.existsByEmail(challenge.email)) throw badLink();
                    user = new User();
                    user.setName(challenge.name);
                    user.setEmail(challenge.email);
                    user.setRole(Role.CITIZEN);
                    user.setActive(true);
                }
                case LINK -> {
                    if (user.getEmail() != null || users.existsByEmail(challenge.email)) throw badLink();
                    user.setEmail(challenge.email);
                    phoneCodes.deleteById(user.getId());
                }
                case ACTIVATE -> { if (!pendingActivation(user)) throw badLink(); }
                case RESET -> { if (!hasPassword(user)) throw badLink(); }
                default -> throw badLink();
            }
            user.changePassword(hash);
            users.save(user);
            challenge.digest = null;
            if (challenge.userId != null) challenges.invalidateAllForUser(challenge.userId);
        });
    }

    ChallengeResponse login(String email, String password) {
        User candidate = users.findByEmailAndActiveTrue(email).filter(EmailIdentityService::hasPassword).orElse(null);
        boolean matches = passwords.matches(password, candidate == null ? unknownPassword : candidate.getPasswordHash());
        if (candidate == null || !matches) throw unavailable();

        Delivery delivery = transaction.execute(status -> {
            User user = lockUser(candidate.getId());
            if (user.getCredentialVersion() != candidate.getCredentialVersion()) throw unavailable();
            challenges.invalidate(user.getId(), LOGIN);
            var challenge = newChallenge(user.getEmail(), user, LOGIN, CODE_TTL);
            Delivery next = issueCode(challenge);
            challenges.save(challenge);
            return next;
        });
        return deliver(delivery);
    }

    ChallengeResponse resend(UUID challengeId) {
        return deliver(transaction.execute(status -> {
            EmailChallenge challenge = lockLogin(challengeId);
            if (clock.instant().isBefore(challenge.resendAfter))
                throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "Please wait before requesting another code");
            return issueCode(challenge);
        }));
    }

    AuthService.TokenResponse verify(UUID challengeId, String code, AuthService tokens) {
        AuthService.TokenResponse result = transaction.execute(status -> {
            User user = lockUser(challenges.findLoginUser(challengeId).orElseThrow(EmailIdentityService::unavailable));
            EmailChallenge challenge = lockedLogin(challengeId, user);
            if (!MessageDigest.isEqual(challenge.digest.getBytes(StandardCharsets.US_ASCII),
                    codeDigest(challenge, code).getBytes(StandardCharsets.US_ASCII))) {
                if (++challenge.attempts >= MAX_ATTEMPTS) challenge.digest = null;
                return null;
            }
            challenge.digest = null;
            return tokens.token(user);
        });
        if (result == null) throw unavailable();
        return result;
    }

    private EmailChallenge lockLogin(UUID challengeId) {
        User user = lockUser(challenges.findLoginUser(challengeId).orElseThrow(EmailIdentityService::unavailable));
        return lockedLogin(challengeId, user);
    }

    private EmailChallenge lockedLogin(UUID challengeId, User user) {
        var challenge = challenges.findLockedById(challengeId).orElseThrow(EmailIdentityService::unavailable);
        if (challenge.digest == null || !usable(challenge) || challenge.credentialVersion != user.getCredentialVersion())
            throw unavailable();
        return challenge;
    }

    private Delivery issueCode(EmailChallenge challenge) {
        String code;
        do {
            code = secrets.code();
        } while (challenge.digest != null && challenge.digest.equals(codeDigest(challenge, code)));
        challenge.generation = UUID.randomUUID();
        challenge.resendAfter = clock.instant().plus(COOLDOWN);
        challenge.digest = codeDigest(challenge, code);
        return new Delivery(challenge.email, code, challenge.generation,
                new ChallengeResponse(challenge.id, challenge.expiresAt, challenge.resendAfter));
    }

    private ChallengeResponse deliver(Delivery delivery) {
        if (mail.code(delivery.email, delivery.code)) return delivery.response;
        transaction.executeWithoutResult(status -> challenges.findLockedById(delivery.response.challengeId)
                .filter(challenge -> delivery.generation.equals(challenge.generation))
                .ifPresent(challenge -> challenge.digest = null));
        throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Email delivery unavailable");
    }

    private String codeDigest(EmailChallenge challenge, String code) {
        return secrets.digest("email-code", challenge.id + ":" + challenge.userId + ":" + challenge.generation + ":" + code);
    }

    private boolean usable(EmailChallenge challenge) {
        return clock.instant().isBefore(challenge.expiresAt);
    }

    private User lockUser(UUID id) {
        return users.findLockedById(id).filter(User::getActive).filter(user -> usesEmail(user.getRole()))
                .orElseThrow(EmailIdentityService::unavailable);
    }

    private EmailChallenge newChallenge(String email, User user, EmailChallenge.Purpose purpose, Duration ttl) {
        var challenge = new EmailChallenge();
        challenge.email = email;
        challenge.purpose = purpose;
        challenge.expiresAt = clock.instant().plus(ttl);
        if (user != null) {
            challenge.userId = user.getId();
            challenge.credentialVersion = user.getCredentialVersion();
        }
        return challenge;
    }

    private static boolean pendingActivation(User user) {
        return user.getActive() && usesEmail(user.getRole()) && user.getEmail() != null && user.getPasswordHash() == null;
    }

    private static boolean hasPassword(User user) {
        return usesEmail(user.getRole()) && user.getPasswordHash() != null;
    }

    private static boolean usesEmail(Role role) {
        return role == Role.CITIZEN || role == Role.UNIVERSITY || role == Role.INDUSTRY;
    }

    private static ResponseStatusException badLink() {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, "Link is invalid or expired. Request a new one.");
    }

    private static ResponseStatusException unavailable() {
        return new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Invalid credentials or expired sign-in code");
    }

    private record Delivery(String email, String code, UUID generation, ChallengeResponse response) { }
    public record ChallengeResponse(UUID challengeId, Instant expiresAt, Instant resendAfter) { }
}
