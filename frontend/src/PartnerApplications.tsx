import { SortSelect } from './SortSelect'
import type { ListOrder } from './list-order'
import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { api } from './api'
import { ErrorDisplay, Loading } from './components'
import { OrganizationPicker } from './OrganizationPicker'
import type { ApplicationStatus, Page, PartnerOrganization, PartnerReview } from './types'

function organizationInput(data: FormData): PartnerOrganization {
  if (data.has('organizationId')) return {organizationId: String(data.get('organizationId'))}
  return {newOrganization: {
    name: String(data.get('organizationName')).trim(),
    address: String(data.get('address')).trim(),
    description: String(data.get('description')).trim(),
    latitude: Number(data.get('latitude')),
    longitude: Number(data.get('longitude')),
  }}
}

function PartnerOrganizationFields({role, name}: {role: PartnerReview['role']; name?: string}) {
  const [create, setCreate] = useState(false)
  return <>
    <button type="button" aria-expanded={create} onClick={() => setCreate(!create)}>
      {create ? 'Choose an existing organization' : 'Add a new organization'}
    </button>
    {create ? <>
      <label>Organization name <input name="organizationName" defaultValue={name} required maxLength={255}/></label>
      <label>Address <input name="address" required maxLength={255}/></label>
      <label>Description <textarea name="description" required maxLength={2000}/></label>
      <div className="coordinate-fields">
        <label>Latitude <input name="latitude" type="number" required min="-90" max="90" step="any"/></label>
        <label>Longitude <input name="longitude" type="number" required min="-180" max="180" step="any"/></label>
      </div>
    </> : <OrganizationPicker type={role}/>}
  </>
}

export function PartnerRegistrationForm({role}: {role: PartnerReview['role']}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const [message, setMessage] = useState('')

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const data = new FormData(form)
    setBusy(true)
    setError(null)
    setMessage('')
    try {
      const result = await api.registerPartner({role, name: String(data.get('name')).trim(),
        email: String(data.get('email')).trim(), ...organizationInput(data)})
      setMessage(result.activationDelivery === 'SENT' ? 'Account created and activation email sent.'
        : 'Account created. Email delivery failed. The partner can request a new activation link from sign-in.')
      form.reset()
    } catch (err) { setError(err) } finally { setBusy(false) }
  }

  return <form onSubmit={submit}>
    <fieldset disabled={busy}>
      <legend>{role === 'UNIVERSITY' ? 'University account' : 'Industry account'}</legend>
      <label>Contact name <input name="name" required maxLength={200}/></label>
      <label>Work email <input name="email" type="email" required maxLength={254}/></label>
      <PartnerOrganizationFields role={role}/>
      <button className="primary-action">Create account</button>
    </fieldset>
    {busy && <Loading/>}
    <ErrorDisplay error={error}/>
    {message && <p role="status">{message}</p>}
  </form>
}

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
    <div className="application-filters"><label>Application status <select value={status} onChange={event => {
      setStatus(event.target.value as ApplicationStatus); setMessage(''); load(0)
    }}><option value="PENDING">Pending</option><option value="APPROVED">Approved</option><option value="REJECTED">Rejected</option></select></label>
    <SortSelect value={sort} defaultOrder="OLDEST" titleLabel="Applicant name A–Z" onChange={order => {setSort(order);load(0)}}/>
    <button onClick={() => load(page)}>Refresh applications</button></div>
    <ErrorDisplay error={error}/>{message && <p role="status">{message}</p>}
    {!result && !error && <Loading/>}
    {result && <>{!result.content.length ? <p>No applications with this status.</p> : <ul>{result.content.map(application => <li key={application.id}>
      <button onClick={() => setSelected(application)}>Review {application.name} at {application.organizationName}</button>
    </li>)}</ul>}
      {(page > 0 || !result.last) && <nav aria-label="Application pages"><button disabled={page === 0} onClick={() => load(page - 1)}>Previous applications</button>
      <button disabled={result.last} onClick={() => load(page + 1)}>Next applications</button></nav>}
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
      const result = await api.decidePartner(application.id, {
        ...(decision === 'APPROVED' ? {decision, ...organizationInput(data)} : {decision}),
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
      {decision === 'APPROVED' && <><PartnerOrganizationFields role={application.role} name={application.organizationName}/>
        <label>Internal verification note <textarea name="verificationNote" required maxLength={1000}/></label></>}
      <label>Message to applicant <textarea name="applicantMessage" maxLength={1000}/></label>
      <button>{decision === 'APPROVED' ? 'Approve application' : 'Reject application'}</button>
    </fieldset></form></>}
  </article>
}
