package in.sih.platform.pledge;

import com.fasterxml.jackson.annotation.JsonFormat;
import in.sih.platform.project.*;
import in.sih.platform.user.*;
import jakarta.persistence.*;
import jakarta.validation.constraints.*;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.*;
import org.springframework.data.domain.*;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import static in.sih.platform.workflow.WorkflowService.*;

@Service @Transactional
public class FulfillmentService {
    @PersistenceContext private EntityManager db;
    private final PledgeRepository pledges;
    private final PledgeEntryRepository entries;
    private final ProjectRepository projects;
    public FulfillmentService(PledgeRepository pledges,PledgeEntryRepository entries,ProjectRepository projects) {
        this.pledges=pledges; this.entries=entries; this.projects=projects;
    }
    public record Measure(@NotNull @DecimalMin("0.01") @Digits(integer=17,fraction=2) BigDecimal quantity,
                          @NotBlank @Size(max=80) String unit) {}
    public record Input(@NotNull UUID submissionKey,
                        @NotNull @DecimalMin("0.01") @Digits(integer=17,fraction=2) BigDecimal value) {}
    public record Summary(UUID id,UUID projectId,SupportType supportType,String description,String unit,
                          @JsonFormat(shape=JsonFormat.Shape.STRING) BigDecimal promised,
                          @JsonFormat(shape=JsonFormat.Shape.STRING) BigDecimal delivered,
                          @JsonFormat(shape=JsonFormat.Shape.STRING) BigDecimal received) {
        @com.fasterxml.jackson.annotation.JsonProperty
        @JsonFormat(shape=JsonFormat.Shape.STRING)
        public BigDecimal remaining() {return promised==null?null:promised.subtract(delivered);}
        @com.fasterxml.jackson.annotation.JsonProperty
        @JsonFormat(shape=JsonFormat.Shape.STRING)
        public BigDecimal awaitingReceipt() {return delivered.subtract(received);}
    }
    public record Entry(UUID id,UUID deliveryId,UUID actorId,Instant createdAt,
                        @JsonFormat(shape=JsonFormat.Shape.STRING) BigDecimal value,
                        @JsonFormat(shape=JsonFormat.Shape.STRING) BigDecimal received) {
        @com.fasterxml.jackson.annotation.JsonProperty
        @JsonFormat(shape=JsonFormat.Shape.STRING)
        public BigDecimal remaining() {return deliveryId==null?value.subtract(received):null;}
        static Entry of(PledgeEntry e,BigDecimal received) {return new Entry(e.getId(),e.deliveryId,e.actorId,e.getCreatedAt(),e.value,received);}
    }
    private void conflict(boolean ok,String text) {
        if(!ok)throw new ResponseStatusException(HttpStatus.CONFLICT,text);
    }
    private void owner(Pledge p,User actor,Role role) {
        requireRole(actor,role);
        UUID org=role==Role.INDUSTRY?p.getIndustryOrganization().getId():p.getProject().getUniversity().getId();
        if(actor.getOrganization()==null || !org.equals(actor.getOrganization().getId()))
            throw new ResponseStatusException(HttpStatus.FORBIDDEN,"Organization access denied");
    }
    private void reader(Pledge p,User actor) {
        if(actor.getRole()==Role.ADMIN || actor.getRole()==Role.GOVERNMENT) requireRole(actor,actor.getRole());
        else owner(p,actor,actor.getRole()==Role.INDUSTRY?Role.INDUSTRY:Role.UNIVERSITY);
    }
    private Pledge pledge(UUID id,boolean lock) {
        var p=db.find(Pledge.class,id,lock?LockModeType.PESSIMISTIC_WRITE:LockModeType.NONE);
        if(p==null)throw new ResponseStatusException(HttpStatus.NOT_FOUND,"Pledge not found");
        return p;
    }
    public Entry record(UUID id,UUID delivery,User actor,Input input) {
        var p=pledge(id,true);owner(p,actor,delivery==null?Role.INDUSTRY:Role.UNIVERSITY);
        if(delivery!=null) {
            var parent=entries.findById(delivery).orElseThrow(()->new ResponseStatusException(HttpStatus.NOT_FOUND,"Delivery not found"));
            conflict(parent.pledgeId.equals(id) && parent.deliveryId==null,"Delivery must belong to this pledge");
        }
        var old=entries.findByPledgeIdAndSubmissionKey(id,input.submissionKey());
        if(old.isPresent()) {
            var e=old.get();
            conflict(e.actorId.equals(actor.getId()) && Objects.equals(e.deliveryId,delivery) && e.value.compareTo(input.value())==0,"Submission key already used with different values");
            return Entry.of(e,BigDecimal.ZERO);
        }
        var totals=summaries(List.of(p)).get(id);
        conflict(totals.promised()!=null,"Set the promised quantity and unit before delivery");
        BigDecimal available=totals.promised().subtract(totals.delivered());
        if(delivery!=null) available=entries.findById(delivery).orElseThrow().value.subtract(entries.received(delivery));
        conflict(input.value().compareTo(available)<=0,"Entry exceeds the remaining balance");
        var e=new PledgeEntry();e.pledgeId=id;e.deliveryId=delivery;e.actorId=actor.getId();e.submissionKey=input.submissionKey();e.value=input.value();
        entries.saveAndFlush(e);return Entry.of(e,BigDecimal.ZERO);
    }
    private Summary summary(Pledge p,PledgeEntryRepository.Total total) {
        return new Summary(p.getId(),p.getProject().getId(),p.getSupportType(),p.getDescription(),
                p.getSupportType()==SupportType.FUNDING?p.getCurrency():p.getUnit(),
                p.getSupportType()==SupportType.FUNDING?p.getAmount():p.getQuantity(),
                total==null?BigDecimal.ZERO:total.getDelivered(),total==null?BigDecimal.ZERO:total.getReceived());
    }
    @Transactional(readOnly=true)
    public Page<Entry> history(UUID id,User actor,int page,int size) {
        var p=pledge(id,false);reader(p,actor);
        var result=entries.findByPledgeId(id,CollaborationService.paging(page,size));
        var receipts=new HashMap<UUID,BigDecimal>();
        if(!result.isEmpty())entries.receiptTotals(result.map(PledgeEntry::getId).getContent()).forEach(t->receipts.put(t.getDelivery(),t.getValue()));
        return result.map(e->Entry.of(e,receipts.getOrDefault(e.getId(),BigDecimal.ZERO)));
    }
    public Summary measure(UUID id,User actor,Measure input) {
        var p=pledge(id,true);owner(p,actor,Role.INDUSTRY);
        conflict(p.getSupportType()!=SupportType.FUNDING && p.getQuantity()==null,"The promised measure is already set");
        p.setQuantity(input.quantity());p.setUnit(input.unit().trim());
        return summary(p,null);
    }
    public Map<UUID,Summary> summaries(List<Pledge> page) {
        var totals=new HashMap<UUID,PledgeEntryRepository.Total>();
        if(!page.isEmpty())entries.totals(page.stream().map(Pledge::getId).toList()).forEach(t->totals.put(t.getPledge(),t));
        var result=new LinkedHashMap<UUID,Summary>();
        page.forEach(p->result.put(p.getId(),summary(p,totals.get(p.getId()))));
        return result;
    }
    @Transactional(readOnly=true)
    public Page<Summary> project(UUID id,User actor,int page,int size) {
        var project=projects.findById(id).orElseThrow(()->new ResponseStatusException(HttpStatus.NOT_FOUND,"Project not found"));
        requireRole(actor,actor.getRole());
        if(!Set.of(Role.ADMIN,Role.GOVERNMENT,Role.UNIVERSITY).contains(actor.getRole()) ||
           (actor.getRole()==Role.UNIVERSITY && (actor.getOrganization()==null || !project.getUniversity().getId().equals(actor.getOrganization().getId()))))
            throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        var result=pledges.findByProjectId(id,CollaborationService.paging(page,size));
        var totals=summaries(result.getContent());
        return result.map(p->totals.get(p.getId()));
    }
}
