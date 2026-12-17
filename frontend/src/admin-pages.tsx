import { SortSelect } from './SortSelect'
import type { ListOrder } from './list-order'
import DuplicateReview from './DuplicateReview'
import {OrganizationPicker} from './OrganizationPicker'
import {PilotInbox,PilotInvitation} from './SponsorPilots'
import ClarificationPanel from './ClarificationPanel'
import ChallengeDescription from './ChallengeDescription'
import PublicationPanel from './PublicationPanel'
import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { queues } from './page-routes'
import { Link, matchPath, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { api, EMAIL_AUTH_ENABLED } from './api'
import { PartnerApplications, PartnerRegistrationForm } from './PartnerApplications'
import { categories, categoryLabels, statusLabels, uuidPattern } from './challenge-options'
import { ErrorDisplay, Loading } from './components'
import type { Category, Match, Page, Review } from './types'

type Queue = typeof queues[number]['key']
const queueDescriptions: Record<Queue, string> = {
  moderation:'Review reports, confirm their category and request missing details when needed.',
  allocation:'Choose a university for each categorized report or review its sponsor pilot.',
  overdue:'Review assignments awaiting a response after their deadline and recall them for allocation.',
  publication:'Review private correction and withdrawal requests and record a reason for each decision.',
}
type Perform = (action: () => Promise<unknown>, message: string) => Promise<void>

function ReviewActions({review, perform: run, refresh, publicationQueue, expanded, toggle}: {expanded: boolean; toggle: () => void; review: Review; perform: Perform; refresh: (message?: string) => void; publicationQueue: boolean}) {
  const c = review.challenge
  const initialCategory = c.category ?? review.suggestedCategory ?? ''
  const [category, setCategory] = useState<Category | ''>(initialCategory)
  const categoryChanged = !c.categoryConfirmed && category !== initialCategory
  const [reason, setReason] = useState('')
  const [matches, setMatches] = useState<Match[] | null>(null)
  const [selection, setSelection] = useState<Match | string>('')
  const [error, setError] = useState<unknown>(null)
  const [loading, setLoading] = useState(false)
  const feedback = useRef<HTMLDivElement>(null)
  useEffect(() => {if (error) feedback.current?.focus()}, [error])
  const universityId = typeof selection === 'string' ? selection : selection.id
  const university = matches?.find(m => m.id === universityId.trim())
  const ranked = typeof selection !== 'string' ? university : undefined
  const assignment = <>
    {universityId.trim() && <p role="status">Selected university: {university?.name ?? universityId.trim()}</p>}
    <button className="primary-action" disabled={!universityId.trim()}>Assign university</button>
  </>
  const unallocated = ['SUBMITTED', 'VALIDATED', 'CATEGORIZED'].includes(c.status) && (!review.pilotStage || review.pilotStage==='RELEASED')
  const perform: Perform = async (action, message) => {
    setError(null)
    try {await run(action, message)} catch (err) {setError(err)}
  }
  async function loadMatches() {
    setLoading(true); setError(null)
    try {
      setMatches(await api.universityMatches(c.id))
    } catch (err) {setError(err)} finally {setLoading(false)}
  }
  function reject(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!reason.trim()) {setError(new Error('Rejection reason is required.')); return}
    void perform(() => api.transition(c.id, {toState:'REJECTED', reason:reason.trim()}), `${c.title}: rejected.`)
  }
  return <article aria-label={c.title}>
    <h2><button className="queue-summary" type="button" aria-expanded={expanded} aria-controls={`review-${c.id}`} onClick={toggle}>
      <span>{c.title}{unallocated && !publicationQueue && review.duplicateCandidate && <span className="duplicate-flag">Possible duplicate</span>}</span>
      <span className="queue-summary-meta">{c.district} · {statusLabels[c.status]}</span>
    </button></h2>
    <div id={`review-${c.id}`} hidden={!expanded}>
    <Link to={`/challenges/${encodeURIComponent(c.id)}`}>Open full report</Link>
    <dl className="review-reason"><dt>Review reason</dt><dd>{publicationQueue ? 'A citizen has requested a publication review.' : review.moderationReason ?? (review.duplicateCandidate ? 'Check nearby reports for the same incident.' : 'No moderation reason recorded.')}</dd></dl>
    <div ref={feedback} tabIndex={-1}>{!!error && <><ErrorDisplay error={error}/><p>Your entries are kept. Retry the action or refresh this queue to load the latest status.</p><button type="button" onClick={() => refresh()}>Refresh this queue</button></>}</div>
    <dl className="report-meta"><div><dt>Status</dt><dd>{statusLabels[c.status]}</dd></div><div><dt>District</dt><dd>{c.district}</dd></div><div><dt>Report ID</dt><dd>{c.id}</dd></div></dl>
    <ChallengeDescription challenge={c}/>
    {publicationQueue ? <PublicationPanel id={c.id} moderator changed={() => refresh('Publication review saved.')}/> : <>
    {review.assignedUniversityId && <section><h3>Assignment response</h3><dl>
      <dt>Assigned university ID</dt><dd>{review.assignedUniversityId}</dd><dt>Response</dt><dd>{review.assignmentResponse ?? 'Not recorded'}</dd>
      <dt>Response deadline</dt><dd>{review.responseDeadline ? <time dateTime={review.responseDeadline}>{new Date(review.responseDeadline).toLocaleString()}</time> : 'Not recorded'}</dd></dl>
      {c.status === 'ASSIGNED' && review.reassignmentRequired && <><p>The university response is overdue. Recall the assignment to choose a university again.</p><button type="button" onClick={() => void perform(() => api.transition(c.id, {toState:'CATEGORIZED', reason:'Recall overdue assignment'}), `${c.title}: overdue assignment recalled.`)}>Recall overdue assignment</button></>}
    </section>}
    <fieldset disabled={loading}><legend>Review decisions</legend>
      {unallocated && <DuplicateReview report={c}
        onKeepSeparate={review.duplicateCandidate ? () => perform(() => api.keepSeparate(c.id), `${c.title}: duplicate flag cleared. Reports kept separate.`) : undefined}
        onMerge={originalId => perform(() => api.merge(c.id, originalId), `${c.title}: merged into ${originalId}.`)}/>}
      <section aria-label="Classification"><h3>Classification</h3>
        <dl className="report-meta"><div><dt>{c.categoryConfirmed ? 'Confirmed category' : 'Current category'}</dt><dd>{c.category ? categoryLabels[c.category] : 'Uncategorized'}</dd></div>
          <div><dt>AI suggestion</dt><dd>{review.suggestedCategory ? categoryLabels[review.suggestedCategory] : 'None'}</dd></div>
          <div><dt>Category confidence (0 to 1)</dt><dd>{review.confidence ?? 'Unavailable'}</dd></div></dl>
      {unallocated && !c.categoryConfirmed && (c.status === 'SUBMITTED' || c.status === 'VALIDATED') &&
        <form onSubmit={e => {
          e.preventDefault()
          if (!category) return
          void perform(() => c.status === 'SUBMITTED'
            ? api.classify(c.id, category)
            : api.transition(c.id, {toState:'CATEGORIZED', category}), `${c.title}: category confirmed.`)
        }}>
          <label>Category <select required value={category} onChange={e => setCategory(e.target.value as Category | '')}><option value="">Choose a category</option>{categories.map(cat => <option key={cat} value={cat}>{categoryLabels[cat]}</option>)}</select></label>
          <button className="primary-action" disabled={!category}>Confirm category</button>
        </form>
      }
      {unallocated && c.status === 'SUBMITTED' && <>
        {categoryChanged && <p role="status">Confirm your category change or restore the previous selection before validating.</p>}
        <button type="button" disabled={categoryChanged} onClick={() => void perform(() => api.transition(c.id, {toState:'VALIDATED'}), `${c.title}: validated.`)}>Validate</button>
      </>}
      {unallocated && c.status === 'VALIDATED' && c.categoryConfirmed &&
        <button type="button" className="primary-action" onClick={() => void perform(() => api.transition(c.id, {toState:'CATEGORIZED'}), `${c.title}: ready for allocation.`)}>Move to allocation</button>}
      </section>
      {review.clarificationPending && <p>Awaiting citizen clarification.</p>}<ClarificationPanel challengeId={c.id} status={c.status} changed={() => refresh('Your clarification was saved.')}/>
      {c.status === 'CATEGORIZED' && review.pilotStage && review.pilotStage !== 'RELEASED' && <p>Open sponsor pilots to review this allocation.</p>}
      {c.status === 'CATEGORIZED' && (!review.pilotStage || review.pilotStage==='RELEASED') && <section><h3>University allocation</h3>{!review.pilotStage && <PilotInvitation id={c.id} perform={perform}/>}
        <button type="button" onClick={() => void loadMatches()}>View ranked universities</button>
        <form onSubmit={e => {e.preventDefault(); if (universityId.trim()) void perform(() => api.assign(c.id, universityId.trim()), `${c.title}: university assigned.`)}}>
          {matches && (matches.length ? <ol className="review-choices university-matches" aria-label="Ranked universities">
            {matches.map(match => <li key={match.id}>
              <div className="university-match-header">
                <div><h4>{match.name}</h4><p>Ranking score: {match.score.toLocaleString(undefined, {maximumFractionDigits: 3})}</p></div>
                <button type="button" aria-pressed={university?.id === match.id} onClick={() => setSelection(match)} aria-label={`Select ${match.name}`}>Select</button>
              </div>
              {ranked?.id === match.id && assignment}
              <details><summary>Ranking reasons</summary>
                <ul>{match.reasons.map(reason => <li key={reason}>{reason}</li>)}</ul>
              </details>
            </li>)}
          </ol> : <p>No ranked universities available. Enter a university ID to assign manually.</p>)}
          <p>Choose any ranked university or enter another university's organization UUID.</p>
          <label>University ID <input required pattern={uuidPattern} value={universityId} onChange={e => setSelection(e.target.value)}/></label>
          {!ranked && assignment}
        </form>
      </section>}
      {unallocated && <form onSubmit={reject}><h3>Reject report</h3><label>Rejection reason <textarea required value={reason} onChange={e => setReason(e.target.value)}/></label><button>Reject</button></form>}
    </fieldset>{loading && <Loading/>}</>}
    </div>
  </article>
}

export function AdminQueue() {
  const {pathname} = useLocation()
  const [params] = useSearchParams()
  const current = queues.find(q => q.key === params.get('queue')) ?? queues.find(q => matchPath(q.path, pathname)) ?? queues[0]
  if (pathname !== current.path || params.has('queue')) return <Navigate replace to={current.path}/>
  return <QueueContent key={current.key} queue={current.key} label={current.label}/>
}

function QueueContent({queue, label}: {queue: Queue; label: string}) {
  const navigate = useNavigate()
  const [duplicatesOnly, setDuplicatesOnly] = useState(false)
  const [expandedReport, setExpandedReport] = useState<string | null>(null)
  const [page, setPage] = useState(0)
  const [sort, setSort] = useState<ListOrder>()
  const [reload, setReload] = useState(0)
  const [result, setResult] = useState<Page<Review> | null>(null)
  const [loadError, setLoadError] = useState<unknown>(null)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const feedback = useRef<HTMLDivElement>(null)
  useEffect(() => {if (message || loadError) feedback.current?.focus()}, [message, loadError])
  function refresh(notice = '') {setMessage(notice); setReload(n => n + 1)}
  useEffect(() => {
  // eslint-disable-next-line react-hooks/set-state-in-effect -- Reset stale results/errors while synchronizing a new external API request.
    let active = true; setResult(null); setLoadError(null)
    api.adminChallenges({queue, page, size:20,...(sort && {sort}),...(duplicatesOnly && {duplicatesOnly})}).then(p => {
      if (!active) return
      if (!p.content.length && page > 0) setPage(page - 1)
      else setResult(p)
    }).catch(err => {if (active) setLoadError(err)})
    return () => {active = false}
  }, [queue, page, reload, sort, duplicatesOnly])
  const perform: Perform = async (action, success) => {
    setBusy(true); setMessage('')
    try {await action(); refresh(success)} finally {setBusy(false)}
  }
  return <div className="admin-content"><h1>{label} queue</h1><p>{queueDescriptions[queue]}</p>
    <nav className="queue-navigation" aria-label="Challenge queues">{queues.map(q =>
      <button key={q.key} aria-pressed={queue === q.key} disabled={busy} onClick={() => navigate(q.path)}>{q.label}</button>)}</nav>
    <div ref={feedback} tabIndex={-1}>{message && <p role="status">{message}</p>}<ErrorDisplay error={loadError}/></div>
    <div className="queue-tools">
      {(queue === 'moderation' || queue === 'allocation') &&
        <button type="button" aria-pressed={duplicatesOnly} disabled={busy} onClick={() => {
          setDuplicatesOnly(!duplicatesOnly); setPage(0)
        }}>Possible duplicates only</button>}
      <SortSelect value={sort} defaultOrder="OLDEST" titleLabel="Title A–Z" disabled={busy} onChange={order => {setSort(order);setPage(0)}}/>
      <button disabled={busy} onClick={() => refresh()}>{loadError ? 'Retry loading queue' : 'Refresh queue'}</button>
    </div>
    <section aria-label={`${label} reports`}>
      {!result && !loadError && <Loading/>}
      {result && <><fieldset className="queue-reports" disabled={busy}>
        <legend>{result.totalElements} {duplicatesOnly ? 'flagged ' : ''}{result.totalElements === 1 ? 'report' : 'reports'} in this queue.</legend>{result.content.length ? result.content.map(r => <ReviewActions key={`${queue}:${page}:${reload}:${r.challenge.id}`} review={r}
        expanded={expandedReport === r.challenge.id}
        toggle={() => setExpandedReport(current => current === r.challenge.id ? null : r.challenge.id)}
        perform={perform} publicationQueue={queue==='publication'} refresh={refresh}/>) : <p>{duplicatesOnly ? 'No flagged reports. Turn off the filter to see all reports.' : 'No challenges in this queue.'}</p>}</fieldset>
        <nav aria-label="Queue pagination"><p>Page {result.number + 1} of {Math.max(1, result.totalPages)}</p><button disabled={busy || result.number === 0} onClick={() => setPage(result.number - 1)}>Previous</button><button disabled={busy || result.last} onClick={() => setPage(result.number + 1)}>Next</button></nav></>}
    </section><PilotInbox role="ADMIN"/></div>
}

const registrationLabels = {
  UNIVERSITY: 'Register university',
  INDUSTRY: 'Register industry',
  GOVERNMENT: 'Government account',
}
type RegistrationRole = keyof typeof registrationLabels

export function AccountProvisioning() {
  const [role, setRole] = useState<RegistrationRole | null>(null)
  return <div className="admin-content">
    <h1>Account provisioning</h1>
    <nav className="queue-navigation" aria-label="Account actions">
      {EMAIL_AUTH_ENABLED && <button aria-pressed={!role} onClick={() => setRole(null)}>Applications</button>}
      {(Object.keys(registrationLabels) as RegistrationRole[]).map(type =>
        <button key={type} aria-pressed={role === type} onClick={() => setRole(type)}>{registrationLabels[type]}</button>)}
    </nav>
    {EMAIL_AUTH_ENABLED && <div hidden={!!role}><PartnerApplications/></div>}
    {role && (EMAIL_AUTH_ENABLED && role !== 'GOVERNMENT'
      ? <PartnerRegistrationForm key={role} role={role}/>
      : <PhoneAccountForm key={role} role={role}/>)}
  </div>
}

function PhoneAccountForm({role}: {role: RegistrationRole}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const [message, setMessage] = useState('')
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); const form = e.currentTarget; const data = new FormData(form)
    const value = (key: string) => String(data.get(key) ?? '').trim()
    setBusy(true); setError(null); setMessage('')
    try {
      if (!value('name')) throw new Error('Name is required.')
      if (!value('organizationId')) throw new Error('Choose an organization.')
      const account = await api.provision({name:value('name'), phone:value('phone'), role, organizationId:value('organizationId')})
      setMessage(`Created ${account.role} account for ${account.name} (${account.id}).`); form.reset()
    } catch (err) {setError(err)} finally {setBusy(false)}
  }
  return <><ErrorDisplay error={error}/>{message && <p role="status">{message}</p>}
    <form onSubmit={submit}><fieldset disabled={busy}><legend>New {role.toLowerCase()} account</legend>
      <label>Name <input name="name" required maxLength={200}/></label>
      <label>Phone <input name="phone" type="tel" required pattern="\+?[0-9]{10,15}"/></label>
      <OrganizationPicker type={role}/>
      <button className="primary-action">Create account</button>
    </fieldset></form>{busy && <Loading/>}</>
}
