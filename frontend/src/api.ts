import type { ListOrder } from './list-order'
import type * as T from './types'
import { clearSession, tokenForRequest } from './session'
export const API_URL = (import.meta.env.VITE_API_URL || 'http://localhost:8080').replace(/\/$/, '')
export const EMAIL_AUTH_ENABLED = import.meta.env.VITE_EMAIL_AUTH_ENABLED === 'true'
export class ApiError extends Error {
  readonly status: number
  readonly code: string
  readonly fieldErrors: { field: string; message: string }[]
  constructor(status: number, body: unknown) {
    const data = body && typeof body === 'object' ? body as Record<string, unknown> : {}
    super(typeof data.message === 'string' ? data.message : `Request failed (${status})`)
    this.name = 'ApiError'; this.status = status
    this.code = typeof data.code === 'string' ? data.code : 'HTTP_ERROR'
    this.fieldErrors = Array.isArray(data.fieldErrors) ? data.fieldErrors.filter((f): f is {field: string; message: string} => !!f && typeof f.field === 'string' && typeof f.message === 'string') : []
  }
}
async function fetchResponse(path: string, method = 'GET', body?: unknown) {
  const headers = new Headers({ Accept: 'application/json' })
  const token = tokenForRequest()
  if (token) headers.set('Authorization', `Bearer ${token}`)
  const multipart = body instanceof FormData
  if (body !== undefined && !multipart) headers.set('Content-Type', 'application/json')
  const response = await fetch(`${API_URL}/api${path}`, { method, headers, body: body === undefined ? undefined : multipart ? body : JSON.stringify(body) })
  if (response.status === 401 && token && tokenForRequest() === token) clearSession()
  if (!response.ok) throw new ApiError(response.status, await response.json().catch(() => undefined))
  return response
}
export async function request<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const response = await fetchResponse(path, method, body)
  const text = await response.text()
  let data: unknown
  try { data = text ? JSON.parse(text) : undefined } catch { data = undefined }
  return data as T
}
type Paging = { page?: number; size?: number }
type SortedPaging = Paging & { sort?: ListOrder }
function query(params: object = {}) { const q = new URLSearchParams(); Object.entries(params).forEach(([k,v]) => { if (v !== undefined && v !== null) q.set(k, String(v)) }); return q.size ? `?${q}` : '' }
const id = encodeURIComponent
export const api = {
  register: (name: string, phone: string) => request<T.PhoneCode>('/auth/register', 'POST', { name, phone }),
  requestOtp: (phone: string) => request<T.PhoneCode>('/auth/otp/request', 'POST', { phone }),
  verifyOtp: (phone: string, otp: string) => request<T.Token>('/auth/otp/verify', 'POST', { phone, otp }),
  emailRegister: (name: string, email: string) => request<void>('/auth/email/register', 'POST', {name, email}),
  emailActivation: (email: string) => request<void>('/auth/email/activation/request', 'POST', {email}),
  emailReset: (email: string) => request<void>('/auth/email/password-reset/request', 'POST', {email}),
  emailPassword: (token: string, password: string, reset: boolean) => request<void>(
    reset ? '/auth/email/password-reset/complete' : '/auth/email/activation/complete', 'POST', {token, password}),
  emailLogin: (email: string, password: string) => request<T.EmailCode>('/auth/email/login', 'POST', {email, password}),
  emailResend: (challengeId: string) => request<T.EmailCode>('/auth/email/login/resend', 'POST', {challengeId}),
  emailVerify: (challengeId: string, code: string) => request<T.Token>('/auth/email/login/verify', 'POST', {challengeId, code}),
  linkEmail: (email: string) => request<void>('/auth/email/link', 'POST', {email}),
  partnerApply: (input: T.PartnerInput) => request<T.PartnerStatus>('/partner-applications', 'POST', input),
  registerPartner: (input: T.PartnerRegistration) =>
    request<{accountId: string; activationDelivery: 'SENT' | 'FAILED'}>('/admin/partners', 'POST', input),
  partnerStatus: (referenceCode: string) => request<T.PartnerStatus>('/partner-applications/status', 'POST', {referenceCode}),
  partnerApplications: (status: T.ApplicationStatus, page: number, sort?: ListOrder) => request<T.Page<T.PartnerReview>>(
    '/admin/partner-applications' + query({status, page, size:20, sort})),
  decidePartner: (uuid: string, input: T.PartnerDecision) => request<{decision: T.PartnerReview; activationDelivery: 'SENT' | 'FAILED' | 'NOT_ATTEMPTED'}>(
    `/admin/partner-applications/${id(uuid)}/decision`, 'POST', input),
  me: () => request<T.Account>('/users/me'),
  challenges: (params: SortedPaging & { district?: string; category?: T.Category; uncategorized?: boolean; status?: T.Status } = {}) => request<T.Page<T.Challenge>>('/challenges' + query(params)),
  challenge: (uuid: string) => request<T.Detail>(`/challenges/${id(uuid)}`),
  audio: async (uuid: string) => (await fetchResponse(`/challenges/${id(uuid)}/audio`)).blob(),
  photo: async (uuid: string) => (await fetchResponse(`/challenges/${id(uuid)}/photo`)).blob(),
  publishTranscript: (uuid: string, text: string, previous: string | null) =>
    request<T.Challenge>(`/challenges/${id(uuid)}/transcript`, 'PUT', {text, previous}),
  submitChallenge: (input: T.ChallengeInput, photo?: File, audio?: File) => {
    if (!photo && !audio) return request<T.Challenge>('/challenges', 'POST', input)
    const form = new FormData(); form.append('challenge', new Blob([JSON.stringify(input)], {type: 'application/json'})); if (photo) form.append('photo', photo); if (audio) form.append('audio', audio)
    return request<T.Challenge>('/challenges', 'POST', form)
  },
  transcribe: (input: {audioBase64: string; mimeType: string; language: string}) => request<{text: string | null; status: string; message: string}>('/challenges/transcription', 'POST', input),
  ownChallenges: (params: SortedPaging = {}) => request<T.Page<T.OwnChallenge>>('/users/me/challenges' + query(params)),
  transition: (uuid: string, input: {toState: T.Status; reason?: string; category?: T.Category; impactSummary?: string}) => request<T.Challenge>(`/challenges/${id(uuid)}/transitions`, 'POST', input),
  assign: (uuid: string, universityId: string) => request<T.Challenge>(`/admin/challenges/${id(uuid)}/assignment`, 'POST', {universityId}),
  respond: (uuid: string, response: T.AssignmentResponse, reason?: string) => request<T.Challenge>(`/challenges/${id(uuid)}/assignment-response`, 'POST', {response, reason}),
  clarifications: (uuid: string, page=0) => request<T.ClarificationHistory>(`/challenges/${id(uuid)}/clarifications`+query({page,size:20})),
  askClarification: (uuid: string, question: string) => request<T.Clarification>(`/admin/challenges/${id(uuid)}/clarifications`, 'POST', {question}),
  replyClarification: (uuid: string, clarificationId: string, reply: string) => request<T.Clarification>(`/challenges/${id(uuid)}/clarifications/${id(clarificationId)}/reply`, 'POST', {reply}),
  confirmFixed: (uuid: string) => request<T.Challenge>(`/challenges/${id(uuid)}/confirm-fixed`, 'POST'),
  followUps: (uuid: string, page=0) => request<T.FollowUpHistory>(`/challenges/${id(uuid)}/follow-ups`+query({page,size:20})),
  reportIssue: (uuid: string, explanation: string, submissionKey: string) => request<T.ChallengeFollowUp>(`/challenges/${id(uuid)}/follow-ups`, 'POST', {explanation,submissionKey}),
  reviewIssue: (uuid: string, followUpId: string, reviewNote: string) => request<T.ChallengeFollowUp>(`/challenges/${id(uuid)}/follow-ups/${id(followUpId)}/review`, 'POST', {reviewNote}),
  pendingFollowUps: (page=0, sort?: ListOrder) => request<T.Page<T.PendingFollowUp>>('/government/follow-ups'+query({page,size:20,sort})),
  adminChallenges: (params: SortedPaging & {duplicatesOnly?: boolean; queue?: 'moderation' | 'allocation' | 'overdue' | 'publication'} = {}) => request<T.Page<T.Review>>('/admin/challenges' + query(params)),
  publicationHistory: (challengeId: string, params: Paging = {}) => request<T.PublicationHistory>(`/challenges/${id(challengeId)}/publication` + query(params)),
  publicationRequest: (challengeId: string, type: T.PublicationRequest, explanation: string) => request<T.PublicationEntry>(`/challenges/${id(challengeId)}/publication`, 'POST', { type, explanation }),
  moderatePublication: (challengeId: string, decision: T.PublicationDecision, reason: string, requestId?: string) => request<T.PublicationEntry>(`/admin/challenges/${id(challengeId)}/publication`, 'POST', { requestId, decision, reason }),
  chooseAudioPublication: (challengeId: string, publish: boolean) => request<T.Challenge>(`/challenges/${id(challengeId)}/audio-publication`, 'PUT', { publish }),
  duplicates: (uuid: string) => request<T.DuplicateCandidate[]>(`/admin/challenges/${id(uuid)}/duplicates`),
  keepSeparate: (uuid: string) => request<T.Review>(`/admin/challenges/${id(uuid)}/duplicate-flag`, 'DELETE'),
  universityMatches: (uuid: string) => request<T.Match[]>(`/admin/challenges/${id(uuid)}/university-matches`),
  merge: (uuid: string, originalId: string) => request<T.Review>(`/admin/challenges/${id(uuid)}/merge`, 'POST', {originalId}),
  classify: (uuid: string, category: T.Category) => request<T.Review>(`/admin/challenges/${id(uuid)}/classification`, 'PATCH', {category}),
  departments: (uuid: string) => request<Record<string,T.Faculty[]>>(`/organizations/${id(uuid)}/departments`),
  ownDepartments: () => request<Record<string,(T.Faculty & {email: string})[]>>('/university/departments'),
  organizations: (type: string, page: number) => request<T.Page<{id: string; name: string}>>('/admin/organizations'+query({type,page,size:20})),
  governmentProjects: (page: number, sort?: ListOrder) => request<T.Page<Pick<T.Project,'id'|'title'|'status'>>>('/government/projects'+query({page,size:20,sort})),
  replaceFaculty: (department: string, input: T.FacultyInput[]) => request<T.Faculty[]>(`/organizations/me/departments/${id(department)}/faculty`, 'PUT', input),
  inbox: (params: SortedPaging & {assignmentResponse?: T.AssignmentResponse} = {}) => request<T.Page<T.Inbox>>('/university/inbox' + query(params)),
  provision: (input: {name: string; phone: string; role: T.Role; organizationId?: string}) => request<T.Account>('/users', 'POST', input),
  draft: (uuid: string) => request<{proposal: string; draft: boolean; aiStatus: string}>(`/challenges/${id(uuid)}/proposal-draft`, 'POST'),
  pilots: (page:number, sort?: ListOrder) => request<T.Page<T.SponsorPilot>>('/sponsor-pilots'+query({page,size:20,sort})),
  pilotAction: (uuid:string, input:Record<string,unknown>) => request<T.SponsorPilot>('/sponsor-pilots/'+id(uuid),'POST',input),
  createProject: (uuid: string, input: T.Proposal) => request<T.Project>(`/challenges/${id(uuid)}/project`, 'POST', input),
  project: (uuid: string) => request<T.Project>(`/projects/${id(uuid)}`),
  editProject: (uuid: string, input: {proposalText?: string; impactSummary?: string}) => request<T.Project>(`/projects/${id(uuid)}`, 'PATCH', input),
  team: (uuid: string, input: T.TeamInput) => request<T.Project>(`/projects/${id(uuid)}/team`, 'PUT', input),
  addMilestone: (uuid: string, input: T.Progress) => request<T.ProgressView>(`/projects/${id(uuid)}/milestones`, 'POST', input),
  editMilestone: (uuid: string, milestoneId: string, input: T.Progress) => request<T.ProgressView>(`/projects/${id(uuid)}/milestones/${id(milestoneId)}`, 'PATCH', input),
  pledge: (uuid: string, input: T.Support) => request<T.SupportView>(`/projects/${id(uuid)}/pledges`, 'POST', input),
  industryProjects: (params: SortedPaging = {}) => request<T.Page<T.Project>>('/industry/projects' + query(params)),
  matchedProblems: (params: SortedPaging = {}) => request<T.Page<T.Project>>('/industry/matched-problems' + query(params)),
  projectPledges: (uuid:string,page:number) => request<T.Page<T.Fulfillment>>('/projects/'+id(uuid)+'/pledges'+query({page,size:20})),
  pledgeEntries: (uuid:string,page:number) => request<T.Page<T.PledgeEntry>>('/pledges/'+id(uuid)+'/entries'+query({page,size:20})),
  pledgeMeasure: (uuid:string,quantity:string,unit:string) => request<T.Fulfillment>('/pledges/'+id(uuid)+'/measure','PUT',{quantity,unit}),
  pledgeDelivery: (uuid:string,submissionKey:string,value:string,delivery?:string) => request<T.PledgeEntry>('/pledges/'+id(uuid)+'/deliveries'+(delivery?'/'+id(delivery)+'/receipts':''),'POST',{submissionKey,value}),
  industryPledges: (params: SortedPaging = {}) => request<T.Page<T.SupportView>>('/industry/pledges' + query(params)),
  analytics: () => request<T.Dashboard>('/government/analytics'),
  notifications: (params: SortedPaging = {}) => request<T.Page<T.Notification>>('/notifications' + query(params)),
  readNotification: (uuid: string) => request<T.Notification>(`/notifications/${id(uuid)}/read`, 'PATCH'),
}

function base64(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => { const reader = new FileReader(); reader.onerror = () => reject(new Error('Unable to read audio.')); reader.onload = () => resolve(String(reader.result).split(',')[1]); reader.readAsDataURL(file) })
}
export async function transcribeAudio(audio: Blob) {
  return api.transcribe({audioBase64: await base64(audio), mimeType: audio.type.split(';')[0], language: 'en'})
}
