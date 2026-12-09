package in.sih.platform.challenge;

import in.sih.platform.notification.NotificationService;
import in.sih.platform.user.*;
import in.sih.platform.workflow.WorkflowService;
import java.time.*;
import java.util.*;
import org.springframework.data.domain.*;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import static in.sih.platform.workflow.WorkflowService.*;

@Service
@Transactional
public class ClarificationService {
    private final ClarificationRepository clarifications;
    private final ChallengeService intake;
    private final WorkflowService workflow;
    private final NotificationService notifications;
    private final Clock clock;

    public ClarificationService(ClarificationRepository clarifications,ChallengeService intake,WorkflowService workflow,NotificationService notifications,Clock clock) {
        this.clarifications=clarifications;this.intake=intake;this.workflow=workflow;this.notifications=notifications;this.clock=clock;
    }
    public record Entry(UUID id,String question,Instant askedAt,String reply,Instant repliedAt,boolean canReply) { }
    public record History(boolean canRequest,Page<Entry> history) { }

    private static boolean eligible(Challenge c) { return c.getStatus()==ChallengeStatus.SUBMITTED && c.getDuplicateOf()==null; }
    private static void readable(Challenge c,User actor) {
        if(actor.getRole()!=Role.ADMIN && (actor.getRole()!=Role.CITIZEN || !c.getSubmittedBy().getId().equals(actor.getId())))
            throw new ResponseStatusException(HttpStatus.FORBIDDEN,"Only admins and the original citizen may read clarification");
    }
    private static Entry view(Clarification q,Challenge c,User actor) {
        return new Entry(q.getId(),q.getQuestion(),q.getCreatedAt(),q.getReply(),q.getRepliedAt(),
                actor.getRole()==Role.CITIZEN && eligible(c) && q.getReply()==null);
    }
    private static void conflict(boolean allowed,String message) {
        if(!allowed) throw new ResponseStatusException(HttpStatus.CONFLICT,message);
    }
    private static String text(String value,int limit,String field) {
        String trimmed=value==null ? "" : value.strip();
        require(!trimmed.isEmpty() && trimmed.length()<=limit,field+" must contain 1 to "+limit+" characters");
        return trimmed;
    }
    @Transactional(readOnly=true)
    public History history(UUID id,UUID actorId,int page,int size) {
        User actor=intake.actor(actorId); Challenge c=workflow.requireChallenge(id); readable(c,actor);
        require(page>=0 && size>=1 && size<=100,"Page must be nonnegative and size between 1 and 100");
        boolean canRequest=actor.getRole()==Role.ADMIN && eligible(c) && !clarifications.existsByChallengeIdAndReplyIsNull(id);
        return new History(canRequest,clarifications.findByChallengeId(id,PageRequest.of(page,size,Sort.by("createdAt").and(Sort.by("id"))))
                .map(q->view(q,c,actor)));
    }
    public Entry ask(UUID id,UUID actorId,String question) {
        User actor=intake.actor(actorId); requireRole(actor,Role.ADMIN);
        String value=text(question,2000,"Question");
        Challenge c=workflow.requireLockedChallenge(id);
        conflict(eligible(c),"Clarification requires a submitted, unmerged report");
        conflict(!clarifications.existsByChallengeIdAndReplyIsNull(id),"A clarification question is already awaiting a reply");
        Clarification q=new Clarification();q.setChallenge(c);q.setAskedBy(actor);q.setQuestion(value);
        clarifications.save(q);notifications.clarificationRequested(c);
        return view(q,c,actor);
    }
    public Entry reply(UUID id,UUID clarificationId,UUID actorId,String reply) {
        User actor=intake.actor(actorId); requireRole(actor,Role.CITIZEN);
        String value=text(reply,5000,"Reply");
        Challenge c=workflow.requireLockedChallenge(id);readable(c,actor);
        Clarification q=clarifications.findByIdAndChallengeId(clarificationId,id)
                .orElseThrow(()->new ResponseStatusException(HttpStatus.NOT_FOUND,"Clarification not found"));
        conflict(eligible(c),"Clarification is read-only because the report progressed or was merged");
        conflict(q.getReply()==null,"Clarification has already been answered");
        q.setReply(value);q.setRepliedAt(clock.instant());notifications.clarificationAnswered(c);
        return view(q,c,actor);
    }
}
