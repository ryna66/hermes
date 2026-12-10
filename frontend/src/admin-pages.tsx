import {OrganizationPicker} from './OrganizationPicker'
import {PilotInbox,PilotInvitation} from './SponsorPilots'
import ClarificationPanel from './ClarificationPanel'
import ChallengeDescription from './ChallengeDescription'
import PublicationPanel from './PublicationPanel'
import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { api, EMAIL_AUTH_ENABLED } from './api'
import { PartnerApplications } from './PartnerApplications'
import { categories, categoryLabels, statusLabels } from './challenge-options'
import { ErrorDisplay, Loading } from './components'
import type { Category, Match, Page, Review } from './types'

type Queue = 'moderation' | 'allocation' | 'overdue' | 'publication'
const queues: Queue[] = ['moderation', 'allocation', 'overdue', 'publication']
const queueLabels: Record<Queue, string> = {moderation:'Moderation', allocation:'Allocation', overdue:'Overdue', publication:'Publication'}
const queueDescriptions: Record<Queue, string> = {
  moderation:'Review reports, confirm their category and request missing details when needed.',
  allocation:'Choose a university for each categorized report or review its sponsor pilot.',
  overdue:'Review assignments awaiting a response after their deadline and recall them for allocation.',
  publication:'Review private correction and withdrawal requests and record a reason for each decision.',
}
type Perform = (action: () => Promise<unknown>, message: string) => Promise<void>
const uuidPattern = '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}'

function ReviewActions({review, perform: run, refresh, publicationQueue}: {review: Review; perform: Perform; refresh: (message?: string) => void; publicationQueue: boolean}) {
  const c = review.challenge
  const [category, setCategory] = useState<Category | ''>(c.category ?? review.suggestedCategory ?? '')
  const [reason, setReason] = useState('')
  const [originalId, setOriginalId] = useState('')
  const [duplicates, setDuplicates] = useState<Awaited<ReturnType<typeof api.duplicates>> | null>(null)
  const [matches, setMatches] = useState<Match[] | null>(null)
  const [universityId, setUniversityId] = useState('')
  const [error, setError] = useState<unknown>(null)
  const [loading, setLoading] = useState(false)
  const feedback = useRef<HTMLDivElement>(null)
  useEffect(() => {if (error) feedback.current?.focus()}, [error])
  const original = duplicates?.find(d => d.id === originalId.trim())
  const mergeTarget = original?.title ?? originalId.trim()
  const university = matches?.find(m => m.id === universityId.trim())
  const unallocated = ['SUBMITTED', 'VALIDATED', 'CATEGORIZED'].includes(c.status) && (!review.pilotStage || review.pilotStage==='RELEASED')
  const perform: Perform = async (action, message) => {
    setError(null)
    try {await run(action, message)} catch (err) {setError(err)}
  }
  async function load(kind: 'duplicates' | 'matches') {
    setLoading(true); setError(null)
    try {
      if (kind === 'duplicates') setDuplicates(await api.duplicates(c.id))
      else setMatches(await api.universityMatches(c.id))
    } catch (err) {setError(err)} finally {setLoading(false)}
  }
  function reject(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!reason.trim()) {setError(new Error('Rejection reason is required.')); return}
    void perform(() => api.transition(c.id, {toState:'REJECTED', reason:reason.trim()}), `${c.title}: rejected.`)
  }
  return <article aria-label={c.title}>
    <h2><Link to={`/challenges/${encodeURIComponent(c.id)}`}>{c.title}</Link></h2>
    <dl className="review-reason"><dt>Review reason</dt><dd>{publicationQueue ? 'A citizen has requested a publication review.' : review.moderationReason ?? 'No moderation reason recorded.'}</dd></dl>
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
      <section aria-label="Classification"><h3>Classification</h3>
        <dl className="report-meta"><div><dt>Current category</dt><dd>{c.category ? categoryLabels[c.category] : 'Uncategorized'}</dd></div>
          <div><dt>AI suggestion</dt><dd>{review.suggestedCategory ? categoryLabels[review.suggestedCategory] : 'None'}</dd></div>
          <div><dt>Confidence</dt><dd>{review.confidence ?? 'Unavailable'}</dd></div></dl>
      {unallocated && <>
        <form onSubmit={e => {e.preventDefault(); if (category) void perform(() => api.classify(c.id, category), `${c.title}: category confirmed.`)}}>
          <label>Category <select required value={category} onChange={e => setCategory(e.target.value as Category | '')}><option value="">Choose a category</option>{categories.map(cat => <option key={cat} value={cat}>{categoryLabels[cat]}</option>)}</select></label>
          <button className="primary-action">Confirm category</button>
        </form>
        {c.status === 'SUBMITTED' && <button type="button" onClick={() => void perform(() => api.transition(c.id, {toState:'VALIDATED'}), `${c.title}: validated.`)}>Validate</button>}
        {c.status === 'VALIDATED' && <button type="button" disabled={!category} onClick={() => {if (category) void perform(() => api.transition(c.id, {toState:'CATEGORIZED', category}), `${c.title}: categorized.`)}}>Categorize</button>}
      </>}
      </section>
      {review.clarificationPending && <p>Awaiting citizen clarification.</p>}<ClarificationPanel challengeId={c.id} changed={() => refresh('Your clarification was saved.')}/>
      {unallocated && <section aria-label="Duplicate review"><h3>Duplicate review</h3>
        <dl><dt>Report to merge</dt><dd>{c.title}</dd><dt>Report ID</dt><dd>{c.id}</dd><dt>Duplicate flagged</dt><dd>{review.duplicateCandidate ? 'Yes' : 'No'}</dd></dl>
        <button type="button" onClick={() => void load('duplicates')}>View duplicate candidates</button>
        {duplicates && <section><h4>Duplicate candidates</h4>{duplicates.length ? <ul className="review-choices">{duplicates.map(d => <li key={d.id}><Link to={`/challenges/${encodeURIComponent(d.id)}`}>{d.title}</Link>
          <dl className="report-meta"><div><dt>Similarity</dt><dd>{d.similarity}</dd></div><div><dt>Distance</dt><dd>{d.distanceKm} km</dd></div></dl>
          <button type="button" aria-pressed={originalId.trim() === d.id} onClick={() => setOriginalId(d.id)}>Use {d.title} as original</button></li>)}</ul> : <p>No duplicate candidates. You can enter a known original report ID below.</p>}</section>}
        <form onSubmit={e => {e.preventDefault(); if (originalId.trim()) void perform(() => api.merge(c.id, originalId.trim()), `${c.title}: merged into ${originalId.trim()}.`)}}>
          <label>Original report to keep <input required pattern={uuidPattern} value={originalId} onChange={e => setOriginalId(e.target.value)}/></label>
          {originalId.trim() && <p>Keep original report: <Link to={`/challenges/${encodeURIComponent(originalId.trim())}`}>{mergeTarget}</Link></p>}
          <p>The report to merge will link to this original, and its affected-person count will be added once.</p>
          <button className="primary-action" disabled={!originalId.trim()}>Merge into {mergeTarget || 'selected original'}</button>
        </form>
      </section>}
      {c.status === 'CATEGORIZED' && review.pilotStage && review.pilotStage !== 'RELEASED' && <p>Open sponsor pilots to review this allocation.</p>}
      {c.status === 'CATEGORIZED' && (!review.pilotStage || review.pilotStage==='RELEASED') && <section><h3>University allocation</h3>{!review.pilotStage && <PilotInvitation id={c.id} perform={perform}/>}
        <button type="button" onClick={() => void load('matches')}>View ranked universities</button>
        {matches && <>{matches.length ? <ol className="review-choices">{matches.map(m => <li key={m.id}><h4>{m.name}</h4><p>Ranking score: {m.score}</p><ul>{m.reasons.map((r, i) => <li key={i}>{r}</li>)}</ul><button type="button" aria-pressed={universityId.trim() === m.id} onClick={() => setUniversityId(m.id)}>Select {m.name}</button></li>)}</ol> : <p>No ranked universities available. Enter a university ID to assign manually.</p>}</>}
        <form onSubmit={e => {e.preventDefault(); if (universityId.trim()) void perform(() => api.assign(c.id, universityId.trim()), `${c.title}: university assigned.`)}}>
          <p>Choose any ranked university or enter another university's organization UUID.</p>
          <label>University ID <input required pattern={uuidPattern} value={universityId} onChange={e => setUniversityId(e.target.value)}/></label>
          {universityId.trim() && <p>Selected university: {university?.name ?? universityId.trim()}</p>}<button className="primary-action">Assign university</button>
        </form>
      </section>}
      {unallocated && <form onSubmit={reject}><h3>Reject report</h3><label>Rejection reason <textarea required value={reason} onChange={e => setReason(e.target.value)}/></label><button>Reject</button></form>}
    </fieldset>{loading && <Loading/>}</>}
  </article>
}

export function AdminQueue({initialQueue = 'moderation'}: {initialQueue?: Queue}) {
  const [params, setParams] = useSearchParams()
  const requested = params.get('queue') as Queue
  const queue = queues.includes(requested) ? requested : initialQueue
  const [page, setPage] = useState(0)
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
    api.adminChallenges({queue, page, size:20}).then(p => {
      if (!active) return
      if (!p.content.length && page > 0) setPage(page - 1)
      else setResult(p)
    }).catch(err => {if (active) setLoadError(err)})
    return () => {active = false}
  }, [queue, page, reload])
  const perform: Perform = async (action, success) => {
    setBusy(true); setMessage('')
    try {await action(); refresh(success)} finally {setBusy(false)}
  }
  return <div className="admin-content"><h1>{queueLabels[queue]} queue</h1><p>{queueDescriptions[queue]}</p>
    <nav className="queue-navigation" aria-label="Challenge queues">{queues.map(q => <button key={q} aria-pressed={queue === q} disabled={busy} onClick={() => {setPage(0); setParams({queue:q}); setMessage('')}}>{queueLabels[q]}</button>)}</nav>
    <div ref={feedback} tabIndex={-1}>{message && <p role="status">{message}</p>}<ErrorDisplay error={loadError}/></div>
    <button disabled={busy} onClick={() => refresh()}>{loadError ? 'Retry loading queue' : 'Refresh queue'}</button>
    <section aria-label={`${queueLabels[queue]} reports`}>
      {!result && !loadError && <Loading/>}
      {result && <><p>{result.totalElements} {result.totalElements === 1 ? 'report' : 'reports'} in this queue.</p><fieldset className="queue-reports" disabled={busy}><legend>Reports for review</legend>{result.content.length ? result.content.map(r => <ReviewActions key={`${queue}:${page}:${reload}:${r.challenge.id}`} review={r} perform={perform} publicationQueue={queue==='publication'} refresh={refresh}/>) : <p>No challenges in this queue.</p>}</fieldset>
        <nav aria-label="Queue pagination"><p>Page {result.number + 1} of {Math.max(1, result.totalPages)}</p><button disabled={busy || result.number === 0} onClick={() => setPage(result.number - 1)}>Previous</button><button disabled={busy || result.last} onClick={() => setPage(result.number + 1)}>Next</button></nav></>}
    </section><PilotInbox role="ADMIN"/></div>
}

export function AccountProvisioning() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const [message, setMessage] = useState('')
  const initialRole = EMAIL_AUTH_ENABLED ? 'GOVERNMENT' : 'UNIVERSITY'
  const [role,setRole]=useState(initialRole)
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); const form = e.currentTarget; const data = new FormData(form)
    const value = (key: string) => String(data.get(key) ?? '').trim()
    setBusy(true); setError(null); setMessage('')
    try {
      if (!value('name')) throw new Error('Name is required.')
      if (!value('organizationId')) throw new Error('Choose an organization.')
      const account = await api.provision({name:value('name'), phone:value('phone'), role:value('role') as 'UNIVERSITY' | 'INDUSTRY' | 'GOVERNMENT', organizationId:value('organizationId')})
      setMessage(`Created ${account.role} account for ${account.name} (${account.id}).`); form.reset(); setRole(initialRole)
    } catch (err) {setError(err)} finally {setBusy(false)}
  }
  return <div className="admin-content"><h1>Account provisioning</h1><ErrorDisplay error={error}/>{message && <p role="status">{message}</p>}
    {EMAIL_AUTH_ENABLED && <PartnerApplications/>}
    <form onSubmit={submit}><fieldset disabled={busy}><legend>New account</legend>
      <label>Name <input name="name" required maxLength={200}/></label>
      <label>Phone <input name="phone" type="tel" required pattern="\+?[0-9]{10,15}"/></label>
      <label>Role <select name="role" value={role} onChange={e => setRole(e.target.value)}>{(EMAIL_AUTH_ENABLED ? ['GOVERNMENT'] : ['UNIVERSITY','INDUSTRY','GOVERNMENT']).map(r => <option key={r}>{r}</option>)}</select></label>
      <OrganizationPicker key={role} type={role}/>
      <button>Create account</button>
    </fieldset></form>{busy && <Loading/>}</div>
}
