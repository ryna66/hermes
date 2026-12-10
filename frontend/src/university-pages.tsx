import { categoryLabels, statusLabels, transitionLabel } from './challenge-options'
import {ProjectFulfillment} from './PledgeFulfillment'
import {PilotInbox} from './SponsorPilots'
import NextAction from './NextAction'
import ChallengeDescription from './ChallengeDescription'
import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { api } from './api'
import { useAuth } from './auth-context'
import { ErrorDisplay, Loading } from './components'
import { ActionForm } from './ChallengeDetail'
import PledgeForm from './PledgeForm'
import type { AssignmentResponse, Detail, Faculty, FacultyInput, Inbox, Page, Progress, ProgressView, Project, Status, TeamInput } from './types'

function value(form: FormData, key: string) { return String(form.get(key) ?? '').trim() }
function notify() { window.dispatchEvent(new Event('notifications-changed')) }
function EditorFeedback({error, message}: {error: unknown; message: string}) {
  const feedback=useRef<HTMLDivElement>(null)
  useEffect(()=>{if(error || message)feedback.current?.focus()},[error,message])
  return <div className="editor-feedback" ref={feedback} tabIndex={-1}><ErrorDisplay error={error}/>{message && <p role="status">{message}</p>}</div>
}

function ProposalEditor({challengeId, project, created, saved, pilot}: {pilot?:boolean; challengeId: string; project?: Project; created?: (project: Project) => void; saved?: (project: Project) => void}) {
  const [proposal,setProposal] = useState(project?.proposalText ?? '')
  const [draftStatus,setDraftStatus] = useState<string | null>(null)
  const [busy,setBusy] = useState(false); const [error,setError] = useState<unknown>(null); const [message,setMessage] = useState('')
  const editor=useRef<HTMLTextAreaElement>(null)
  useEffect(()=>{if(!busy && draftStatus && !error)editor.current?.focus()},[busy,draftStatus,error])
  async function generate() {
    setBusy(true); setError(null); setMessage('')
    try { const result=await api.draft(challengeId); setProposal(result.proposal); setDraftStatus(result.aiStatus) }
    catch(e) { setError(e) } finally { setBusy(false) }
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); setError(null); setMessage('')
    const form=new FormData(e.currentTarget)
    if (!proposal.trim() || (!project && (!value(form,'title') || !value(form,'teamName')))) {setError(new Error('Project title, proposal and team name must not be blank.')); return}
    setBusy(true)
    try {
      if (project) { const result=await api.editProject(project.id,{proposalText:proposal.trim()}); saved?.(result); setDraftStatus(null); setMessage('Your proposal was saved.') }
      else { const result=await api.createProject(challengeId,{title:value(form,'title'),proposalText:proposal.trim(),teamName:value(form,'teamName'), ...(pilot && {proposalMinutes:Number(form.get('minutes'))})}); created?.(result) }
      notify()
    } catch(e) { setError(e) } finally { setBusy(false) }
  }
  return <section aria-label="Proposal review"><h2>Proposal review</h2><p>{project ? 'Generate or edit a draft, review the text, then save the proposal explicitly.' : 'Review the proposal and team details before creating the project.'}</p><EditorFeedback error={error} message={message}/><form onSubmit={submit}><fieldset disabled={busy}><legend>Proposal</legend>
    {!project && <><label>Project title <input name="title" required maxLength={255}/></label><label>Team name <input name="teamName" required maxLength={255}/></label></>}
    <button type="button" onClick={() => void generate()}>Generate draft</button>
    {project && draftStatus && <button type="button" onClick={() => {setProposal(project.proposalText ?? '');setDraftStatus(null)}}>Discard draft</button>}
    {draftStatus !== null && <p role="status">DRAFT — the team must review and edit this generated proposal before submission. AI status: {draftStatus}</p>}
    {draftStatus === 'TEMPLATE_FALLBACK' && <p>A template fallback was used. Check the proposed scope and methods before saving.</p>}
    {pilot && <label>Faculty minutes on detailed proposal <input name="minutes" type="number" min="0" required/></label>}
    <label>Proposal text <textarea ref={editor} required rows={10} value={proposal} onChange={e => setProposal(e.target.value)}/></label>
    <button className="primary-action" type="submit">{project ? 'Save proposal' : 'Create project'}</button></fieldset></form>{busy && <Loading/>}</section>
}

function ImpactEditor({project, saved}: {project: Project; saved: (project: Project) => void}) {
  const [text,setText]=useState(project.impactSummary ?? '')
  const [busy,setBusy]=useState(false);const [error,setError]=useState<unknown>(null);const [message,setMessage]=useState('')
  return <form onSubmit={async event=>{
    event.preventDefault();setBusy(true);setError(null);setMessage('')
    try {saved(await api.editProject(project.id,{impactSummary:text.trim()}));setMessage('Your impact summary was saved.');notify()}
    catch(err){setError(err)}finally{setBusy(false)}
  }}><EditorFeedback error={error} message={message}/><fieldset disabled={busy}><legend>University impact report</legend>
    <label>Impact summary <textarea rows={5} value={text} onChange={event=>setText(event.target.value)}/></label><button className="primary-action">Save impact summary</button>
  </fieldset></form>
}

function InboxItem({item, refresh}: {item: Inbox; refresh: (message: string) => Promise<void>}) {
  const navigate=useNavigate(); const [reason,setReason]=useState(''); const [busy,setBusy]=useState(false); const [error,setError]=useState<unknown>(null)
  async function respond(response: AssignmentResponse) {
    setError(null)
    if (response === 'DECLINED' && !reason.trim()) {setError(new Error('A decline reason is required.')); return}
    setBusy(true)
    try {await api.respond(item.id,response,response === 'DECLINED' ? reason.trim() : undefined); await refresh(`Your assignment was ${response.toLowerCase()}.`); notify()}
    catch(e) {setError(e)} finally {setBusy(false)}
  }
  return <article><h2><Link to={`/challenges/${item.id}`}>{item.title}</Link></h2>
    <dl className="report-meta"><div><dt>Response</dt><dd>{item.assignmentResponse[0]+item.assignmentResponse.slice(1).toLowerCase()}</dd></div><div><dt>Status</dt><dd>{statusLabels[item.status]}</dd></div><div><dt>Category</dt><dd>{item.category ? categoryLabels[item.category] : 'Uncategorized'}</dd></div></dl>
    <NextAction action={item.nextAction}/><p>{item.assignmentResponse === 'PENDING' ? 'Response deadline: ' : 'Original response deadline: '}{item.responseDeadline ? <time dateTime={item.responseDeadline}>{new Date(item.responseDeadline).toLocaleString()}</time> : 'None'}</p>
    {item.assignmentResponse === 'PENDING' && item.overdue && <p><strong>Overdue</strong>. Admins must review this expired assignment before a university can respond.</p>}
    <ChallengeDescription challenge={item} publicAudio/>
    <EditorFeedback error={error} message=""/>
    {item.proposalBlocked && <p>Proposal work is unavailable for this sponsor pilot. Review the pilot decision.</p>}
    {item.status === 'ASSIGNED' && item.assignmentResponse === 'PENDING' && !item.proposalBlocked && <fieldset disabled={busy || item.overdue}><legend>Assignment response</legend><button className="primary-action" onClick={() => void respond('ACCEPTED')}>Accept assignment</button><form onSubmit={e => {e.preventDefault(); void respond('DECLINED')}}><label>Decline reason <textarea required value={reason} onChange={e => setReason(e.target.value)}/></label><button type="submit">Decline assignment</button></form></fieldset>}
    {item.projectId ? <Link to={`/projects/${item.projectId}`}>Open project workspace</Link> : item.assignmentResponse === 'ACCEPTED' && item.status === 'ASSIGNED' && !item.proposalBlocked && <ProposalEditor pilot={item.pilotProposal} challengeId={item.id} created={p => navigate(`/projects/${p.id}`)}/>}
  </article>
}

export function UniversityInbox() {
  const [filter,setFilter]=useState<AssignmentResponse | ''>('PENDING'); const [page,setPage]=useState(0); const [result,setResult]=useState<Page<Inbox> | null>(null)
  const [error,setError]=useState<unknown>(null); const [loading,setLoading]=useState(true); const [reload,setReload]=useState(0)
  const [message,setMessage]=useState('')
  useEffect(() => {
  // eslint-disable-next-line react-hooks/set-state-in-effect -- Reset stale results/errors while synchronizing a new external API request.
    let active=true; setLoading(true); setError(null)
    api.inbox({assignmentResponse:filter || undefined,page,size:20}).then(r => {
      if(active) {if(!r.content.length && page>0)setPage(p=>p-1);else setResult(r)}
    }).catch(e => {if(active)setError(e)}).finally(() => {if(active)setLoading(false)})
    return () => {active=false}
  },[filter,page,reload])
  async function refresh(notice: string) {setMessage(notice);setReload(n=>n+1)}
  return <div className="university-content"><h1>University inbox</h1><p>Review each assignment's response deadline, decide whether to accept and prepare proposals for accepted work.</p><div className="report-tools"><MyDepartments/><button onClick={() => {setMessage('');setReload(n => n+1)}}>Refresh inbox</button></div>
    <label className="inbox-filter">Assignment response <select value={filter} onChange={e => {setFilter(e.target.value as AssignmentResponse | '');setPage(0);setResult(null);setMessage('')}}><option value="">All</option>{['PENDING','ACCEPTED','DECLINED'].map(r => <option key={r} value={r}>{r[0]+r.slice(1).toLowerCase()}</option>)}</select></label>
    <EditorFeedback error={error} message={message}/>{loading ? <Loading/> : !error && result && <><p>Page {result.number+1}; {result.totalElements} assignments</p>{!result.content.length && <p>No assignments match this response filter.</p>}<div className="assignment-list">{result.content.map(item => <InboxItem key={`${item.id}:${item.assignmentResponse}`} item={item} refresh={refresh}/>)}</div><nav aria-label="Assignment pages"><button disabled={page===0} onClick={() => setPage(p => p-1)}>Previous</button><button disabled={result.last} onClick={() => setPage(p => p+1)}>Next</button></nav></>}<PilotInbox role="UNIVERSITY"/></div>
}
function MyDepartments() {
  const {user}=useAuth()
  return user?.role==='UNIVERSITY' && user.organizationId ? <Link to={`/universities/${user.organizationId}/departments`}>My departments</Link> : null
}

function FacultyEditor({department, initial, saved, cancel}: {department: string; initial: Faculty[]; saved: () => void; cancel: () => void}) {
  const [rows,setRows]=useState<FacultyInput[]>(initial.map(f => ({...f}))); const [error,setError]=useState<unknown>(null); const [busy,setBusy]=useState(false)
  const update=(index: number, patch: Partial<FacultyInput>) => setRows(rows.map((r,i) => i===index ? {...r,...patch} : r))
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); setError(null)
    if (rows.some(r => !r.name.trim() || r.expertiseTags.some(t => !t.trim()))) {setError(new Error('Faculty names and expertise tags must not be blank.'));return}
    setBusy(true)
    try {await api.replaceFaculty(department,rows.map(r => ({...r,name:r.name.trim(),expertiseTags:r.expertiseTags.map(t => t.trim())}))); saved()}
    catch(e) {setError(e)} finally {setBusy(false)}
  }
  return <form onSubmit={submit}><h3>Edit {department}</h3><p>This replaces the entire department faculty list in your signed-in university. Omitted profiles are removed. Referenced profiles cannot be removed.</p><ErrorDisplay error={error}/><fieldset disabled={busy}><legend>Faculty profiles</legend>{rows.map((r,i) => <fieldset key={i}><legend>Faculty {i+1}</legend>{r.id && <p>Faculty ID: {r.id}</p>}<label>Name <input required maxLength={200} value={r.name} onChange={e => update(i,{name:e.target.value})}/></label><label>Expertise tags (comma separated) <input value={r.expertiseTags.join(',')} onChange={e => update(i,{expertiseTags:e.target.value ? e.target.value.split(',') : []})}/></label><label>Email <input type="email" maxLength={255} value={r.email ?? ''} onChange={e => update(i,{email:e.target.value})}/></label><label>Biography <textarea required={false} maxLength={10000} value={r.bio} onChange={e => update(i,{bio:e.target.value})}/></label><button type="button" onClick={() => setRows(rows.filter((_,n) => n!==i))}>Remove {r.name || `faculty ${i+1}`}</button></fieldset>)}<button type="button" onClick={() => setRows([...rows,{name:'',expertiseTags:[],bio:''}])}>Add faculty</button><label><input type="checkbox" required/>I confirm this is the complete faculty list for this department.</label><button type="submit">Save faculty</button><button type="button" onClick={cancel}>Cancel</button></fieldset></form>
}
export function DepartmentProfile() {
  const {id=''}=useParams(); const {user}=useAuth()
  return <DepartmentContent key={`${id}:${user?.id ?? 'public'}`} id={id}/>
}
function DepartmentContent({id}: {id: string}) {
  const {user}=useAuth(); const [departments,setDepartments]=useState<Record<string,Faculty[]> | null>(null); const [error,setError]=useState<unknown>(null); const [edit,setEdit]=useState<string | null>(null); const [reload,setReload]=useState(0); const [message,setMessage]=useState('')
  const own=user?.role==='UNIVERSITY' && user.organizationId===id
  // eslint-disable-next-line react-hooks/set-state-in-effect -- Reset stale results/errors while synchronizing a new external API request.
  useEffect(() => {let active=true;setDepartments(null);setError(null);(own ? api.ownDepartments() : api.departments(id)).then(d => {if(active)setDepartments(d)}).catch(e => {if(active)setError(e)});return () => {active=false}},[id,own,reload])
  return <div className="university-content"><h1>University department profile</h1><p>Organization: {id}</p><MyDepartments/><EditorFeedback error={error} message={message}/>{!departments ? error ? <button onClick={() => setReload(n => n+1)}>Retry departments</button> : <Loading/> : <>{!Object.keys(departments).length && <p>No departments are available.</p>}{Object.entries(departments).map(([name,faculty]) => <section key={name}><h2>{name}</h2>{faculty.map(f => <article key={f.id}><h3>{f.name}</h3><p>Faculty ID: {f.id}</p><p>{f.expertiseTags.join(', ')}</p><p>{f.bio}</p></article>)}{own && edit===null && <button onClick={() => {setEdit(name);setMessage('')}}>Edit my {name} faculty</button>}{edit===name && <FacultyEditor department={name} initial={faculty} saved={() => {setEdit(null);setMessage('Your faculty changes were saved.');setReload(n => n+1)}} cancel={() => setEdit(null)}/>}</section>)}{own && edit===null && <form onSubmit={e => {e.preventDefault();const name=value(new FormData(e.currentTarget),'department');if(name) {setDepartments({...departments,[name]:departments[name] ?? []});setEdit(name);setMessage('')}}}><label>New department name <input name="department" required maxLength={200}/></label><button>Add department faculty</button></form>}</>}</div>
}

function TeamEditor({project, saved}: {project: Project; saved: (p: Project) => void}) {
  const [name,setName]=useState(project.team?.name ?? ''); const [members,setMembers]=useState<TeamInput['members']>(project.team?.members.map(m => ({facultyProfileId:m.facultyProfileId,role:m.role})) ?? [])
  const [error,setError]=useState<unknown>(null); const [busy,setBusy]=useState(false); const [message,setMessage]=useState('')
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();setError(null);setMessage('')
    if (!name.trim() || members.some(m => !m.facultyProfileId.trim()) || new Set(members.map(m => m.facultyProfileId.trim())).size!==members.length || members.filter(m => m.role==='LEAD').length>1) {setError(new Error('Enter a team name, unique faculty IDs and at most one lead.'));return}
    setBusy(true)
    try {saved(await api.team(project.id,{name:name.trim(),members:members.map(m => ({...m,facultyProfileId:m.facultyProfileId.trim()}))}));setMessage('Your team was saved.');notify()} catch(e) {setError(e)} finally {setBusy(false)}
  }
  return <section><h3>Edit team</h3><p>Use faculty IDs from <Link to={`/universities/${project.universityId}/departments`}>your university departments</Link>.</p><EditorFeedback error={error} message={message}/><form onSubmit={submit}><fieldset disabled={busy}><legend>Team</legend><label>Team name <input required maxLength={255} value={name} onChange={e => setName(e.target.value)}/></label>{members.map((m,i) => <fieldset key={i}><legend>Member {i+1}</legend><label>Faculty profile ID <input required value={m.facultyProfileId} onChange={e => setMembers(members.map((row,n) => n===i ? {...row,facultyProfileId:e.target.value} : row))}/></label><label>Team role <select value={m.role} onChange={e => setMembers(members.map((row,n) => n===i ? {...row,role:e.target.value as 'LEAD' | 'MEMBER'} : row))}><option>MEMBER</option><option>LEAD</option></select></label><button type="button" onClick={() => setMembers(members.filter((_,n) => i!==n))}>Remove member {i+1}</button></fieldset>)}<button type="button" onClick={() => setMembers([...members,{facultyProfileId:'',role:'MEMBER'}])}>Add team member</button><button className="primary-action" type="submit">Save team</button></fieldset></form></section>
}
function MilestoneEditor({projectId, milestone, saved}: {projectId: string; milestone?: ProgressView; saved: () => Promise<void>}) {
  const [status,setStatus]=useState<Progress['status']>(milestone?.status ?? 'PENDING'); const [busy,setBusy]=useState(false); const [error,setError]=useState<unknown>(null); const [message,setMessage]=useState(''); const [reset,setReset]=useState(0)
  const [written,setWritten]=useState(false)
  async function reloadSaved() {
    setBusy(true);setError(null)
    try {await saved();setWritten(false);setMessage('Your milestone was saved.');if(!milestone){setStatus('PENDING');setReset(n=>n+1)}notify()}
    catch(err){setError(err);setMessage('Your milestone was saved. Refresh failed; reload before making another change.')}
    finally{setBusy(false)}
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();if(written)return;const form=new FormData(e.currentTarget);setError(null);setMessage('')
    const input: Progress={title:value(form,'title'),description:value(form,'description'),dueDate:value(form,'dueDate'),status,outcome:value(form,'outcome') || null}
    if (!input.title || !input.description || (status==='COMPLETED' && !input.outcome)) {setError(new Error('Title and description are required; completed milestones require an outcome.'));return}
    setBusy(true)
    try {if(milestone) await api.editMilestone(projectId,milestone.id,input);else await api.addMilestone(projectId,input);setWritten(true);await reloadSaved()}
    catch(e) {setError(e)} finally {setBusy(false)}
  }
  return <form onSubmit={submit}><h3>{milestone ? `Update ${milestone.title}` : 'Add milestone'}</h3><EditorFeedback error={error} message={message}/><fieldset key={reset} disabled={busy || written}><legend>Milestone progress</legend><label>Milestone title <input name="title" required maxLength={255} defaultValue={milestone?.title}/></label><label>Description <textarea name="description" required defaultValue={milestone?.description}/></label><label>Due date <input type="date" name="dueDate" required defaultValue={milestone?.dueDate}/></label><label>Progress <select value={status} onChange={e => setStatus(e.target.value as Progress['status'])}><option value="PENDING">Pending</option><option value="COMPLETED">Completed</option></select></label><label>Outcome <textarea name="outcome" required={status==='COMPLETED'} defaultValue={milestone?.outcome ?? ''}/></label><button className="primary-action" type="submit">{milestone ? 'Update milestone' : 'Add milestone'}</button></fieldset>{written && <button type="button" disabled={busy} onClick={()=>void reloadSaved()}>Reload saved milestone</button>}</form>
}
export function ProjectWorkspace() {
  const {id=''}=useParams();const {user}=useAuth()
  return <WorkspaceContent key={`${id}:${user?.id}`} id={id}/>
}
function WorkspaceContent({id}: {id: string}) {
  const {user}=useAuth();const [project,setProject]=useState<Project | null>(null);const [detail,setDetail]=useState<Detail | null>(null);const [error,setError]=useState<unknown>(null);const [actionError,setActionError]=useState<unknown>(null);const [target,setTarget]=useState<Status | null>(null);const [reload,setReload]=useState(0)
  // eslint-disable-next-line react-hooks/set-state-in-effect -- Reset stale results/errors while synchronizing a new external API request.
  useEffect(() => {let active=true;setProject(null);setDetail(null);setError(null);setActionError(null)
    api.project(id).then(async p => {if(!active)return;setProject(p);try {const d=await api.challenge(p.challengeId);if(active)setDetail(d)}catch(e){if(active)setActionError(e)}}).catch(e => {if(active)setError(e)})
    return () => {active=false}
  },[id,reload])
  async function refresh() {const p=await api.project(id);setProject(p);setDetail(null);setActionError(null);try {setDetail(await api.challenge(p.challengeId));setTarget(null);notify()} catch(e) {setActionError(e);throw e}}
  const actions=user?.role==='INDUSTRY' ? [] : detail?.allowedTransitions ?? []
  const own=user?.role==='UNIVERSITY' && user.organizationId===project?.universityId
  return <div className="university-content"><h1>Project workspace</h1><ErrorDisplay error={error}/>{!project ? error ? <button onClick={() => setReload(n => n+1)}>Retry project</button> : <Loading/> : <><h2>{project.title}</h2>
    <dl className="report-meta"><div><dt>Status</dt><dd>{statusLabels[project.status]}</dd></div><div><dt>Project ID</dt><dd>{project.id}</dd></div><div><dt>University ID</dt><dd>{project.universityId}</dd></div></dl>
    <nav className="report-tools" aria-label="Project references"><Link to={`/challenges/${project.challengeId}`}>Challenge details</Link><Link to={`/universities/${project.universityId}/departments`}>University departments</Link></nav>
    {detail && <NextAction action={detail.nextAction}/>}
    <section><h2>Lifecycle actions</h2><ErrorDisplay error={actionError}/>{!!actionError && <button onClick={() => setReload(n => n+1)}>Reload lifecycle actions</button>}{detail && <>{!actions.length && <p>No lifecycle actions available.</p>}{actions.map(t => <button key={t} disabled={!!target} onClick={() => setTarget(t)}>{transitionLabel(t, detail.status)}</button>)}{target && actions.includes(target) && <ActionForm key={`${project.id}:${target}`} target={target} detail={detail} done={refresh} cancel={() => setTarget(null)}/>}</>}</section>
    {own ? <ProposalEditor key={project.id} challengeId={project.challengeId} project={project} saved={setProject}/> : user?.role!=='INDUSTRY' && <section><h2>Proposal</h2><p>{project.proposalText ?? 'No proposal text recorded.'}</p></section>}
    {user?.role!=='INDUSTRY' && <section><h2>Project team</h2>{project.team ? <><p>{project.team.name}</p><ul>{project.team.members.map(m => <li key={m.id}>{m.name}: {m.role} ({m.facultyProfileId})</li>)}</ul></> : <p>No team information.</p>}{own && <TeamEditor project={project} saved={setProject}/>}</section>}
    <section><h2>Milestones</h2>{!project.milestones.length && <p>No milestones have been recorded.</p>}{project.milestones.map(m => <article key={m.id}><h3>{m.title}</h3><p>{m.description}</p><dl><dt>Due date</dt><dd><time dateTime={m.dueDate}>{m.dueDate}</time></dd><dt>Progress</dt><dd>{m.status === 'COMPLETED' ? 'Completed' : 'Pending'}</dd><dt>Outcome</dt><dd>{m.outcome ?? 'Not recorded'}</dd></dl>{m.completedAt && <p>Completed: <time dateTime={m.completedAt}>{new Date(m.completedAt).toLocaleString()}</time></p>}{own && <MilestoneEditor projectId={project.id} milestone={m} saved={refresh}/>}</article>)}{own && <MilestoneEditor projectId={project.id} saved={refresh}/>}</section>
    {user?.role==='INDUSTRY' && (detail?.pilotProposal && project.status==='PROPOSAL_CREATED' ? <Link to="/industry">Open sponsor pilots to confirm funding</Link> : <PledgeForm key={project.id} projectId={project.id} saved={refresh}/>)}
    {user && (own || ['GOVERNMENT','ADMIN'].includes(user.role)) && <ProjectFulfillment projectId={project.id} role={user.role}/>}
    <section><h2>Impact reporting</h2><p>{project.impactSummary ?? 'No impact summary recorded.'}</p>{project.status === 'IMPACT_EVALUATED' ? <p>The government impact assessment is final. Proposal edits do not change it.</p> : own && <ImpactEditor project={project} saved={setProject}/>}</section>
  </>}</div>
}
