package in.sih.operator;

import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.ObjectMapper;
import in.sih.platform.PlatformApplication;
import in.sih.platform.auth.AuthConfig;
import in.sih.platform.auth.AuthController.Registration;
import in.sih.platform.auth.EmailChallengeRepository;
import in.sih.platform.auth.EmailIdentityService;
import in.sih.platform.auth.EmailMail;
import in.sih.platform.auth.IdentityLimit;
import in.sih.platform.auth.IdentitySecrets;
import in.sih.platform.organization.Organization;
import in.sih.platform.organization.OrganizationRepository;
import in.sih.platform.organization.OrganizationType;
import in.sih.platform.user.Role;
import in.sih.platform.user.User;
import in.sih.platform.user.UserRepository;
import jakarta.validation.Validator;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.io.IOException;
import java.io.InputStream;
import java.util.UUID;
import org.springframework.boot.WebApplicationType;
import org.springframework.boot.autoconfigure.EnableAutoConfiguration;
import org.springframework.boot.autoconfigure.domain.EntityScan;
import org.springframework.boot.builder.SpringApplicationBuilder;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Import;
import org.springframework.data.jpa.repository.config.EnableJpaRepositories;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;

@Configuration(proxyBeanMethods = false)
@EnableAutoConfiguration
@EntityScan(basePackageClasses = PlatformApplication.class)
@EnableJpaRepositories(basePackageClasses = {UserRepository.class, OrganizationRepository.class, EmailChallengeRepository.class})
public class ProductionOnboarding {
    public static void main(String[] args) {
        if (args.length != 1) {
            System.err.println("Usage: bootstrap-admin | add-organization | deactivate | link-email (JSON on stdin)");
            System.exit(1);
        }
        try {
            Object input = read(args[0], System.in);
            Class<?> configuration = input instanceof EmailEnrollment ? EmailEnrollmentConfiguration.class : ProductionOnboarding.class;
            try (var context = new SpringApplicationBuilder(configuration)
                    .web(WebApplicationType.NONE)
                    .run("--spring.profiles.active=prod", "--spring.main.banner-mode=off",
                            "--logging.level.root=ERROR", "--logging.level.org.hibernate.engine.jdbc.spi.SqlExceptionHelper=OFF")) {
                System.out.println(execute(context, input));
            }
        } catch (Rejected ex) {
            System.err.println(ex.getMessage());
            System.exit(1);
        } catch (RuntimeException ex) {
            System.err.println("Onboarding failed. Verify the production database settings and retry.");
            System.exit(1);
        }
    }

    static Object read(String command, InputStream source) {
        Class<?> type = switch (command) {
            case "bootstrap-admin" -> Registration.class;
            case "add-organization" -> OrganizationInput.class;
            case "deactivate" -> Deactivation.class;
            case "link-email" -> EmailEnrollment.class;
            default -> throw new Rejected("Unknown onboarding command");
        };
        try {
            return new ObjectMapper().enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS,
                    DeserializationFeature.FAIL_ON_NUMBERS_FOR_ENUMS).readValue(source, type);
        } catch (IOException ex) {
            throw new Rejected("Invalid onboarding JSON");
        }
    }

    static UUID execute(ConfigurableApplicationContext context, Object input) {
        if (input == null || !context.getBean(Validator.class).validate(input).isEmpty())
            throw new Rejected("Invalid onboarding fields");
        if (input instanceof EmailEnrollment request) {
            if (!context.getEnvironment().getProperty("auth.email.enabled", boolean.class, false))
                throw new Rejected("Email sign-in is disabled");
            if (!context.getBean(EmailIdentityService.class).enrollLegacy(request.id(), IdentitySecrets.normalizeEmail(request.email())))
                throw new Rejected("Email delivery unavailable. Retry enrollment when delivery is available.");
            return request.id();
        }
        var transaction = new TransactionTemplate(context.getBean(PlatformTransactionManager.class));
        // Serialize the read-before-create checks even when the tables are empty.
        transaction.setIsolationLevel(TransactionDefinition.ISOLATION_SERIALIZABLE);
        return transaction.execute(status -> switch (input) {
            case Registration registration -> admin(context.getBean(UserRepository.class), registration);
            case OrganizationInput partner -> organization(context.getBean(OrganizationRepository.class), partner);
            case Deactivation request -> deactivate(context.getBean(UserRepository.class), request.id());
            default -> throw new Rejected("Invalid onboarding fields");
        });
    }

    private static UUID admin(UserRepository users, Registration input) {
        var existing = users.findByPhone(input.phone());
        if (existing.isPresent()) {
            var account = existing.get();
            if (account.getRole() == Role.ADMIN && account.getActive() && account.getOrganization() == null)
                return account.getId();
            throw new Rejected("Phone belongs to another account or an inactive administrator");
        }
        if (users.existsByRoleAndActiveTrue(Role.ADMIN))
            throw new Rejected("An active administrator already exists. Use administrator provisioning.");
        var account = new User();
        account.setName(input.name().strip());
        account.setPhone(input.phone());
        account.setRole(Role.ADMIN);
        account.setActive(true);
        return users.save(account).getId();
    }

    private static UUID organization(OrganizationRepository organizations, OrganizationInput input) {
        if (!Double.isFinite(input.latitude()) || Math.abs(input.latitude()) > 90
                || !Double.isFinite(input.longitude()) || Math.abs(input.longitude()) > 180)
            throw new Rejected("Invalid organization coordinates");
        String name = input.name().strip();
        var existing = organizations.findByTypeAndName(input.type(), name);
        if (existing.size() > 1) throw new Rejected("Several organizations already have this type and name");
        if (!existing.isEmpty()) return existing.getFirst().getId();
        var organization = new Organization();
        organization.setType(input.type());
        organization.setName(name);
        organization.setDescription(input.description().strip());
        organization.setAddress(input.address().strip());
        organization.setLatitude(input.latitude());
        organization.setLongitude(input.longitude());
        return organizations.save(organization).getId();
    }

    private static UUID deactivate(UserRepository users, UUID id) {
        var account = users.findLockedById(id).orElseThrow(() -> new Rejected("Account not found"));
        account.setActive(false);
        return account.getId();
    }

    record OrganizationInput(@NotNull OrganizationType type, @NotBlank @Size(max = 255) String name,
            @NotBlank String description, @NotBlank @Size(max = 255) String address,
            @NotNull Double latitude, @NotNull Double longitude) { }
    record Deactivation(@NotNull UUID id) { }
    record EmailEnrollment(@NotNull UUID id,
            @NotBlank @Email @Size(max = 254) @Pattern(regexp = "[^\\s,;<>\\p{Cntrl}]+") String email) { }
    static class Rejected extends RuntimeException {
        Rejected(String message) { super(message); }
    }
}

@Configuration(proxyBeanMethods = false)
@Import({ProductionOnboarding.class, AuthConfig.class, EmailIdentityService.class, IdentityLimit.class, IdentitySecrets.class, EmailMail.class})
class EmailEnrollmentConfiguration { }
