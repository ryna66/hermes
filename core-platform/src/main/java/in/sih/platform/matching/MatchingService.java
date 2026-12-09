package in.sih.platform.matching;

import in.sih.platform.config.OperationalMetrics;
import com.fasterxml.jackson.databind.ObjectMapper;
import in.sih.platform.ai.*;
import in.sih.platform.challenge.*;
import in.sih.platform.organization.*;
import in.sih.platform.user.*;
import java.util.*;
import java.time.Duration;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@Transactional(readOnly=true)
public class MatchingService {
    private final OrganizationRepository organizations;
    private final FacultyProfileRepository faculty;
    private final ChallengeRepository challenges;
    private final AssignmentRecordRepository assignments;
    private final AiClient ai;
    private final ObjectMapper json;
    private final SimilarityService similarity;
    private record FacultyVector(String text,String model,int dimensions) {}
    private final Map<FacultyVector,float[]> cache=Collections.synchronizedMap(new LinkedHashMap<>(64,.75f,true) {
        @Override protected boolean removeEldestEntry(Map.Entry<FacultyVector,float[]> eldest) { return size()>512; }
    });
    private final GeoService geo;
    private final double confidence;
    private final long embeddingBudgetNanos;
    public MatchingService(OrganizationRepository organizations, FacultyProfileRepository faculty, ChallengeRepository challenges,
            AssignmentRecordRepository assignments, AiClient ai, ObjectMapper json, SimilarityService similarity, GeoService geo,
            @Value("${ai.confidence-threshold:0.7}") double confidence,
            @Value("${ai.ranking-embedding-budget:2s}") Duration embeddingBudget) {
        if (embeddingBudget.isNegative() || embeddingBudget.isZero()) throw new IllegalArgumentException("Ranking embedding budget must be positive");
        this.organizations=organizations; this.faculty=faculty; this.challenges=challenges; this.assignments=assignments;
        this.ai=ai; this.json=json; this.similarity=similarity; this.geo=geo; this.confidence=confidence;
        this.embeddingBudgetNanos=embeddingBudget.toNanos();
    }
    public record FacultyMatch(UUID id, String name, double score, List<String> reasons) { }
    public record UniversityMatch(UUID id, String name, double score, List<String> reasons, List<FacultyMatch> faculty) { }
    // Weights: semantic .50, category expertise .20, distance .15, capacity .10, acceptance .05.
    // Missing/incompatible embeddings contribute zero; rules remain available during AI outages.
    public List<UniversityMatch> rank(Challenge c) {
        Map<UUID,List<FacultyProfile>> profiles=new HashMap<>();
        for(var f:faculty.matchingProfiles()) profiles.computeIfAbsent(f.getOrganization().getId(),key->new ArrayList<>()).add(f);
        Map<UUID,Long> workloads=new HashMap<>();
        for(var w:challenges.workloads()) workloads.put(w.getUniversity(),w.getTotal());
        Map<UUID,Double> history=new HashMap<>();
        for(var h:assignments.responseCounts()) history.put(h.getUniversity(),(double)h.getAccepted()/h.getTotal());
        var result=new ArrayList<UniversityMatch>();
        float[] source=null;
        if(c.getEmbeddingText()!=null && c.getEmbeddingModel()!=null) {
            try { source=json.readValue(c.getEmbeddingText(),float[].class); }
            catch(com.fasterxml.jackson.core.JsonProcessingException ignored) { /* Legacy malformed vector uses rules. */ }
        }
        boolean aiAvailable=true;
        long rankingStarted=System.nanoTime();
        for (Organization u: organizations.findByType(OrganizationType.UNIVERSITY)) {
            double distance=geo.distanceKm(c.getLatitude(),c.getLongitude(),u.getLatitude(),u.getLongitude());
            long workload=workloads.getOrDefault(u.getId(),0L);
            double rate=history.getOrDefault(u.getId(),0.5);
            double rules=.15/(1+distance/100)+.10/(1+workload)+.05*rate;
            var people=new ArrayList<FacultyMatch>();
            for (FacultyProfile f:profiles.getOrDefault(u.getId(),List.of())) {
                long started = System.nanoTime();
                double semantic=0; boolean embedded=false;
                if (source!=null && source.length>0) try {
                    String text=f.getDepartment()+" "+f.getBio()+" "+String.join(" ",new TreeSet<>(f.getExpertiseTags()));
                    var key=new FacultyVector(text,c.getEmbeddingModel(),source.length);
                    float[] vector=cache.get(key);
                    if(vector==null && aiAvailable && System.nanoTime()-rankingStarted<embeddingBudgetNanos) {
                        var response=ai.embed(text);
                        HttpAiClient.validate(response);
                        if(response.confidence()>=confidence && key.model().equals(response.model()) && key.dimensions()==response.dimensions()) {
                            vector=response.embedding();
                            cache.put(key,vector);
                        }
                    }
                    if(vector!=null) { semantic=Math.max(0,similarity.cosine(source,vector)); embedded=true; }
                } catch(RuntimeException ex) { aiAvailable=false; }
                if (!embedded) OperationalMetrics.record("ai.fallback", "faculty", started);
                Category category=c.getCategory()!=null?c.getCategory():c.getSuggestedCategory();
                String tags=String.join(" ",f.getExpertiseTags()).toLowerCase(Locale.ROOT);
                boolean overlap=category!=null && Arrays.stream(category.name().toLowerCase(Locale.ROOT).split("_")).anyMatch(tags::contains);
                double score=.50*semantic+.20*(overlap?1:0)+rules;
                people.add(new FacultyMatch(f.getId(),f.getName(),score,List.of(embedded?"Embedding similarity: "+semantic:"Embedding unavailable or incompatible; rules used", "Category expertise overlap: "+overlap)));
            }
            people.sort(Comparator.comparingDouble(FacultyMatch::score).reversed().thenComparing(FacultyMatch::id));
            result.add(new UniversityMatch(u.getId(),u.getName(),people.isEmpty()?rules:people.getFirst().score(),
                List.of("Distance: "+distance+" km", "Current workload: "+workload, "Past acceptance rate: "+rate+(!history.containsKey(u.getId())?" (neutral default; no history)":""),
                        "Score weights: embedding 50%, expertise 20%, proximity 15%, capacity 10%, acceptance 5%"),people));
        }
        result.sort(Comparator.comparingDouble(UniversityMatch::score).reversed().thenComparing(UniversityMatch::id)); return result;
    }
}
