import {PledgeFulfillment} from './PledgeFulfillment'
import {PilotInbox} from './SponsorPilots'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from './api'
import { ErrorDisplay, Loading } from './components'
import { statusLabels } from './challenge-options'
import type { Page, Project, SupportView } from './types'

function ProjectList({projects}: {projects: Project[]}) {
  return projects.length ? <ul className="report-list">{projects.map(p => <li key={p.id}><h3><Link to={`/projects/${p.id}`}>{p.title}</Link></h3><p>Status: {statusLabels[p.status]}</p><p>University: <Link to={`/universities/${p.universityId}/departments`}>{p.universityId}</Link></p><p>Impact: {p.impactSummary ?? 'Not recorded'}</p></li>)}</ul> : <p>No projects on this page.</p>
}
function Discovery() {
  const [page,setPage]=useState(0); const [result,setResult]=useState<Page<Project> | null>(null); const [error,setError]=useState<unknown>(null);const [reload,setReload]=useState(0)
  // eslint-disable-next-line react-hooks/set-state-in-effect -- Reset stale results/errors while synchronizing a new external API request.
  useEffect(() => {let active=true;setResult(null);setError(null)
    api.industryProjects({page,size:20}).then(r => {if(active)setResult(r)}).catch(e => {if(active)setError(e)})
    return () => {active=false}
  },[page,reload])
  return <section aria-label="Discover projects"><h2>Discover projects</h2><button onClick={() => setReload(n => n+1)}>Refresh projects</button><ErrorDisplay error={error}/>{!result ? !error && <Loading/> : <><p>Page {result.number+1}; {result.totalElements} projects available for support</p><h3>Projects ready for support</h3><p>Awaiting their first industry pledge.</p><ProjectList projects={result.content.filter(p => p.status==='PROPOSAL_CREATED')}/><h3>Projects already supported</h3><p>These projects have recorded commitments and can receive further pledges. Delivery and receipt are recorded separately.</p><ProjectList projects={result.content.filter(p => p.status!=='PROPOSAL_CREATED')}/><nav aria-label="Project discovery pagination"><button disabled={page===0} onClick={() => setPage(p => p-1)}>Previous projects</button><button disabled={result.last} onClick={() => setPage(p => p+1)}>Next projects</button></nav></>}</section>
}
function OwnPledges() {
  const [page,setPage]=useState(0);const [result,setResult]=useState<Page<SupportView> | null>(null);const [error,setError]=useState<unknown>(null);const [reload,setReload]=useState(0)
  // eslint-disable-next-line react-hooks/set-state-in-effect -- Reset stale results/errors while synchronizing a new external API request.
  useEffect(() => {let active=true;setResult(null);setError(null)
    api.industryPledges({page,size:20}).then(r => {if(active)setResult(r)}).catch(e => {if(active)setError(e)})
    return () => {active=false}
  },[page,reload])
  async function refreshTotals() {setResult(await api.industryPledges({page,size:20}))}
  return <section aria-label="Your organization's pledges"><h2>Your organization's pledges</h2><p>Review each commitment, record deliveries and check what the university has acknowledged.</p><button onClick={() => setReload(n => n+1)}>Refresh pledges</button><ErrorDisplay error={error}/>{!result ? !error && <Loading/> : <><p>Page {result.number+1}; {result.totalElements} pledges</p><div className="pledge-list">{result.content.map(p => <article key={p.id}><h3><Link to={`/projects/${p.projectId}`}>Project {p.projectId}</Link></h3><p>Support type: {p.supportType.replaceAll('_',' ').toLowerCase()}</p>{p.fulfillment ? <PledgeFulfillment summary={p.fulfillment} role="INDUSTRY" changed={refreshTotals}/> : <><p>{p.description}</p><p>Pledged amount: {p.amount==null ? 'Not specified' : `${p.amount} ${p.currency ?? ''}`}</p></>}</article>)}</div>{!result.content.length && <p>No pledges have been recorded.</p>}<nav aria-label="Own pledges pagination"><button disabled={page===0} onClick={() => setPage(p => p-1)}>Previous pledges</button><button disabled={result.last} onClick={() => setPage(p => p+1)}>Next pledges</button></nav></>}</section>
}
export function IndustryDashboard() {return <div className="support-content"><h1>Industry dashboard</h1><p>Manage your commitments and find projects that need support.</p><OwnPledges/><Discovery/><PilotInbox role="INDUSTRY"/></div>}
