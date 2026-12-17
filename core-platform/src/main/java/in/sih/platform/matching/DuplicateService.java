package in.sih.platform.matching;

import in.sih.platform.challenge.*;
import in.sih.platform.user.*;
import in.sih.platform.workflow.WorkflowService;
import java.text.Normalizer;
import java.time.Instant;
import java.util.*;
import java.util.regex.Pattern;
import java.util.stream.Stream;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@Transactional
public class DuplicateService {
    private final ChallengeRepository challenges;
    private final VectorSupport vectors;
    private final GeoService geo;
    private final double threshold, radius;
    public DuplicateService(ChallengeRepository challenges, VectorSupport vectors, GeoService geo,
            @Value("${matching.duplicate-similarity-threshold:0.85}") double threshold,
            @Value("${matching.duplicate-radius-km:10}") double radius) {
        this.challenges=challenges; this.vectors=vectors; this.geo=geo; this.threshold=threshold; this.radius=radius;
    }
    public enum Method { WORD_OVERLAP, EMBEDDING }
    public record Candidate(UUID id, String title, String description, String district, Category category,
                            ChallengeStatus status, Instant createdAt, int affectedPeople,
                            double similarity, double distanceKm, Method method) { }

    private static final Pattern WORD = Pattern.compile("[\\p{L}\\p{N}][\\p{L}\\p{M}\\p{N}]*");

    private static List<String> words(Challenge c) {
        String text = Normalizer.normalize(c.getTitle() + " " + c.getDescription(), Normalizer.Form.NFKC);
        return WORD.matcher(text.toLowerCase(Locale.ROOT)).results().map(m -> m.group()).toList();
    }

    private static double overlap(List<String> source, List<String> other) {
        if (source.isEmpty()) return 0;
        if (source.equals(other)) return 1;
        var shared = new HashSet<>(source);
        var terms = new HashSet<>(other);
        int total = shared.size() + terms.size();
        shared.retainAll(terms);
        // Avoid matching short, generic fragments on just one or two common words.
        return shared.size() < 4 ? 0 : 2.0 * shared.size() / total;
    }

    private static boolean hasSemanticVector(Challenge c) {
        return c.getEmbeddingText() != null && c.getEmbeddingModel() != null
                && !c.getEmbeddingModel().startsWith("mock-hash-");
    }

    private Stream<Candidate> matches(Challenge c) {
        // A degree of latitude spans over 110 km. This band includes the boundary, poles and date line.
        double span = radius / 110.0;
        var source = words(c);
        return challenges.nearby(c.getId(), c.getCreatedAt(), c.getLatitude()-span, c.getLatitude()+span).stream()
            .map(o -> {
                double distance = geo.distanceKm(c.getLatitude(), c.getLongitude(), o.getLatitude(), o.getLongitude());
                if (distance > radius) return null;
                boolean semantic = hasSemanticVector(c) && hasSemanticVector(o);
                Double score;
                if (semantic) score = vectors.compare(c, o);
                else score = overlap(source, words(o));
                if (score == null || score < threshold || (!semantic && score == 0)) return null;
                return new Candidate(o.getId(), o.getTitle(), o.getDescription(), o.getDistrict(), o.getCategory(),
                        o.getStatus(), o.getCreatedAt(), o.getAffectedPeople(), score, distance,
                        semantic ? Method.EMBEDDING : Method.WORD_OVERLAP);
            }).filter(Objects::nonNull);
    }

    public List<Candidate> candidates(Challenge c) {
        // Proximity can break a close match, but never qualify a report on its own.
        return matches(c).sorted(Comparator.comparingDouble((Candidate m) ->
                m.similarity() - (radius > 0 ? 0.1 * m.distanceKm() / radius : 0)).reversed()
                .thenComparingDouble(Candidate::distanceKm).thenComparing(Candidate::createdAt)
                .thenComparing(Candidate::id)).toList();
    }

    public void flag(Challenge c) { c.setDuplicateCandidate(matches(c).findAny().isPresent()); }

    public Challenge merge(UUID duplicateId, UUID originalId, User actor) {
        WorkflowService.requireRole(actor,Role.ADMIN);
        WorkflowService.require(!duplicateId.equals(originalId),"Cannot merge a challenge into itself");
        // Lock both rows in a consistent order before inspecting either link or count.
        var pair = challenges.findByIdInOrderByIdAsc(List.of(duplicateId, originalId));
        if (pair.size() != 2) throw new org.springframework.web.server.ResponseStatusException(
                org.springframework.http.HttpStatus.NOT_FOUND, "Challenge not found");
        boolean duplicateFirst = pair.getFirst().getId().equals(duplicateId);
        Challenge duplicate = duplicateFirst ? pair.getFirst() : pair.getLast();
        Challenge original = duplicateFirst ? pair.getLast() : pair.getFirst();
        if (duplicate.getDuplicateOf()!=null) {
            WorkflowService.require(duplicate.getDuplicateOf().getId().equals(original.getId()),"Already merged elsewhere"); return duplicate;
        }
        WorkflowService.require(original.getStatus()!=ChallengeStatus.REJECTED,"Cannot merge into a rejected report");
        WorkflowService.require(original.getDuplicateOf()==null,"Original is already a duplicate");
        WorkflowService.require(duplicate.getStatus()==ChallengeStatus.SUBMITTED || duplicate.getStatus()==ChallengeStatus.VALIDATED || duplicate.getStatus()==ChallengeStatus.CATEGORIZED,"Only unallocated challenges can be merged");
        WorkflowService.require(!challenges.existsByDuplicateOfId(duplicate.getId()),"Cannot merge an original with linked duplicates");
        if (duplicate.pilotProposal()) throw new org.springframework.web.server.ResponseStatusException(org.springframework.http.HttpStatus.CONFLICT,"Close and release the pilot before merging");
        long total=(long)original.getAffectedPeople()+duplicate.getAffectedPeople();
        WorkflowService.require(total<=Integer.MAX_VALUE,"Affected people total exceeds supported limit");
        original.setAffectedPeople((int)total);
        duplicate.setDuplicateOf(original); duplicate.setDuplicateCandidate(false);
        return duplicate;
    }
}
