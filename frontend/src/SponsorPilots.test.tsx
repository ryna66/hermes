import {afterEach,expect,it,vi} from 'vitest'
import {cleanup,fireEvent,render,screen,waitFor,within} from '@testing-library/react'
import {MemoryRouter} from 'react-router-dom'
import {PilotInbox} from './SponsorPilots'
import {api} from './api'
import type {Page,SponsorPilot} from './types'

afterEach(()=>{cleanup();vi.restoreAllMocks()})
const partial:SponsorPilot={challengeId:'c1',title:'Water sensor design',status:'CATEGORIZED',stage:'PARTIAL',sponsorId:'s',universityId:'u',
  facultyId:'f',approach:'Sample sites',estimate:'50000.00',offer:'40000.00',estimateMinutes:30,proposalMinutes:null,projectId:null,pledgeId:null,decisions:[]}
function page(p:SponsorPilot):Page<SponsorPilot>{return {content:[p],number:0,totalPages:1,totalElements:1,size:20,last:true}}

it('keeps the reduced scope on an error and records the university decision after retry',async()=>{
  vi.spyOn(api,'pilots').mockResolvedValueOnce(page(partial)).mockResolvedValue(page({...partial,stage:'APPROVED',decisions:[{action:'ACCEPT_PARTIAL',actorId:'university',decidedAt:'2026-12-10T00:00:00Z',reason:'Two sites'}]}))
  const submit=vi.spyOn(api,'pilotAction').mockRejectedValueOnce(new Error('Request failed')).mockResolvedValue({...partial,stage:'APPROVED'})
  render(<MemoryRouter><PilotInbox role="UNIVERSITY"/></MemoryRouter>)
  fireEvent.click(screen.getByText('View sponsor pilots'))
  const scope=await screen.findByLabelText('Deliverable scope')
  const decision=within(screen.getByRole('region',{name:'Partial funding decision'}))
  expect(decision.getByText('INR 50000.00')).toBeTruthy();expect(decision.getByText('INR 40000.00')).toBeTruthy()
  fireEvent.change(scope,{target:{value:'Two sites'}})
  fireEvent.click(screen.getByText('Accept partial funding'))
  await screen.findByText('Request failed')
  expect(scope).toHaveProperty('value','Two sites')
  fireEvent.click(screen.getByText('Accept partial funding'))
  await screen.findByText('Pilot status: Approved')
  expect(screen.getByText('Your pilot decision was saved.').closest('[tabindex="-1"]')).toBe(document.activeElement)
  expect(screen.getByText('Revised scope: Two sites')).toBeTruthy()
  expect(submit).toHaveBeenCalledWith('c1',{action:'ACCEPT_PARTIAL',text:'Two sites'})
  expect(screen.queryByText('Confirm funding pledge')).toBeNull()
})
it('lets a university decline a partial offer with its reason and preserves closed history',async()=>{
  vi.spyOn(api,'pilots').mockResolvedValueOnce(page(partial)).mockResolvedValue(page({...partial,stage:'CLOSED',decisions:[{action:'DECLINE',actorId:'university',decidedAt:'2026-12-10T00:00:00Z',reason:'Insufficient field capacity'}]}))
  const submit=vi.spyOn(api,'pilotAction').mockResolvedValue({...partial,stage:'CLOSED'})
  render(<MemoryRouter><PilotInbox role="UNIVERSITY"/></MemoryRouter>)
  fireEvent.click(screen.getByText('View sponsor pilots'))
  fireEvent.change(await screen.findByLabelText('Decision reason'),{target:{value:'Insufficient field capacity'}})
  fireEvent.click(screen.getByRole('button',{name:'Decline pilot'}))
  await screen.findByText('Pilot status: Closed')
  expect(submit).toHaveBeenCalledWith('c1',{action:'DECLINE',text:'Insufficient field capacity'})
  expect(screen.getByText('Insufficient field capacity')).toBeTruthy()
  expect(screen.queryByRole('button',{name:'Accept partial funding'})).toBeNull()
})
it('lets the sponsor confirm the server-recorded commitment without retyping money',async()=>{
  const p:SponsorPilot={...partial,stage:'PROJECT_CREATED',status:'PROPOSAL_CREATED',projectId:'p',proposalMinutes:90}
  vi.spyOn(api,'pilots').mockResolvedValueOnce(page(p)).mockResolvedValue(page({...p,stage:'CONFIRMED',pledgeId:'one'}))
  const submit=vi.spyOn(api,'pilotAction').mockResolvedValue(p)
  render(<MemoryRouter><PilotInbox role="INDUSTRY"/></MemoryRouter>)
  fireEvent.click(screen.getByText('View sponsor pilots'))
  fireEvent.click(await screen.findByText('Confirm funding pledge'))
  await waitFor(()=>expect(submit).toHaveBeenCalledWith('c1',{action:'CONFIRM'}))
  await screen.findByText('Confirmed pledge: one')
  expect(screen.queryByText('Confirm funding pledge')).toBeNull()
})
