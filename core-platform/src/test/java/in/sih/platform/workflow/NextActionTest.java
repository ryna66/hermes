package in.sih.platform.workflow;

import in.sih.platform.challenge.*;
import in.sih.platform.organization.Organization;
import in.sih.platform.user.Role;
import java.time.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.*;
import static org.junit.jupiter.api.Assertions.*;

class NextActionTest {
    private static final Instant NOW = Clock.fixed(Instant.parse("2026-11-24T12:00:00Z"), ZoneOffset.UTC).instant();

    private Challenge challenge(ChallengeStatus status) {
        Challenge c = new Challenge(); c.setStatus(status);
        c.setAssignedUniversity(new Organization()); c.setAssignmentResponse(AssignmentResponse.PENDING);
        c.setResponseDeadline(NOW.plusSeconds(60));
        return c;
    }

    @ParameterizedTest
    @CsvSource({"SUBMITTED,ADMIN,validate", "VALIDATED,ADMIN,category", "CATEGORIZED,ADMIN,assign",
        "ASSIGNED,UNIVERSITY,accept or decline", "PROPOSAL_CREATED,INDUSTRY,pledge",
        "INDUSTRY_CONNECTED,UNIVERSITY,prototype evidence", "PROTOTYPE,GOVERNMENT,pilot",
        "PILOT,GOVERNMENT,deployment", "DEPLOYED,GOVERNMENT,impact summary"})
    void explainsEveryActiveState(ChallengeStatus status, Role role, String instruction) {
        NextAction action = NextAction.of(challenge(status), NOW);
        assertEquals(role, action.responsibleRole()); assertTrue(action.instruction().contains(instruction));
        assertEquals(status == ChallengeStatus.ASSIGNED ? NOW.plusSeconds(60) : null, action.deadline());
    }

    @ParameterizedTest @EnumSource(value=ChallengeStatus.class, names={"REJECTED", "IMPACT_EVALUATED"})
    void terminalStatesHaveNoNextActorOrDeadline(ChallengeStatus status) {
        NextAction action = NextAction.of(challenge(status), NOW);
        assertNull(action.responsibleRole()); assertNull(action.deadline());
        assertTrue(action.instruction().contains("no further lifecycle action"));
    }

    @ParameterizedTest @EnumSource(ChallengeStatus.class)
    void mergedReportsTakePrecedenceOverTheirLocalState(ChallengeStatus status) {
        Challenge c = challenge(status); c.setDuplicateOf(new Challenge());
        NextAction action = NextAction.of(c, NOW);
        assertNull(action.responsibleRole()); assertNull(action.deadline());
        assertTrue(action.instruction().contains("original report"));
    }

    @ParameterizedTest @ValueSource(longs={-1, 0, 1})
    void pendingExpiresExactlyAtTheDeadlineWithoutWaitingForTheJob(long secondsFromDeadline) {
        Challenge c = challenge(ChallengeStatus.ASSIGNED); c.setResponseDeadline(NOW);
        c.setReassignmentRequired(false);
        NextAction action = NextAction.of(c, NOW.plusSeconds(secondsFromDeadline));
        assertEquals(secondsFromDeadline < 0 ? Role.UNIVERSITY : Role.ADMIN, action.responsibleRole());
        assertEquals(NOW, action.deadline());
        assertTrue(action.instruction().contains(secondsFromDeadline < 0 ? "accept or decline" : "deadline passed"));
        assertFalse(c.getReassignmentRequired()); assertEquals(ChallengeStatus.ASSIGNED, c.getStatus());
    }

    @Test void acceptedAssignmentIgnoresExpiredDeadlineAndStaleOverdueFlag() {
        Challenge c = challenge(ChallengeStatus.ASSIGNED); c.setAssignmentResponse(AssignmentResponse.ACCEPTED);
        c.setResponseDeadline(NOW.minusSeconds(1)); c.setReassignmentRequired(true);
        NextAction action = NextAction.of(c, NOW);
        assertEquals(Role.UNIVERSITY, action.responsibleRole()); assertNull(action.deadline());
        assertTrue(action.instruction().contains("proposal")); assertEquals(ChallengeStatus.ASSIGNED,c.getStatus());
    }

    @Test void absentDeadlineIsNotInvented() {
        Challenge c = challenge(ChallengeStatus.ASSIGNED); c.setResponseDeadline(null);
        NextAction action = NextAction.of(c, NOW);
        assertEquals(Role.UNIVERSITY, action.responsibleRole()); assertNull(action.deadline());
    }

    @ParameterizedTest @NullSource @EnumSource(value=AssignmentResponse.class,names={"DECLINED"})
    void inconsistentResponsesAskAdminForReview(AssignmentResponse response) {
        Challenge c = challenge(ChallengeStatus.ASSIGNED); c.setAssignmentResponse(response);
        assertEquals(new NextAction(Role.ADMIN,"Review the assignment details.",null),NextAction.of(c,NOW));
    }

    @ParameterizedTest @EnumSource(AssignmentResponse.class)
    void missingAssignedUniversityAlwaysAsksAdminForReview(AssignmentResponse response) {
        Challenge c = challenge(ChallengeStatus.ASSIGNED); c.setAssignedUniversity(null); c.setAssignmentResponse(response);
        assertEquals(new NextAction(Role.ADMIN,"Review the assignment details.",null),NextAction.of(c,NOW));
    }
}
