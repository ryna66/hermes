import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { api, ApiError } from './api'
import { AuthContext } from './auth-context'
import { DepartmentProfile, ProjectWorkspace, UniversityInbox } from './university-pages'
import type { Detail, Inbox, Page, Project, Role } from './types'
afterEach(() => vi.restoreAllMocks())
const item: Inbox={hasAudio:true,id:'c1',title:'Water report',description:'Repair borewell',status:'ASSIGNED',category:'WATER_SANITATION',assignmentResponse:'PENDING',responseDeadline:'2026-11-20T00:00:00Z',overdue:false,projectId:null,nextAction:{responsibleRole:'UNIVERSITY',instruction:'The assigned university should accept or decline the assignment.',deadline:'2026-11-20T00:00:00Z'}}
const project: Project={id:'p1',challengeId:'c1',universityId:'org1',title:'Water project',proposalText:'Survey and repair',impactSummary:null,status:'INDUSTRY_CONNECTED',team:{id:'t1',name:'Water team',members:[]},milestones:[]}
const detail: Detail={...item,projectId:project.id,district:'Gumla',latitude:23,longitude:84,affectedPeople:12,hasPhoto:false,hasAudio:false,fixedConfirmedAt:null,createdAt:'2026-11-01T00:00:00Z',aiStatus:'ENRICHED',timeline:[],allowedTransitions:['PROTOTYPE']}
function page<T>(content:T[],last=true): Page<T> {return {content,last,number:0,size:20,totalElements:content.length,totalPages:last ? 1 : 2}}
function show(path='/university/inbox',role: Role | null='UNIVERSITY') {
  render(<AuthContext.Provider value={{user:role ? {id:'u1',name:'University user',role,organizationId:'org1'} : null,loading:false,login:async()=>{},logout:()=>{}}}><MemoryRouter initialEntries={[path]}><Routes><Route path="/university/inbox" element={<UniversityInbox/>}/><Route path="/universities/:id/departments" element={<DepartmentProfile/>}/><Route path="/projects/:id" element={<ProjectWorkspace/>}/></Routes></MemoryRouter></AuthContext.Provider>)
}
function change(label: string, value: string) {fireEvent.change(screen.getByLabelText(label),{target:{value}})}
function workspace(role: Role='UNIVERSITY',p=project) {vi.spyOn(api,'project').mockResolvedValue(p);vi.spyOn(api,'challenge').mockResolvedValue(detail);show('/projects/p1',role)}
describe('university inbox',() => {
  it('explains an expired pending response and disables university acceptance',async()=>{
    vi.spyOn(api,'inbox').mockResolvedValue(page([{...item,overdue:true,nextAction:{responsibleRole:'ADMIN',instruction:'The response deadline passed; review and recall or reassign the assignment.',deadline:item.responseDeadline}}]))
    show();expect(await screen.findByText('The response deadline passed; review and recall or reassign the assignment.')).toBeTruthy()
    expect(screen.getByText('Responsible role: ADMIN')).toBeTruthy()
    expect(screen.getByRole('button',{name:'Accept assignment'}).closest('fieldset')).toHaveProperty('disabled',true)
    expect(screen.getByText(/Action deadline:/).querySelector('time')?.dateTime).toBe(item.responseDeadline)
  })
  it('offers proposal preparation for an accepted assignment past its response deadline',async()=>{
    vi.spyOn(api,'inbox').mockResolvedValue(page([{...item,assignmentResponse:'ACCEPTED',nextAction:{responsibleRole:'UNIVERSITY',instruction:'Prepare and review the proposal, then save it to create the project.',deadline:null}}]))
    show();await screen.findByRole('button',{name:'Create project'})
    expect(screen.getByText('Prepare and review the proposal, then save it to create the project.')).toBeTruthy()
    expect(screen.queryByText(/Action deadline:/)).toBeNull()
    expect(screen.queryByRole('button',{name:'Accept assignment'})).toBeNull()
  })
  it('requires a nonblank decline reason and refreshes after declining',async() => {
    const inbox=vi.spyOn(api,'inbox').mockResolvedValue(page([item]));const respond=vi.spyOn(api,'respond').mockResolvedValue(detail);show()
    await screen.findByText('Decline assignment');const form=screen.getByText('Decline assignment').closest('form')!
    expect(screen.getByLabelText('Decline reason')).toHaveProperty('required',true)
    fireEvent.submit(form);await screen.findByText('A decline reason is required.');expect(respond).not.toHaveBeenCalled()
    change('Decline reason','   ');fireEvent.submit(form);expect(respond).not.toHaveBeenCalled()
    inbox.mockResolvedValue(page([]));change('Decline reason',' Outside expertise ');fireEvent.submit(form)
    await screen.findByText('No assignments match this response filter.');expect(respond).toHaveBeenCalledWith('c1','DECLINED','Outside expertise');expect(inbox).toHaveBeenCalledTimes(2)
  })
  it('keeps an in-progress proposal when responding to a different assignment',async()=>{
    const accepted:Inbox={...item,id:'c2',assignmentResponse:'ACCEPTED'}
    let finish!: (result:Page<Inbox>)=>void
    vi.spyOn(api,'inbox').mockResolvedValueOnce(page([accepted,item])).mockImplementation(()=>new Promise(resolve=>{finish=resolve}))
    vi.spyOn(api,'respond').mockResolvedValue(detail)
    show()
    await screen.findByText('Accept assignment')
    change('Project title','Test borewell')
    change('Proposal text','Working notes')
    change('Decline reason','Already assigned elsewhere')
    fireEvent.click(screen.getByText('Decline assignment'))
    await screen.findByText('Your assignment was declined.')
    finish(page([accepted]))
    await screen.findByRole('button',{name:'Create project'})
    await waitFor(()=>expect(screen.queryByText('Decline assignment')).toBeNull())
    expect(screen.getByLabelText('Project title')).toHaveProperty('value','Test borewell')
    expect(screen.getByLabelText('Proposal text')).toHaveProperty('value','Working notes')
  })
  it('accepts assignments and exposes proposal creation',async() => {
    let accepted=false
    vi.spyOn(api,'inbox').mockImplementation(({assignmentResponse}={})=>Promise.resolve(page(accepted
      ? assignmentResponse==='PENDING' ? [] : [{...item,assignmentResponse:'ACCEPTED',nextAction:{responsibleRole:'UNIVERSITY',instruction:'Prepare and review the proposal, then save it to create the project.',deadline:null}}]
      : [item])))
    const respond=vi.spyOn(api,'respond').mockImplementation(async()=>{accepted=true;return detail});show();await screen.findByText('Accept assignment')
    expect(screen.getByText(item.nextAction.instruction)).toBeTruthy()
    fireEvent.click(screen.getByText('Accept assignment'))
    await screen.findByRole('button',{name:'Generate draft'})
    await screen.findByText('Create project');expect(screen.getByText('Prepare and review the proposal, then save it to create the project.')).toBeTruthy();expect(screen.getByText('Accepted',{selector:'dd'})).toBeTruthy();expect(screen.queryByText(item.nextAction.instruction)).toBeNull();expect(respond).toHaveBeenCalledWith('c1','ACCEPTED',undefined)
    await waitFor(() => expect(screen.getByText('Your assignment was accepted.').closest('.editor-feedback')).toBe(document.activeElement))
  })
  it('can open accepted work from Pending even while the earlier refresh is still running',async() => {
    let pendingCalls=0;let finishPending:((result:Page<Inbox>)=>void)|undefined
    vi.spyOn(api,'inbox').mockImplementation(({assignmentResponse}={}) => {
      if(assignmentResponse==='ACCEPTED')return Promise.resolve(page([{...item,assignmentResponse:'ACCEPTED'}]))
      if(assignmentResponse!=='PENDING')return Promise.resolve(page([]))
      if(++pendingCalls===1)return Promise.resolve(page([item]))
      return new Promise(resolve => {finishPending=resolve})
    })
    vi.spyOn(api,'respond').mockResolvedValue(detail);show()
    change('Assignment response','PENDING')
    fireEvent.click(await screen.findByText('Accept assignment'))
    await waitFor(()=>expect(finishPending).toBeDefined())
    fireEvent.click(screen.getByRole('button',{name:'View accepted assignments'}))
    await screen.findByRole('button',{name:'Create project'})
    finishPending?.(page([item]))
    await waitFor(()=>expect(screen.queryByText('Pending',{selector:'dd'})).toBeNull())
    expect(screen.getByRole('button',{name:'Create project'})).toBeTruthy()
  })
  it('sends response filters and pagination and marks overdue assignments',async() => {
    const inbox=vi.spyOn(api,'inbox').mockResolvedValue(page([{...item,overdue:true}],false));show()
    change('Assignment response','PENDING')
    await screen.findByText('Overdue');expect(screen.getByText('Accept assignment').closest('fieldset')).toHaveProperty('disabled',true)
    expect(screen.getByText(/Response deadline:/).querySelector('time')?.dateTime).toBe(item.responseDeadline)
    fireEvent.click(screen.getByText('Next'));await waitFor(() => expect(inbox).toHaveBeenLastCalledWith({assignmentResponse:'PENDING',page:1,size:20}))
    expect(screen.queryByRole('option',{name:'Declined'})).toBeNull()
    change('Assignment response','ACCEPTED')
    await waitFor(() => expect(inbox).toHaveBeenLastCalledWith({assignmentResponse:'ACCEPTED',page:0,size:20}))
  })
  it.each(['GENERATED','TEMPLATE_FALLBACK'])('labels a %s proposal as a draft even if the draft flag is false',async aiStatus => {
    vi.spyOn(api,'inbox').mockResolvedValue(page([{...item,assignmentResponse:'ACCEPTED'}]));const draft=vi.spyOn(api,'draft').mockResolvedValue({proposal:'Generated survey proposal',draft:false,aiStatus});const create=vi.spyOn(api,'createProject').mockResolvedValue(project)
    vi.spyOn(api,'project').mockResolvedValue(project);vi.spyOn(api,'challenge').mockResolvedValue(detail);show()
    fireEvent.click(await screen.findByText('Generate draft'));await screen.findByText(/DRAFT — the team must review and edit/)
    await waitFor(() => expect(screen.getByLabelText('Proposal text')).toBe(document.activeElement))
    expect(screen.getByLabelText('Proposal text')).toHaveProperty('value','Generated survey proposal');expect(draft).toHaveBeenCalledWith('c1')
    change('Project title',' Water project ');change('Team name',' Water team ');change('Proposal text','Reviewed survey proposal');fireEvent.click(screen.getByText('Create project'))
    await screen.findByRole('heading',{name:'Project workspace'});expect(create).toHaveBeenCalledWith('c1',{title:'Water project',teamName:'Water team',proposalText:'Reviewed survey proposal'})
  })
  it('preserves typed proposal on draft failure',async() => {
    vi.spyOn(api,'inbox').mockResolvedValue(page([{...item,assignmentResponse:'ACCEPTED'}]));vi.spyOn(api,'draft').mockRejectedValue(new ApiError(409,{message:'Accepted assignment required'}));show()
    await screen.findByText('Generate draft');change('Proposal text','Team text');fireEvent.click(screen.getByText('Generate draft'));await screen.findByText('Accepted assignment required');expect(screen.getByLabelText('Proposal text')).toHaveProperty('value','Team text')
  })
  it('shows backend acceptance errors',async() => {
    vi.spyOn(api,'inbox').mockResolvedValue(page([item]));vi.spyOn(api,'respond').mockRejectedValue(new ApiError(409,{message:'Response deadline has passed'}));show()
    fireEvent.click(await screen.findByText('Accept assignment'));await screen.findByText('Response deadline has passed')
  })
  it('keeps the API assignment order with labelled response states and deadlines',async()=>{
    vi.spyOn(api,'inbox').mockResolvedValue(page([{...item,id:'second',title:'First returned by API'},{...item,id:'first',title:'Second returned by API',assignmentResponse:'DECLINED'}]))
    show();await screen.findByText('Second returned by API')
    const rows=screen.getAllByRole('article')
    expect(rows.map(row=>within(row).getByRole('heading',{level:2}).textContent)).toEqual(['First returned by API','Second returned by API'])
    expect(within(rows[1]).getByText('Declined',{selector:'dd'})).toBeTruthy()
    expect(within(rows[1]).queryByRole('button',{name:'Accept assignment'})).toBeNull()
  })
})
describe('department profiles',() => {
  const faculty=[{id:'f1',name:'Dr Water',expertiseTags:['water'],bio:'Researcher',email:'private@example.test'},{id:'f2',name:'Dr Health',expertiseTags:['health'],bio:'Teacher',email:''}]
  it('discards a new department on cancel and preserves existing faculty', async () => {
    vi.spyOn(api,'ownDepartments').mockResolvedValue({Engineering:faculty})
    const save=vi.spyOn(api,'replaceFaculty')
    show('/universities/org1/departments')
    await screen.findByText('Dr Water')
    for (const name of ['Medicine','Engineering']) {
      change('New department name',name)
      fireEvent.click(screen.getByText('Add department faculty'))
      expect(screen.getByText(`Edit ${name}`)).toBeTruthy()
      fireEvent.click(screen.getByText('Cancel'))
      expect(screen.queryByText('Medicine')).toBeNull()
      expect(screen.getByText('Dr Water')).toBeTruthy()
    }
    expect(save).not.toHaveBeenCalled()
  })
  it('shows public grouped faculty without editing controls',async() => {
    const departments=vi.spyOn(api,'departments').mockResolvedValue({Engineering:faculty});show('/universities/org1/departments',null)
    await screen.findByText('Dr Water');expect(departments).toHaveBeenCalledWith('org1');expect(screen.queryByText('Edit my Engineering faculty')).toBeNull()
  })
  it('keeps another university read-only',async () => {
    const own=vi.spyOn(api,'ownDepartments')
    vi.spyOn(api,'departments').mockResolvedValue({Engineering:faculty});show('/universities/foreign/departments')
    await screen.findByText('Dr Water');expect(own).not.toHaveBeenCalled()
    expect(screen.queryByText('Edit my Engineering faculty')).toBeNull()
    expect(screen.getByText('My departments').getAttribute('href')).toBe('/universities/org1/departments')
  })
  it('displays the 409 referenced-faculty message and retains the editor',async() => {
    vi.spyOn(api,'ownDepartments').mockResolvedValue({Engineering:faculty});const replace=vi.spyOn(api,'replaceFaculty').mockRejectedValue(new ApiError(409,{code:'CONFLICT',message:'Referenced faculty cannot be deleted: Dr Water'}));show('/universities/org1/departments')
    fireEvent.click(await screen.findByText('Edit my Engineering faculty'));fireEvent.click(screen.getByText('Remove Dr Water'));fireEvent.click(screen.getByRole('checkbox'));fireEvent.click(screen.getByText('Save faculty'))
    await screen.findByText('Referenced faculty cannot be deleted: Dr Water');expect(screen.getByText('CONFLICT (409)')).toBeTruthy();expect(screen.getByText('Save faculty')).toBeTruthy();expect(replace).toHaveBeenCalledWith('Engineering',[faculty[1]])
  })
  it('preserves IDs, saves new faculty and refreshes',async() => {
    const departments=vi.spyOn(api,'ownDepartments').mockResolvedValue({Engineering:[faculty[0]]});const replace=vi.spyOn(api,'replaceFaculty').mockResolvedValue(faculty);show('/universities/org1/departments')
    fireEvent.click(await screen.findByText('Edit my Engineering faculty'));fireEvent.click(screen.getByText('Add faculty'));fireEvent.change(screen.getAllByLabelText('Name')[1],{target:{value:' New Faculty '}});fireEvent.click(screen.getByRole('checkbox'));fireEvent.click(screen.getByText('Save faculty'))
    await screen.findByText('Your faculty changes were saved.');expect(replace).toHaveBeenCalledWith('Engineering',[faculty[0],{name:'New Faculty',expertiseTags:[],bio:''}]);await waitFor(() => expect(departments).toHaveBeenCalledTimes(2))
  })
})
describe('project workspace',() => {
  it('shows industry responsibility after creating a proposal and keeps university editors',async()=>{
    vi.spyOn(api,'project').mockResolvedValue({...project,status:'PROPOSAL_CREATED'})
    vi.spyOn(api,'challenge').mockResolvedValue({...detail,status:'PROPOSAL_CREATED',allowedTransitions:[],nextAction:{responsibleRole:'INDUSTRY',instruction:'Review the project and record support; the first valid pledge advances the workflow.',deadline:null}})
    show('/projects/p1');await screen.findByText('Responsible role: INDUSTRY')
    expect(screen.getByRole('button',{name:'Save proposal'})).toBeTruthy()
    expect(screen.queryByRole('button',{name:'Submit pledge'})).toBeNull()
  })
  it('omits stale guidance after a successful milestone save whose lifecycle refresh fails',async()=>{
    const milestone={id:'m1',title:'Survey',description:'Visit site',dueDate:'2026-12-01',status:'PENDING' as const,outcome:null,completedAt:null}
    vi.spyOn(api,'addMilestone').mockResolvedValue(milestone)
    workspace();await screen.findByRole('region',{name:'Next action'})
    change('Milestone title','Survey');change('Description','Visit site');change('Due date','2026-12-01')
    vi.mocked(api.challenge).mockRejectedValue(new ApiError(503,{message:'Lifecycle unavailable'}))
    fireEvent.click(screen.getByRole('button',{name:'Add milestone'}))
    await screen.findByRole('button',{name:'Reload lifecycle actions'})
    expect(screen.queryByRole('region',{name:'Next action'})).toBeNull()
    expect(screen.getByRole('button',{name:'Save proposal'})).toBeTruthy()
    expect(screen.queryByRole('button',{name:'Record prototype'})).toBeNull()
    expect(screen.getByRole('button',{name:'Add milestone'}).closest('fieldset')).toHaveProperty('disabled',true)
    vi.mocked(api.challenge).mockResolvedValue(detail)
    fireEvent.click(screen.getByRole('button',{name:'Reload saved milestone'}))
    await screen.findByText('Your milestone was saved.')
    expect(api.addMilestone).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(screen.getByText('Your milestone was saved.').closest('.editor-feedback')).toBe(document.activeElement))
  })
  it('can discard a generated draft and explicitly save a reviewed proposal',async() => {
    const edit=vi.spyOn(api,'editProject').mockResolvedValue({...project,proposalText:'Reviewed plan'});workspace();await screen.findByText('Save proposal')
    vi.spyOn(api,'draft').mockResolvedValue({draft:true,aiStatus:'GENERATED',proposal:'New draft'})
    change('Proposal text','Unsaved changes')
    fireEvent.click(screen.getByText('Generate draft'));await screen.findByText('Discard draft')
    expect(screen.getByLabelText('Proposal text')).toHaveProperty('value','New draft')
    change('Proposal text','Team edits to draft')
    expect(screen.getByText('Generate draft')).toHaveProperty('disabled',true)
    fireEvent.click(screen.getByText('Discard draft'))
    expect(screen.getByText('Generate draft')).toHaveProperty('disabled',false)
    expect(screen.getByLabelText('Proposal text')).toHaveProperty('value','Unsaved changes')
    expect(edit).not.toHaveBeenCalled()
    change('Proposal text',' Reviewed plan ');fireEvent.click(screen.getByText('Save proposal'));await screen.findByText('Your proposal was saved.')
    expect(edit).toHaveBeenCalledWith('p1',{proposalText:'Reviewed plan'})
    await waitFor(() => expect(screen.getByText('Your proposal was saved.').closest('.editor-feedback')).toBe(document.activeElement))
    change('Impact summary','Served village');fireEvent.click(screen.getByRole('button',{name:'Save impact summary'}));await screen.findByText('Your impact summary was saved.')
    expect(edit).toHaveBeenLastCalledWith('p1',{impactSummary:'Served village'})
  })
  it('assigns faculty by name and role in a newly created project',async() => {
    const departments=vi.spyOn(api,'departments')
      .mockRejectedValueOnce(new ApiError(503,{message:'Faculty directory is unavailable'}))
      .mockResolvedValue({Engineering:[{id:'f1',name:'Dr Water',expertiseTags:['water'],bio:''}]})
    const team=vi.spyOn(api,'team').mockResolvedValue(project);workspace('UNIVERSITY',{...project,status:'PROPOSAL_CREATED'})
    expect(await screen.findByRole('button',{name:'Generate draft'})).toBeTruthy()
    const add=screen.getByRole('button',{name:'Add team member'})
    expect(add).toHaveProperty('disabled',true)
    fireEvent.click(await screen.findByRole('button',{name:'Retry faculty list'}))
    await waitFor(()=>expect(add).toHaveProperty('disabled',false))
    expect(departments).toHaveBeenLastCalledWith('org1')
    fireEvent.click(add)
    await screen.findByRole('option',{name:'Dr Water'})
    change('Faculty member','f1');change('Team role','LEAD');fireEvent.click(screen.getByText('Save team'))
    await screen.findByText('Your team was saved.');expect(team).toHaveBeenCalledWith('p1',{name:'Water team',members:[{facultyProfileId:'f1',role:'LEAD'}]})
    await waitFor(() => expect(screen.getByText('Your team was saved.').closest('.editor-feedback')).toBe(document.activeElement))
  })
  it('adds and updates milestone progress and outcome',async() => {
    const milestone={id:'m1',title:'Survey',description:'Visit site',dueDate:'2026-12-01',status:'PENDING' as const,outcome:null,completedAt:null}
    const add=vi.spyOn(api,'addMilestone').mockResolvedValue(milestone);const edit=vi.spyOn(api,'editMilestone').mockResolvedValue({...milestone,status:'COMPLETED',outcome:'Prototype evidence'})
    workspace();await screen.findByText('Save proposal');change('Milestone title','Survey');change('Description','Visit site');change('Due date','2026-12-01')
    vi.mocked(api.project).mockResolvedValue({...project,milestones:[milestone]});fireEvent.click(screen.getByRole('button',{name:'Add milestone'}));await screen.findByRole('heading',{name:'Update Survey'})
    expect(add).toHaveBeenCalledWith('p1',{title:'Survey',description:'Visit site',dueDate:'2026-12-01',status:'PENDING',outcome:null})
    const form=screen.getByRole('heading',{name:'Update Survey'}).closest('form')!;const update=within(form)
    fireEvent.change(update.getByLabelText('Progress'),{target:{value:'COMPLETED'}});fireEvent.submit(form);await update.findByText(/completed milestones require an outcome/);expect(edit).not.toHaveBeenCalled()
    fireEvent.change(update.getByLabelText('Outcome'),{target:{value:'Prototype evidence'}});fireEvent.click(update.getByText('Update milestone'))
    await waitFor(() => expect(edit).toHaveBeenCalledWith('p1','m1',{title:'Survey',description:'Visit site',dueDate:'2026-12-01',status:'COMPLETED',outcome:'Prototype evidence'}))
  })
  it('uses API allowedTransitions and refreshes after transition',async() => {
    const transition=vi.spyOn(api,'transition').mockResolvedValue(detail);workspace();fireEvent.click(await screen.findByText('Record prototype'))
    expect(screen.queryByText('Approve pilot')).toBeNull();vi.mocked(api.challenge).mockResolvedValue({...detail,status:'PROTOTYPE',allowedTransitions:[]});fireEvent.click(screen.getByText('Submit action'))
    await screen.findByText('No lifecycle actions available.');expect(transition).toHaveBeenCalledWith('c1',expect.objectContaining({toState:'PROTOTYPE'}));expect(api.project).toHaveBeenCalledTimes(2)
  })
  it('keeps project readable if lifecycle lookup fails',async() => {
    vi.spyOn(api,'project').mockResolvedValue(project);vi.spyOn(api,'challenge').mockRejectedValue(new ApiError(503,{message:'Lifecycle unavailable'}));show('/projects/p1')
    await screen.findByText('Lifecycle unavailable');expect(screen.queryByRole('region',{name:'Next action'})).toBeNull();expect(screen.getByText('Save proposal')).toBeTruthy();expect(screen.queryByText('Record prototype')).toBeNull()
  })
  it('keeps a final government assessment read-only while allowing proposal-only edits',async()=>{
    const final={...project,status:'IMPACT_EVALUATED' as const,impactSummary:'Final government assessment'}
    const edit=vi.spyOn(api,'editProject').mockResolvedValue({...final,proposalText:'Corrected proposal'})
    workspace('UNIVERSITY',final)
    await screen.findByText('Final government assessment')
    expect(screen.queryByLabelText('Impact summary')).toBeNull();expect(screen.queryByRole('button',{name:'Save impact summary'})).toBeNull()
    change('Proposal text','Corrected proposal');fireEvent.click(screen.getByRole('button',{name:'Save proposal'}))
    await screen.findByText('Your proposal was saved.')
    expect(edit).toHaveBeenCalledWith('p1',{proposalText:'Corrected proposal'})
    expect(screen.getByText('Final government assessment')).toBeTruthy()
  })
  it('keeps another university project read-only even if its summary is available',async()=>{
    workspace('UNIVERSITY',{...project,universityId:'another-university'})
    await screen.findByText('Water project')
    expect(screen.queryByRole('button',{name:'Save proposal'})).toBeNull()
    expect(screen.queryByRole('button',{name:'Save team'})).toBeNull()
    expect(screen.queryByRole('button',{name:'Save impact summary'})).toBeNull()
    expect(screen.queryByRole('button',{name:'Refresh pledge fulfillment'})).toBeNull()
  })
  it.each(['ADMIN','GOVERNMENT','INDUSTRY'] as const)('hides university editing for %s readers',async role => {
    workspace(role);await screen.findByText('Water project');expect(screen.queryByText('Save proposal')).toBeNull();expect(screen.queryByText('Save team')).toBeNull();expect(screen.queryByRole('button',{name:'Add milestone'})).toBeNull()
  })
})

describe('19a empty and nullable university contracts',()=>{
  it('renders an empty inbox',async()=>{vi.spyOn(api,'inbox').mockResolvedValue(page([]));show();await screen.findByText('No assignments match this response filter.')})
  it('renders empty public departments',async()=>{vi.spyOn(api,'departments').mockResolvedValue({});show('/universities/org1/departments',null);await screen.findByText('No departments are available.')})
  it('renders a nullable category, deadline and project link',async()=>{
    vi.spyOn(api,'inbox').mockResolvedValue(page([{...item,category:null,responseDeadline:null,projectId:null}]))
    show();await screen.findByText('Uncategorized',{selector:'dd'});expect(screen.getByText('Response deadline: None')).toBeTruthy()
  })
})
