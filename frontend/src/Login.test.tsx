import { fireEvent, render, screen } from '@testing-library/react'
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
  it.each([false,true])('returns a citizen to submission with email mode %s',async email=>{
    config.email=email
    vi.spyOn(api,'me').mockResolvedValue({id:'citizen',name:'Citizen',role:'CITIZEN'})
    vi.spyOn(api,'requestOtp').mockResolvedValue({expiresAt:token.expiresAt})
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
  it('retains the legacy phone route in email mode without offering disabled phone registration',async()=>{
    config.email=true;show()
    fireEvent.click(await screen.findByRole('button',{name:'Use existing phone account'}))
    expect(screen.getByLabelText('Phone')).toBeTruthy()
    expect(screen.queryByRole('button',{name:'Register as a citizen'})).toBeNull()
    fireEvent.click(screen.getByRole('button',{name:'Use email sign-in'}))
    expect(screen.getByLabelText('Email')).toBeTruthy()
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
