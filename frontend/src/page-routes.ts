import type { Role } from './types'
export const landingPage: Record<Role, string> = {
  CITIZEN: '/my-challenges',
  ADMIN: '/admin/validation',
  UNIVERSITY: '/university/inbox',
  INDUSTRY: '/industry',
  GOVERNMENT: '/government',
}

export const queues = [
  {key:'moderation', path:'/admin/validation', label:'Moderation'},
  {key:'allocation', path:'/admin/allocation', label:'Allocation'},
  {key:'overdue', path:'/admin/overdue', label:'Overdue'},
  {key:'publication', path:'/admin/publication', label:'Publication'},
] as const

export const pages: {path: string; title: string; roles?: Role[]}[] = [
  {path: '/', title: 'Landing'}, {path: '/explore', title: 'Public problem explorer'},
  {path: '/challenges/:id', title: 'Challenge detail'},
  {path: '/submit', title: 'Submit challenge', roles: ['CITIZEN']},
  {path: '/notifications', title: 'Notifications', roles: ['CITIZEN','ADMIN','UNIVERSITY','INDUSTRY','GOVERNMENT']},
  {path: '/my-challenges', title: 'My challenges', roles: ['CITIZEN']},
  ...queues.map(q => ({path:q.path, title:`${q.label} queue`, roles:['ADMIN'] as Role[]})),
  {path: '/admin/accounts', title: 'Account provisioning', roles: ['ADMIN']},
  {path: '/universities/:id/departments', title: 'University department profile'},
  {path: '/university/inbox', title: 'University inbox', roles: ['UNIVERSITY']},
  {path: '/projects/:id', title: 'Project workspace', roles: ['UNIVERSITY','ADMIN','GOVERNMENT','INDUSTRY']},
  {path: '/industry', title: 'Industry dashboard', roles: ['INDUSTRY']},
  {path: '/government', title: 'Government analytics', roles: ['GOVERNMENT']},
]
