export type Role = 'CITIZEN' | 'ADMIN' | 'UNIVERSITY' | 'INDUSTRY' | 'GOVERNMENT'
export type Category = 'WATER_SANITATION' | 'HEALTH' | 'EDUCATION' | 'AGRICULTURE' | 'ENVIRONMENT' | 'INFRASTRUCTURE' | 'OTHER'
export type Status = 'SUBMITTED' | 'VALIDATED' | 'CATEGORIZED' | 'ASSIGNED' | 'PROPOSAL_CREATED' | 'INDUSTRY_CONNECTED' | 'PROTOTYPE' | 'PILOT' | 'DEPLOYED' | 'IMPACT_EVALUATED' | 'REJECTED'
export type AssignmentResponse = 'PENDING' | 'ACCEPTED' | 'DECLINED'
export interface NextAction { responsibleRole: Role | null; instruction: string; deadline: string | null }
export interface Account { id: string; name: string; role: Role; organizationId?: string | null; emailEnrollmentAvailable?: boolean }
export interface Token { accessToken: string; tokenType: string; expiresAt: string }
export interface Page<T> { content: T[]; totalElements: number; totalPages: number; number: number; size: number; last: boolean }
export interface ChallengeInput { title: string; description: string; latitude: number; longitude: number; district: string; category?: Category | null; affectedPeople?: number | null; publishAudio?: boolean }
export interface PublicationChoice { eligible: boolean; audioOptIn: boolean; reportHidden: boolean; audioHidden: boolean; transcriptHidden: boolean }
export interface Challenge extends Omit<ChallengeInput, 'latitude' | 'longitude' | 'publishAudio'> { id: string; latitude: number | null; longitude: number | null; category: Category | null; categoryConfirmed?: boolean; affectedPeople: number; status: Status; hasPhoto: boolean; hasAudio: boolean; publicAudio?: boolean; publicReport?: boolean; publication?: PublicationChoice; publishedTranscript?: string | null; fixedConfirmedAt: string | null; createdAt: string; aiStatus: string }
export interface Detail extends Challenge { followUpAvailable?: boolean; projectId?: string; duplicateOfId?: string; assignmentResponse?: AssignmentResponse; timeline: { fromState: Status | null; toState: Status; createdAt: string }[]; pilotProposal?: boolean; allowedTransitions: Status[]; nextAction: NextAction }
export interface Clarification { id: string; question: string; askedAt: string; reply: string | null; repliedAt: string | null; canReply: boolean }
export interface ClarificationHistory { canRequest: boolean; history: Page<Clarification> }
export interface OwnChallenge { merged?: boolean; id: string; title: string; status: Status; category: Category | null; affectedPeople: number; fixedConfirmedAt: string | null; rejectionReason: string | null; nextAction: NextAction; clarificationPending: boolean; followUpPending: boolean }
export interface ChallengeFollowUp { id: string; explanation: string; reportedAt: string; reviewNote: string | null; reviewedAt: string | null; canReview: boolean }
export interface FollowUpHistory { canReport: boolean; history: Page<ChallengeFollowUp> }
export type PublicationRequest = 'CORRECTION' | 'WITHDRAWAL'
export type PublicationDecision = 'NO_CHANGE' | 'HIDE_REPORT' | 'HIDE_AUDIO' | 'HIDE_TRANSCRIPT'
export interface PublicationEntry { id: string; request: PublicationRequest | null; explanation: string | null; createdAt: string; decision: PublicationDecision | null; reason: string | null; reviewedAt: string | null; moderatorId: string | null }
export interface PublicationHistory { availableDecisions: PublicationDecision[]; canRequest: boolean; entries: Page<PublicationEntry> }
export interface PendingFollowUp { id: string; challengeId: string; title: string; district: string; reportedAt: string }
export type DuplicateReport = Pick<Challenge, 'id' | 'title' | 'description' | 'district' | 'category' | 'status' | 'createdAt' | 'affectedPeople'>
export interface DuplicateCandidate extends DuplicateReport {
  similarity: number
  distanceKm: number
  method: 'WORD_OVERLAP' | 'EMBEDDING'
}
export interface Review { pilotStage?:SponsorPilot['stage']|null; challenge: Challenge; suggestedCategory: Category | null; confidence: number | null; moderationRequired: boolean; moderationReason: string | null; duplicateCandidate: boolean; duplicateOfId: string | null; assignedUniversityId: string | null; responseDeadline: string | null; assignmentResponse: AssignmentResponse | null; reassignmentRequired: boolean; clarificationPending: boolean }
export interface Faculty { id: string; name: string; expertiseTags: string[]; bio: string }
export interface FacultyInput { id?: string | null; name: string; expertiseTags: string[]; bio: string; email?: string | null }
export interface Inbox { pilotProposal?:boolean; proposalBlocked?:boolean; hasAudio: boolean; publishedTranscript?: string | null; id: string; title: string; description: string; status: Status; category: Category | null; assignmentResponse: AssignmentResponse; responseDeadline: string | null; overdue: boolean; projectId: string | null; nextAction: NextAction }
export interface Notification { id: string; challengeId: string | null; message: string; createdAt: string; readAt: string | null }
export interface Proposal { proposalMinutes?: number; title: string; proposalText: string; teamName: string }
export interface TeamInput { name: string; members: { facultyProfileId: string; role: 'LEAD' | 'MEMBER' }[] }
export interface Progress { title: string; description: string; dueDate: string; status: 'PENDING' | 'COMPLETED'; outcome?: string | null }
export interface ProgressView extends Progress { id: string; completedAt: string | null }
export interface Support { submissionKey: string; quantity?:string; unit?:string; supportType: 'FUNDING' | 'IN_KIND' | 'MENTORSHIP' | 'EQUIPMENT' | 'PILOT_SITE'; amount?: number | string | null; currency?: string | null; description: string }
export interface SupportView extends Omit<Support,'submissionKey'> { fulfillment?:Fulfillment; id: string; projectId: string; industryOrganizationId: string }
export interface Project { id: string; challengeId: string; universityId: string; title: string; proposalText: string | null; impactSummary: string | null; status: Status; team: { id: string; name: string; members: { id: string; facultyProfileId: string; name: string; role: 'LEAD' | 'MEMBER' }[] } | null; milestones: ProgressView[] }
export interface Match { id: string; name: string; score: number; reasons: string[]; faculty: { id: string; name: string; score: number; reasons: string[] }[] }
export interface Dashboard { publicStatuses: string[]; publicCategories: string[]; publicDistricts: string[]; byStatus: Record<string, number>; byCategory: Record<string, number>; byDistrict: Record<string, number>; open: number; resolved: number; rejected: number; universityParticipation: Record<string, number>; industryPledges: Record<string, number>; pledgesByType: Record<string, number>; fundingByCurrency: Record<string, number>; averageStageSeconds: Record<string, number>; stageSamples: Record<string, number>; uniqueIncidents: number; uniqueIncidentsByDistrict: Record<string,number>; industryNames: Record<string,string> }

export interface SponsorPilot {
  challengeId:string; title:string; status:Status; stage:'INVITED'|'ESTIMATED'|'PARTIAL'|'APPROVED'|'CLOSED'|'RELEASED'|'PROJECT_CREATED'|'CONFIRMED'
  universityId:string; sponsorId:string; facultyId:string|null; approach:string|null; estimate:string|null; offer:string|null
  estimateMinutes:number|null; proposalMinutes:number|null; projectId:string|null; pledgeId:string|null
  decisions:{action:string;actorId:string;decidedAt:string;reason:string|null}[]
}

export interface Fulfillment {id:string;projectId:string;supportType:string;description:string;unit:string|null;promised:string|null;delivered:string;received:string;remaining?:string|null;awaitingReceipt?:string}
export interface PledgeEntry {id:string;deliveryId:string|null;actorId:string;createdAt:string;value:string;received:string;remaining?:string|null}
export type PhoneCode = {expiresAt: string; resendAfter: string}
export type EmailCode = {challengeId: string; expiresAt: string; resendAfter: string}
export type ApplicationStatus = 'PENDING' | 'APPROVED' | 'REJECTED'
export type PartnerInput = {
  name: string; role: 'UNIVERSITY' | 'INDUSTRY'; organizationName: string; jobTitle: string; email: string; referenceCode: string
}
export type PartnerStatus = {status: ApplicationStatus; submittedAt: string; decidedAt: string | null; applicantMessage: string | null}
export type PartnerReview = Omit<PartnerInput, 'referenceCode'> & PartnerStatus & {
  id: string; verificationNote: string | null; organizationId: string | null; accountId: string | null
}
export type PartnerOrganization = {organizationId: string} | {
  newOrganization: {name: string; address: string; description: string; latitude: number; longitude: number}
}
export type PartnerRegistration = Pick<PartnerInput, 'name' | 'role' | 'email'> & PartnerOrganization
export type PartnerDecision = {verificationNote?: string; applicantMessage?: string} & (
  | ({decision: 'APPROVED'} & PartnerOrganization)
  | {decision: 'REJECTED'}
)
