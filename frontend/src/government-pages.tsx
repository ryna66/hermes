import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Bar, BarChart, XAxis, YAxis, Tooltip } from 'recharts'
import { api } from './api'
import { ErrorDisplay, Loading } from './components'
import type { Dashboard, Page, Project, PendingFollowUp } from './types'

function FollowUpQueue() {
  const [result,setResult]=useState<Page<PendingFollowUp> | null>(null);const [error,setError]=useState<unknown>(null)
  const [page,setPage]=useState(0);const [reload,setReload]=useState(0)
  useEffect(()=>{
    let active=true
    api.pendingFollowUps(page).then(r=>{if(active)setResult(r)}).catch(e=>{if(active)setError(e)})
    return ()=>{active=false}
  },[page,reload])
  function load(next: number){setResult(null);setError(null);setPage(next);setReload(n=>n+1)}
  return <section aria-label="Pending issue reports"><h2>Issue reports awaiting government review</h2><button onClick={()=>load(page)}>Refresh issue reports</button><ErrorDisplay error={error}/>{!result && !error && <Loading/>}
    {result && <>{!result.content.length && <p>No issue reports awaiting review.</p>}<ul>{result.content.map(f=><li key={f.id}><Link to={`/challenges/${f.challengeId}`}>{f.title}</Link> — {f.district} — <time dateTime={f.reportedAt}>{new Date(f.reportedAt).toLocaleString()}</time></li>)}</ul>
      <nav aria-label="Pending issue reports pagination"><button disabled={!result.number} onClick={()=>load(page-1)}>Previous pending reports</button><button disabled={result.last} onClick={()=>load(page+1)}>Next pending reports</button></nav></>}
  </section>
}

export function CountChart({title, counts}: {title: string; counts: Record<string,number>}) {
  const data=Object.entries(counts).map(([name,count]) => ({name,count}))
  return <figure aria-label={title}><figcaption>{title}</figcaption>{!data.length && <p>No chart data.</p>}<BarChart width={640} height={300} data={data} accessibilityLayer><XAxis dataKey="name"/><YAxis allowDecimals={false}/><Tooltip/><Bar dataKey="count" isAnimationActive={false}/></BarChart></figure>
}
function CountTable({caption, label, rows, renderLabel, unit='Count'}: {caption: string; label: string; rows: [string,number][]; renderLabel?: (key: string) => ReactNode; unit?: string}) {
  return <table><caption>{caption}</caption><thead><tr><th scope="col">{label}</th><th scope="col">{unit}</th></tr></thead><tbody>{rows.length ? rows.map(([key,count]) => <tr key={key}><th scope="row">{renderLabel ? renderLabel(key) : key}</th><td>{count}</td></tr>) : <tr><td colSpan={2}>No data.</td></tr>}</tbody></table>
}
function ProjectDirectory() {
  const [page,setPage]=useState(0)
  const [result,setResult]=useState<Page<Pick<Project,'id'|'title'|'status'>> | null>(null)
  const [error,setError]=useState<unknown>(null)
  const [retry,setRetry]=useState(0)
  useEffect(() => {
    let active=true
    api.governmentProjects(page).then(r => {if(active)setResult(r)}).catch(e => {if(active)setError(e)})
    return () => {active=false}
  },[page,retry])
  function load(next: number) {setError(null);setResult(null);setPage(next);setRetry(r=>r+1)}
  return <section><h2>Projects</h2><ErrorDisplay error={error}/>{error ? <button onClick={()=>load(page)}>Retry projects</button> : !result ? <Loading/> :
    <>{result.content.length ? <ul>{result.content.map(p => <li key={p.id}><Link to={`/projects/${p.id}`}>Open {p.title}</Link> — {p.status}</li>)}</ul> : <p>No projects.</p>}
    <button disabled={!page} onClick={()=>load(page-1)}>Previous projects</button><button disabled={result.last} onClick={()=>load(page+1)}>Next projects</button></>}</section>
}
export function GovernmentAnalytics() {
  const [data,setData]=useState<Dashboard | null>(null);const [error,setError]=useState<unknown>(null);const [reload,setReload]=useState(0)
  // eslint-disable-next-line react-hooks/set-state-in-effect -- Reset stale results/errors while synchronizing a new external API request.
  useEffect(() => {let active=true;setData(null);setError(null);api.analytics().then(d => {if(active)setData(d)}).catch(e => {if(active)setError(e)});return () => {active=false}},[reload])
  return <><h1>Government analytics</h1><FollowUpQueue/><button onClick={() => setReload(n => n+1)}>Refresh analytics</button><ErrorDisplay error={error}/>{!data ? !error && <Loading/> : <>
    <section><h2>Reports and outcomes</h2><CountTable caption="Report totals and outcomes" label="Measure" rows={[
      ['Total reports',Object.values(data.byStatus).reduce((sum,count) => sum+count,0)],['Unique incidents',data.uniqueIncidents],['Open',data.open],['Resolved',data.resolved],['Rejected',data.rejected],
    ]}/><p>Unique incidents exclude merged duplicate reports. Status, category and district counts include all reports. Resolved reports are DEPLOYED or IMPACT_EVALUATED. This lifecycle count can include later citizen concerns; see issue reports awaiting government review.</p></section>
    <section><h2>Status</h2><CountTable caption="Reports by status" label="Status" rows={Object.entries(data.byStatus)} renderLabel={key => <Link to={`/explore?status=${encodeURIComponent(key)}`}>{key}</Link>}/><CountChart title="Reports by status chart" counts={data.byStatus}/></section>
    <section><h2>Category</h2><CountTable caption="Reports by category" label="Category" rows={Object.entries(data.byCategory)} renderLabel={key => <Link to={`/explore?category=${encodeURIComponent(key)}`}>{key}</Link>}/><CountChart title="Reports by category chart" counts={data.byCategory}/></section>
    <section><h2>Districts</h2><CountTable caption="Districts by report count" label="District" rows={Object.entries(data.byDistrict).sort((a,b) => b[1]-a[1] || a[0].localeCompare(b[0]))} renderLabel={key => <Link to={`/explore?district=${encodeURIComponent(key)}`}>{key}</Link>}/><CountTable caption="Unique incidents by district" label="District" rows={Object.entries(data.uniqueIncidentsByDistrict)}/></section>
    <section><h2>University participation</h2><CountTable caption="Reports assigned by university" label="University ID" rows={Object.entries(data.universityParticipation)} renderLabel={key => <Link to={`/universities/${encodeURIComponent(key)}/departments`}>{key}</Link>}/></section>
    <section><h2>Pledges</h2><CountTable caption="Pledges by industry organization" label="Industry organization" rows={Object.entries(data.industryPledges)} renderLabel={key => data.industryNames[key] ?? key}/><CountTable caption="Pledges by type" label="Support type" rows={Object.entries(data.pledgesByType)}/><CountTable caption="Funding by currency" label="Currency" unit="Amount" rows={Object.entries(data.fundingByCurrency)}/></section>
    <section><h2>Lifecycle outcomes</h2><table><caption>Completed lifecycle stage visits</caption><thead><tr><th scope="col">Stage</th><th scope="col">Average seconds</th><th scope="col">Samples</th></tr></thead><tbody>{Object.keys(data.stageSamples).length ? Object.entries(data.stageSamples).map(([stage,count]) => <tr key={stage}><th scope="row">{stage}</th><td>{data.averageStageSeconds[stage] ?? '—'}</td><td>{count}</td></tr>) : <tr><td colSpan={3}>No completed stage visits.</td></tr>}</tbody></table></section>
  </>}<ProjectDirectory/></>
}
