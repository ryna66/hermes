package in.sih.platform.workflow;

import in.sih.platform.challenge.*;
import in.sih.platform.user.Role;
import java.time.Instant;

/** Workflow guidance only; mutation endpoints still enforce permissions and evidence. */
public record NextAction(Role responsibleRole, String instruction, Instant deadline) {
    public static NextAction of(Challenge challenge, Instant now) {
        if (challenge.getDuplicateOf() != null)
            return new NextAction(null, "This report was merged; further work is tracked on the original report.", null);
        if (challenge.pilotProposal()) {
            NextAction pilot = switch (challenge.getSponsorPilot().stage()) {
                case INVITED -> new NextAction(Role.UNIVERSITY,"Review the pilot invitation and submit a short estimate.",null);
                case ESTIMATED -> new NextAction(Role.INDUSTRY,"Review the university estimate and record a funding decision.",null);
                case PARTIAL -> new NextAction(Role.UNIVERSITY,"Review the partial offer and decide whether to proceed.",null);
                case CLOSED -> new NextAction(Role.ADMIN,"Review the closed pilot and release the challenge for ordinary allocation.",null);
                case PROJECT_CREATED -> new NextAction(Role.INDUSTRY,"Confirm the sponsor commitment on the industry dashboard.",null);
                default -> null;
            };
            if (pilot != null) return pilot;
        }
        return switch (challenge.getStatus()) {
            case SUBMITTED -> new NextAction(Role.ADMIN, "Review the report, including any manual moderation, and validate or reject it.", null);
            case VALIDATED -> new NextAction(Role.ADMIN, challenge.isCategoryConfirmed()
                    ? "Move the report to allocation, or reject it with a reason."
                    : "Confirm the category and categorize the report, or reject it with a reason.", null);
            case CATEGORIZED -> new NextAction(Role.ADMIN, "Select and assign a university.", null);
            case ASSIGNED -> assignment(challenge, now);
            case PROPOSAL_CREATED -> new NextAction(Role.INDUSTRY, "Review the project and record support; the first valid pledge advances the workflow.", null);
            case INDUSTRY_CONNECTED -> new NextAction(Role.UNIVERSITY, "Record a completed milestone with prototype evidence, then request PROTOTYPE.", null);
            case PROTOTYPE -> new NextAction(Role.GOVERNMENT, "Review prototype evidence and approve the pilot with a reason.", null);
            case PILOT -> new NextAction(Role.GOVERNMENT, "Review pilot results and confirm deployment with a reason.", null);
            case DEPLOYED -> new NextAction(Role.GOVERNMENT, "Review outcomes and record an impact summary for impact evaluation.", null);
            case IMPACT_EVALUATED -> new NextAction(null, "Impact evaluation is complete; no further lifecycle action is required.", null);
            case REJECTED -> new NextAction(null, "The report was rejected; no further lifecycle action is required.", null);
        };
    }

    private static NextAction assignment(Challenge challenge, Instant now) {
        if (challenge.getAssignedUniversity() == null || challenge.getAssignmentResponse() == null
                || challenge.getAssignmentResponse() == AssignmentResponse.DECLINED)
            return new NextAction(Role.ADMIN, "Review the assignment details.", null);
        if (challenge.getAssignmentResponse() == AssignmentResponse.ACCEPTED)
            return new NextAction(Role.UNIVERSITY, "Prepare and review the proposal, then save it to create the project.", null);
        Instant deadline = challenge.getResponseDeadline();
        if (deadline != null && !now.isBefore(deadline))
            return new NextAction(Role.ADMIN, "The response deadline passed; review and recall or reassign the assignment.", deadline);
        return new NextAction(Role.UNIVERSITY, "The assigned university should accept or decline the assignment.", deadline);
    }
}
