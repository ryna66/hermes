package in.sih.platform.auth;

import in.sih.platform.config.OperationalMetrics;
import java.net.URI;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.NestedExceptionUtils;
import org.springframework.core.env.Environment;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.stereotype.Component;

@Component
public class EmailMail {
    private static final Logger log = LoggerFactory.getLogger(EmailMail.class);
    private final ObjectProvider<JavaMailSender> sender;
    private final IdentityLimit limits;
    private final URI origin;
    private final String from;
    private final String replyTo;
    private final int dailyQuota;

    public EmailMail(ObjectProvider<JavaMailSender> sender, IdentityLimit limits,
            @Value("${auth.email.origin}") URI origin, @Value("${auth.email.from}") String from,
            @Value("${auth.email.reply-to}") String replyTo, @Value("${auth.email.daily-quota}") int dailyQuota,
            Environment environment) {
        boolean local = "http".equals(origin.getScheme()) && "localhost".equals(origin.getHost());
        if (origin.getHost() == null || (!local && !"https".equals(origin.getScheme()))
                || origin.getUserInfo() != null || origin.getQuery() != null || origin.getFragment() != null
                || (!origin.getPath().isEmpty() && !"/".equals(origin.getPath())) || dailyQuota < 1) {
            throw new IllegalArgumentException("Invalid email origin or quota");
        }
        if (environment.matchesProfiles("prod") && environment.getProperty("auth.email.enabled", boolean.class, false)
                && (local || !environment.getProperty("spring.mail.properties.mail.smtp.starttls.required", boolean.class, true)))
            throw new IllegalArgumentException("Production email sign-in requires an HTTPS origin and SMTP TLS");
        this.sender = sender;
        this.limits = limits;
        this.origin = origin;
        this.from = from;
        this.replyTo = replyTo;
        this.dailyQuota = dailyQuota;
    }

    boolean link(String email, String token, boolean reset) {
        String action = reset ? "Reset your password" : "Set your password";
        URI link = origin.resolve((reset ? "/reset-password" : "/activate-account") + "#" + token);
        return send(email, reset ? "reset" : "activation", action, action + " at " + link);
    }

    boolean code(String email, String code) {
        return send(email, "signin", "Your sign-in code", "Your sign-in code is " + code + ".");
    }

    private boolean send(String email, String operation, String subject, String text) {
        long started = System.nanoTime();
        boolean delivered = false;
        try {
            JavaMailSender transport = sender.getIfAvailable();
            if (transport == null || from.isBlank()) return false;
            limits.reserveDelivery(dailyQuota);
            var message = new SimpleMailMessage();
            message.setTo(email);
            message.setFrom(from);
            if (!replyTo.isBlank()) message.setReplyTo(replyTo);
            message.setSubject(subject);
            message.setText(text);
            transport.send(message);
            delivered = true;
            return true;
        } catch (RuntimeException ex) {
            log.debug("Email delivery failed operation={} exception={} cause={}", operation, ex.getClass().getSimpleName(),
                    NestedExceptionUtils.getMostSpecificCause(ex).getClass().getSimpleName());
            return false;
        } finally {
            OperationalMetrics.record(delivered ? "email.delivery.success" : "email.delivery.failures", operation, started);
        }
    }
}
