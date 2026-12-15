import { SortSelect } from './SortSelect'
import type { ListOrder } from './list-order'
import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { api } from './api'
import { ErrorDisplay, Loading } from './components'
import { OrganizationPicker } from './OrganizationPicker'
import type { ApplicationStatus, Page, PartnerReview } from './types'

export function PartnerApplications() {
  const [sort,setSort]=useState<ListOrder>()
  const [status, setStatus] = useState<ApplicationStatus>('PENDING')
  const [page, setPage] = useState(0)
  const [reload, setReload] = useState(0)
  const [result, setResult] = useState<Page<PartnerReview> | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [message, setMessage] = useState('')
  const [selected, setSelected] = useState<PartnerReview | null>(null)

  useEffect(() => {
    let current = true
    api.partnerApplications(status, page, sort).then(response => {
      if (current) setResult(response)
    }).catch(err => { if (current) setError(err) })
    return () => { current = false }
  }, [status, page, reload, sort])

  function load(next: number) {
    setSelected(null)
    setResult(null)
    setError(null)
    setPage(next)
    setReload(value => value + 1)
  }

  return <section aria-labelledby="partner-applications"><h2 id="partner-applications">Applications</h2>
    <label>Application status <select value={status} onChange={event => {
      setStatus(event.target.value as ApplicationStatus); setMessage(''); load(0)
    }}><option value="PENDING">Pending</option><option value="APPROVED">Approved</option><option value="REJECTED">Rejected</option></select></label>
    <SortSelect value={sort} defaultOrder="OLDEST" titleLabel="Applicant name A–Z" onChange={order => {setSort(order);load(0)}}/>
    <button onClick={() => load(page)}>Refresh applications</button>
    <ErrorDisplay error={error}/>{message && <p role="status">{message}</p>}
    {!result && !error && <Loading/>}
    {result && <>{!result.content.length ? <p>No applications with this status.</p> : <ul>{result.content.map(application => <li key={application.id}>
      <button onClick={() => setSelected(application)}>Review {application.name} at {application.organizationName}</button>
    </li>)}</ul>}
      <nav aria-label="Application pages"><button disabled={page === 0} onClick={() => load(page - 1)}>Previous applications</button>
      <button disabled={result.last} onClick={() => load(page + 1)}>Next applications</button></nav>
    </>}
    {selected && <ApplicationReview key={selected.id} application={selected} saved={notice => {setMessage(notice); load(0)}}/>}
  </section>
}

function ApplicationReview({application, saved}: {application: PartnerReview; saved: (notice: string) => void}) {
  const [decision, setDecision] = useState<'APPROVED' | 'REJECTED'>('APPROVED')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    setBusy(true)
    setError(null)
    try {
      const result = await api.decidePartner(application.id, {decision,
        organizationId: decision === 'APPROVED' ? String(data.get('organizationId')) : undefined,
        verificationNote: String(data.get('verificationNote') ?? ''), applicantMessage: String(data.get('applicantMessage') ?? '')})
      if (result.activationDelivery === 'FAILED') saved('Approval saved. Email delivery failed. The applicant can request a new activation link from sign-in.')
      else if (result.activationDelivery === 'SENT') saved('Approval saved and activation email sent.')
      else saved(decision === 'APPROVED' ? 'Approval saved.' : 'Rejection saved.')
    } catch (err) { setError(err) } finally { setBusy(false) }
  }

  return <article><h3>{application.name}</h3>
    <dl><dt>Requested role</dt><dd>{application.role}</dd><dt>Organization</dt><dd>{application.organizationName}</dd><dt>Job title or department</dt><dd>{application.jobTitle}</dd></dl>
    <p>Work email {application.email}</p>
    <p>Submitted {new Date(application.submittedAt).toLocaleString()}.</p>
    {application.status !== 'PENDING' ? <>
      {application.decidedAt && <p>Decided {new Date(application.decidedAt).toLocaleString()}.</p>}
      {application.verificationNote && <dl><dt>Internal verification note</dt><dd>{application.verificationNote}</dd></dl>}
      {application.applicantMessage && <dl><dt>Applicant message</dt><dd>{application.applicantMessage}</dd></dl>}
    </> : <><ErrorDisplay error={error}/><form onSubmit={submit}><fieldset disabled={busy}><legend>Decision</legend>
      <label>Application decision <select value={decision} onChange={event => setDecision(event.target.value as typeof decision)}>
        <option value="APPROVED">Approve</option><option value="REJECTED">Reject</option></select></label>
      {decision === 'APPROVED' && <><OrganizationPicker type={application.role}/>
        <label>Internal verification note <textarea name="verificationNote" required maxLength={1000}/></label></>}
      <label>Message to applicant <textarea name="applicantMessage" maxLength={1000}/></label>
      <button>{decision === 'APPROVED' ? 'Approve application' : 'Reject application'}</button>
    </fieldset></form></>}
  </article>
}
