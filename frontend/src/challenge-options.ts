import type { Category, Status } from './types.ts'
export const categories: Category[] = ['WATER_SANITATION','HEALTH','EDUCATION','AGRICULTURE','ENVIRONMENT','INFRASTRUCTURE','OTHER']
export const statuses: Status[] = ['SUBMITTED','VALIDATED','CATEGORIZED','ASSIGNED','PROPOSAL_CREATED','INDUSTRY_CONNECTED','PROTOTYPE','PILOT','DEPLOYED','IMPACT_EVALUATED','REJECTED']
export const categoryLabels: Record<Category, string> = {
  WATER_SANITATION: 'Water and sanitation', HEALTH: 'Health', EDUCATION: 'Education',
  AGRICULTURE: 'Agriculture', ENVIRONMENT: 'Environment', INFRASTRUCTURE: 'Infrastructure', OTHER: 'Other',
}
export const statusLabels: Record<Status, string> = {
  SUBMITTED: 'Submitted', VALIDATED: 'Validated', CATEGORIZED: 'Categorized', ASSIGNED: 'Assigned',
  PROPOSAL_CREATED: 'Proposal created', INDUSTRY_CONNECTED: 'Industry connected', PROTOTYPE: 'Prototype',
  PILOT: 'Pilot', DEPLOYED: 'Deployed', IMPACT_EVALUATED: 'Impact evaluated', REJECTED: 'Rejected',
}
const actionLabels: Record<Status, string> = {
  SUBMITTED: 'Submit report', VALIDATED: 'Validate report', CATEGORIZED: 'Confirm category', ASSIGNED: 'Assign university',
  PROPOSAL_CREATED: 'Create project', INDUSTRY_CONNECTED: 'Record support', PROTOTYPE: 'Record prototype',
  PILOT: 'Approve pilot', DEPLOYED: 'Confirm deployment', IMPACT_EVALUATED: 'Evaluate impact', REJECTED: 'Reject report',
}
export function transitionLabel(target: Status, current: Status) {
  return target === 'CATEGORIZED' && current === 'ASSIGNED' ? 'Recall assignment' : actionLabels[target]
}
export const uuidPattern = '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}'
