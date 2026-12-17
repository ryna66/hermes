import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import Login from './Login'
import { api } from './api'
import { AuthProvider } from './auth'
import { RoleGuard } from './routes'
import { saveSession } from './session'

const config=vi.hoisted(()=>({email:false}))
vi.mock('./api',async importOriginal=>({...await importOriginal<typeof import('./api')>(), get EMAIL_AUTH_ENABLED(){return config.email}}))
const token={accessToken:'synthetic-login-session',tokenType:'Bearer',expiresAt:new Date(Date.now()+60000).toISOString()}
beforeEach(()=>sessionStorage.clear())
afterEach(()=>{vi.restoreAllMocks();sessionStorage.clear();config.email=false})

function show(path='/submit',returnTo?:string) {
  render(<MemoryRouter initialEntries={[{pathname:path,state:returnTo ? {returnTo} : undefined}]}><AuthProvider><Routes>
    <Route path="/login" element={<Login/>}/>
    <Route element={<RoleGuard roles={['CITIZEN']}/>}><Route path="/submit" element={<h1>Report form</h1>}/></Route>
    <Route path="/my-challenges" element={<h1>Citizen reports</h1>}/>
    <Route path="/university/inbox" element={<h1>University decisions</h1>}/>
  </Routes></AuthProvider></MemoryRouter>)
}

describe('submission sign-in return',()=>{
  it('resends the OTP after registration without creating another account',async()=>{
    const register=vi.spyOn(api,'register').mockResolvedValue({expiresAt:token.expiresAt,resendAfter:new Date(0).toISOString()})
    const resend=vi.spyOn(api,'requestOtp').mockResolvedValue({expiresAt:token.expiresAt,resendAfter:token.expiresAt})
    show('/login')
    fireEvent.click(await screen.findByText('Register as a citizen'))
    fireEvent.change(screen.getByLabelText('Name'),{target:{value:'Citizen'}})
    fireEvent.change(screen.getByLabelText('Phone'),{target:{value:'9000000012'}})
    fireEvent.click(screen.getByText('Register and request OTP'))
    fireEvent.click(await screen.findByText('Request a new OTP'))
    await screen.findByText(/A new OTP was requested/)
    expect(register).toHaveBeenCalledOnce()
    expect(resend).toHaveBeenCalledWith('9000000012')
    expect(screen.getByText('Request a new OTP')).toHaveProperty('disabled',true)
    fireEvent.click(screen.getByText('Change phone number'))
    expect(screen.getByLabelText('Phone')).toHaveProperty('readOnly',false)
  })
  it('clears a superseded email code only after a successful resend',async()=>{
    config.email=true
    const code={challengeId:'code',expiresAt:token.expiresAt,resendAfter:new Date(0).toISOString()}
    vi.spyOn(api,'emailLogin').mockResolvedValue(code)
    vi.spyOn(api,'emailResend').mockRejectedValueOnce(new Error('Try again')).mockResolvedValue({...code,resendAfter:token.expiresAt})
    show('/login')
    fireEvent.change(screen.getByLabelText('Email'),{target:{value:'citizen@example.invalid'}})
    fireEvent.change(screen.getByLabelText('Password'),{target:{value:'Synthetic passphrase'}})
    fireEvent.click(screen.getByText('Send sign-in code'))
    fireEvent.change(await screen.findByLabelText('Email code'),{target:{value:'123456'}})
    const resend=screen.getByText('Resend code')
    await waitFor(()=>expect(resend).toHaveProperty('disabled',false))
    fireEvent.click(resend)
    await screen.findByText('Try again')
    expect(screen.getByLabelText('Email code')).toHaveProperty('value','123456')
    fireEvent.click(resend)
    await waitFor(()=>expect(screen.getByLabelText('Email code')).toHaveProperty('value',''))
    expect(resend).toHaveProperty('disabled',true)
  })
  it.each([false,true])('returns a citizen to submission with email mode %s',async email=>{
    config.email=email
    vi.spyOn(api,'me').mockResolvedValue({id:'citizen',name:'Citizen',role:'CITIZEN'})
    vi.spyOn(api,'requestOtp').mockResolvedValue({expiresAt:token.expiresAt,resendAfter:token.expiresAt})
    vi.spyOn(api,'verifyOtp').mockResolvedValue(token)
    vi.spyOn(api,'emailLogin').mockResolvedValue({challengeId:'code',expiresAt:token.expiresAt,resendAfter:token.expiresAt})
    vi.spyOn(api,'emailVerify').mockResolvedValue(token)
    show()
    await screen.findByText(/You will return to the report form/)
    if(email) {
      fireEvent.change(screen.getByLabelText('Email'),{target:{value:'citizen@example.invalid'}})
      fireEvent.change(screen.getByLabelText('Password'),{target:{value:'Synthetic passphrase'}})
      fireEvent.click(screen.getByRole('button',{name:'Send sign-in code'}))
      fireEvent.change(await screen.findByLabelText('Email code'),{target:{value:'123456'}})
      fireEvent.click(screen.getByRole('button',{name:'Verify and sign in'}))
    } else {
      expect(screen.queryByLabelText('Email')).toBeNull()
      expect(screen.queryByRole('button',{name:'Apply for university or industry access'})).toBeNull()
      fireEvent.change(screen.getByLabelText('Phone'),{target:{value:'9000000000'}})
      fireEvent.click(screen.getByRole('button',{name:'Request OTP'}))
      fireEvent.change(await screen.findByLabelText('OTP'),{target:{value:'123456'}})
      fireEvent.click(screen.getByRole('button',{name:'Verify and log in'}))
    }
    await screen.findByRole('heading',{name:'Report form'})
  })
  it('offers phone, email, and partner applications from the same sign-in menu', async () => {
    config.email = true
    show('/login')
    const email = await screen.findByRole('button', {name: 'Sign in with email'})
    const phone = screen.getByRole('button', {name: 'Sign in with phone'})
    const apply = screen.getByRole('button', {name: 'Apply for university or industry access'})
    expect(email.getAttribute('aria-pressed')).toBe('true')

    fireEvent.click(phone)
    expect(phone.getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByLabelText('Phone')).toBeTruthy()
    expect(screen.queryByRole('button', {name: 'Register as a citizen'})).toBeNull()

    fireEvent.click(apply)
    const role = screen.getByRole('combobox', {name: 'Requested role'})
    expect(role).toBeTruthy()
    expect(screen.getByRole('option', {name: 'University'})).toHaveProperty('value', 'UNIVERSITY')
    expect(screen.getByRole('option', {name: 'Industry'})).toHaveProperty('value', 'INDUSTRY')
    expect(screen.getByLabelText('Work email')).toBeTruthy()

    fireEvent.click(email)
    expect(screen.getByLabelText('Email', {exact: true})).toBeTruthy()
  })
  it.each([false,true])('keeps a partner at its authorized destination with email mode %s',async email=>{
    config.email=email;saveSession(token)
    vi.spyOn(api,'me').mockResolvedValue({id:'university',name:'University',role:'UNIVERSITY'})
    show('/login','/submit')
    await screen.findByRole('heading',{name:'University decisions'})
  })
  it.each(['https://example.invalid','//example.invalid','/admin/validation'])('ignores an unapproved return destination %s',async returnTo=>{
    saveSession(token);vi.spyOn(api,'me').mockResolvedValue({id:'citizen',name:'Citizen',role:'CITIZEN'})
    show('/login',returnTo)
    await screen.findByRole('heading',{name:'Citizen reports'})
  })
})
