import { useEffect, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { api } from './api'
import { useAuth } from './auth-context'
import { ErrorDisplay, Loading } from './components'
import type { EmailCode, PartnerInput, PartnerStatus } from './types'

const choices = {
  login: 'Sign in with email',
  phone: 'Sign in with phone',
  register: 'Create a citizen account',
  apply: 'Apply for university or industry access',
  status: 'Check application status',
  reset: 'Forgot password',
  activation: 'Request a new activation link',
}
type Mode = keyof typeof choices

const field = (data: FormData, name: string) => String(data.get(name) ?? '')

function referenceCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
}

export function EmailLogin({phoneForm}: {phoneForm: ReactNode}) {
  const [mode, setMode] = useState<Mode>('login')
  const choice = (id: Mode) => <button type="button" aria-pressed={mode === id} onClick={() => setMode(id)}>{choices[id]}</button>
  return <>
    <nav aria-label="Sign in">{choice('login')}{choice('phone')}</nav>
    {mode === 'phone' ? phoneForm : <EmailAccessForm key={mode} mode={mode} onReset={() => setMode('reset')}/>}
    <nav aria-label="Account access">{choice('register')}{choice('activation')}{choice('apply')}{choice('status')}</nav>
  </>
}

function EmailAccessForm({mode, onReset}: {mode: Exclude<Mode, 'phone'>; onReset: () => void}) {
  const auth = useAuth()
  const [error, setError] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [challenge, setChallenge] = useState<EmailCode | null>(null)
  const [reference, setReference] = useState('')
  const [application, setApplication] = useState<PartnerStatus | null>(null)
  const [cooldownElapsed, setCooldownElapsed] = useState(false)

  useEffect(() => {
    if (!challenge) return
    const timer = window.setTimeout(() => setCooldownElapsed(true), Math.max(0, Date.parse(challenge.resendAfter) - Date.now()))
    return () => window.clearTimeout(timer)
  }, [challenge])

  async function run(action: () => Promise<void>) {
    setBusy(true)
    setError(null)
    try { await action() } catch (err) { setError(err) } finally { setBusy(false) }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const data = new FormData(form)
    const email = field(data, 'email').trim()
    const name = field(data, 'name').trim()
    void run(async () => {
      setNotice('')
      setApplication(null)
      switch (mode) {
        case 'login':
          if (challenge) await auth.login(await api.emailVerify(challenge.challengeId, field(data, 'code')))
          else {
            setChallenge(await api.emailLogin(email, field(data, 'password')))
            setCooldownElapsed(false)
            form.reset()
          }
          break
        case 'register':
          await api.emailRegister(name, email)
          setNotice('If the address is eligible, check your inbox for a link to set your password.')
          break
        case 'reset':
          await api.emailReset(email)
          setNotice('If the address is eligible, check your inbox for a password reset link.')
          break
        case 'activation':
          await api.emailActivation(email)
          setNotice('If the account is awaiting activation, check your inbox for a new link.')
          break
        case 'apply': {
          const code = reference || referenceCode()
          setReference(code)
          setApplication(await api.partnerApply({name, email, referenceCode: code,
            role: field(data, 'role') as PartnerInput['role'], organizationName: field(data, 'organization').trim(),
            jobTitle: field(data, 'jobTitle').trim()}))
          break
        }
        case 'status': setApplication(await api.partnerStatus(field(data, 'reference').trim())); break
      }
    })
  }

  const emailInput = <label>{mode === 'apply' ? 'Work email' : 'Email'} <input name="email" type="email" autoComplete={mode === 'login' ? 'username' : 'email'} required maxLength={254}/></label>
  return <><h2>{choices[mode]}</h2><ErrorDisplay error={error}/>{notice && <p role="status">{notice}</p>}
    {application && <div role="status"><p>Application status {application.status.toLowerCase()}.</p>
      {application.applicantMessage && <p>{application.applicantMessage}</p>}
      {application.status === 'PENDING' && <p>Check again after the administrator reviews your application.</p>}
      {application.status === 'APPROVED' && <p>Check your work email for the activation link. You can request a new link from this page.</p>}
      {application.status === 'REJECTED' && <p>Contact your institution's pilot support if you have questions.</p>}</div>}
    {reference && <p>Save this private reference to check your application. <code>{reference}</code>{' '}
      <button disabled={busy} onClick={() => void run(async () => {
        await navigator.clipboard.writeText(reference)
        setNotice('Your private reference was copied.')
      })}>Copy reference</button></p>}
    {mode === 'status' && <p>Contact your institution's pilot support if you lost your reference.</p>}
    {!(mode === 'apply' && application) && <form onSubmit={submit}><fieldset disabled={busy}>
      <legend>{challenge ? 'Verify emailed code' : 'Access details'}</legend>
      {challenge ? <>
        <p>Code expires at {new Date(challenge.expiresAt).toLocaleTimeString()}. Resend available at {new Date(challenge.resendAfter).toLocaleTimeString()}.</p>
        <label>Email code <input key={challenge.resendAfter} name="code" autoComplete="one-time-code" inputMode="numeric" required pattern="[0-9]{6}"/></label>
        <button type="button" disabled={!cooldownElapsed} onClick={() => void run(async () => {
          setNotice('')
          setChallenge(await api.emailResend(challenge.challengeId))
          setNotice('A new code was sent. Enter the latest code from your email.')
          setCooldownElapsed(false)
        })}>Resend code</button>
        <button type="button" onClick={() => {setChallenge(null); setError(null); setNotice('')}}>Use a different email</button>
      </> : <>
        {(mode === 'register' || mode === 'apply') && <label>Name <input name="name" autoComplete="name" required maxLength={200}/></label>}
        {mode !== 'status' && emailInput}
        {mode === 'login' && <label>Password <input name="password" type="password" autoComplete="current-password" required maxLength={256}/></label>}
        {mode === 'apply' && <>
          <label>Requested role <select name="role"><option value="UNIVERSITY">University</option><option value="INDUSTRY">Industry</option></select></label>
          <label>Organization name <input name="organization" autoComplete="organization" required maxLength={200}/></label>
          <label>Job title or department <input name="jobTitle" autoComplete="organization-title" required maxLength={120}/></label>
        </>}
        {mode === 'status' && <label>Private reference <input name="reference" required maxLength={43} autoComplete="off"/></label>}
      </>}
      <button>{challenge ? 'Verify and sign in' : mode === 'login' ? 'Send sign-in code' : mode === 'apply' ? 'Submit application' : mode === 'status' ? 'Check status' : 'Send link'}</button>
      {mode === 'login' && !challenge && <button type="button" onClick={onReset}>{choices.reset}</button>}
    </fieldset></form>}{busy && <Loading/>}</>
}

export function EmailPassword({reset = false}: {reset?: boolean}) {
  const {hash} = useLocation()
  const {logout} = useAuth()
  const [token, setToken] = useState(() => hash.slice(1))
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<unknown>(null)

  useEffect(() => {
    if (window.location.hash) window.history.replaceState(window.history.state, '', window.location.pathname)
  }, [])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const data = new FormData(form)
    const password = field(data, 'password')
    setError(null)
    if (password !== field(data, 'confirm')) { setError(new Error('The passwords must match.')); return }
    setBusy(true)
    try {
      await api.emailPassword(token, password, reset)
      if (reset) logout()
      form.reset()
      setToken('')
      setSaved(true)
    } catch (err) { setError(err) } finally { setBusy(false) }
  }

  return <div className="citizen-access"><h1>{reset ? 'Reset password' : 'Activate account'}</h1><ErrorDisplay error={error}/>
    {saved ? <p role="status">Your password was saved. <Link to="/login">Sign in</Link></p>
      : !token ? <p>Open the link from your email or <Link to="/login">request a new link</Link>.</p>
      : <form onSubmit={submit}><fieldset disabled={busy}><legend>Choose a password</legend>
        <p>Use at least 15 characters. Spaces and pasted passphrases are allowed.</p>
        <label>New password <input name="password" type="password" autoComplete="new-password" required minLength={15} maxLength={256}/></label>
        <label>Confirm password <input name="confirm" type="password" autoComplete="new-password" required minLength={15} maxLength={256}/></label>
        <button>Save password</button>
      </fieldset></form>}{busy && <Loading/>}</div>
}

export function LinkEmail() {
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<unknown>(null)
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    setError(null)
    setBusy(true)
    try { await api.linkEmail(field(data, 'email').trim()); setSaved(true) }
    catch (err) { setError(err) } finally { setBusy(false) }
  }
  return <div className="citizen-access"><h1>Link email</h1><ErrorDisplay error={error}/>
    {saved ? <p role="status">Check your inbox for the link to finish switching to email sign-in.</p>
      : <form onSubmit={submit}><fieldset disabled={busy}>
        <legend>Link your existing account</legend>
        <label>Email <input name="email" type="email" autoComplete="email" required maxLength={254}/></label>
        <button>Send enrollment link</button>
      </fieldset></form>}</div>
}
