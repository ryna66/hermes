import { SortSelect } from './SortSelect'
import type { ListOrder } from './list-order'
import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Bar, BarChart, XAxis, YAxis, Tooltip } from 'recharts'
import { api } from './api'
import { ErrorDisplay, Loading } from './components'
import { categoryLabels, statusLabels } from './challenge-options'
import type { Category, Dashboard, Page, Project, PendingFollowUp, Status } from './types'

function FollowUpQueue() {
  const [sort,setSort]=useState<ListOrder>()
  const [result,setResult]=useState<Page<PendingFollowUp> | null>(null);const [error,setError]=useState<unknown>(null)
  const [page,setPage]=useState(0);const [reload,setReload]=useState(0)
  useEffect(()=>{
    let active=true
    api.pendingFollowUps(page,sort).then(r=>{
      if (!active) return
      if (page > 0 && !r.content.length) setPage(Math.max(0, r.totalPages - 1))
      else setResult(r)
    }).catch(e=>{if(active)setError(e)})
    return ()=>{active=false}
  },[page,reload,sort])
  function load(next: number){setResult(null);setError(null);setPage(next);setReload(n=>n+1)}
  return <section aria-label="Pending issue reports"><h2>Issue reports awaiting government review</h2>
    <SortSelect value={sort} defaultOrder="OLDEST" onChange={order => {setSort(order);load(0)}}/>
    <button onClick={()=>load(page)}>Refresh issue reports</button><ErrorDisplay error={error}/>{!result && !error && <Loading/>}
    <p>Open the report to read the citizen's concern and record private government follow-up.</p>
    {result && <>{!result.content.length && <p>No issue reports awaiting review.</p>}<ul className="report-list">{result.content.map(f=><li key={f.id}><h3><Link to={`/challenges/${f.challengeId}`}>{f.title}</Link></h3><dl className="report-meta"><div><dt>District</dt><dd>{f.district}</dd></div><div><dt>Issue reported</dt><dd><time dateTime={f.reportedAt}>{new Date(f.reportedAt).toLocaleString()}</time></dd></div></dl></li>)}</ul>
      <nav aria-label="Pending issue reports pagination"><button disabled={!result.number} onClick={()=>load(page-1)}>Previous pending reports</button><button disabled={result.last} onClick={()=>load(page+1)}>Next pending reports</button></nav></>}
  </section>
}

export function CountChart({title, counts}: {title: string; counts: Record<string,number>}) {
  const data=Object.entries(counts).map(([name,count]) => ({name,count}))
  return <figure className="analytics-chart" tabIndex={0} aria-label={title}><figcaption>{title}</figcaption>{!data.length && <p>No chart data available.</p>}<BarChart width={640} height={300} data={data} accessibilityLayer><XAxis dataKey="name"/><YAxis allowDecimals={false}/><Tooltip/><Bar dataKey="count" fill="#142d4e" isAnimationActive={false}/></BarChart></figure>
}
function CountTable({caption, label, rows, renderLabel, unit='Count'}: {caption: string; label: string; rows: [string,number][]; renderLabel?: (key: string) => ReactNode; unit?: string}) {
  return <table><caption>{caption}</caption><thead><tr><th scope="col">{label}</th><th scope="col">{unit}</th></tr></thead><tbody>{rows.length ? rows.map(([key,count]) => <tr key={key}><th scope="row">{renderLabel ? renderLabel(key) : key}</th><td>{count}</td></tr>) : <tr><td colSpan={2}>No data recorded.</td></tr>}</tbody></table>
}
function ProjectDirectory() {
  const [sort,setSort]=useState<ListOrder>()
  const [page,setPage]=useState(0)
  const [result,setResult]=useState<Page<Pick<Project,'id'|'title'|'status'>> | null>(null)
  const [error,setError]=useState<unknown>(null)
  const [retry,setRetry]=useState(0)
  useEffect(() => {
    let active=true
    api.governmentProjects(page,sort).then(r => {if(active)setResult(r)}).catch(e => {if(active)setError(e)})
    return () => {active=false}
  },[page,retry,sort])
  function load(next: number) {setError(null);setResult(null);setPage(next);setRetry(r=>r+1)}
  return <section aria-label="Project outcomes"><h2>Project outcomes</h2><p>Open a project to review milestones, impact and pledged, delivered and acknowledged support.</p>
    <SortSelect value={sort} titleLabel="Title A–Z" onChange={order => {setSort(order);load(0)}}/>
    <ErrorDisplay error={error}/>{error ? <button onClick={()=>load(page)}>Retry projects</button> : !result ? <Loading/> :
    <>{result.content.length ? <ul className="report-list">{result.content.map(p => <li key={p.id}><h3><Link to={`/projects/${p.id}`}>Open {p.title}</Link></h3><p>Status: {statusLabels[p.status]}</p></li>)}</ul> : <p>No projects have been recorded.</p>}
    <button disabled={!page} onClick={()=>load(page-1)}>Previous projects</button><button disabled={result.last} onClick={()=>load(page+1)}>Next projects</button></>}</section>
}
function explorerLink(filter: string, key: string, label: string, visible: string[]) {
  return visible.includes(key) ? <Link to={`/explore?${filter}=${encodeURIComponent(key)}`}>{label}</Link> : label
}
export function GovernmentAnalytics() {
  const [data,setData]=useState<Dashboard | null>(null);const [error,setError]=useState<unknown>(null);const [reload,setReload]=useState(0)
  // eslint-disable-next-line react-hooks/set-state-in-effect -- Reset stale results/errors while synchronizing a new external API request.
  useEffect(() => {let active=true;setData(null);setError(null);api.analytics().then(d => {if(active)setData(d)}).catch(e => {if(active)setError(e)});return () => {active=false}},[reload])
  return <div className="oversight-content"><h1>Government oversight</h1><FollowUpQueue/><ProjectDirectory/><section aria-label="Report analytics"><h2>Report analytics</h2><button onClick={() => setReload(n => n+1)}>Refresh analytics</button><ErrorDisplay error={error}/>{!data ? !error && <Loading/> : <>
    <section><h2>Reports and outcomes</h2><CountTable caption="Report totals and outcomes" label="Measure" rows={[
      ['Total reports',Object.values(data.byStatus).reduce((sum,count) => sum+count,0)],['Unique incidents',data.uniqueIncidents],['Open',data.open],['Resolved',data.resolved],['Rejected',data.rejected],
    ]}/><p>Unique incidents exclude merged duplicate reports. Status, category and district counts include all reports. Links open only public reports. Submitted, rejected, merged and hidden reports are excluded from the explorer. Resolved reports are DEPLOYED or IMPACT_EVALUATED. This lifecycle count can include later citizen concerns; see issue reports awaiting government review.</p></section>
    <section><h3>Status</h3><CountTable caption="Reports by status" label="Status" unit="Reports" rows={Object.entries(data.byStatus)} renderLabel={key => explorerLink('status', key, statusLabels[key as Status] ?? key, data.publicStatuses)}/><CountChart title="Reports by status chart" counts={Object.fromEntries(Object.entries(data.byStatus).map(([key,count])=>[statusLabels[key as Status] ?? key,count]))}/></section>
    <section><h3>Category</h3><CountTable caption="Reports by category" label="Category" unit="Reports" rows={Object.entries(data.byCategory)} renderLabel={key => explorerLink('category', key, key==='UNCATEGORIZED'?'Uncategorized':categoryLabels[key as Category] ?? key, data.publicCategories)}/><CountChart title="Reports by category chart" counts={Object.fromEntries(Object.entries(data.byCategory).map(([key,count])=>[key==='UNCATEGORIZED'?'Uncategorized':categoryLabels[key as Category] ?? key,count]))}/></section>
    <section><h3>Districts</h3><CountTable caption="Districts by report count" label="District" unit="Reports" rows={Object.entries(data.byDistrict).sort((a,b) => b[1]-a[1] || a[0].localeCompare(b[0]))} renderLabel={key => explorerLink('district', key, key, data.publicDistricts)}/><CountTable caption="Unique incidents by district" label="District" unit="Unique incidents" rows={Object.entries(data.uniqueIncidentsByDistrict)}/></section>
    <section><h2>University participation</h2><CountTable caption="Reports assigned by university" label="University ID" rows={Object.entries(data.universityParticipation)} renderLabel={key => <Link to={`/universities/${encodeURIComponent(key)}/departments`}>{key}</Link>}/></section>
    <section><h3>Pledges</h3><CountTable caption="Pledges by industry organization" label="Industry organization" rows={Object.entries(data.industryPledges)} renderLabel={key => data.industryNames[key] ?? key}/><CountTable caption="Pledges by type" label="Support type" rows={Object.entries(data.pledgesByType)} renderLabel={key=>key.replaceAll('_',' ').toLowerCase()}/><CountTable caption="Funding by currency" label="Currency" unit="Amount pledged" rows={Object.entries(data.fundingByCurrency)}/><p>Funding commitments stay separate by currency. Delivery and receipt totals are available within each project.</p></section>
    <section><h3>Lifecycle outcomes</h3><p>Average seconds are rounded to two decimal places.</p><table className="stage-durations"><caption>Completed lifecycle stage visits</caption><thead><tr><th scope="col">Stage</th><th scope="col">Average seconds</th><th scope="col">Samples</th></tr></thead><tbody>{Object.keys(data.stageSamples).length ? Object.entries(data.stageSamples).map(([stage,count]) => <tr key={stage}><th scope="row">{statusLabels[stage as Status] ?? stage}</th><td>{data.averageStageSeconds[stage]?.toLocaleString(undefined,{maximumFractionDigits:2}) ?? '—'}</td><td>{count}</td></tr>) : <tr><td colSpan={3}>No completed stage visits.</td></tr>}</tbody></table></section>
  </>}</section></div>
}
