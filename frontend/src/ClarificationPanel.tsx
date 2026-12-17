import { useEffect, useRef, useState } from 'react'
import { api } from './api'
import { ErrorDisplay, Loading } from './components'
import type { ClarificationHistory, Status } from './types'

export default function ClarificationPanel({challengeId, status, merged, changed}: {challengeId: string; status: Status; merged?: boolean; changed?: () => void | Promise<void>}) {
  const [open,setOpen]=useState(false)
  const [data,setData]=useState<ClarificationHistory | null>(null)
  const [busy,setBusy]=useState(false);const [error,setError]=useState<unknown>(null)
  const [question,setQuestion]=useState('');const [reply,setReply]=useState('')
  const [saved,setSaved]=useState(false);const [message,setMessage]=useState('')
  const active=useRef(true)
  const replyInput=useRef<HTMLTextAreaElement>(null)
  useEffect(()=>{active.current=true;return ()=>{active.current=false}},[])
  useEffect(()=>{if(open && !busy)replyInput.current?.focus()},[open,busy,data])

  async function fetchHistory(page?: number) {
    const result=await api.clarifications(challengeId,page ?? 0)
    if(page === undefined && result.history.totalPages > 1) {
      return api.clarifications(challengeId,result.history.totalPages-1)
    }
    return result
  }

  async function load(page?: number) {
    setBusy(true);setError(null)
    try {
      const result=await fetchHistory(page)
      if(saved) await changed?.()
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
      const result=await fetchHistory(clarificationId ? data?.history.number : undefined)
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
      <button type="button" disabled={busy} onClick={()=>void load()}>Reload private clarifications</button>{busy && <Loading/>}
      {data && !saved && <>
        {data.canRequest && <form onSubmit={e=>{e.preventDefault();void send()}}><fieldset disabled={busy}><legend>Request missing details</legend><label>Clarification question <textarea required maxLength={2000} value={question} onChange={e=>setQuestion(e.target.value)}/></label><button>Send clarification question</button></fieldset></form>}
        <p>History page {data.history.number+1} · {data.history.totalElements} {data.history.totalElements === 1 ? 'question' : 'questions'}</p>{!data.history.content.length && <p>No clarification questions.</p>}
        {data.history.content.map(entry=><article key={entry.id}><p>Question: {entry.question}</p>
          {entry.reply!==null ? <p>Reply: {entry.reply}</p> : <p>No reply recorded.</p>}
          {entry.canReply && <form onSubmit={e=>{e.preventDefault();void send(entry.id)}}><fieldset disabled={busy}><legend>Answer clarification</legend><label>Clarification reply <textarea ref={replyInput} required maxLength={5000} value={reply} onChange={e=>setReply(e.target.value)}/></label><button>Send clarification reply</button></fieldset></form>}
          <p>Asked: <time dateTime={entry.askedAt}>{new Date(entry.askedAt).toLocaleString()}</time></p>
          {entry.repliedAt && <p>Answered: <time dateTime={entry.repliedAt}>{new Date(entry.repliedAt).toLocaleString()}</time></p>}
        </article>)}
        {!data.canRequest && !data.history.content.some(e=>e.canReply) && <p>{merged ? 'Private clarification is read-only on merged reports.' : status !== 'SUBMITTED'
          ? 'Private clarification is read-only after the report leaves Submitted status.'
          : !data.history.last ? 'Open the latest questions to check for a pending reply.'
          : 'Admins can send one question at a time. The report owner can reply to an open question.'}</p>}
        <nav aria-label="Clarification history pagination"><button type="button" disabled={busy || data.history.number===0} onClick={()=>void load(data.history.number-1)}>Previous questions</button><button type="button" disabled={busy || data.history.last} onClick={()=>void load(data.history.number+1)}>Next questions</button></nav>
      </>}
    </>}
  </section>
}
