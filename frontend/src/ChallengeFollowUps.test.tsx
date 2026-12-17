import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import ChallengeFollowUps from './ChallengeFollowUps'
import { api, ApiError } from './api'
import type { ChallengeFollowUp, FollowUpHistory } from './types'

afterEach(()=>vi.restoreAllMocks())
const entry: ChallengeFollowUp={id:'f1',explanation:'The leak recurred',reportedAt:'2026-11-25T12:00:00Z',reviewNote:null,reviewedAt:null,canReview:false}
function history(content: ChallengeFollowUp[]=[],canReport=true,number=0,last=true): FollowUpHistory {
  return {canReport,history:{content,number,last,size:20,totalElements:content.length,totalPages:last?1:2}}
}
async function show(data=history(),changed=vi.fn()) {
  const get=vi.spyOn(api,'followUps').mockResolvedValue(data)
  render(<ChallengeFollowUps challengeId="c1" changed={changed}/>)
  expect(get).not.toHaveBeenCalled();fireEvent.click(screen.getByRole('button',{name:'Open issue follow-up'}))
  await screen.findByText(/Follow-up history page/);return {get,changed}
}
function write(label: string,text: string){fireEvent.change(screen.getByLabelText(label),{target:{value:text}})}
function submit(label='What persists or recurred?'){fireEvent.submit(screen.getByLabelText(label).closest('form')!)}

describe('private issue follow-up',()=>{
  it('opens the latest page to put the pending government concern within reach',async()=>{
    const get=vi.spyOn(api,'followUps').mockResolvedValueOnce({...history([{...entry,reviewedAt:'2026-12-01T00:00:00Z'}],false,0,false),history:{...history([],false).history,last:false,totalPages:3}})
      .mockResolvedValue(history([{...entry,canReview:true}],false,2))
    render(<ChallengeFollowUps challengeId="c1"/>)
    fireEvent.click(screen.getByRole('button',{name:'Open issue follow-up'}))
    await screen.findByLabelText('Government review note');expect(get.mock.calls).toEqual([['c1',0],['c1',2]])
    expect(screen.getByText(/Follow-up history page 3/)).toBeTruthy()
  })
  it('submits trimmed text with a UUID and refreshes history and parent',async()=>{
    const {get,changed}=await show();const post=vi.spyOn(api,'reportIssue').mockResolvedValue(entry)
    get.mockResolvedValue(history([entry],false));write('What persists or recurred?','  The leak recurred  ');submit()
    await screen.findByText('Citizen report: The leak recurred')
    expect(screen.getByText(/1 report$/)).toBeTruthy()
    expect(post).toHaveBeenCalledWith('c1','The leak recurred',expect.stringMatching(/^[0-9a-f-]{36}$/i))
    expect(changed).toHaveBeenCalledOnce();expect(screen.queryByLabelText('What persists or recurred?')).toBeNull()
    expect(screen.getByText('Awaiting government review')).toBeTruthy()
  })
  it.each([400,403,409,503])('retains report text and its retry key after HTTP %s',async status=>{
    const {changed}=await show();const post=vi.spyOn(api,'reportIssue').mockRejectedValue(new ApiError(status,{message:'Report not accepted'}))
    write('What persists or recurred?','Keep this report');submit();await screen.findByText('Report not accepted')
    expect(screen.getByLabelText('What persists or recurred?')).toHaveProperty('value','Keep this report');expect(changed).not.toHaveBeenCalled()
    submit();await waitFor(()=>expect(post).toHaveBeenCalledTimes(2));expect(post.mock.calls[0][2]).toBe(post.mock.calls[1][2])
  })
  it('reuses the key after a lost response and refresh, then permits a new round after review',async()=>{
    const {get}=await show();const post=vi.spyOn(api,'reportIssue').mockRejectedValueOnce(new Error('Connection lost')).mockResolvedValue(entry)
    write('What persists or recurred?','The leak recurred');submit();await screen.findByText('Connection lost')
    fireEvent.click(screen.getByRole('button',{name:'Reload issue follow-up'}));await waitFor(()=>expect(get).toHaveBeenCalledTimes(2))
    get.mockResolvedValue(history([{...entry,reviewNote:'Inspection planned',reviewedAt:'2026-11-25T12:10:00Z'}]));submit()
    await screen.findByText('Review note: Inspection planned');expect(post.mock.calls[1][2]).toBe(post.mock.calls[0][2])
    write('What persists or recurred?','A later recurrence');submit();await waitFor(()=>expect(post).toHaveBeenCalledTimes(3))
    expect(post.mock.calls[2][2]).not.toBe(post.mock.calls[0][2])
  })
  it('records government follow-up without offering a citizen form or implying repair',async()=>{
    const {get}=await show(history([{...entry,canReview:true}],false));const post=vi.spyOn(api,'reviewIssue').mockResolvedValue(entry)
    expect(screen.queryByLabelText('What persists or recurred?')).toBeNull()
    get.mockResolvedValue(history([{...entry,reviewNote:'Inspection scheduled',reviewedAt:'2026-11-25T12:10:00Z'}],false))
    write('Government review note','  Inspection scheduled  ');submit('Government review note')
    await screen.findByText('Government review recorded');expect(post).toHaveBeenCalledWith('c1','f1','Inspection scheduled')
    expect(screen.queryByRole('textbox')).toBeNull();expect(screen.getByText(/does not confirm a repair/)).toBeTruthy()
  })
  it.each([400,403,409,503])('preserves government note after HTTP %s',async status=>{
    await show(history([{...entry,canReview:true}],false));vi.spyOn(api,'reviewIssue').mockRejectedValue(new ApiError(status,{message:'Review failed'}))
    write('Government review note','Keep this note');submit('Government review note');await screen.findByText('Review failed')
    expect(screen.getByLabelText('Government review note')).toHaveProperty('value','Keep this note')
  })
  it.each(['What persists or recurred?','Government review note'])('validates empty and oversized %s',async label=>{
    await show(label==='Government review note'?history([{...entry,canReview:true}],false):history())
    const report=vi.spyOn(api,'reportIssue'),review=vi.spyOn(api,'reviewIssue')
    for(const value of ['  ','x'.repeat(5001)]){write(label,value);submit(label);await screen.findByText('Enter 1 to 5000 characters.')}
    expect(report).not.toHaveBeenCalled();expect(review).not.toHaveBeenCalled()
  })
  it.each(['history','parent'])('blocks another submission when saved but %s refresh fails',async failure=>{
    const changed=vi.fn();const {get}=await show(history(),changed);const post=vi.spyOn(api,'reportIssue').mockResolvedValue(entry)
    if(failure==='history')get.mockRejectedValue(new Error('History unavailable'));else changed.mockRejectedValueOnce(new Error('Parent unavailable'))
    write('What persists or recurred?','Report');submit();await screen.findByText('Follow-up saved. Refresh failed; reload before taking another action.')
    expect(screen.queryByRole('button',{name:'Send issue report'})).toBeNull()
    get.mockResolvedValue(history([entry],false));fireEvent.click(screen.getByRole('button',{name:'Reload issue follow-up'}))
    await screen.findByText('Citizen report: The leak recurred');expect(post).toHaveBeenCalledOnce()
  })
  it('paginates and safely renders immutable history',async()=>{
    const {get}=await show(history([{...entry,explanation:'<img src=x onerror=alert(1)>',reviewNote:'Reviewed earlier',reviewedAt:'2026-11-25T12:10:00Z'}],false,0,false))
    expect(screen.queryByRole('img')).toBeNull();expect(screen.queryByRole('textbox')).toBeNull()
    get.mockResolvedValue(history([{...entry,id:'f2'}],false,1));fireEvent.click(screen.getByRole('button',{name:'Next issue reports'}))
    await waitFor(()=>expect(get).toHaveBeenLastCalledWith('c1',1));await screen.findByText('Citizen report: The leak recurred')
    fireEvent.click(screen.getByRole('button',{name:'Previous issue reports'}));await waitFor(()=>expect(get).toHaveBeenLastCalledWith('c1',0))
  })
  it('disables duplicate clicks during a write',async()=>{
    await show();let resolve!: (value:ChallengeFollowUp)=>void
    const post=vi.spyOn(api,'reportIssue').mockReturnValue(new Promise(r=>{resolve=r}))
    write('What persists or recurred?','Report');submit();submit()
    expect(screen.getByRole('button',{name:'Send issue report'}).closest('fieldset')).toHaveProperty('disabled',true)
    expect(post).toHaveBeenCalledOnce();resolve(entry);await screen.findByText('Follow-up saved.')
  })
})
