import { transitionLabel } from './challenge-options'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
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
  it('lets the admin compare identically titled reports and open the retained original after merging', async () => {
    const originalId = '00000000-0000-4000-8000-000000000001'
    const get = vi.spyOn(api,'challenge').mockImplementation(async id => ({...detail,id}))
    vi.spyOn(api,'duplicates').mockResolvedValue([{id:originalId,title:detail.title,similarity:1,distanceKm:0.11}])
    const merge = vi.spyOn(api,'merge').mockResolvedValue({} as Awaited<ReturnType<typeof api.merge>>)
    render(<AuthContext.Provider value={{user:{id:'admin',name:'Admin',role:'ADMIN'},loading:false,login:async()=>{},logout:()=>{}}}><MemoryRouter initialEntries={['/challenges/c1']}><Routes><Route path="/challenges/:id" element={<ChallengeDetail/>}/></Routes></MemoryRouter></AuthContext.Provider>)
    fireEvent.click(await screen.findByRole('button',{name:'View duplicate candidates'}))
    expect(await screen.findByText(originalId)).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Original report to keep'), {target:{value:'C1'}})
    expect(screen.getByText('Choose a different report as the original.')).toBeTruthy()
    expect(screen.getByRole('button',{name:'Merge into c1'})).toHaveProperty('disabled', true)
    fireEvent.click(screen.getByRole('button',{name:`Use ${detail.title} as original`}))
    fireEvent.click(screen.getByRole('button',{name:`Merge into ${detail.title}`}))
    expect(merge).toHaveBeenCalledWith('c1', originalId)
    await waitFor(() => expect(get).toHaveBeenCalledWith(originalId))
  })
  it('loads private photo evidence on demand, allows retry and releases the image when hidden', async () => {
    const photo = vi.spyOn(api,'photo').mockRejectedValueOnce(new Error('Photo unavailable')).mockResolvedValue(new Blob(['fixture'],{type:'image/png'}))
    vi.spyOn(URL,'createObjectURL').mockReturnValue('blob:private-photo')
    const revoke = vi.spyOn(URL,'revokeObjectURL').mockImplementation(() => {})
    show({...detail,hasPhoto:true})
    const view = await screen.findByRole('button',{name:'View private photo'})
    expect(photo).not.toHaveBeenCalled()
    fireEvent.click(view); await screen.findByText('Photo unavailable')
    fireEvent.click(screen.getByRole('button',{name:'View private photo'}))
    expect((await screen.findByAltText('Photo attached by the reporter')).getAttribute('src')).toBe('blob:private-photo')
    fireEvent.click(screen.getByRole('button',{name:'Hide private photo'}))
    expect(revoke).toHaveBeenCalledWith('blob:private-photo')
  })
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
    show({...detail,status:'DEPLOYED',hasPhoto:true},role);await screen.findByRole('heading',{name:'Unsafe water'})
    expect(screen.queryByRole('button',{name:'View private photo'})).toBeNull()
    expect(screen.queryByRole('button',{name:'View duplicate candidates'})).toBeNull()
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
    await screen.findByText('Your transcript was published.')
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
    expect(screen.getByRole('link',{name:'Report a problem'}).getAttribute('href')).toBe('/submit')
    expect(screen.getByRole('link',{name:'Browse reports'}).getAttribute('href')).toBe('/explore')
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
    const row = (await screen.findByRole('link',{name:'Unsafe water'})).closest('li')!
    expect(within(row).getByText('Gumla')).toBeTruthy()
    expect(within(row).getByText('Validated')).toBeTruthy()
    expect(within(row).getByText('Water and sanitation')).toBeTruthy()
    expect(screen.getByText('Reviewed words')).toBeTruthy()
    expect(screen.queryByText(/coordinates|23, 84/i)).toBeNull()
    expect(screen.queryByLabelText('Citizen voice note')).toBeNull()
  })
  it('shows list load errors',async()=>{
    vi.spyOn(api,'challenges').mockRejectedValue(new ApiError(503,{message:'Service unavailable'}));render(<MemoryRouter><Explorer/></MemoryRouter>);expect(await screen.findByRole('alert')).toHaveProperty('textContent',expect.stringContaining('Service unavailable'))
  })
  it.each([Landing, Explorer])('retries a failed public list without leaving the page',async Component=>{
    const get=vi.spyOn(api,'challenges').mockRejectedValueOnce(new Error('Connection interrupted')).mockResolvedValue(page([detail]))
    render(<MemoryRouter initialEntries={['/explore?district=Gumla&status=VALIDATED&page=2']}><Component/></MemoryRouter>)
    await screen.findByText('Connection interrupted')
    fireEvent.click(screen.getByRole('button',{name:'Retry loading reports'}))
    await screen.findByRole('link',{name:'Unsafe water'})
    expect(get.mock.calls[1]).toEqual(get.mock.calls[0])
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.queryByRole('button',{name:'Retry loading reports'})).toBeNull()
  })
  it('shows readable filter labels while retaining enum values and supports clearing an empty search',async()=>{
    const get=vi.spyOn(api,'challenges').mockResolvedValue(page([]))
    render(<MemoryRouter initialEntries={['/explore?category=WATER_SANITATION&status=IMPACT_EVALUATED']}><Explorer/></MemoryRouter>)
    await screen.findByText(/No reports found/)
    expect(screen.getByRole('option',{name:'Water and sanitation'})).toHaveProperty('value','WATER_SANITATION')
    expect(screen.getByRole('option',{name:'Impact evaluated'})).toHaveProperty('value','IMPACT_EVALUATED')
    expect(screen.getByLabelText('Category')).toHaveProperty('value','WATER_SANITATION')
    fireEvent.click(screen.getByRole('button',{name:'Clear filters'}))
    await waitFor(()=>expect(get).toHaveBeenLastCalledWith(expect.objectContaining({category:undefined,status:undefined,page:0})))
    expect(screen.getByLabelText('Category')).toHaveProperty('value','')
  })
})
describe('challenge detail',()=>{
  it('puts verified owner guidance and private reply before the dated timeline',async()=>{
    const own={...detail,rejectionReason:null,clarificationPending:true,followUpPending:false,nextAction:{responsibleRole:'CITIZEN' as const,instruction:'Reply to the private question.',deadline:null}}
    const getOwn=vi.spyOn(api,'ownChallenges').mockResolvedValue(page([own]))
    const question={id:'q1',question:'Which tap?',askedAt:detail.createdAt,reply:null,repliedAt:null,canReply:true}
    const get=vi.spyOn(api,'clarifications').mockResolvedValue({canRequest:false,history:page([question])})
    vi.spyOn(api,'replyClarification').mockResolvedValue({...question,reply:'North tap',canReply:false})
    show(detail,'CITIZEN')
    const guidance=await screen.findByText('Reply to the private question.')
    const timeline=screen.getByRole('heading',{name:'Lifecycle timeline'})
    expect(guidance.compareDocumentPosition(timeline) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getByText('Reply needed: private clarification.')).toBeTruthy()
    expect(get).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button',{name:'Open private clarification'}))
    fireEvent.change(await screen.findByLabelText('Clarification reply'),{target:{value:'North tap'}})
    getOwn.mockResolvedValue(page([{...own,clarificationPending:false,nextAction:detail.nextAction}]))
    get.mockResolvedValue({canRequest:false,history:page([{...question,reply:'North tap',canReply:false}])})
    fireEvent.click(screen.getByRole('button',{name:'Send clarification reply'}))
    await screen.findByText('Review the report.')
    expect(screen.queryByText('Reply needed: private clarification.')).toBeNull()
  })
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
    expect(screen.queryByRole('button',{name:/Validate report|Confirm category|Assign university|Create project|Record support|Record prototype|Approve pilot|Confirm deployment|Evaluate impact|Reject report|Recall assignment/})).toBeNull()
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
    show({...detail,allowedTransitions:['PILOT']},'ADMIN');await screen.findByRole('heading',{name:'Unsafe water'});expect(screen.getByRole('button',{name:'Approve pilot'})).toBeTruthy();expect(screen.queryByRole('button',{name:'Validate report'})).toBeNull()
  })
  it('has no transition buttons for an empty allowlist',async()=>{
    show(detail,null);await screen.findByText('No lifecycle actions available.');expect(screen.queryByRole('button',{name:/Validate report|Confirm category|Assign university|Create project|Record support|Record prototype|Approve pilot|Confirm deployment|Evaluate impact|Reject report|Recall assignment/})).toBeNull()
  })
  for(const status of [403,409])it(`shows the backend ${status} message after transition failure`,async()=>{
    show({...detail,allowedTransitions:['REJECTED']});vi.spyOn(api,'transition').mockRejectedValue(new ApiError(status,{code:status===403?'FORBIDDEN':'CONFLICT',message:'Backend rejected this action'}))
    fireEvent.click(await screen.findByRole('button',{name:'Reject report'}));fireEvent.change(screen.getByLabelText('Reason (required)'),{target:{value:'Invalid report'}});fireEvent.click(screen.getByText('Submit action'))
    expect((await screen.findByRole('alert')).textContent).toContain('Backend rejected this action');expect(api.transition).toHaveBeenCalledWith('c1',expect.objectContaining({toState:'REJECTED',reason:'Invalid report'}))
  })
  it('offers draft generation when starting a project from challenge details',async()=>{
    show({...detail,status:'ASSIGNED',allowedTransitions:['PROPOSAL_CREATED']},'UNIVERSITY')
    const draft=vi.spyOn(api,'draft').mockResolvedValue({proposal:'Draft water project',draft:true,aiStatus:'GENERATED'})
    fireEvent.click(await screen.findByRole('button',{name:'Create project'}))
    fireEvent.click(screen.getByRole('button',{name:'Generate draft'}))
    await screen.findByDisplayValue('Draft water project')
    expect(draft).toHaveBeenCalledWith('c1')
  })
  for(const target of ['ASSIGNED','INDUSTRY_CONNECTED'] as Status[])it(`uses the dedicated endpoint for ${target}`,async()=>{
    show({...detail,projectId:'p1',allowedTransitions:[target]});const assign=vi.spyOn(api,'assign').mockResolvedValue(detail);const pledge=vi.spyOn(api,'pledge').mockResolvedValue({} as never)
    fireEvent.click(await screen.findByRole('button',{name:transitionLabel(target, 'SUBMITTED')}))
    if(target==='ASSIGNED')fireEvent.change(screen.getByLabelText('University ID'),{target:{value:'org1'}})
    if(target==='INDUSTRY_CONNECTED'){fireEvent.change(screen.getByLabelText('Support type'),{target:{value:'MENTORSHIP'}});fireEvent.change(screen.getByLabelText('Support description'),{target:{value:'Expert help'}})}
    fireEvent.click(screen.getByText('Submit action'));await waitFor(()=>expect(target==='ASSIGNED'?assign:pledge).toHaveBeenCalled())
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
  it('sends an exact decimal funding pledge from challenge detail',async()=>{
    show({...detail,projectId:'p1',allowedTransitions:['INDUSTRY_CONNECTED']},'INDUSTRY')
    const pledge=vi.spyOn(api,'pledge').mockResolvedValue({} as never)
    fireEvent.click(await screen.findByRole('button',{name:'Record support'}))
    fireEvent.change(screen.getByLabelText('Amount (required for funding)'),{target:{value:'99999999999999999.99'}})
    fireEvent.change(screen.getByLabelText('Currency (required for funding)'),{target:{value:'INR'}})
    fireEvent.change(screen.getByLabelText('Support description'),{target:{value:'Equipment grant'}})
    fireEvent.click(screen.getByText('Submit action'))
    await waitFor(()=>expect(pledge).toHaveBeenCalledWith('p1',expect.objectContaining({amount:'99999999999999999.99',currency:'INR'})))
  })
  for (const target of ['VALIDATED','CATEGORIZED','REJECTED','PROTOTYPE','PILOT','DEPLOYED','IMPACT_EVALUATED'] as Status[]) it(`submits and refreshes allowed ${target}`, async () => {
    show({...detail, allowedTransitions:[target]})
    const transition=vi.spyOn(api,'transition').mockResolvedValue(detail)
    fireEvent.click(await screen.findByRole('button',{name:transitionLabel(target, 'SUBMITTED')}))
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
    fireEvent.click(await screen.findByRole('button',{name:'Record support'}))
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
    fireEvent.click(await screen.findByRole('button',{name:'Record support'}))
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
