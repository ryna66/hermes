import { SortSelect } from './SortSelect'
import type { ListOrder } from './list-order'
import {useEffect,useRef,useState} from 'react'
import type {FormEvent} from 'react'
import {Link} from 'react-router-dom'
import {api} from './api'
import {OrganizationPicker} from './OrganizationPicker'
import {ErrorDisplay} from './components'
import type {Page,Role,SponsorPilot} from './types'

const stageLabels:Record<SponsorPilot['stage'],string>={INVITED:'Invited',ESTIMATED:'Estimate submitted',PARTIAL:'Partial offer',APPROVED:'Approved',CLOSED:'Closed',RELEASED:'Released for ordinary allocation',PROJECT_CREATED:'Project created',CONFIRMED:'Pledge confirmed'}

export function PilotInvitation({id,perform}:{id:string;perform:(action:()=>Promise<unknown>,message:string)=>Promise<void>}) {
  const [open,setOpen]=useState(false)
  if (!open) return <button type="button" onClick={()=>setOpen(true)}>Invite a university and sponsor</button>
  function send(e:FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form=e.currentTarget
    const data=new FormData(form)
    const university=form.querySelector<HTMLSelectElement>('select[name="universityId"]')!
    void perform(()=>api.pilotAction(id,{action:'INVITE',universityId:data.get('universityId'),sponsorId:data.get('sponsorId')}),
      `Pilot invitation sent to ${university.selectedOptions[0].text}.`)
  }
  return <form className="pilot-invitation" aria-label="Pilot invitation" onSubmit={send}>
    <h4>Pilot invitation</h4>
    <OrganizationPicker type="UNIVERSITY" label="Pilot university" name="universityId"/>
    <OrganizationPicker type="INDUSTRY" label="Pilot sponsor" name="sponsorId"/>
    <button className="primary-action" type="submit">Send invitation to university</button>
    <button type="button" onClick={()=>setOpen(false)}>Cancel</button>
  </form>
}

function PilotCase({pilot,role,changed}:{pilot:SponsorPilot;role:Role;changed:()=>void}) {
  const [error,setError]=useState<unknown>(null)
  const [busy,setBusy]=useState(false)
  const [faculty,setFaculty]=useState<{id:string;name:string}[]>([])
  const feedback=useRef<HTMLDivElement>(null)
  useEffect(()=>{if(error)feedback.current?.focus()},[error])
  const estimate=role==='UNIVERSITY' && pilot.stage==='INVITED'
  useEffect(()=>{
    if(!estimate)return
    let active=true
    api.departments(pilot.universityId).then(d=>{if(active)setFaculty(Object.values(d).flat())}).catch(e=>{if(active)setError(e)})
    return ()=>{active=false}
  },[estimate,pilot.universityId])
  async function send(e:FormEvent<HTMLFormElement>,action:string) {
    e.preventDefault()
    const form=new FormData(e.currentTarget)
    setBusy(true);setError(null)
    try {
      const input:Record<string,unknown>={action}
      for(const [key,value] of form) input[key]=key==='minutes' ? Number(value) : value
      if(action==='ASSIGN')await api.assign(pilot.challengeId,pilot.universityId)
      else if(action==='RECALL')await api.transition(pilot.challengeId,{toState:'CATEGORIZED',reason:'Recall closed sponsor pilot'})
      else await api.pilotAction(pilot.challengeId,input)
      changed()
      window.dispatchEvent(new Event('notifications-changed'))
    } catch(err){setError(err)} finally {setBusy(false)}
  }
  function action(code:string,label:string,reason?:string) {
    return <form onSubmit={e=>void send(e,code)}>{reason && <label>{reason} <textarea name="text" required maxLength={2000}/></label>}<button className={code==='ACCEPT_PARTIAL' ? 'primary-action' : undefined}>{label}</button></form>
  }
  const offer=role==='INDUSTRY' && pilot.stage==='ESTIMATED'
  const partial=role==='UNIVERSITY' && pilot.stage==='PARTIAL'
  const revisedScope=pilot.decisions.find(decision=>decision.action==='ACCEPT_PARTIAL')?.reason
  return <article aria-label={pilot.title}><h3><Link to={'/challenges/'+pilot.challengeId}>{pilot.title}</Link></h3><p>Pilot status: {stageLabels[pilot.stage]}</p>
    {pilot.approach && <p>{pilot.approach}</p>}{pilot.facultyId && <p>Faculty lead ID: {pilot.facultyId}</p>}
    {!partial && pilot.estimate!==null && <p>Estimate: INR {pilot.estimate}. Faculty minutes on estimate: {pilot.estimateMinutes}</p>}
    {!partial && pilot.offer!==null && <p>Sponsor offer: INR {pilot.offer}</p>}{revisedScope && <p>Revised scope: {revisedScope}</p>}{pilot.proposalMinutes!==null && <p>Faculty minutes on detailed proposal: {pilot.proposalMinutes}</p>}
    {pilot.projectId && <Link to={'/projects/'+pilot.projectId}>Open pilot project</Link>}{pilot.pledgeId && <p>Confirmed pledge: {pilot.pledgeId}</p>}
    <div ref={feedback} tabIndex={-1}><ErrorDisplay error={error}/></div><fieldset disabled={busy}><legend>Pilot decision</legend>
    {(estimate || offer) && <form onSubmit={e=>void send(e,estimate?'ESTIMATE':'OFFER')}>
      {estimate && <><label>Faculty lead <select name="facultyId" required defaultValue=""><option value="">Select faculty</option>{faculty.map(f=><option key={f.id} value={f.id}>{f.name}</option>)}</select></label>
      <label>Faculty minutes on estimate <input type="number" name="minutes" min="0" required/></label></>}
      <label>{estimate?'Short approach':'Funding decision reason'} <textarea name="text" maxLength={2000} required/></label>
      <label>{estimate?'Estimated cost in INR':'Committed amount in INR'} <input type="number" name="amount" min="0.01" max={offer?pilot.estimate??undefined:undefined} step="0.01" required/></label>
      <button>{estimate?'Submit estimate':'Commit funding'}</button></form>}
    {partial && <section aria-label="Partial funding decision"><h4>Review partial funding</h4>
      <dl><dt>Requested estimate</dt><dd>INR {pilot.estimate}</dd><dt>Sponsor offer</dt><dd>INR {pilot.offer}</dd><dt>Faculty minutes on estimate</dt><dd>{pilot.estimateMinutes}</dd></dl>
      <p>Describe what the university can deliver for this offer before accepting. Acceptance records the agreed scope and sponsor commitment. Receipt is recorded separately.</p>
      {action('ACCEPT_PARTIAL','Accept partial funding','Deliverable scope')}</section>}
    {(estimate || offer || partial) && action('DECLINE','Decline pilot','Decision reason')}
    {role==='INDUSTRY' && ['PARTIAL','APPROVED'].includes(pilot.stage) && action('WITHDRAW','Withdraw offer','Withdrawal reason')}
    {role==='ADMIN' && pilot.stage==='APPROVED' && pilot.status==='CATEGORIZED' && action('ASSIGN','Assign invited university')}
    {role==='ADMIN' && pilot.stage==='CLOSED' && (pilot.status==='ASSIGNED'?action('RECALL','Recall pilot assignment'):action('RELEASE','Release for ordinary allocation'))}
    {role==='INDUSTRY' && pilot.stage==='PROJECT_CREATED' && action('CONFIRM','Confirm funding pledge')}
    {role==='UNIVERSITY' && !estimate && !partial && <p>No university decision is available at this pilot stage.</p>}
    </fieldset>{!!pilot.decisions.length && <section><h4>Decision history</h4><ol>{pilot.decisions.map(d=><li key={d.action}>{d.action} on <time dateTime={d.decidedAt}>{new Date(d.decidedAt).toLocaleString()}</time>{d.reason && <p>{d.reason}</p>}</li>)}</ol></section>}</article>
}

export function PilotInbox({role}:{role:Role}) {
  const [sort,setSort]=useState<ListOrder>()
  const [open,setOpen]=useState(false)
  const [page,setPage]=useState(0)
  const [result,setResult]=useState<Page<SponsorPilot>|null>(null)
  const [error,setError]=useState<unknown>(null)
  const [refresh,setRefresh]=useState(0)
  const [message,setMessage]=useState('')
  const feedback=useRef<HTMLDivElement>(null)
  useEffect(()=>{if(message || error)feedback.current?.focus()},[message,error])
  useEffect(()=>{
    if(!open)return
    let active=true
    api.pilots(page,sort).then(r=>{if(active)setResult(r)}).catch(e=>{if(active)setError(e)})
    return ()=>{active=false}
  },[open,page,refresh,sort])
  function load(n:number) {setResult(null);setError(null);setPage(n);setRefresh(r=>r+1)}
  return <section className="pilot-inbox"><button onClick={()=>{setOpen(true);setMessage('');load(page)}}>{open?'Refresh sponsor pilots':'View sponsor pilots'}</button>
    {open && <><h2>Sponsor pilots</h2>
    <SortSelect value={sort} titleLabel="Title A–Z" onChange={order => {setSort(order);load(0)}}/>
    <div ref={feedback} tabIndex={-1}><ErrorDisplay error={error}/>{message && <p role="status">{message}</p>}</div>{!error && !result && <p>Loading pilots…</p>}
    {result && <>{!result.content.length && <p>No pilot invitations.</p>}{result.content.map(p=><PilotCase key={p.challengeId} pilot={p} role={role} changed={()=>{setMessage('Your pilot decision was saved.');load(page)}}/>)}
    <button disabled={!page} onClick={()=>load(page-1)}>Previous pilots</button><button disabled={result.last} onClick={()=>load(page+1)}>Next pilots</button></>}</>}</section>
}
