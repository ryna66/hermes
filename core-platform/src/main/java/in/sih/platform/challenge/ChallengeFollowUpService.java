package in.sih.platform.challenge;

import in.sih.platform.config.ListOrder;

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

@Service @Transactional
public class ChallengeFollowUpService {
    private final ChallengeFollowUpRepository followUps;
    private final ChallengeService intake;
    private final WorkflowService workflow;
    private final NotificationService notifications;
    private final Clock clock;
    public ChallengeFollowUpService(ChallengeFollowUpRepository followUps,ChallengeService intake,WorkflowService workflow,NotificationService notifications,Clock clock) {
        this.followUps=followUps;this.intake=intake;this.workflow=workflow;this.notifications=notifications;this.clock=clock;
    }
    public record Entry(UUID id,String explanation,Instant reportedAt,String reviewNote,Instant reviewedAt,boolean canReview) { }
    public record History(boolean canReport,Page<Entry> history) { }
    public record Pending(UUID id,UUID challengeId,String title,String district,Instant reportedAt) { }
    public record Submission(Entry entry,boolean created) { }
    private static boolean eligible(Challenge c) {
        return c.getDuplicateOf()==null && (c.getStatus()==ChallengeStatus.DEPLOYED || c.getStatus()==ChallengeStatus.IMPACT_EVALUATED);
    }
    private static boolean owner(Challenge c,User actor) {
        return actor.getRole()==Role.CITIZEN && c.getSubmittedBy().getId().equals(actor.getId());
    }
    private static void readable(Challenge c,User actor) {
        if(actor.getRole()!=Role.ADMIN && actor.getRole()!=Role.GOVERNMENT && !owner(c,actor))
            throw new ResponseStatusException(HttpStatus.FORBIDDEN,"Only the original citizen, admins and government may read follow-up");
    }
    private static void conflict(boolean allowed,String message) {
        if(!allowed)throw new ResponseStatusException(HttpStatus.CONFLICT,message);
    }
    private static String text(String value) {
        String result=value==null ? "" : value.strip();
        require(!result.isEmpty() && result.length()<=5000,"Enter 1 to 5000 characters");return result;
    }
    private static Pageable paging(int page,int size,ListOrder sort) {
        require(page>=0 && size>=1 && size<=100,"Page must be nonnegative and size between 1 and 100");
        return PageRequest.of(page,size,sort.byDate());
    }
    private static Entry view(ChallengeFollowUp f,User actor) {
        return new Entry(f.getId(),f.explanation,f.getCreatedAt(),f.reviewNote,f.reviewedAt,
                actor.getRole()==Role.GOVERNMENT && eligible(f.challenge) && f.reviewedAt==null);
    }
    @Transactional(readOnly=true)
    public History history(UUID id,UUID actorId,int page,int size) {
        User actor=intake.actor(actorId);Challenge c=workflow.requireChallenge(id);readable(c,actor);
        Pageable request=paging(page,size,ListOrder.OLDEST);
        return new History(owner(c,actor) && eligible(c) && !followUps.existsByChallengeIdAndReviewedAtIsNull(id),
                followUps.findByChallengeId(id,request).map(f->view(f,actor)));
    }
    @Transactional(readOnly=true)
    public Page<Pending> pending(UUID actorId,int page,int size) {
        return pending(actorId,page,size,ListOrder.OLDEST);
    }
    @Transactional(readOnly=true)
    public Page<Pending> pending(UUID actorId,int page,int size,ListOrder sort) {
        requireRole(intake.actor(actorId),Role.GOVERNMENT);
        return followUps.pending(paging(page,size,sort)).map(f->
                new Pending(f.getId(),f.getChallengeId(),f.getTitle(),f.getDistrict(),f.getCreatedAt()));
    }
    public Submission report(UUID id,UUID actorId,String explanation,UUID key) {
        User actor=intake.actor(actorId);requireRole(actor,Role.CITIZEN);
        String value=text(explanation);require(key!=null,"Submission key required");
        Challenge c=workflow.requireLockedChallenge(id);readable(c,actor);
        var saved=followUps.findByChallengeIdAndSubmissionKey(id,key);
        if(saved.isPresent()) {
            conflict(saved.get().explanation.equals(value),"Submission key already used with different text");
            return new Submission(view(saved.get(),actor),false);
        }
        conflict(eligible(c),"Issue reports require a deployed or impact-evaluated, unmerged challenge");
        conflict(!followUps.existsByChallengeIdAndReviewedAtIsNull(id),"An issue report is already awaiting government review");
        ChallengeFollowUp f=new ChallengeFollowUp();f.challenge=c;f.explanation=value;f.submissionKey=key;
        followUps.save(f);notifications.issueReported(c);
        return new Submission(view(f,actor),true);
    }
    public Entry review(UUID id,UUID followUpId,UUID actorId,String reviewNote) {
        User actor=intake.actor(actorId);requireRole(actor,Role.GOVERNMENT);String value=text(reviewNote);
        Challenge c=workflow.requireLockedChallenge(id);
        var f=followUps.findByIdAndChallengeId(followUpId,id)
                .orElseThrow(()->new ResponseStatusException(HttpStatus.NOT_FOUND,"Follow-up not found"));
        conflict(eligible(c),"Follow-up is read-only because the challenge is not eligible");
        conflict(f.reviewedAt==null,"Government review already recorded");
        f.reviewNote=value;f.reviewedBy=actor;f.reviewedAt=clock.instant();notifications.issueReviewed(c);
        return view(f,actor);
    }
}
