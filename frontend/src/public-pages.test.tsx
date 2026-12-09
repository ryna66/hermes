import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { api, ApiError } from './api'
import { AuthContext } from './auth-context'
import type { Detail, Page, Role, Status } from './types'
import { Explorer, Landing } from './public-pages'
import { explorerFilters } from './explorer-filters'
import ChallengeDetail, { Timeline } from './ChallengeDetail'
afterEach(() => vi.restoreAllMocks())
const detail: Detail = {id:'c1',title:'Unsafe water',description:'Broken village borewell',district:'Gumla',latitude:23,longitude:84,category:'WATER_SANITATION',affectedPeople:12,status:'SUBMITTED',hasPhoto:false,hasAudio:false,fixedConfirmedAt:null,createdAt:'2026-11-01T00:00:00Z',aiStatus:'ENRICHED',allowedTransitions:[],timeline:[],nextAction:{responsibleRole:'ADMIN',instruction:'Review the report.',deadline:null}}
function page<T>(content:T[], number=0,last=true):Page<T> {return {content,number,last,size:20,totalElements:content.length,totalPages:last ? 1 : 2}}
function show(d=detail,role:Role | null='ADMIN') {
  vi.spyOn(api,'challenge').mockResolvedValue(d)
  render(<AuthContext.Provider value={{user:role ? {id:'u1',name:'User',role} : null,loading:false,login:async()=>{},logout:()=>{}}}><MemoryRouter initialEntries={['/challenges/c1']}><Routes><Route path='/challenges/:id' element={<ChallengeDetail/>}/></Routes></MemoryRouter></AuthContext.Provider>)
}
describe('public pages', () => {
  it('lets a verified owner report a recurrence alongside historical confirmation',async()=>{
    vi.spyOn(api,'ownChallenges').mockResolvedValue(page([{id:'c1',title:'Own',status:'DEPLOYED',category:null,affectedPeople:1,fixedConfirmedAt:null,rejectionReason:null,clarificationPending:false,followUpPending:false,nextAction:detail.nextAction}]))
    const get=vi.spyOn(api,'followUps').mockResolvedValue({canReport:true,history:page([])})
    show({...detail,status:'DEPLOYED',fixedConfirmedAt:'2026-11-24T12:00:00Z'},'CITIZEN')
    fireEvent.click(await screen.findByRole('button',{name:'Open issue follow-up'}));await screen.findByLabelText('What persists or recurred?')
    expect(get).toHaveBeenCalledWith('c1',0);expect(screen.getByText(/confirmation records an earlier observation/)).toBeTruthy()
    expect(screen.queryByRole('button',{name:'Confirm fixed'})).toBeNull()
  })
  it.each([null,'CITIZEN','UNIVERSITY','INDUSTRY'] as const)('excludes private issue controls for foreign/public %s readers',async role=>{
    vi.spyOn(api,'ownChallenges').mockResolvedValue(page([]));const get=vi.spyOn(api,'followUps')
    show({...detail,status:'DEPLOYED'},role);await screen.findByRole('heading',{name:'Unsafe water'})
    expect(screen.queryByRole('button',{name:'Open issue follow-up'})).toBeNull();expect(get).not.toHaveBeenCalled()
  })
  it.each([null,'ADMIN','CITIZEN','UNIVERSITY','INDUSTRY','GOVERNMENT'] as const)('loads the attached voice note for %s', async role => {
    vi.spyOn(api,'ownChallenges').mockResolvedValue(page([]))
    show({...detail,hasAudio:true,publicAudio:true,publishedTranscript:'Reviewed by reporter'},role)
    expect((await screen.findByLabelText('Citizen voice note')).getAttribute('src')).toMatch(/\/api\/challenges\/c1\/audio$/)
    expect(screen.getByText('Reviewed by reporter')).toBeTruthy()
    expect(screen.queryByRole('button', {name:'Publish transcript'})).toBeNull()
  })
  it('displays media duration and keeps a reviewed draft local until its owner publishes', async () => {
    vi.spyOn(api,'ownChallenges').mockResolvedValue(page([{...detail,rejectionReason:null,clarificationPending:false,followUpPending:false}]))
    vi.spyOn(api,'audio').mockResolvedValue(new Blob(['voice'], {type:'audio/wav'}))
    vi.spyOn(api,'transcribe').mockResolvedValue({text:'Draft words',status:'TRANSCRIBED',message:''})
    const publish = vi.spyOn(api,'publishTranscript').mockRejectedValueOnce(new Error('Try again'))
      .mockResolvedValue({...detail,hasAudio:true,publicAudio:true,publishedTranscript:'Reviewed words'})
    show({...detail,hasAudio:true,publicAudio:true},'CITIZEN')
    const player = await screen.findByLabelText('Citizen voice note')
    Object.defineProperty(player,'duration',{value:65.8})
    fireEvent.loadedMetadata(player)
    expect(screen.getByText('Duration: 1:05')).toBeTruthy()
    fireEvent.click(await screen.findByText('Generate transcript draft'))
    const input = await screen.findByDisplayValue('Draft words')
    expect(publish).not.toHaveBeenCalled()
    fireEvent.change(input,{target:{value:'Reviewed words'}})
    fireEvent.click(screen.getByText('Publish transcript'))
    await screen.findByText('Try again')
    expect(screen.getByDisplayValue('Reviewed words')).toBeTruthy()
    fireEvent.click(screen.getByText('Publish transcript'))
    await screen.findByText('Transcript published.')
    expect(screen.getByText('Transcript:').parentElement?.textContent).toContain('Reviewed words')
    expect(publish).toHaveBeenCalledWith('c1','Reviewed words',null)
  })
  it('allows manual transcript entry when generation is unavailable and duration is unknown', async () => {
    vi.spyOn(api,'ownChallenges').mockResolvedValue(page([{...detail,rejectionReason:null,clarificationPending:false,followUpPending:false}]))
    vi.spyOn(api,'audio').mockResolvedValue(new Blob(['voice'], {type:'audio/wav'}))
    vi.spyOn(api,'transcribe').mockResolvedValue({text:null,status:'MANUAL_ENTRY',message:'Transcription unavailable'})
    const publish = vi.spyOn(api,'publishTranscript')
    show({...detail,hasAudio:true,publicAudio:true},'CITIZEN')
    fireEvent.click(await screen.findByText('Generate transcript draft'))
    await screen.findByText(/enter the transcript manually/)
    fireEvent.change(screen.getByLabelText('Transcript to publish'),{target:{value:'Manual words'}})
    expect(screen.getByText('Publish transcript')).toHaveProperty('disabled', false)
    expect(publish).not.toHaveBeenCalled()
    expect(screen.getByText('Duration: Unavailable')).toBeTruthy()
    const player = screen.getByLabelText('Citizen voice note')
    Object.defineProperty(player,'currentTime',{value:12})
    fireEvent.ended(player)
    expect(screen.getByText('Duration: 0:12')).toBeTruthy()
  })
  it('requests recent challenges on landing', async () => {
    const spy=vi.spyOn(api,'challenges').mockResolvedValue(page([detail])); render(<MemoryRouter><Landing/></MemoryRouter>)
    expect(await screen.findByRole('link',{name:'Unsafe water'})).toBeTruthy(); expect(spy).toHaveBeenCalledWith({page:0,size:5})
    expect(screen.getByRole('link',{name:'Submit a challenge'}).getAttribute('href')).toBe('/submit')
  })
  it('normalizes filters and builds the actual API query',async()=>{
    vi.stubGlobal('fetch',vi.fn().mockResolvedValue(new Response(JSON.stringify(page([])))))
    expect(explorerFilters(new URLSearchParams('category=UNCATEGORIZED'))).toMatchObject({category:undefined,uncategorized:true})
    const filters=explorerFilters(new URLSearchParams('district=East+Singhbhum&category=HEALTH&status=VALIDATED&page=2'))
    await api.challenges(filters)
    const url = new URL(vi.mocked(fetch).mock.calls[0][0] as string)
    expect(Object.fromEntries(url.searchParams)).toEqual({district:'East Singhbhum',category:'HEALTH',status:'VALIDATED',page:'2',size:'20'})
    expect(explorerFilters(new URLSearchParams('category=invalid&status=invalid&page=-1'))).toEqual({district:undefined,category:undefined,status:undefined,page:0,size:20})
    vi.unstubAllGlobals()
  })
  it('applies filters, resets pagination and preserves filters on next page',async()=>{
    const spy=vi.spyOn(api,'challenges').mockResolvedValue(page([detail],0,false))
    render(<MemoryRouter initialEntries={['/explore?page=3']}><Explorer/></MemoryRouter>); await screen.findByText('Broken village borewell')
    fireEvent.change(screen.getByLabelText('District'),{target:{value:' Gumla '}});fireEvent.change(screen.getByLabelText('Category'),{target:{value:'WATER_SANITATION'}}); fireEvent.click(screen.getByText('Apply filters'))
    await waitFor(()=>expect(spy).toHaveBeenLastCalledWith({district:'Gumla',category:'WATER_SANITATION',status:undefined,page:0,size:20}))
    fireEvent.click(await screen.findByText('Next')); await waitFor(()=>expect(spy).toHaveBeenLastCalledWith({district:'Gumla',category:'WATER_SANITATION',status:undefined,page:1,size:20}))
  })
  it('shows the district and published transcript without coordinates or a private audio player', async()=>{
    vi.spyOn(api,'challenges').mockResolvedValue(page([{...detail, status:'VALIDATED', publishedTranscript:'Reviewed words'}]))
    render(<MemoryRouter><Explorer/></MemoryRouter>)
    expect(await screen.findByText(/Gumla.*VALIDATED/)).toBeTruthy()
    expect(screen.getByRole('link',{name:'Unsafe water'})).toBeTruthy()
    expect(screen.getByText('Reviewed words')).toBeTruthy()
    expect(screen.queryByText(/coordinates|23, 84/i)).toBeNull()
    expect(screen.queryByLabelText('Citizen voice note')).toBeNull()
  })
  it('shows list load errors',async()=>{
    vi.spyOn(api,'challenges').mockRejectedValue(new ApiError(503,{message:'Service unavailable'}));render(<MemoryRouter><Explorer/></MemoryRouter>);expect(await screen.findByRole('alert')).toHaveProperty('textContent',expect.stringContaining('Service unavailable'))
  })
})
describe('challenge detail',()=>{
  it.each([null,'CITIZEN','UNIVERSITY','INDUSTRY','GOVERNMENT'] as const)('never loads or offers private history to %s on public detail',async role=>{
    vi.spyOn(api,'ownChallenges').mockResolvedValue(page([]));const get=vi.spyOn(api,'clarifications')
    show(detail,role);await screen.findByRole('heading',{name:'Unsafe water'})
    expect(screen.queryByRole('button',{name:'Open private clarification'})).toBeNull();expect(get).not.toHaveBeenCalled()
  })
  it.each([null,'UNIVERSITY'] as const)('explains the next role to %s without adding permission to act',async role=>{
    const instruction='Prepare and review the proposal, then save it to create the project.'
    show({...detail,status:'ASSIGNED',nextAction:{responsibleRole:'UNIVERSITY',instruction,deadline:null}},role)
    expect(await screen.findByText(instruction)).toBeTruthy()
    expect(screen.getByText('Responsible role: UNIVERSITY')).toBeTruthy()
    expect(screen.queryByRole('button',{name:/Move to/})).toBeNull()
    expect(screen.queryByText(/Action deadline:/)).toBeNull()
  })
  it.each([
    'The report was rejected; no further lifecycle action is required.',
    'Impact evaluation is complete; no further lifecycle action is required.',
    'This report was merged; further work is tracked on the original report.',
  ])('renders terminal or merged guidance: %s',async instruction=>{
    show({...detail,nextAction:{responsibleRole:null,instruction,deadline:null}},null)
    expect(await screen.findByText(instruction)).toBeTruthy()
    expect(screen.getByText('Responsible role: None')).toBeTruthy()
    expect(screen.queryByRole('button')).toBeNull()
  })
  it('renders timeline chronologically without mutating the response',()=>{
    const events:Detail['timeline']=[{fromState:'SUBMITTED',toState:'VALIDATED',createdAt:'2026-11-02T00:00:00Z'},{fromState:null,toState:'SUBMITTED',createdAt:'2026-11-01T00:00:00Z'}]
    render(<Timeline events={events}/>);const rows=screen.getAllByRole('listitem');expect(rows[0].textContent).toContain('New report → SUBMITTED');expect(rows[1].textContent).toContain('SUBMITTED → VALIDATED');expect(events[0].toState).toBe('VALIDATED')
  })
  it('uses exactly allowedTransitions rather than deriving actions from status or role',async()=>{
    show({...detail,allowedTransitions:['PILOT']},'ADMIN');await screen.findByRole('heading',{name:'Unsafe water'});expect(screen.getByRole('button',{name:'Move to PILOT'})).toBeTruthy();expect(screen.queryByRole('button',{name:'Move to VALIDATED'})).toBeNull()
  })
  it('has no transition buttons for an empty allowlist',async()=>{
    show(detail,null);await screen.findByText('No lifecycle actions available.');expect(screen.queryByRole('button',{name:/Move to/})).toBeNull()
  })
  for(const status of [403,409])it(`shows the backend ${status} message after transition failure`,async()=>{
    show({...detail,allowedTransitions:['REJECTED']});vi.spyOn(api,'transition').mockRejectedValue(new ApiError(status,{code:status===403?'FORBIDDEN':'CONFLICT',message:'Backend rejected this action'}))
    fireEvent.click(await screen.findByRole('button',{name:'Move to REJECTED'}));fireEvent.change(screen.getByLabelText('Reason (required)'),{target:{value:'Invalid report'}});fireEvent.click(screen.getByText('Submit action'))
    expect((await screen.findByRole('alert')).textContent).toContain('Backend rejected this action');expect(api.transition).toHaveBeenCalledWith('c1',expect.objectContaining({toState:'REJECTED',reason:'Invalid report'}))
  })
  for(const target of ['ASSIGNED','PROPOSAL_CREATED','INDUSTRY_CONNECTED'] as Status[])it(`uses the dedicated endpoint for ${target}`,async()=>{
    show({...detail,projectId:'p1',allowedTransitions:[target]});const assign=vi.spyOn(api,'assign').mockResolvedValue(detail);const create=vi.spyOn(api,'createProject').mockResolvedValue({} as never);const pledge=vi.spyOn(api,'pledge').mockResolvedValue({} as never)
    fireEvent.click(await screen.findByRole('button',{name:`Move to ${target}`}))
    if(target==='ASSIGNED')fireEvent.change(screen.getByLabelText('University ID'),{target:{value:'org1'}})
    if(target==='PROPOSAL_CREATED')for(const label of ['Project title','Proposal','Team name'])fireEvent.change(screen.getByLabelText(label),{target:{value:label}})
    if(target==='INDUSTRY_CONNECTED'){fireEvent.change(screen.getByLabelText('Support type'),{target:{value:'MENTORSHIP'}});fireEvent.change(screen.getByLabelText('Support description'),{target:{value:'Expert help'}})}
    fireEvent.click(screen.getByText('Submit action'));await waitFor(()=>expect(target==='ASSIGNED'?assign:target==='PROPOSAL_CREATED'?create:pledge).toHaveBeenCalled())
  })
  it('shows confirm fixed only after verifying citizen ownership across pages and refreshes after success',async()=>{
    vi.spyOn(api,'ownChallenges').mockResolvedValueOnce(page([],0,false)).mockResolvedValueOnce(page([{id:'c1',title:'Own',status:'DEPLOYED' as const,category:null,affectedPeople:1,fixedConfirmedAt:null,rejectionReason:null,clarificationPending:false,followUpPending:false,nextAction:{responsibleRole:null,instruction:'No further lifecycle action is required.',deadline:null}}],1));vi.spyOn(api,'confirmFixed').mockResolvedValue(detail)
    show({...detail,status:'DEPLOYED'},'CITIZEN');const button=await screen.findByRole('button',{name:'Confirm fixed'});expect(api.ownChallenges).toHaveBeenLastCalledWith({page:1,size:100});fireEvent.click(button);await waitFor(()=>expect(api.confirmFixed).toHaveBeenCalledWith('c1'))
  })
  it('hides confirm fixed for a foreign report',async()=>{
    vi.spyOn(api,'ownChallenges').mockResolvedValue(page([]));show({...detail,status:'DEPLOYED'},'CITIZEN');await screen.findByRole('heading',{name:'Unsafe water'});expect(screen.queryByRole('button',{name:'Confirm fixed'})).toBeNull()
  })
})

describe('19a detail transition contracts', () => {
  for (const target of ['VALIDATED','CATEGORIZED','REJECTED','PROTOTYPE','PILOT','DEPLOYED','IMPACT_EVALUATED'] as Status[]) it(`submits and refreshes allowed ${target}`, async () => {
    show({...detail, allowedTransitions:[target]})
    const transition=vi.spyOn(api,'transition').mockResolvedValue(detail)
    fireEvent.click(await screen.findByRole('button',{name:`Move to ${target}`}))
    if (target==='CATEGORIZED') fireEvent.change(screen.getByLabelText('Category'),{target:{value:'HEALTH'}})
    if (['REJECTED','PILOT','DEPLOYED'].includes(target)) fireEvent.change(screen.getByLabelText('Reason (required)'),{target:{value:'Reviewed evidence'}})
    if (target==='IMPACT_EVALUATED') fireEvent.change(screen.getByLabelText('Impact summary'),{target:{value:'100 people helped'}})
    vi.mocked(api.challenge).mockResolvedValue({...detail,status:target,allowedTransitions:[]})
    fireEvent.click(screen.getByText('Submit action'))
    await screen.findByText('No lifecycle actions available.')
    expect(transition).toHaveBeenCalledWith('c1',expect.objectContaining({toState:target,...(target==='CATEGORIZED'?{category:'HEALTH'}:{}),...(target==='IMPACT_EVALUATED'?{impactSummary:'100 people helped'}:{})}))
    expect(api.challenge).toHaveBeenCalledTimes(2)
  })
  it('omits stale funding values after changing support type', async () => {
    show({...detail,projectId:'p1',allowedTransitions:['INDUSTRY_CONNECTED']},'INDUSTRY')
    const pledge=vi.spyOn(api,'pledge').mockResolvedValue({} as never)
    fireEvent.click(await screen.findByRole('button',{name:'Move to INDUSTRY_CONNECTED'}))
    expect(screen.queryByLabelText('Project ID')).toBeNull()
    fireEvent.change(screen.getByLabelText('Amount (required for funding)'),{target:{value:'25'}})
    fireEvent.change(screen.getByLabelText('Currency (required for funding)'),{target:{value:'INR'}})
    fireEvent.change(screen.getByLabelText('Support type'),{target:{value:'MENTORSHIP'}})
    expect(screen.queryByLabelText('Amount (required for funding)')).toBeNull()
    fireEvent.change(screen.getByLabelText('Support description'),{target:{value:'Expert advice'}})
    fireEvent.click(screen.getByText('Submit action'))
    await waitFor(()=>expect(pledge).toHaveBeenCalledWith('p1',expect.objectContaining({supportType:'MENTORSHIP',description:'Expert advice',amount:undefined,currency:undefined,submissionKey:expect.any(String)})))
  })
  it('retries an uncertain pledge with its key and blocks another write after a saved pledge',async()=>{
    show({...detail,projectId:'p1',allowedTransitions:['INDUSTRY_CONNECTED']},'INDUSTRY')
    const pledge=vi.spyOn(api,'pledge').mockRejectedValueOnce(new Error('Response lost')).mockResolvedValue({} as never)
    fireEvent.click(await screen.findByRole('button',{name:'Move to INDUSTRY_CONNECTED'}))
    fireEvent.change(screen.getByLabelText('Support type'),{target:{value:'MENTORSHIP'}})
    fireEvent.change(screen.getByLabelText('Support description'),{target:{value:'Expert advice'}})
    fireEvent.click(screen.getByText('Submit action'));await screen.findByText('Response lost')
    const key=pledge.mock.calls[0][1].submissionKey
    vi.mocked(api.challenge).mockRejectedValueOnce(new Error('Refresh unavailable'))
    fireEvent.click(screen.getByText('Submit action'));await screen.findByText('Refresh unavailable')
    expect(pledge.mock.calls[1][1].submissionKey).toBe(key)
    expect(screen.getByText('Submit action').closest('fieldset')).toHaveProperty('disabled',true)
    fireEvent.click(screen.getByRole('button',{name:'Refresh status'}));await waitFor(()=>expect(api.challenge).toHaveBeenCalledTimes(3))
    expect(pledge).toHaveBeenCalledTimes(2)
  })
  it('handles all nullable detail fields and nullable first timeline state', async () => {
    show({...detail,category:null,fixedConfirmedAt:null,timeline:[{fromState:null,toState:'SUBMITTED',createdAt:detail.createdAt}]},null)
    await screen.findByText('Uncategorized');expect(screen.getByText(/New report → SUBMITTED/)).toBeTruthy()
  })
})
