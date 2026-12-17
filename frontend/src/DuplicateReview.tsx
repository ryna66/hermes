import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from './api'
import { categoryLabels, statusLabels, uuidPattern } from './challenge-options'
import { ErrorDisplay } from './components'
import type { DuplicateCandidate, DuplicateReport } from './types'

function Evidence({match}: {match: DuplicateCandidate}) {
  const {distanceKm, similarity, method} = match
  return <div className="duplicate-evidence">
    <strong>{Math.round(similarity * 100)}% {method === 'WORD_OVERLAP' ? 'word overlap' : 'AI similarity'}</strong>
    <span>{distanceKm < 1 ? `${Math.round(distanceKm * 1000)} m` : `${Number(distanceKm.toFixed(1))} km`} apart</span>
  </div>
}

function ReportSummary({report, preview = false}: {report: DuplicateReport; preview?: boolean}) {
  return <>
    <Link to={`/challenges/${encodeURIComponent(report.id)}`}>{report.title}</Link>
    <div className="duplicate-meta">{report.district} · <time dateTime={report.createdAt}>
      {new Date(report.createdAt).toLocaleDateString(undefined, {dateStyle:'medium'})}</time> · {statusLabels[report.status]}</div>
    <p className={preview ? 'duplicate-excerpt' : undefined}>{report.description}</p>
    <div className="duplicate-meta">{report.category ? categoryLabels[report.category] : 'Uncategorized'} · {report.affectedPeople.toLocaleString()} affected</div>
    <small>{report.id}</small>
  </>
}

export default function DuplicateReview({report, onKeepSeparate, onMerge}: {
  report: DuplicateReport
  onKeepSeparate?: () => Promise<void>
  onMerge: (originalId: string) => Promise<void>
}) {
  const [candidates, setCandidates] = useState<DuplicateCandidate[] | null>(null)
  const [selected, setSelected] = useState<DuplicateReport | DuplicateCandidate | null>(null)
  const [originalId, setOriginalId] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const comparison = useRef<HTMLHeadingElement>(null)
  const id = originalId.trim().toLowerCase()
  const self = id === report.id.toLowerCase()
  useEffect(() => { if (selected) comparison.current?.focus() }, [selected])

  async function run(action: () => Promise<void>) {
    setBusy(true); setError(null)
    try { await action() } catch (err) { setError(err) } finally { setBusy(false) }
  }
  function select(original: DuplicateReport | null) {
    setError(null)
    setOriginalId(original?.id ?? '')
    setSelected(original)
    if (!original) heading.current?.focus()
  }
  async function lookup() {
    const original = await api.challenge(id)
    if (original.duplicateOfId || original.status === 'REJECTED') {
      throw new Error('This report was already merged or rejected. Choose another original.')
    }
    select(original)
  }

  return <section className="duplicate-review" aria-label="Duplicate review">
    <fieldset disabled={busy} aria-label="Compare earlier reports" aria-busy={busy}>
      <div className="duplicate-row">
        <h3 ref={heading} tabIndex={-1}>Duplicate review</h3>
        {!selected && <button type="button" className={onKeepSeparate && !candidates ? 'primary-action' : undefined}
          onClick={() => void run(async () => setCandidates(await api.duplicates(report.id)))}>
          {busy ? 'Checking…' : candidates ? 'Check again' : 'View duplicate candidates'}
        </button>}
      </div>
      <ErrorDisplay error={error}/>
      {selected ? <>
        <div className="duplicate-row">
          <h4 tabIndex={-1} ref={comparison}>Compare reports</h4>
          {'method' in selected && <Evidence match={selected}/>}
        </div>
        <div className="duplicate-pair">
          <div><h4>Report to merge</h4><ReportSummary report={report}/></div>
          <div><h4>Original to keep</h4><ReportSummary report={selected}/></div>
        </div>
        <p>Merging links this report to the original and adds its affected count once. This cannot be undone.</p>
        <div className="duplicate-row">
          <strong>Combined count · {(selected.affectedPeople + report.affectedPeople).toLocaleString()} affected</strong>
          <div>
            <button type="button" onClick={() => select(null)}>Cancel</button>
            <button type="button" className="primary-action" aria-label={`Merge reports into ${selected.title}`}
              onClick={() => void run(() => onMerge(selected.id))}>{busy ? 'Merging…' : 'Merge reports'}</button>
          </div>
        </div>
      </> : candidates && <>
        <p role="status">{candidates.length
          ? `${candidates.length} possible ${candidates.length === 1 ? 'match' : 'matches'} for “${report.title}”. Ranked by similarity and distance.`
          : 'No nearby matches found. You can still look up an original by ID.'}</p>
        {candidates.length > 0 && <ol className="duplicate-matches" aria-label="Duplicate candidates">
          {candidates.map(c => <li key={c.id}>
            <div><ReportSummary report={c} preview/></div>
            <div><Evidence match={c}/>
              <button type="button" aria-label={`Compare with ${c.title}`} onClick={() => select(c)}>Compare</button>
            </div>
          </li>)}
        </ol>}
        {onKeepSeparate && <button type="button" onClick={() => void run(onKeepSeparate)}>Keep separate and clear flag</button>}
      </>}
      <details>
        <summary>Find an original by report ID</summary>
        <form onSubmit={e => {e.preventDefault(); if (id && !self) void run(lookup)}}>
          <label>Original report to keep
            <input required pattern={uuidPattern} value={originalId} onChange={e => {
              setSelected(null); setError(null); setOriginalId(e.target.value.trim())
            }}/>
          </label>
          {self && <p role="alert">Choose a different report as the original.</p>}
          <button disabled={!id || self || !!selected}>Preview original</button>
        </form>
      </details>
    </fieldset>
  </section>
}
