import {useEffect,useState} from 'react'
import type {FormEvent} from 'react'
import {Link} from 'react-router-dom'
import {api} from './api'
import {OrganizationPicker} from './OrganizationPicker'
import {ErrorDisplay} from './components'
import type {Page,Role,SponsorPilot} from './types'

export function PilotInvitation({id,perform}:{id:string;perform:(action:()=>Promise<unknown>,message:string)=>Promise<void>}) {
  const [open,setOpen]=useState(false)
  return open ? <form onSubmit={e=>{
    e.preventDefault()
    const form=new FormData(e.currentTarget)
    void perform(()=>api.pilotAction(id,{action:'INVITE',universityId:form.get('universityId'),sponsorId:form.get('sponsorId')}),'Pilot invitation sent.')
  }}><OrganizationPicker type="UNIVERSITY" label="Pilot university" name="universityId"/><OrganizationPicker type="INDUSTRY" label="Pilot sponsor" name="sponsorId"/><button>Send pilot invitation</button></form> :
    <button type="button" onClick={()=>setOpen(true)}>Invite a university and sponsor</button>
}

function PilotCase({pilot,role,changed}:{pilot:SponsorPilot;role:Role;changed:()=>void}) {
  const [error,setError]=useState<unknown>(null)
  const [busy,setBusy]=useState(false)
  const [faculty,setFaculty]=useState<{id:string;name:string}[]>([])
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
    return <form onSubmit={e=>void send(e,code)}>{reason && <label>{reason} <textarea name="text" required maxLength={2000}/></label>}<button>{label}</button></form>
  }
  const offer=role==='INDUSTRY' && pilot.stage==='ESTIMATED'
  const partial=role==='UNIVERSITY' && pilot.stage==='PARTIAL'
  return <article><h3><Link to={'/challenges/'+pilot.challengeId}>{pilot.title}</Link></h3><p>Pilot status: {pilot.stage}</p>
    {pilot.approach && <p>{pilot.approach}</p>}{pilot.facultyId && <p>Faculty lead ID: {pilot.facultyId}</p>}
    {pilot.estimate!==null && <p>Estimate: INR {pilot.estimate}. Faculty minutes on estimate: {pilot.estimateMinutes}</p>}
    {pilot.offer!==null && <p>Sponsor offer: INR {pilot.offer}</p>}{pilot.proposalMinutes!==null && <p>Faculty minutes on detailed proposal: {pilot.proposalMinutes}</p>}
    {pilot.projectId && <Link to={'/projects/'+pilot.projectId}>Open pilot project</Link>}{pilot.pledgeId && <p>Confirmed pledge: {pilot.pledgeId}</p>}
    <ol>{pilot.decisions.map(d=><li key={d.action}>{d.action} · {new Date(d.decidedAt).toLocaleString()} {d.reason}</li>)}</ol>
    <ErrorDisplay error={error}/><fieldset disabled={busy}><legend>Pilot decision</legend>
    {(estimate || offer) && <form onSubmit={e=>void send(e,estimate?'ESTIMATE':'OFFER')}>
      {estimate && <><label>Faculty lead <select name="facultyId" required defaultValue=""><option value="">Select faculty</option>{faculty.map(f=><option key={f.id} value={f.id}>{f.name}</option>)}</select></label>
      <label>Faculty minutes on estimate <input type="number" name="minutes" min="0" required/></label></>}
      <label>{estimate?'Short approach':'Funding decision reason'} <textarea name="text" maxLength={2000} required/></label>
      <label>{estimate?'Estimated cost in INR':'Committed amount in INR'} <input type="number" name="amount" min="0.01" max={offer?pilot.estimate??undefined:undefined} step="0.01" required/></label>
      <button>{estimate?'Submit estimate':'Commit funding'}</button></form>}
    {partial && action('ACCEPT_PARTIAL','Accept partial funding','Deliverable scope')}
    {(estimate || offer || partial) && action('DECLINE','Decline pilot','Decision reason')}
    {role==='INDUSTRY' && ['PARTIAL','APPROVED'].includes(pilot.stage) && action('WITHDRAW','Withdraw offer','Withdrawal reason')}
    {role==='ADMIN' && pilot.stage==='APPROVED' && pilot.status==='CATEGORIZED' && action('ASSIGN','Assign invited university')}
    {role==='ADMIN' && pilot.stage==='CLOSED' && (pilot.status==='ASSIGNED'?action('RECALL','Recall pilot assignment'):action('RELEASE','Release for ordinary allocation'))}
    {role==='INDUSTRY' && pilot.stage==='PROJECT_CREATED' && action('CONFIRM','Confirm funding pledge')}
    </fieldset></article>
}

export function PilotInbox({role}:{role:Role}) {
  const [open,setOpen]=useState(false)
  const [page,setPage]=useState(0)
  const [result,setResult]=useState<Page<SponsorPilot>|null>(null)
  const [error,setError]=useState<unknown>(null)
  const [refresh,setRefresh]=useState(0)
  useEffect(()=>{
    if(!open)return
    let active=true
    api.pilots(page).then(r=>{if(active)setResult(r)}).catch(e=>{if(active)setError(e)})
    return ()=>{active=false}
  },[open,page,refresh])
  function load(n:number) {setResult(null);setError(null);setPage(n);setRefresh(r=>r+1)}
  return <section><button onClick={()=>{setOpen(true);load(page)}}>{open?'Refresh sponsor pilots':'View sponsor pilots'}</button>
    {open && <><h2>Sponsor pilots</h2><ErrorDisplay error={error}/>{!error && !result && <p>Loading pilots…</p>}
    {result && <>{!result.content.length && <p>No pilot invitations.</p>}{result.content.map(p=><PilotCase key={p.challengeId} pilot={p} role={role} changed={()=>load(page)}/>)}
    <button disabled={!page} onClick={()=>load(page-1)}>Previous pilots</button><button disabled={result.last} onClick={()=>load(page+1)}>Next pilots</button></>}</>}</section>
}
