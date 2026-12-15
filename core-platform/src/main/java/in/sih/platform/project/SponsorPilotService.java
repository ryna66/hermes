package in.sih.platform.project;

import in.sih.platform.config.ListOrder;

import com.fasterxml.jackson.annotation.JsonFormat;
import in.sih.platform.challenge.*;
import in.sih.platform.notification.NotificationService;
import in.sih.platform.organization.*;
import in.sih.platform.user.*;
import in.sih.platform.workflow.WorkflowService;
import jakarta.persistence.*;
import jakarta.validation.constraints.*;
import java.math.BigDecimal;
import java.time.Clock;
import java.util.*;
import org.springframework.data.domain.*;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import static in.sih.platform.project.SponsorPilot.Stage.*;
import static in.sih.platform.project.SponsorPilot.check;
import static in.sih.platform.workflow.WorkflowService.*;

@Service @Transactional
public class SponsorPilotService {
    @PersistenceContext private EntityManager db;
    private final WorkflowService workflow;
    private final ChallengeRepository challenges;
    private final CollaborationService projects;
    private final NotificationService notices;
    private final Clock clock;
    SponsorPilotService(WorkflowService workflow, ChallengeRepository challenges, CollaborationService projects,
                       NotificationService notices, Clock clock) {
        this.workflow=workflow; this.challenges=challenges; this.projects=projects; this.notices=notices; this.clock=clock;
    }
    public enum Action { INVITE, ESTIMATE, OFFER, ACCEPT_PARTIAL, DECLINE, WITHDRAW, RELEASE, CONFIRM }
    public record Input(@NotNull Action action, UUID universityId, UUID sponsorId, UUID facultyId,
                        @DecimalMin("0.01") @Digits(integer=17,fraction=2) BigDecimal amount,
                        @PositiveOrZero Integer minutes, @Size(max=2000) String text) {}
    public record View(UUID challengeId, String title, ChallengeStatus status, SponsorPilot.Stage stage,
                       UUID universityId, UUID sponsorId, UUID facultyId, String approach, @JsonFormat(shape=JsonFormat.Shape.STRING) BigDecimal estimate,
                       @JsonFormat(shape=JsonFormat.Shape.STRING) BigDecimal offer, Integer estimateMinutes, Integer proposalMinutes, UUID projectId,
                       UUID pledgeId, List<SponsorPilot.Decision> decisions) {
        static View of(Challenge c) {
            var p=c.getSponsorPilot();
            return new View(c.getId(),c.getTitle(),c.getStatus(),p.stage,p.universityId,p.sponsorId,p.facultyId,p.approach,
                    p.estimate,p.offer,p.estimateMinutes,p.proposalMinutes,p.projectId,p.pledgeId,List.copyOf(p.decisions));
        }
    }
    @Transactional(readOnly=true)
    public Page<View> inbox(User actor,int page,int size,ListOrder sort) {
        var paging=CollaborationService.paging(page,size,sort.byTitleOrDate());
        return challenges.findAll((root,query,b) -> {
            var pilot=root.join("sponsorPilot");
            return switch(actor.getRole()) {
                case ADMIN -> b.conjunction();
                case UNIVERSITY, INDUSTRY -> actor.getOrganization()==null ? b.disjunction() :
                    b.equal(pilot.get(actor.getRole()==Role.UNIVERSITY ? "universityId" : "sponsorId"),actor.getOrganization().getId());
                default -> throw new ResponseStatusException(HttpStatus.FORBIDDEN);
            };
        },paging).map(View::of);
    }
    private void member(User actor,Role role,UUID org) {
        requireRole(actor,role);
        if(actor.getOrganization()==null || !org.equals(actor.getOrganization().getId()))
            throw new ResponseStatusException(HttpStatus.FORBIDDEN,"Only the invited organization may act");
    }
    private void organization(UUID id,OrganizationType type) {
        var org=id==null ? null : db.find(Organization.class,id);
        require(org!=null && org.getType()==type,"Select a valid "+type+" organization");
    }
    public View act(UUID id,User actor,Input in) {
        var c=workflow.requireLockedChallenge(id);
        var p=c.getSponsorPilot();
        if(in.action()==Action.INVITE) {
            requireRole(actor,Role.ADMIN);
            check(p==null && c.getDuplicateOf()==null && c.getStatus()==ChallengeStatus.CATEGORIZED,"An unmerged categorized challenge without a pilot is required");
            organization(in.universityId(),OrganizationType.UNIVERSITY);
            organization(in.sponsorId(),OrganizationType.INDUSTRY);
            p=new SponsorPilot(); p.stage=INVITED; p.universityId=in.universityId(); p.sponsorId=in.sponsorId();
            db.persist(p); c.setSponsorPilot(p);
        } else {
            if(p==null) throw new ResponseStatusException(HttpStatus.NOT_FOUND,"Pilot not found");
            switch(in.action()) {
                case ESTIMATE -> {
                    member(actor,Role.UNIVERSITY,p.universityId); check(p.stage==INVITED,"Estimate already decided");
                    requireText(in.text(),"Describe the approach");
                    require(in.amount()!=null && in.minutes()!=null,"Estimate in INR and faculty minutes required");
                    var lead=in.facultyId()==null ? null : db.find(FacultyProfile.class,in.facultyId());
                    require(lead!=null && lead.getOrganization().getId().equals(p.universityId),"Select faculty from the invited university");
                    p.facultyId=in.facultyId(); p.approach=in.text().trim(); p.estimate=in.amount(); p.estimateMinutes=in.minutes(); p.stage=ESTIMATED;
                }
                case OFFER -> {
                    member(actor,Role.INDUSTRY,p.sponsorId); check(p.stage==ESTIMATED,"A pending estimate is required");
                    requireText(in.text(),"Record the funding decision reason");
                    require(in.amount()!=null && in.amount().compareTo(p.estimate)<=0,"Enter an offer up to the estimated cost");
                    p.offer=in.amount(); p.stage=p.offer.compareTo(p.estimate)==0 ? APPROVED : PARTIAL;
                }
                case ACCEPT_PARTIAL -> {
                    member(actor,Role.UNIVERSITY,p.universityId); check(p.stage==PARTIAL,"A partial offer is required");
                    requireText(in.text(),"Describe the scope deliverable for the offer"); p.stage=APPROVED;
                }
                case DECLINE, WITHDRAW -> {
                    if(actor.getRole()==Role.UNIVERSITY && in.action()==Action.DECLINE) {
                        member(actor,Role.UNIVERSITY,p.universityId); check(p.stage==INVITED || p.stage==PARTIAL,"No university decision pending");
                    } else {
                        member(actor,Role.INDUSTRY,p.sponsorId);
                        check(in.action()==Action.DECLINE ? p.stage==ESTIMATED : p.stage==PARTIAL || p.stage==APPROVED,"No eligible sponsor decision");
                    }
                    requireText(in.text(),"Record the reason"); p.stage=CLOSED;
                }
                case RELEASE -> {
                    requireRole(actor,Role.ADMIN); check(p.stage==CLOSED && c.getStatus()==ChallengeStatus.CATEGORIZED,"Recall the assignment and close the pilot before releasing");
                    p.stage=RELEASED;
                }
                case CONFIRM -> {
                    member(actor,Role.INDUSTRY,p.sponsorId);
                    if(p.stage==CONFIRMED) return View.of(c);
                    check(p.stage==PROJECT_CREATED,"The approved pilot project is required");
                    p.pledgeId=projects.confirmPilot(p,actor).id(); p.stage=CONFIRMED;
                }
                default -> throw new IllegalStateException();
            }
        }
        p.record(in.action().name(),actor,clock.instant(),in.action()==Action.ESTIMATE ? null : in.text());
        notices.pilotNotice(c,p.universityId,p.sponsorId);
        return View.of(c);
    }
}
