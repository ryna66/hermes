import { transitionLabel } from './challenge-options'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import type { ReactNode } from 'react'
import { api, ApiError } from './api'
import { AuthContext } from './auth-context'
import { IndustryDashboard } from './industry-pages'
import { CountChart, GovernmentAnalytics } from './government-pages'
import PledgeForm from './PledgeForm'
import { ProjectWorkspace } from './university-pages'
import type { Dashboard, Detail, Page, Project, Role, Status, SupportView } from './types'

beforeEach(() => {vi.spyOn(api,'governmentProjects').mockResolvedValue(page([]));vi.spyOn(api,'pendingFollowUps').mockResolvedValue(page([]))})
afterEach(() => vi.restoreAllMocks())
const project: Project={id:'p1',challengeId:'c1',universityId:'org1',title:'Water project',proposalText:null,impactSummary:'Safer water',status:'PROPOSAL_CREATED',team:null,milestones:[{id:'m1',title:'Survey',description:'Visit site',dueDate:'2026-12-01',status:'COMPLETED',outcome:'Survey completed',completedAt:'2026-11-16T00:00:00Z'}]}
const pledge: SupportView={id:'s1',projectId:'p1',industryOrganizationId:'i1',supportType:'FUNDING',amount:100,currency:'INR',description:'Repair support'}
const detail: Detail={id:'c1',title:'Water report',description:'Repair borewell',district:'Gumla',latitude:23,longitude:84,category:'WATER_SANITATION',affectedPeople:12,status:'PROPOSAL_CREATED',hasPhoto:false,hasAudio:false,fixedConfirmedAt:null,createdAt:'2026-11-01T00:00:00Z',aiStatus:'ENRICHED',timeline:[],allowedTransitions:['INDUSTRY_CONNECTED'],nextAction:{responsibleRole:'ADMIN',instruction:'Review the report.',deadline:null}}
const empty: Dashboard={publicStatuses:[],publicCategories:[],publicDistricts:[],byStatus:{},byCategory:{},byDistrict:{},open:0,resolved:0,rejected:0,universityParticipation:{},industryPledges:{},pledgesByType:{},fundingByCurrency:{},averageStageSeconds:{},stageSamples:{},uniqueIncidents:0,uniqueIncidentsByDistrict:{},industryNames:{}}
function page<T>(content:T[],last=true): Page<T> {return {content,last,number:0,size:20,totalElements:content.length,totalPages:last ? 1 : 2}}
function change(label: string, value: string) {fireEvent.change(screen.getByLabelText(label),{target:{value}})}
function show(element: ReactNode,role: Role='INDUSTRY',path='/industry') {
  return render(<AuthContext.Provider value={{user:{id:'u1',name:'Reader',role},loading:false,login:async()=>{},logout:()=>{}}}><MemoryRouter initialEntries={[path]}><Routes><Route path="/industry" element={element}/><Route path="/government" element={element}/><Route path="/projects/:id" element={<ProjectWorkspace/>}/></Routes></MemoryRouter></AuthContext.Provider>)
}
function form(saved=vi.fn().mockResolvedValue(undefined)) {const pledgeCall=vi.spyOn(api,'pledge').mockResolvedValue(pledge);show(<PledgeForm projectId="p1" saved={saved}/>);return {pledgeCall,saved}}
function submitPledge() {fireEvent.submit(screen.getByText('Submit pledge').closest('form')!)}

describe('pledge form',() => {
  it('preserves exact decimal funding input and focuses saved feedback',async()=>{
    const {pledgeCall}=form();change('Support description','Equipment grant');change('Amount','99999999999999999.99');change('Currency','INR');submitPledge()
    await screen.findByText('Your pledge was recorded.')
    expect(pledgeCall).toHaveBeenCalledWith('p1',expect.objectContaining({amount:'99999999999999999.99',currency:'INR'}))
    await waitFor(() => expect(screen.getByRole('status').closest('[tabindex="-1"]')).toBe(document.activeElement))
  })
  it('validates paired non-funding measures and clears them after saving',async()=>{
    const {pledgeCall}=form();change('Support type','MENTORSHIP');change('Support description','Water sampling training');change('Promised quantity','12.25');submitPledge()
    await screen.findByText(/Enter a positive promised quantity/);expect(pledgeCall).not.toHaveBeenCalled()
    change('Unit',' hours ');submitPledge();await screen.findByText('Your pledge was recorded.')
    expect(pledgeCall).toHaveBeenCalledWith('p1',expect.objectContaining({quantity:'12.25',unit:'hours'}))
    expect(screen.getByLabelText('Promised quantity')).toHaveProperty('value','');expect(screen.getByLabelText('Unit')).toHaveProperty('value','')
  })
  it('requires a description and shows only the requested support types',async() => {
    const {pledgeCall}=form();expect(screen.getAllByRole('option').map(o => o.textContent)).toEqual(['Funding','In-kind support','Mentorship'])
    change('Support description','   ');submitPledge();await screen.findByText('A support description is required.');expect(pledgeCall).not.toHaveBeenCalled()
  })
  it.each([['','INR'],['100',''],['0','INR'],['-1','INR'],['1.001','INR'],['10','inr'],['10','AB']])('rejects invalid funding amount %s and currency %s',async(amount,currency) => {
    const {pledgeCall}=form();expect(screen.getByLabelText('Amount')).toHaveProperty('required',true);expect(screen.getByLabelText('Currency')).toHaveProperty('required',true)
    change('Support description','Repair support');change('Amount',amount);change('Currency',currency);submitPledge()
    await screen.findByText(/Funding requires a positive amount/);expect(pledgeCall).not.toHaveBeenCalled()
  })
  it('submits funding and refreshes after success',async() => {
    const {pledgeCall,saved}=form();change('Support description',' Repair support ');change('Amount','123.45');change('Currency','INR');submitPledge()
    await screen.findByText('Your pledge was recorded.');expect(pledgeCall).toHaveBeenCalledWith('p1',expect.objectContaining({supportType:'FUNDING',amount:'123.45',currency:'INR',description:'Repair support',submissionKey:expect.any(String)}));expect(saved).toHaveBeenCalledOnce();expect(screen.getByLabelText('Amount')).toHaveProperty('value','')
  })
  it.each(['IN_KIND','MENTORSHIP'])('omits funding fields after switching to %s',async supportType => {
    const {pledgeCall}=form();change('Amount','100');change('Currency','INR');change('Support type',supportType);expect(screen.queryByLabelText('Amount')).toBeNull();change('Support description','Research support');submitPledge()
    await screen.findByText('Your pledge was recorded.');expect(pledgeCall).toHaveBeenCalledWith('p1',expect.objectContaining({supportType,description:'Research support',submissionKey:expect.any(String)}))
  })
  it('preserves fields on backend errors and distinguishes post-save refresh errors',async() => {
    const saved=vi.fn().mockRejectedValue(new Error('Offline'));const {pledgeCall}=form(saved);pledgeCall.mockRejectedValueOnce(new ApiError(409,{message:'Project is unavailable'}))
    change('Support type','MENTORSHIP');change('Support description','Research support');submitPledge();await screen.findByText('Project is unavailable');expect(screen.getByLabelText('Support description')).toHaveProperty('value','Research support')
    const firstKey=pledgeCall.mock.calls[0][1].submissionKey
    submitPledge();await screen.findByText(/Pledge recorded, but the project could not be refreshed/);expect(pledgeCall).toHaveBeenCalledTimes(2);expect(pledgeCall.mock.calls[1][1].submissionKey).toBe(firstKey);expect(screen.getByLabelText('Support description')).toHaveProperty('value','')
    change('Support description','Another pledge');submitPledge();await waitFor(()=>expect(pledgeCall).toHaveBeenCalledTimes(3));expect(pledgeCall.mock.calls[2][1].submissionKey).not.toBe(firstKey)
  })
})
describe('industry pages',() => {
  it('pages pending government reports, links to review and removes reviewed rows on refresh',async()=>{
    vi.spyOn(api,'analytics').mockResolvedValue(empty)
    const queue=vi.mocked(api.pendingFollowUps).mockResolvedValueOnce(page([{id:'f1',challengeId:'c1',title:'Recurring leak',district:'Gumla',reportedAt:'2026-11-25T12:00:00Z'}],false))
    show(<GovernmentAnalytics/>,'GOVERNMENT','/government')
    const link=await screen.findByRole('link',{name:'Recurring leak'});expect(link.getAttribute('href')).toBe('/challenges/c1')
    queue.mockResolvedValueOnce({...page([{id:'f2',challengeId:'c2',title:'Broken again',district:'Ranchi',reportedAt:'2026-11-25T12:01:00Z'}]),number:1})
    fireEvent.click(screen.getByRole('button',{name:'Next pending reports'}));await screen.findByRole('link',{name:'Broken again'});expect(queue).toHaveBeenLastCalledWith(1,undefined)
    queue.mockResolvedValue({...page([]),number:1});fireEvent.click(screen.getByRole('button',{name:'Refresh issue reports'}))
    await screen.findByText('No issue reports awaiting review.');expect(screen.queryByRole('link',{name:'Broken again'})).toBeNull()
    expect(screen.getByText(/This lifecycle count can include later citizen concerns/)).toBeTruthy()
  })
  it('keeps government analytics readable when the pending queue fails and offers retry',async()=>{
    vi.spyOn(api,'analytics').mockResolvedValue(empty);const queue=vi.mocked(api.pendingFollowUps).mockRejectedValueOnce(new Error('Queue unavailable'))
    show(<GovernmentAnalytics/>,'GOVERNMENT','/government');await screen.findByText('Queue unavailable');expect(await screen.findByRole('table',{name:'Report totals and outcomes'})).toBeTruthy()
    queue.mockResolvedValue(page([]));fireEvent.click(screen.getByRole('button',{name:'Refresh issue reports'}));await screen.findByText('No issue reports awaiting review.')
  })
  it('separates first-pledge and already-supported projects with details and own pledges',async() => {
    vi.spyOn(api,'industryProjects').mockResolvedValue(page([project,{...project,id:'p2',title:'Supported project',status:'INDUSTRY_CONNECTED'}]));vi.spyOn(api,'industryPledges').mockResolvedValue(page([pledge]));show(<IndustryDashboard/>)
    const ready=await screen.findByRole('link',{name:'Water project'});expect(ready.getAttribute('href')).toBe('/projects/p1');expect(screen.getByRole('link',{name:'Supported project'}).getAttribute('href')).toBe('/projects/p2')
    const own=await screen.findByRole('region',{name:"Your organization's pledges"});expect(await within(own).findByText('Repair support')).toBeTruthy();expect(within(own).getByText('Pledged amount: 100 INR')).toBeTruthy();expect(within(own).getByRole('link').getAttribute('href')).toBe('/projects/p1')
  })
  it('preserves a delivery in review when refreshing the same pledge',async()=>{
    const fulfillment={...pledge,unit:'INR',promised:'100',delivered:'0',received:'0',remaining:'100'}
    vi.spyOn(api,'industryProjects').mockResolvedValue(page([]))
    vi.spyOn(api,'industryPledges').mockResolvedValueOnce(page([{...pledge,fulfillment}]))
      .mockResolvedValue(page([{...pledge,fulfillment:{...fulfillment,delivered:'30',remaining:'70'}}]))
    show(<IndustryDashboard/>)
    await screen.findByLabelText('Delivered increment')
    change('Delivered increment','80')
    fireEvent.click(screen.getByText('Review entry'))
    fireEvent.click(screen.getByText('Refresh pledges'))
    await screen.findByRole('row',{name:'Still to deliver 70 INR'})
    expect(screen.getByLabelText('Delivered increment')).toHaveProperty('value','80')
    expect(screen.getByText('Confirm entry')).toHaveProperty('disabled',true)
  })
  it('paginates projects and pledges independently',async() => {
    const projects=vi.spyOn(api,'industryProjects').mockResolvedValue(page([project],false));const pledges=vi.spyOn(api,'industryPledges').mockResolvedValue(page([pledge],false));show(<IndustryDashboard/>);await screen.findByText('Next projects');await screen.findByText('Next pledges')
    fireEvent.click(screen.getByText('Next projects'));await waitFor(() => expect(projects).toHaveBeenLastCalledWith({page:1,size:20}));expect(pledges).toHaveBeenCalledOnce()
    fireEvent.click(screen.getByText('Next pledges'));await waitFor(() => expect(pledges).toHaveBeenLastCalledWith({page:1,size:20}))
  })
  it('shows independent load errors and retries',async() => {
    const projects=vi.spyOn(api,'industryProjects').mockRejectedValueOnce(new ApiError(503,{message:'Discovery unavailable'})).mockResolvedValue(page([]));vi.spyOn(api,'industryPledges').mockResolvedValue(page([]));show(<IndustryDashboard/>);await screen.findByText('Discovery unavailable');await screen.findByText('No pledges have been recorded.')
    fireEvent.click(screen.getByText('Refresh projects'));await screen.findByText('0 projects available for support',{exact:false});expect(projects).toHaveBeenCalledTimes(2)
  })
  it('shows industry-facing project fields, permits additional pledges and refreshes status',async() => {
    const load=vi.spyOn(api,'project').mockResolvedValue({...project,status:'INDUSTRY_CONNECTED'});vi.spyOn(api,'challenge').mockResolvedValue({...detail,status:'INDUSTRY_CONNECTED',allowedTransitions:[]});const post=vi.spyOn(api,'pledge').mockResolvedValue(pledge)
    show(<IndustryDashboard/>,'INDUSTRY','/projects/p1');await screen.findByText('Safer water',{exact:false});expect(screen.getByText('Survey completed',{exact:false})).toBeTruthy();expect(screen.queryByRole('heading',{name:'Proposal'})).toBeNull();expect(screen.queryByText('Save team')).toBeNull()
    change('Support type','MENTORSHIP');change('Support description','Research support');submitPledge();await screen.findByText('Your pledge was recorded.');expect(post).toHaveBeenCalledWith('p1',expect.objectContaining({supportType:'MENTORSHIP',description:'Research support',submissionKey:expect.any(String)}));await waitFor(() => expect(load).toHaveBeenCalledTimes(2))
  })
})
describe('government analytics',() => {
  it('returns to pending issues when another reviewer empties the last page',async()=>{
    const issue={id:'i1',challengeId:'c1',title:'Broken tap',district:'Gumla',reportedAt:'2026-12-01T00:00:00Z'}
    vi.spyOn(api,'analytics').mockResolvedValue(empty)
    const pending=vi.mocked(api.pendingFollowUps).mockResolvedValueOnce(page([issue],false))
      .mockResolvedValueOnce({...page([]),number:1}).mockResolvedValue(page([issue]))
    show(<GovernmentAnalytics/>,'GOVERNMENT','/government')
    fireEvent.click(await screen.findByText('Next pending reports'))
    await waitFor(()=>expect(pending.mock.calls.map(([n])=>n)).toEqual([0,1,0]))
    await screen.findByText('Broken tap')
  })
  it('rounds long duration averages while retaining zero, missing values and sample counts',async()=>{
    vi.spyOn(api,'analytics').mockResolvedValue({...empty,averageStageSeconds:{SUBMITTED:12.3456789,VALIDATED:0},stageSamples:{SUBMITTED:3,VALIDATED:2,CATEGORIZED:1}})
    show(<GovernmentAnalytics/>,'GOVERNMENT','/government')
    const outcomes=await screen.findByRole('table',{name:'Completed lifecycle stage visits'})
    expect(within(outcomes).getByRole('row',{name:'Submitted 12.35 3'})).toBeTruthy()
    expect(within(outcomes).getByRole('row',{name:'Validated 0 2'})).toBeTruthy()
    expect(within(outcomes).getByRole('row',{name:'Categorized — 1'})).toBeTruthy()
  })
  it('puts pending review and project outcomes before analytics and keeps funding currencies separate',async()=>{
    vi.spyOn(api,'analytics').mockResolvedValue({...empty,fundingByCurrency:{INR:123.45,USD:67.89}})
    show(<GovernmentAnalytics/>,'GOVERNMENT','/government')
    const funding=await screen.findByRole('table',{name:'Funding by currency'})
    expect(within(funding).getByRole('row',{name:'INR 123.45'})).toBeTruthy();expect(within(funding).getByRole('row',{name:'USD 67.89'})).toBeTruthy()
    const headings=screen.getAllByRole('heading',{level:2}).map(h=>h.textContent)
    expect(headings.slice(0,3)).toEqual(['Issue reports awaiting government review','Project outcomes','Report analytics'])
    expect(within(screen.getByRole('table',{name:'Districts by report count'})).getByRole('columnheader',{name:'Reports'})).toBeTruthy()
    expect(within(screen.getByRole('table',{name:'Unique incidents by district'})).getByRole('columnheader',{name:'Unique incidents'})).toBeTruthy()
  })
  it('renders actual Recharts status and category charts with empty data',async() => {
    vi.spyOn(api,'analytics').mockResolvedValue(empty);const {container}=show(<GovernmentAnalytics/>,'GOVERNMENT','/government')
    await screen.findByRole('figure',{name:'Reports by status chart'});expect(screen.getByRole('figure',{name:'Reports by category chart'})).toBeTruthy();expect(screen.getAllByText('No chart data available.')).toHaveLength(2)
    await waitFor(() => expect(container.querySelectorAll('svg.recharts-surface')).toHaveLength(2));expect(screen.getByText('No completed stage visits.')).toBeTruthy()
  })
  it('renders charts with zero-valued data',() => {
    const {container}=render(<CountChart title="Zero chart" counts={{SUBMITTED:0,VALIDATED:0}}/>);expect(screen.getByRole('figure',{name:'Zero chart'})).toBeTruthy();expect(container.querySelector('svg')).toBeTruthy()
  })
  it('renders counts, sorted districts, global unique incidents and outcome samples',async() => {
    vi.spyOn(api,'analytics').mockResolvedValue({...empty,publicStatuses:['DEPLOYED'],publicCategories:['UNCATEGORIZED'],publicDistricts:['Ranchi'],byStatus:{SUBMITTED:3,DEPLOYED:2},byCategory:{HEALTH:4,UNCATEGORIZED:1},uniqueIncidentsByDistrict:{Gumla:1,Ranchi:3},industryNames:{i1:"Pilot partner"},byDistrict:{Gumla:1,Ranchi:4},uniqueIncidents:4,open:3,resolved:2,universityParticipation:{org1:2},industryPledges:{i1:1},pledgesByType:{FUNDING:1},fundingByCurrency:{INR:100},averageStageSeconds:{SUBMITTED:12.5},stageSamples:{SUBMITTED:2}})
    show(<GovernmentAnalytics/>,'GOVERNMENT','/government');const districts=await screen.findByRole('table',{name:'Districts by report count'});const rows=within(districts).getAllByRole('row');expect(rows[1].textContent).toBe('Ranchi4');expect(rows[2].textContent).toBe('Gumla1')
    expect(within(districts).getByRole('link',{name:'Ranchi'}).getAttribute('href')).toBe('/explore?district=Ranchi');expect(screen.getByRole('table',{name:'Unique incidents by district'}).textContent).toContain('Ranchi3');expect(screen.getByText('Pilot partner')).toBeTruthy();expect(screen.getByRole('link',{name:'Uncategorized'}).getAttribute('href')).toBe('/explore?category=UNCATEGORIZED')
    expect(screen.getByText(/Links open only public reports/)).toBeTruthy()
    expect(screen.getByRole('link',{name:'Deployed'}).getAttribute('href')).toBe('/explore?status=DEPLOYED')
    for (const name of ['Submitted','Health','Gumla']) expect(screen.queryByRole('link',{name})).toBeNull()
    const totals=screen.getByRole('table',{name:'Report totals and outcomes'});expect(within(totals).getByText('Unique incidents').closest('tr')?.textContent).toBe('Unique incidents4');expect(within(totals).getByText('Total reports').closest('tr')?.textContent).toBe('Total reports5')
    expect(screen.getByRole('table',{name:'Completed lifecycle stage visits'}).textContent).toContain('Submitted12.52');expect(screen.getByRole('table',{name:'Funding by currency'}).textContent).toContain('INR100')
    expect(screen.getByRole('link',{name:'org1'}).getAttribute('href')).toBe('/universities/org1/departments')
  })
  it('retries analytics failures and resolves project drill-down links',async() => {
    const analytics=vi.spyOn(api,'analytics').mockRejectedValueOnce(new ApiError(503,{message:'Analytics unavailable'})).mockResolvedValue(empty);const lookup=vi.mocked(api.governmentProjects).mockResolvedValueOnce(page([],false)).mockResolvedValue(page([project]));show(<GovernmentAnalytics/>,'GOVERNMENT','/government')
    await screen.findByText('Analytics unavailable');fireEvent.click(screen.getByText('Refresh analytics'));await screen.findByRole('table',{name:'Report totals and outcomes'});expect(analytics).toHaveBeenCalledTimes(2)
    fireEvent.click(screen.getByRole('button',{name:'Next projects'}));expect((await screen.findByRole('link',{name:'Open Water project'})).getAttribute('href')).toBe('/projects/p1');expect(lookup).toHaveBeenCalledWith(1,undefined)
  })
  it.each(['PILOT','DEPLOYED','IMPACT_EVALUATED'] as Status[])('runs only the allowed %s action from a project page',async target => {
    const load=vi.spyOn(api,'project').mockResolvedValue({...project,status:'PROTOTYPE',proposalText:'Research proposal'});const challenge=vi.spyOn(api,'challenge').mockResolvedValue({...detail,allowedTransitions:[target]});const transition=vi.spyOn(api,'transition').mockResolvedValue({...detail,status:target})
    show(<GovernmentAnalytics/>,'GOVERNMENT','/projects/p1');fireEvent.click(await screen.findByText(transitionLabel(target, 'SUBMITTED')));expect(screen.getAllByRole('button',{name:/Validate report|Confirm category|Assign university|Create project|Record support|Record prototype|Approve pilot|Confirm deployment|Evaluate impact|Reject report|Recall assignment/})).toHaveLength(1);expect(screen.queryByText('Submit pledge')).toBeNull()
    if(target==='IMPACT_EVALUATED') change('Impact summary','Measured safer water');else change('Reason (required)','Verified field evidence')
    challenge.mockResolvedValue({...detail,status:target,allowedTransitions:[]});load.mockResolvedValue({...project,status:target});fireEvent.click(screen.getByText('Submit action'));await screen.findByText('No lifecycle actions available.')
    expect(transition).toHaveBeenCalledWith('c1',expect.objectContaining(target==='IMPACT_EVALUATED' ? {toState:target,impactSummary:'Measured safer water'} : {toState:target,reason:'Verified field evidence'}))
  })
  it('displays backend transition conflicts',async() => {
    vi.spyOn(api,'project').mockResolvedValue(project);vi.spyOn(api,'challenge').mockResolvedValue({...detail,allowedTransitions:['PILOT']});vi.spyOn(api,'transition').mockRejectedValue(new ApiError(409,{message:'Project state changed'}));show(<GovernmentAnalytics/>,'GOVERNMENT','/projects/p1')
    fireEvent.click(await screen.findByText('Approve pilot'));change('Reason (required)','Verified field evidence');fireEvent.click(screen.getByText('Submit action'));await screen.findByText('Project state changed')
  })
})

describe('19a error and null contracts',()=>{
  it('preserves the backend message when refresh fails after a successful pledge',async()=>{
    form(vi.fn().mockRejectedValue(new ApiError(403,{code:'FORBIDDEN',message:'Organization access denied'})))
    change('Support type','MENTORSHIP');change('Support description','Expert help');submitPledge()
    expect((await screen.findByRole('alert')).textContent).toContain('Organization access denied')
    expect(screen.getByRole('status').textContent).toContain('Pledge recorded, but the project could not be refreshed')
  })
  it('renders empty discovery and own pledge pages',async()=>{
    vi.spyOn(api,'industryProjects').mockResolvedValue(page([]));vi.spyOn(api,'industryPledges').mockResolvedValue(page([]))
    show(<IndustryDashboard/>);await screen.findByText('No pledges have been recorded.');expect(screen.getByText('No projects on this page.')).toBeTruthy()
  })
  it('renders a project with nullable proposal, impact, team and milestone outcome/completion',async()=>{
    vi.spyOn(api,'project').mockResolvedValue({...project,proposalText:null,impactSummary:null,team:null,milestones:[{...project.milestones[0],status:'PENDING',outcome:null,completedAt:null}]})
    vi.spyOn(api,'challenge').mockResolvedValue({...detail,allowedTransitions:[]})
    show(<ProjectWorkspace/>,'GOVERNMENT','/projects/p1');await screen.findByText('No team information.')
    expect(screen.getByText('No impact summary recorded.')).toBeTruthy();expect(screen.getByText('Outcome',{selector:'dt'}).nextElementSibling).toHaveProperty('textContent','Not recorded')
  })
  it('renders non-funding pledge fields that are null',async()=>{
    vi.spyOn(api,'industryProjects').mockResolvedValue(page([]));vi.spyOn(api,'industryPledges').mockResolvedValue(page([{...pledge,supportType:'MENTORSHIP',amount:null,currency:null}]))
    show(<IndustryDashboard/>);await screen.findByText('Support type: mentorship');expect(screen.getByText('Pledged amount: Not specified')).toBeTruthy()
  })
})
