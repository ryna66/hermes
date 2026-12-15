import { SortOptions } from './SortSelect'
import { listOrder } from './list-order'
import ChallengeDescription from './ChallengeDescription'
import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { api } from './api'
import { ErrorDisplay, Loading } from './components'
import type { Challenge, Page } from './types'
import { categories, statuses, categoryLabels, statusLabels } from './challenge-options'
import { explorerFilters } from './explorer-filters'
export function ChallengeList({items}: {items: Challenge[]}) {
  return items.length ? <ul className="report-list public-report-list">{items.map(c => <li key={c.id}>
    <h3><Link to={`/challenges/${encodeURIComponent(c.id)}`}>{c.title}</Link></h3>
    <dl className="report-meta">
      <div><dt>District</dt><dd>{c.district}</dd></div>
      <div><dt>Category</dt><dd>{c.category ? categoryLabels[c.category] : 'Uncategorized'}</dd></div>
      <div><dt>Status</dt><dd>{statusLabels[c.status]}</dd></div>
    </dl>
    <div className="report-description"><ChallengeDescription challenge={c}/></div>
  </li>)}</ul> : <p>No reports found. Try changing the filters or return later.</p>
}
export function Landing() {
  const [items,setItems] = useState<Challenge[] | null>(null); const [error,setError] = useState<unknown>(null); const [retry,setRetry] = useState(0)
  // eslint-disable-next-line react-hooks/set-state-in-effect -- Clear the failed request when retrying the public list.
  useEffect(() => { let active = true; setError(null); api.challenges({page:0,size:5}).then(p => {if(active)setItems(p.content)}).catch(e => {if(active)setError(e)}); return () => {active=false} }, [retry])
  return <>
    <section className="home-intro">
      <div>
        <h1>Report a local problem</h1>
        <p>Describe an issue in your community, choose its location, and add a photo or recording if helpful.</p>
        <div className="home-actions">
          <Link className="home-primary" to="/submit">Report a problem</Link>
          <Link to="/explore">Browse reports</Link>
        </div>
      </div>
      <aside className="home-guide" aria-labelledby="after-submitting">
        <h2 id="after-submitting">After you submit</h2>
        <ul>
          <li>A moderator reviews the report before it can appear publicly.</li>
          <li>Follow progress and reply to private questions in My challenges.</li>
        </ul>
      </aside>
    </section>
    <section className="home-reports">
      <h2>Recent public reports</h2>
      <ErrorDisplay error={error}/>
      {error != null && <button onClick={() => setRetry(n => n + 1)}>Retry loading reports</button>}
      {items ? <ChallengeList items={items}/> : !error && <Loading/>}
    </section>
  </>
}
export function Explorer() {
  const [params,setParams] = useSearchParams(); const search = params.toString()
  const [result,setResult] = useState<Page<Challenge> | null>(null); const [error,setError] = useState<unknown>(null); const [loading,setLoading] = useState(true); const [retry,setRetry] = useState(0)
  // eslint-disable-next-line react-hooks/set-state-in-effect -- Reset stale results/errors while synchronizing a new external API request.
  useEffect(() => { let active = true; setLoading(true); setError(null); setResult(null); api.challenges(explorerFilters(new URLSearchParams(search))).then(p => {if(active)setResult(p)}).catch(e => {if(active)setError(e)}).finally(() => {if(active)setLoading(false)}); return () => {active=false} }, [search,retry])
  function paginate(page: number) { const next = new URLSearchParams(params); next.set('page',String(page)); setParams(next) }
  return <div className="public-explorer"><h1>Public problem explorer</h1><p>Browse reports by district, category and progress. Public locations show the district only.</p><form className="explorer-filters" aria-label="Filter public reports" key={search} onSubmit={e => {e.preventDefault(); const form = new FormData(e.currentTarget); const next = new URLSearchParams(); for (const field of ['district','category','status','sort']) {const value = String(form.get(field) ?? '').trim(); if(value && !(field === 'sort' && value === 'NEWEST'))next.set(field,value)} setParams(next)}}>
    <label>District <input name="district" defaultValue={params.get('district') ?? ''}/></label>
    <label>Category <select name="category" defaultValue={params.get('category') ?? ''}><option value="">All categories</option><option value="UNCATEGORIZED">Uncategorized</option>{categories.map(c => <option key={c} value={c}>{categoryLabels[c]}</option>)}</select></label>
    <label>Status <select name="status" defaultValue={params.get('status') ?? ''}><option value="">All statuses</option>{statuses.map(s => <option key={s} value={s}>{statusLabels[s]}</option>)}</select></label>
    <label>Sort by <select name="sort" defaultValue={listOrder(params.get('sort')) ?? 'NEWEST'}><SortOptions titleLabel="Title A–Z"/></select></label>
    <div className="filter-actions"><button>Apply filters</button><button type="button" onClick={() => setParams({})}>Clear filters</button></div></form>
    <section aria-labelledby="matching-reports"><h2 id="matching-reports">Matching reports</h2>
      <ErrorDisplay error={error}/>{error != null && <button onClick={() => setRetry(n => n + 1)}>Retry loading reports</button>}{loading && <Loading/>}{result && <><p role="status">{result.totalElements} {result.totalElements === 1 ? 'report' : 'reports'} found. Page {result.number + 1} of {Math.max(1,result.totalPages)}.</p><ChallengeList items={result.content}/><nav className="report-pagination" aria-label="Pagination"><button disabled={result.number === 0} onClick={() => paginate(result.number-1)}>Previous</button><button disabled={result.last} onClick={() => paginate(result.number+1)}>Next</button></nav></>}
    </section>
  </div>
}
