import { useEffect, useRef, useState } from 'react'
import { api } from './api'
import { ErrorDisplay, Loading } from './components'
import type { ClarificationHistory } from './types'

export default function ClarificationPanel({challengeId, changed, replyPending=false}: {challengeId: string; changed?: () => void | Promise<void>; replyPending?: boolean}) {
  const [open,setOpen]=useState(false)
  const [data,setData]=useState<ClarificationHistory | null>(null)
  const [busy,setBusy]=useState(false);const [error,setError]=useState<unknown>(null)
  const [question,setQuestion]=useState('');const [reply,setReply]=useState('')
  const [saved,setSaved]=useState(false);const [message,setMessage]=useState('')
  const active=useRef(true)
  const replyInput=useRef<HTMLTextAreaElement>(null)
  useEffect(()=>{active.current=true;return ()=>{active.current=false}},[])
  useEffect(()=>{if(open && !busy)replyInput.current?.focus()},[open,busy,data])

  async function load(page?: number, afterSave=saved) {
    setBusy(true);setError(null)
    try {
      let result=await api.clarifications(challengeId,page ?? 0)
      if(page === undefined && replyPending && result.history.totalPages > 1) result=await api.clarifications(challengeId,result.history.totalPages-1)
      if(afterSave) await changed?.()
      if(active.current) {setData(result);setSaved(false)}
    } catch(e) {if(active.current) {setError(e);setData(null)}}
    finally {if(active.current)setBusy(false)}
  }
  async function send(clarificationId?: string) {
    const value=(clarificationId ? reply : question).trim()
    const limit=clarificationId ? 5000 : 2000
    if(!value || value.length>limit) {setError(new Error(`Enter 1 to ${limit} characters.`));return}
    setBusy(true);setError(null);setMessage('')
    let written=false
    try {
      if(clarificationId) await api.replyClarification(challengeId,clarificationId,value)
      else await api.askClarification(challengeId,value)
      written=true
      if(!active.current)return
      setSaved(true);setQuestion('');setReply('');setMessage('Your clarification was saved.')
      window.dispatchEvent(new Event('notifications-changed'))
      const result=await api.clarifications(challengeId,0)
      await changed?.()
      if(active.current) {setData(result);setSaved(false)}
    } catch(e) {
      if(active.current) {
        setError(e)
        if(written) {setData(null);setMessage('Your clarification was saved. Refresh failed; reload before taking another action.')}
      }
    } finally {if(active.current)setBusy(false)}
  }
  return <section aria-label="Private clarification"><button type="button" disabled={busy} onClick={()=>{if(!open){setOpen(true);void load()}else setOpen(false)}}>{open ? 'Hide private clarification' : 'Open private clarification'}</button>
    {open && <><h3>Private clarification</h3><p>Only admins and the original citizen can read this exchange.</p><ErrorDisplay error={error}/>{message && <p role="status">{message}</p>}
      <button type="button" disabled={busy} onClick={()=>void load(data?.history.number)}>Reload private clarifications</button>{busy && <Loading/>}
      {data && !saved && <><p>History page {data.history.number+1}; {data.history.totalElements} questions</p>{!data.history.content.length && <p>No clarification questions.</p>}
        {data.history.content.map(entry=><article key={entry.id}><p>Question: {entry.question}</p>
          {entry.reply!==null ? <p>Reply: {entry.reply}</p> : <p>No reply recorded.</p>}
          {entry.canReply && <form onSubmit={e=>{e.preventDefault();void send(entry.id)}}><fieldset disabled={busy}><legend>Answer clarification</legend><label>Clarification reply <textarea ref={replyInput} required maxLength={5000} value={reply} onChange={e=>setReply(e.target.value)}/></label><button>Send clarification reply</button></fieldset></form>}
          <p>Asked: <time dateTime={entry.askedAt}>{new Date(entry.askedAt).toLocaleString()}</time></p>
          {entry.repliedAt && <p>Answered: <time dateTime={entry.repliedAt}>{new Date(entry.repliedAt).toLocaleString()}</time></p>}
        </article>)}
        {data.canRequest && <form onSubmit={e=>{e.preventDefault();void send()}}><fieldset disabled={busy}><legend>Request missing details</legend><label>Clarification question <textarea required maxLength={2000} value={question} onChange={e=>setQuestion(e.target.value)}/></label><button>Send clarification question</button></fieldset></form>}
        {!data.canRequest && !data.history.content.some(e=>e.canReply) && <p>No clarification action is currently available. History remains readable.</p>}
        <nav aria-label="Clarification history pagination"><button type="button" disabled={busy || data.history.number===0} onClick={()=>void load(data.history.number-1)}>Previous questions</button><button type="button" disabled={busy || data.history.last} onClick={()=>void load(data.history.number+1)}>Next questions</button></nav>
      </>}
    </>}
  </section>
}
