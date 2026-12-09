package in.sih.platform.analytics;
import in.sih.platform.challenge.*;
import in.sih.platform.pledge.*;
import in.sih.platform.workflow.*;
import java.util.*;
import java.math.BigDecimal;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
@Service
@Transactional(readOnly=true)
public class AnalyticsService {
    private final ChallengeRepository challenges;private final PledgeRepository pledges;private final ChallengeEventRepository events;
    public AnalyticsService(ChallengeRepository challenges,PledgeRepository pledges,ChallengeEventRepository events){this.challenges=challenges;this.pledges=pledges;this.events=events;}
    public record Dashboard(Map<String,Long> byStatus,Map<String,Long> byCategory,Map<String,Long> byDistrict,long open,long resolved,long rejected,
        Map<String,Long> universityParticipation,Map<String,Long> industryPledges,Map<String,Long> pledgesByType,Map<String,BigDecimal> fundingByCurrency,
        Map<String,Double> averageStageSeconds,Map<String,Long> stageSamples, long uniqueIncidents, Map<String,Long> uniqueIncidentsByDistrict, Map<String,String> industryNames) {}
    public Dashboard dashboard(){
        Map<String,Long> status=new TreeMap<>(),category=new TreeMap<>(),district=new TreeMap<>(),universities=new TreeMap<>(),
                industry=new TreeMap<>(),types=new TreeMap<>(),samples=new TreeMap<>(),incidents=new TreeMap<>();
        Map<String,String> industryNames=new TreeMap<>();
        Map<String,BigDecimal> funding=new TreeMap<>();
        Map<String,Double> durations=new TreeMap<>();
        for(var state:ChallengeStatus.values()) status.put(state.name(),0L);
        long open=0,resolved=0,rejected=0;
        for(var row:challenges.reportGroups()) {
            long n=row.getTotal();
            String region=row.getDistrict()==null ? "UNKNOWN" : row.getDistrict();
            status.merge(row.getStatus().name(),n,Long::sum);
            category.merge(row.getCategory()==null ? "UNCATEGORIZED" : row.getCategory().name(),n,Long::sum);
            district.merge(region,n,Long::sum);
            incidents.merge(region,n-row.getMerged(),Long::sum);
            if(row.getUniversity()!=null) universities.merge(row.getUniversity().toString(),n,Long::sum);
            switch(row.getStatus()) {
                case REJECTED -> rejected+=n;
                case DEPLOYED,IMPACT_EVALUATED -> resolved+=n;
                default -> open+=n;
            }
        }
        for(var row:pledges.supportGroups()) {
            String org=row.getIndustry().toString();
            industryNames.put(org,row.getName());
            industry.merge(org,row.getTotal(),Long::sum);
            types.merge(row.getType().name(),row.getTotal(),Long::sum);
            if(row.getType()==SupportType.FUNDING) funding.merge(row.getCurrency(),row.getFunding(),BigDecimal::add);
        }
        for(var row:events.completedStages()) {
            durations.put(row.getStage().name(),row.getNanos()/1e9);
            samples.put(row.getStage().name(),row.getSamples());
        }
        return new Dashboard(status,category,district,open,resolved,rejected,universities,industry,types,funding,durations,samples,incidents.values().stream().mapToLong(Long::longValue).sum(),incidents,industryNames);
    }
}
