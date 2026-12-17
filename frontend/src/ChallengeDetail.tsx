import ClarificationPanel from './ClarificationPanel'
import DuplicateReview from './DuplicateReview'
import ChallengeFollowUps from './ChallengeFollowUps'
import NextAction from './NextAction'
import TranscriptEditor from './TranscriptEditor'
import ChallengeDescription from './ChallengeDescription'
import PublicationPanel from './PublicationPanel'
import { ProposalEditor } from './ProposalEditor'
import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { api } from './api'
import { useAuth } from './auth-context'
import { ErrorDisplay, Loading } from './components'
import type { Detail, Status, Category, Support, OwnChallenge } from './types'
import { categories, categoryLabels, statusLabels, transitionLabel } from './challenge-options'
function PrivatePhoto({id}: {id: string}) {
  const [url, setUrl] = useState('')
  const [error, setError] = useState<unknown>(null)
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (!open) return
    let active = true
    let objectUrl = ''
    api.photo(id).then(blob => {
      if (active) { objectUrl = URL.createObjectURL(blob); setUrl(objectUrl) }
    }).catch(err => { if (active) { setError(err); setOpen(false) } })
    return () => { active = false; if (objectUrl) URL.revokeObjectURL(objectUrl) }
  }, [id, open])
  return <section aria-label="Private photo">
    <button type="button" onClick={() => {
      setError(null); setUrl(''); setOpen(!open)
    }}>{open ? 'Hide private photo' : 'View private photo'}</button>
    {open && !url && <Loading/>}<ErrorDisplay error={error}/>
    {url && <img className="report-photo" src={url} alt="Photo attached by the reporter"/>}
  </section>
}
export function Timeline({events}: {events: Detail['timeline']}) {
  return <section className="report-timeline"><h2>Lifecycle timeline</h2>{events.length ? <ol>{[...events].sort((a,b) => Date.parse(a.createdAt)-Date.parse(b.createdAt)).map((e,i) => <li key={i}>
    {e.fromState === e.toState && (e.toState === 'DEPLOYED' || e.toState === 'IMPACT_EVALUATED')
      ? 'Citizen confirmed fixed' : `${e.fromState ?? 'New report'} → ${e.toState}`} — <time dateTime={e.createdAt}>{new Date(e.createdAt).toLocaleString()}</time>
  </li>)}</ol> : <p>No lifecycle events.</p>}</section>
}
export function ActionForm({target, detail, done, cancel}: {target: Status; detail: Detail; done: () => Promise<void>; cancel: () => void}) {
  const navigate = useNavigate()
  const [busy,setBusy] = useState(false); const [error,setError] = useState<unknown>(null)
  const [supportType,setSupportType] = useState<Support['supportType']>('FUNDING')
  const submissionKey=useRef(crypto.randomUUID())
  const [saved,setSaved]=useState(false)
  const reasonRequired = ['REJECTED','PILOT','DEPLOYED'].includes(target)
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy) return
    const form = new FormData(e.currentTarget); const value = (key: string) => String(form.get(key) ?? '').trim()
    setBusy(true); setError(null)
    try {
      if (saved) return await done()
      if (target === 'ASSIGNED') await api.assign(detail.id,value('universityId'))
      else if (target === 'INDUSTRY_CONNECTED') {
        if (!detail.projectId) throw new Error('No accessible project for this challenge.')
        await api.pledge(detail.projectId,{submissionKey:submissionKey.current,supportType:value('supportType') as Support['supportType'],amount:supportType === 'FUNDING' ? value('amount') : undefined,currency:supportType === 'FUNDING' ? value('currency') : undefined,...(supportType!=='FUNDING' && (value('quantity') || value('unit')) ? {quantity:value('quantity'),unit:value('unit')}:{}),description:value('description')})
      } else await api.transition(detail.id,{toState:target,reason:value('reason') || undefined,category:(value('category') || undefined) as Category | undefined,impactSummary:value('impactSummary') || undefined})
      setSaved(true)
      await done()
    } catch(e) {setError(e)} finally {setBusy(false)}
  }
  if (target === 'PROPOSAL_CREATED') return <ProposalEditor challengeId={detail.id} pilot={detail.pilotProposal} cancel={cancel} created={project => navigate(`/projects/${project.id}`)}/>
  return <form onSubmit={submit}><h3>{transitionLabel(target, detail.status, detail.categoryConfirmed)}</h3><ErrorDisplay error={error}/>{saved && !busy && <p role="status">Action saved. Refresh the status to continue.</p>}<fieldset disabled={busy || saved}><legend>Action details</legend>
    {target === 'ASSIGNED' && <label>University ID <input name="universityId" required/></label>}
    {target === 'INDUSTRY_CONNECTED' && <><label>Support type <select name="supportType" value={supportType} onChange={e => setSupportType(e.target.value as Support['supportType'])}>{['FUNDING','IN_KIND','MENTORSHIP','EQUIPMENT','PILOT_SITE'].map(t => <option key={t} value={t}>{t[0]+t.slice(1).replaceAll('_',' ').toLowerCase()}</option>)}</select></label>{supportType === 'FUNDING' && <><label>Amount (required for funding) <input name="amount" required={supportType === 'FUNDING'} type="number" min="0.01" step="0.01"/></label><label>Currency (required for funding) <input name="currency" required={supportType === 'FUNDING'} pattern="[A-Z]{3}" placeholder="INR" title="Enter three uppercase letters, such as INR"/></label></>}{supportType!=='FUNDING' && <><label>Promised quantity <input name="quantity" type="number" min="0.01" step="0.01"/></label><label>Unit <input name="unit" maxLength={80}/></label></>}<label>Support description <textarea name="description" required/></label></>}
    {target === 'CATEGORIZED' && detail.status !== 'ASSIGNED' && !detail.categoryConfirmed && <label>Category <select name="category" required defaultValue={detail.category ?? ''}><option value="">Choose a category</option>{categories.map(c => <option key={c} value={c}>{categoryLabels[c]}</option>)}</select></label>}
    {!['ASSIGNED','INDUSTRY_CONNECTED'].includes(target) && <label>Reason{reasonRequired ? ' (required)' : ' (optional)'} <textarea name="reason" required={reasonRequired}/></label>}
    {target === 'IMPACT_EVALUATED' && <label>Impact summary <textarea name="impactSummary" required/></label>}
    {target === 'PROTOTYPE' && <p>A completed project milestone with prototype evidence must already exist.</p>}
    <button type="submit">Submit action</button><button type="button" onClick={cancel}>Cancel</button></fieldset>{saved && <button type="submit" disabled={busy}>Refresh status</button>}{busy && <Loading/>}</form>
}
export default function ChallengeDetail() {
  const {id = ''} = useParams(); const {user,loading:authLoading} = useAuth()
  return <DetailContent key={`${id}:${user?.id ?? 'public'}:${authLoading}`} id={id}/>
}
async function ownChallenge(id: string): Promise<OwnChallenge | null> {
  for (let page=0; ; page++) {
    const result=await api.ownChallenges({page,size:100})
    const report=result.content.find(c => c.id === id)
    if (report) return report
    if (result.last) return null
  }
}
function DetailContent({id}: {id: string}) {
  const navigate = useNavigate()
  const {user,loading:authLoading} = useAuth(); const [detail,setDetail] = useState<Detail | null>(null); const [error,setError] = useState<unknown>(null)
  const [ownReport,setOwnReport] = useState<OwnChallenge | null>(null); const [ownershipError,setOwnershipError] = useState<unknown>(null); const [target,setTarget] = useState<Status | null>(null); const [busy,setBusy] = useState(false)
  const [timelineError,setTimelineError] = useState<unknown>(null)
  const owned = ownReport !== null
  const merged = !!detail?.duplicateOfId || ownReport?.merged
  const [reload,setReload] = useState(0)
  useEffect(() => {
    if (authLoading) return
    let active = true
    api.challenge(id).then(d => {if(active)setDetail(d)}).catch(e => {if(active)setError(e)})
    if (user?.role === 'CITIZEN') ownChallenge(id).then(report => {if(active)setOwnReport(report)}).catch(e => {if(active)setOwnershipError(e)})
    return () => {active=false}
  }, [id,user,authLoading,reload])
  async function refresh() {
    const updated=await api.challenge(id)
    if (user?.role === 'CITIZEN') setOwnReport(await ownChallenge(id))
    setDetail(updated); setTarget(null)
  }
  async function reloadTimeline() {
    setBusy(true); setTimelineError(null)
    try {setDetail(await api.challenge(id))} catch (err) {setTimelineError(err)} finally {setBusy(false)}
  }
  async function confirm() {
    setBusy(true); setError(null)
    try {
      const saved = await api.confirmFixed(id)
      setDetail(current => current && {...current, fixedConfirmedAt:saved.fixedConfirmedAt})
      window.dispatchEvent(new Event('notifications-changed'))
      await reloadTimeline()
    } catch (err) {setError(err); setBusy(false)}
  }
  async function chooseAudio(publish: boolean) {
    setBusy(true); setError(null)
    try {
      const saved = await api.chooseAudioPublication(id, publish)
      setDetail(current => current && {...current, ...saved})
    } catch (e) {setError(e)} finally {setBusy(false)}
  }
  return <div className="citizen-content"><ErrorDisplay error={error}/>{!detail ? error ? <button onClick={() => {setError(null);setReload(n => n+1)}}>Retry</button> : <Loading/> : <><h1>{detail.title}</h1>
    {user?.role === 'UNIVERSITY' && detail.projectId && <Link className="workspace-link" to={`/projects/${detail.projectId}`}>Open project workspace</Link>}
    <dl className="report-meta"><div><dt>Status</dt><dd>{merged ? 'Merged' : statusLabels[detail.status]}</dd></div></dl>
    <NextAction action={ownReport?.clarificationPending ? ownReport.nextAction : detail.nextAction}/>
    {ownReport?.status === 'REJECTED' && <p>Rejection reason: {ownReport.rejectionReason || 'No reason provided.'}</p>}
    {detail.duplicateOfId && <Link to={`/challenges/${detail.duplicateOfId}`}>Open original report</Link>}
    {user?.role === 'UNIVERSITY' && detail.status === 'ASSIGNED' && detail.assignmentResponse === 'PENDING' &&
      <Link to="/university/inbox">Review assignment in university inbox</Link>}
    {user?.role === 'ADMIN' && !detail.duplicateOfId && !detail.pilotProposal && detail.nextAction?.responsibleRole === 'ADMIN' &&
      ['SUBMITTED','VALIDATED','CATEGORIZED'].includes(detail.status) &&
      <DuplicateReview report={detail} onMerge={async originalId => {
        await api.merge(id, originalId)
        navigate(`/challenges/${encodeURIComponent(originalId)}`, {replace:true})
      }}/>}
    <ErrorDisplay error={ownershipError}/>
    {ownReport?.clarificationPending && <p><strong>Reply needed: private clarification.</strong></p>}
    {(owned || user?.role === 'ADMIN') && <ClarificationPanel challengeId={detail.id} status={detail.status} merged={merged} changed={refresh}/>}
    {ownReport?.followUpPending && <p>Issue report awaiting government review.</p>}
    {detail.followUpAvailable && <ChallengeFollowUps challengeId={detail.id} changed={owned ? refresh : undefined}/>}
    {owned && user?.role === 'CITIZEN' && ['DEPLOYED','IMPACT_EVALUATED'].includes(detail.status) && !detail.fixedConfirmedAt && <button disabled={busy} onClick={() => void confirm()}>Confirm fixed</button>}
    {owned && detail.fixedConfirmedAt && <p role="status">You confirmed this issue was fixed on <time dateTime={detail.fixedConfirmedAt}>{new Date(detail.fixedConfirmedAt).toLocaleString()}</time>.</p>}
    {!!timelineError && <><ErrorDisplay error={timelineError}/><button disabled={busy} onClick={() => void reloadTimeline()}>Reload timeline</button></>}
    <section><h2>Actions</h2>{detail.allowedTransitions.map(t => <button key={t} hidden={t==='PROPOSAL_CREATED' && t===target} disabled={!!target || busy} onClick={() => setTarget(t)}>{transitionLabel(t, detail.status, detail.categoryConfirmed)}</button>)}{!detail.allowedTransitions.length && <p>No lifecycle actions available.</p>}{target && detail.allowedTransitions.includes(target) && <ActionForm key={target} target={target} detail={detail} done={refresh} cancel={() => setTarget(null)}/>}</section>
    <section className="report-description" aria-label="Report details"><h2>Report details</h2><ChallengeDescription challenge={detail}/>
    {detail.hasPhoto && (owned || user?.role === 'ADMIN') && <PrivatePhoto id={detail.id}/>}
    {detail.publication && <section aria-label="Public visibility"><h2>Public visibility</h2>
      <p>{detail.publicReport ? `Visitors see the report and its district (${detail.district}).` : 'This report is currently private.'}</p>
      {detail.hasAudio && <p role="status">{detail.publicAudio ? 'The recording is public.' : detail.publication.audioHidden || detail.publication.reportHidden
        ? 'The moderator has restricted the recording.' : detail.publication.eligible && detail.publication.audioOptIn ? 'Visitors can play the recording after validation.' : 'The recording is private.'}</p>}
      {owned && detail.hasAudio && (!detail.publication.audioHidden && detail.publication.eligible || detail.publication.audioOptIn) &&
        <button type="button" disabled={busy} onClick={() => void chooseAudio(!detail.publication?.audioOptIn)}>{detail.publication.audioOptIn ? 'Withdraw public recording' : 'Publish recording'}</button>}
      {detail.publishedTranscript && (!detail.publicReport || detail.publication.transcriptHidden) && <p>The transcript is currently private.</p>}
    </section>}
    {owned && detail.hasAudio && !detail.publication?.transcriptHidden && detail.publication?.eligible !== false && <TranscriptEditor id={id} published={detail.publishedTranscript ?? null}
      publicReport={detail.publicReport} onPublish={saved => setDetail(d => d && ({...d, ...saved}))}/>}
    {detail.publication && (owned || user?.role === 'ADMIN') && <PublicationPanel id={id} moderator={user?.role === 'ADMIN'} changed={user?.role === 'ADMIN' ? refresh : undefined}/>}
    <dl><dt>Category</dt><dd>{detail.category ? categoryLabels[detail.category] : 'Uncategorized'}</dd>{detail.district && <><dt>District</dt><dd>{detail.district}</dd></>}
      {detail.latitude != null && detail.longitude != null && <><dt>Private coordinates</dt><dd>{detail.latitude}, {detail.longitude}</dd></>}
      <dt>Affected people</dt><dd>{detail.affectedPeople}</dd><dt>Submitted</dt><dd><time dateTime={detail.createdAt}>{new Date(detail.createdAt).toLocaleString()}</time></dd>{detail.publication && <><dt>Photo attached</dt><dd>{detail.hasPhoto ? 'Yes' : 'No'}</dd></>}<dt>AI status</dt><dd>{detail.aiStatus}</dd><dt>Citizen confirmation</dt><dd>{detail.fixedConfirmedAt ? new Date(detail.fixedConfirmedAt).toLocaleString() : 'Not confirmed'}</dd></dl>{user?.role !== 'UNIVERSITY' && detail.projectId && <Link to={`/projects/${detail.projectId}`}>Open project</Link>}
    {detail.fixedConfirmedAt && <p>The citizen confirmation records an earlier observation; later concerns may be reported privately.</p>}</section>
    <Timeline events={detail.timeline}/>{busy && <Loading/>}</>}</div>
}
