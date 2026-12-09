package in.sih.platform.notification;

import in.sih.platform.challenge.Challenge;
import in.sih.platform.organization.Organization;
import in.sih.platform.user.*;
import in.sih.platform.workflow.*;
import java.util.*;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

@Service
public class NotificationService {
    private static final Logger log = LoggerFactory.getLogger(NotificationService.class);
    private final NotificationRepository notifications;
    private final UserRepository users;
    private final in.sih.platform.pledge.PledgeRepository pledges;
    public NotificationService(NotificationRepository notifications, UserRepository users, in.sih.platform.pledge.PledgeRepository pledges) {
        this.notifications = notifications; this.users = users; this.pledges = pledges;
    }
    public void clarificationRequested(Challenge challenge) {
        clarificationNotice(challenge,challenge.getSubmittedBy(),"Clarification requested; open My challenges");
    }
    public void clarificationAnswered(Challenge challenge) {
        users.findByRoleAndActiveTrue(Role.ADMIN).forEach(user ->
                clarificationNotice(challenge,user,"Citizen replied; open the validation queue"));
    }
    public void issueReported(Challenge challenge) {
        users.findByRoleAndActiveTrue(Role.GOVERNMENT).forEach(user ->
                clarificationNotice(challenge,user,"Citizen reported an unresolved issue; open challenge follow-up"));
    }
    public void issueReviewed(Challenge challenge) {
        clarificationNotice(challenge,challenge.getSubmittedBy(),"Government review recorded; open challenge follow-up");
    }
    public void publicationRequested(Challenge challenge) {
        users.findByRoleAndActiveTrue(Role.ADMIN).forEach(user ->
                clarificationNotice(challenge, user, "Citizen requested a publication review; open the Publication tab in the validation queue"));
    }
    public void publicationReviewed(Challenge challenge) {
        clarificationNotice(challenge, challenge.getSubmittedBy(), "Publication review recorded; open My challenges");
    }
    public void pilotNotice(Challenge challenge, UUID university, UUID sponsor) {
        var recipients = new ArrayList<>(users.findByRoleAndActiveTrue(Role.ADMIN));
        recipients.addAll(users.findByOrganizationIdAndActiveTrue(university));
        recipients.addAll(users.findByOrganizationIdAndActiveTrue(sponsor));
        recipients.stream().distinct().forEach(u -> clarificationNotice(challenge,u,"Sponsor pilot updated. Open sponsor pilots on your dashboard."));
    }
    private void clarificationNotice(Challenge challenge,User recipient,String message) {
        Notification notice=new Notification();notice.setChallenge(challenge);notice.setRecipient(recipient);notice.setMessage(message);
        notifications.save(notice);
    }
    public void notify(Challenge challenge, ChallengeEvent event, Organization previousUniversity, String message) {
        Map<UUID, User> recipients = new LinkedHashMap<>();
        recipients.put(challenge.getSubmittedBy().getId(), challenge.getSubmittedBy());
        users.findByRoleAndActiveTrue(Role.ADMIN).forEach(u -> recipients.put(u.getId(), u));
        for (Organization university : Arrays.asList(previousUniversity, challenge.getAssignedUniversity())) {
            if (university != null) users.findByOrganizationIdAndActiveTrue(university.getId())
                    .forEach(u -> recipients.put(u.getId(), u));
        }
        pledges.findByProjectChallengeId(challenge.getId()).stream()
                .forEach(p -> users.findByOrganizationIdAndActiveTrue(p.getIndustryOrganization().getId())
                        .forEach(u -> recipients.put(u.getId(), u)));
        recipients.values().forEach(user -> {
            Notification notification = new Notification();
            notification.setRecipient(user); notification.setChallenge(challenge);
            notification.setChallengeEvent(event); notification.setMessage(message);
            notifications.save(notification);
        });
        // Delivery occurs only after the database transaction succeeds.
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override public void afterCommit() {
                recipients.keySet().forEach(id -> log.info("SMS/email placeholder recipient={} challenge={}",
                        id, challenge.getId()));
            }
        });
    }
}
