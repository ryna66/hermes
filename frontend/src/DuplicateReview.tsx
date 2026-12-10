import { useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from './api'
import { uuidPattern } from './challenge-options'
import { ErrorDisplay } from './components'
import type { Challenge } from './types'

export default function DuplicateReview({report, flagged, onMerge}: {
  report: Pick<Challenge, 'id' | 'title'>
  flagged?: boolean
  onMerge: (originalId: string) => Promise<void>
}) {
  const [candidates, setCandidates] = useState<Awaited<ReturnType<typeof api.duplicates>> | null>(null)
  const [originalId, setOriginalId] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const id = originalId.trim().toLowerCase()
  const name = candidates?.find(c => c.id === id)?.title ?? id
  async function run(action: () => Promise<void>) {
    setBusy(true); setError(null)
    try { await action() } catch (err) { setError(err) } finally { setBusy(false) }
  }
  return <section aria-label="Duplicate review"><h3>Duplicate review</h3>
    <dl><dt>Report to merge</dt><dd>{report.title}</dd><dt>Report ID</dt><dd>{report.id}</dd>
      {flagged !== undefined && <><dt>Duplicate flagged</dt><dd>{flagged ? 'Yes' : 'No'}</dd></>}
    </dl>
    <ErrorDisplay error={error}/>
    <fieldset disabled={busy}><legend>Compare earlier reports</legend>
      <button type="button" onClick={() => void run(async () => setCandidates(await api.duplicates(report.id)))}>View duplicate candidates</button>
      {candidates && <section><h4>Duplicate candidates</h4>{candidates.length ? <>
        <p>Higher similarity means the report text scored a closer match. Distance is measured between the reported locations.</p>
        <ul className="review-choices">{candidates.map(c => <li key={c.id}>
          <Link to={`/challenges/${encodeURIComponent(c.id)}`}>{c.title}</Link>
          <dl className="report-meta"><div><dt>Report ID</dt><dd>{c.id}</dd></div>
            <div><dt>Similarity</dt><dd>{c.similarity}</dd></div><div><dt>Distance</dt><dd>{c.distanceKm} km</dd></div></dl>
          <button type="button" aria-pressed={id === c.id} onClick={() => setOriginalId(c.id)}>Use {c.title} as original</button>
        </li>)}</ul></> : <p>No duplicate candidates. You can enter a known original report ID below.</p>}</section>}
      <form onSubmit={e => {e.preventDefault(); if (id && id !== report.id) void run(() => onMerge(id))}}>
        <label>Original report to keep <input required pattern={uuidPattern} value={originalId} onChange={e => setOriginalId(e.target.value)}/></label>
        {id === report.id ? <p>Choose a different report as the original.</p> : id && <p>Keep original report: <Link to={`/challenges/${encodeURIComponent(id)}`}>{name}</Link></p>}
        <p>The report to merge will link to this original, and its affected-person count will be added once.</p>
        <button className="primary-action" disabled={!id || id === report.id}>Merge into {name || 'selected original'}</button>
      </form>
    </fieldset>
  </section>
}
