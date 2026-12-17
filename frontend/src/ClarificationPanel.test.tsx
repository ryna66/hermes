import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import ClarificationPanel from './ClarificationPanel'
import { api, ApiError } from './api'
import type { Clarification, ClarificationHistory } from './types'

afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals()})
const entry: Clarification={id:'q1',question:'Which tap is affected?',askedAt:'2026-11-24T12:00:00Z',reply:null,repliedAt:null,canReply:false}
function history(content: Clarification[]=[],canRequest=true,number=0,last=true): ClarificationHistory {
  return {canRequest,history:{content,number,last,size:20,totalElements:content.length,totalPages:last && number===0 ? 1 : 2}}
}
async function show(data=history(),changed=vi.fn()) {
  const get=vi.spyOn(api,'clarifications').mockResolvedValue(data)
  render(<ClarificationPanel challengeId="c1" status="SUBMITTED" changed={changed}/>)
  expect(get).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button',{name:'Open private clarification'}))
  await screen.findByText(/History page/)
  return {get,changed}
}
function write(label: string,text: string) {fireEvent.change(screen.getByLabelText(label),{target:{value:text}})}

describe('private clarification panel',()=>{
  it('opens and keeps the latest question visible when the report summary is stale',async()=>{
    const old={...entry,reply:'Earlier answer',repliedAt:'2026-11-24T12:01:00Z'}
    const pending={...entry,id:'pending',canReply:true}
    const answered={...pending,reply:'The north tap',repliedAt:'2026-11-24T12:02:00Z',canReply:false}
    const get=vi.spyOn(api,'clarifications').mockImplementation(async (_id,page)=>page===1 ? history([pending],false,1) : history([old],false,0,false))
    vi.spyOn(api,'replyClarification').mockImplementation(async()=>{
      get.mockImplementation(async (_id,page)=>page===1 ? history([answered],false,1) : history([old],false,0,false))
      return answered
    })
    render(<ClarificationPanel challengeId="c1" status="SUBMITTED"/>)
    fireEvent.click(screen.getByRole('button',{name:'Open private clarification'}))
    const input=await screen.findByLabelText('Clarification reply')
    expect(input).toBe(document.activeElement)
    expect(get).toHaveBeenNthCalledWith(2,'c1',1)
    expect(screen.getByRole('button',{name:'Previous questions'})).toHaveProperty('disabled',false)
    fireEvent.click(screen.getByRole('button',{name:'Previous questions'}))
    await screen.findByText('Reply: Earlier answer')
    fireEvent.click(screen.getByRole('button',{name:'Reload private clarifications'}))
    await screen.findByLabelText('Clarification reply')
    write('Clarification reply','The north tap')
    fireEvent.click(screen.getByRole('button',{name:'Send clarification reply'}))
    await screen.findByText('Reply: The north tap')
  })
  it('loads on demand and saves a trimmed question before refreshing the parent',async()=>{
    const {get,changed}=await show()
    const post=vi.spyOn(api,'askClarification').mockResolvedValue(entry)
    get.mockResolvedValue(history([entry],false))
    write('Clarification question','  Which tap is affected?  ')
    fireEvent.click(screen.getByRole('button',{name:'Send clarification question'}))
    expect(await screen.findByText('Question: Which tap is affected?')).toBeTruthy()
    expect(post).toHaveBeenCalledWith('c1','Which tap is affected?')
    expect(screen.getByText(/1 question$/)).toBeTruthy()
    expect(changed).toHaveBeenCalledTimes(1)
    expect(screen.queryByLabelText('Clarification question')).toBeNull()
    expect(screen.getByText('Your clarification was saved.')).toBeTruthy()
  })
  it.each([400,403,409,503])('retains a question and avoids parent remount on HTTP %s',async status=>{
    const {changed}=await show()
    const post=vi.spyOn(api,'askClarification').mockRejectedValue(new ApiError(status,{message:'Question not sent'}))
    write('Clarification question','Keep this question')
    fireEvent.click(screen.getByRole('button',{name:'Send clarification question'}))
    await screen.findByText('Question not sent')
    expect(screen.getByLabelText('Clarification question')).toHaveProperty('value','Keep this question')
    expect(changed).not.toHaveBeenCalled();expect(post).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button',{name:'Reload private clarifications'})).toBeTruthy()
  })
  it.each([400,403,409,503])('retains a reply after HTTP %s',async status=>{
    await show(history([{...entry,canReply:true}],false))
    vi.spyOn(api,'replyClarification').mockRejectedValue(new ApiError(status,{message:'Reply not saved'}))
    write('Clarification reply','Keep this answer')
    fireEvent.click(screen.getByRole('button',{name:'Send clarification reply'}))
    await screen.findByText('Reply not saved')
    expect(screen.getByLabelText('Clarification reply')).toHaveProperty('value','Keep this answer')
  })
  it.each(['question','reply'] as const)('validates blank and oversized %s text even when native validation is bypassed',async kind=>{
    await show(kind==='question' ? history() : history([{...entry,canReply:true}],false))
    const post=vi.spyOn(api,kind==='question' ? 'askClarification' : 'replyClarification')
    const label=`Clarification ${kind}`,limit=kind==='question' ? 2000 : 5000
    const form=screen.getByLabelText(label).closest('form')!
    for(const text of ['  ','x'.repeat(limit+1)]) {
      write(label,text);fireEvent.submit(form)
      expect(await screen.findByText(`Enter 1 to ${limit} characters.`)).toBeTruthy()
    }
    expect(post).not.toHaveBeenCalled()
  })
  it('paginates private history and allows a follow-up without discarding the earlier answer',async()=>{
    const answer={...entry,reply:'The north tap',repliedAt:'2026-11-24T12:01:00Z'}
    const followUp={...answer,id:'q2',question:'Follow-up question',reply:'Next to the school'}
    const get=vi.spyOn(api,'clarifications').mockImplementation(async (_id,page)=>page===1 ? history([followUp],true,1) : history([answer],true,0,false))
    render(<ClarificationPanel challengeId="c1" status="SUBMITTED"/>)
    fireEvent.click(screen.getByRole('button',{name:'Open private clarification'}))
    await screen.findByText('Question: Follow-up question')
    fireEvent.click(screen.getByRole('button',{name:'Previous questions'}))
    await screen.findByText('Reply: The north tap');expect(screen.getByLabelText('Clarification question')).toBeTruthy()
    fireEvent.click(screen.getByRole('button',{name:'Next questions'}))
    await screen.findByText('Question: Follow-up question');expect(get).toHaveBeenLastCalledWith('c1',1)
  })
  it('explains why the message box is unavailable after validation',async()=>{
    vi.spyOn(api,'clarifications').mockResolvedValue(history([entry],false))
    render(<ClarificationPanel challengeId="c1" status="VALIDATED"/>)
    fireEvent.click(screen.getByRole('button',{name:'Open private clarification'}))
    await screen.findByText('Private clarification is read-only after the report leaves Submitted status.')
    expect(screen.queryByRole('textbox')).toBeNull()
  })
  it('renders read-only historical text safely',async()=>{
    const text='<img src=x onerror=alert(1)>'
    await show(history([{...entry,question:text,reply:'Historical answer',repliedAt:'2026-11-24T12:01:00Z'}],false))
    expect(screen.getByText(`Question: ${text}`)).toBeTruthy();expect(screen.queryByRole('img')).toBeNull()
    expect(screen.queryByRole('textbox')).toBeNull()
  })
  it.each(['history','parent'] as const)('blocks resubmission when the save succeeds but %s refresh fails',async failure=>{
    const changed=vi.fn()
    const {get}=await show(history(),changed)
    const post=vi.spyOn(api,'askClarification').mockResolvedValue(entry)
    if(failure==='history')get.mockRejectedValue(new ApiError(503,{message:'Refresh unavailable'}))
    else changed.mockRejectedValueOnce(new Error('Parent refresh unavailable'))
    write('Clarification question','Which tap?');fireEvent.click(screen.getByRole('button',{name:'Send clarification question'}))
    await screen.findByText('Your clarification was saved. Refresh failed; reload before taking another action.')
    expect(screen.queryByRole('button',{name:'Send clarification question'})).toBeNull()
    get.mockResolvedValue(history([entry],false))
    fireEvent.click(screen.getByRole('button',{name:'Reload private clarifications'}))
    await screen.findByText('Question: Which tap is affected?');expect(post).toHaveBeenCalledTimes(1)
  })
  it('disables duplicate submission while the write is pending',async()=>{
    await show()
    let resolve!: (value:Clarification)=>void
    const post=vi.spyOn(api,'askClarification').mockReturnValue(new Promise(r=>{resolve=r}))
    write('Clarification question','Which tap?');fireEvent.click(screen.getByRole('button',{name:'Send clarification question'}))
    expect(screen.getByRole('button',{name:'Send clarification question'}).closest('fieldset')).toHaveProperty('disabled',true)
    resolve(entry);await waitFor(()=>expect(post).toHaveBeenCalledTimes(1))
    await screen.findByText('Your clarification was saved.')
  })
})
