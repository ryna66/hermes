import { useEffect, useState } from 'react'
import { matchPath, Navigate, useLocation } from 'react-router-dom'
import { api, EMAIL_AUTH_ENABLED } from './api'
import { useAuth } from './auth-context'
import { ErrorDisplay, Loading } from './components'
import { landingPage, pages } from './page-routes'
import type { PhoneCode } from './types'
import { EmailLogin } from './EmailLogin'

export default function Login() {
  const auth = useAuth()
  const location = useLocation()
  if (auth.loading) return <Loading/>
  if (auth.user) {
    const {role} = auth.user
    const destination = location.state?.returnTo
    const allowed = typeof destination === 'string' && pages.some(page =>
      page.roles?.includes(role) && matchPath(page.path, destination.split('?')[0]))
    return <Navigate to={allowed ? destination : landingPage[role]} replace/>
  }
  return <div className="citizen-access">
    {location.state?.returnTo === '/submit' && <p>Sign in with a citizen account to report a problem. You will return to the report form.</p>}
    {!EMAIL_AUTH_ENABLED ? <PhoneLogin/> : <><h1>Login</h1>
      <EmailLogin phoneForm={<PhoneLogin embedded/>}/>
    </>}
  </div>
}

function PhoneLogin({embedded = false}: {embedded?: boolean}) {
  const auth = useAuth()
  const [register, setRegister] = useState(false); const [phone, setPhone] = useState(''); const [name, setName] = useState(''); const [otp, setOtp] = useState('')
  const [code, setCode] = useState<PhoneCode>(); const [busy, setBusy] = useState(false); const [error, setError] = useState<unknown>(null)
  const expires = code?.expiresAt
  const [cooldown, setCooldown] = useState(false)
  const [resent, setResent] = useState(false)
  useEffect(() => {
    if (!code || !cooldown) return
    const timer = window.setTimeout(() => setCooldown(false), Math.max(0, Date.parse(code.resendAfter) - Date.now()))
    return () => window.clearTimeout(timer)
  }, [code, cooldown])
  async function submit(resend = false) {
    setBusy(true); setError(null); setResent(false)
    try {
      if (expires && !resend) await auth.login(await api.verifyOtp(phone, otp))
      else {
        const result = register ? await api.register(name, phone) : await api.requestOtp(phone)
        setRegister(false)
        setCode(result)
        setCooldown(Date.parse(result.resendAfter) > Date.now())
        setOtp('')
        setResent(resend)
      }
    } catch (err) { setError(err) } finally { setBusy(false) }
  }
  return <>{embedded ? <h2>Phone sign-in</h2> : <h1>{register ? 'Citizen registration' : 'Login'}</h1>}<ErrorDisplay error={error}/>
    <form onSubmit={e => {e.preventDefault(); void submit()}}><fieldset disabled={busy}><legend>{expires ? 'Verify OTP' : 'Request OTP'}</legend>
      {register && !expires && <label>Name <input required maxLength={200} value={name} onChange={e => setName(e.target.value)}/></label>}
      <label>Phone <input type="tel" autoComplete="tel" required pattern="\+?[0-9]{10,15}" value={phone} readOnly={!!expires} onChange={e => setPhone(e.target.value)}/></label>
      {expires && <><p>OTP expires at {new Date(expires).toLocaleString()}.</p><label>OTP <input required inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" value={otp} onChange={e => setOtp(e.target.value)}/></label></>}
      <button type="submit">{expires ? 'Verify and log in' : register ? 'Register and request OTP' : 'Request OTP'}</button>
    </fieldset></form>{busy && <Loading/>}
    {expires ? <>
      {resent && <p role="status">A new OTP was requested. Enter the latest code.</p>}
      {cooldown && code && <p>Resend available at {new Date(code.resendAfter).toLocaleTimeString()}.</p>}
      <button disabled={busy || cooldown} onClick={() => void submit(true)}>Request a new OTP</button>
      <button disabled={busy} onClick={() => {setCode(undefined); setOtp(''); setError(null); setResent(false)}}>Change phone number</button>
    </> : !embedded && <button disabled={busy} onClick={() => {setError(null); setRegister(!register)}}>{register ? 'Use existing account' : 'Register as a citizen'}</button>}
  </>
}
