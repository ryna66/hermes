import { useEffect, useRef, useState } from 'react'
import { api } from './api'
import { ErrorDisplay, Loading } from './components'
import type { FollowUpHistory } from './types'

export default function ChallengeFollowUps({challengeId, changed}: {challengeId: string; changed?: () => void | Promise<void>}) {
  const [open,setOpen]=useState(false);const [data,setData]=useState<FollowUpHistory | null>(null)
  const [busy,setBusy]=useState(false);const [error,setError]=useState<unknown>(null)
  const [explanation,setExplanation]=useState('');const [reviewNote,setReviewNote]=useState('')
  const [saved,setSaved]=useState(false);const [message,setMessage]=useState('')
  const submission=useRef<{text: string; key: string} | null>(null)
  const active=useRef(true)
  const feedback=useRef<HTMLDivElement>(null)
  useEffect(()=>{active.current=true;return ()=>{active.current=false}},[])
  useEffect(()=>{if(error || message)feedback.current?.focus()},[error,message])
  async function readHistory(page?:number) {
    const result=await api.followUps(challengeId,page ?? 0)
    return page===undefined && !result.history.last ? api.followUps(challengeId,result.history.totalPages-1) : result
  }
  async function load(page?:number) {
    setBusy(true);setError(null)
    try {
      const result=await readHistory(page)
      if(saved)await changed?.()
      if(active.current){setData(result);setSaved(false)}
    } catch(e) {if(active.current){setError(e);setData(null)}}
    finally {if(active.current)setBusy(false)}
  }
  async function send(followUpId?: string) {
    if(busy)return
    const value=(followUpId ? reviewNote : explanation).trim()
    if(!value || value.length>5000){setError(new Error('Enter 1 to 5000 characters.'));return}
    setBusy(true);setError(null);setMessage('')
    let written=false
    try {
      if(followUpId)await api.reviewIssue(challengeId,followUpId,value)
      else {
        if(submission.current?.text!==value)submission.current={text:value,key:crypto.randomUUID()}
        await api.reportIssue(challengeId,value,submission.current.key)
      }
      written=true
      if(!active.current)return
      setSaved(true);setExplanation('');setReviewNote('');submission.current=null
      setMessage('Follow-up saved.');window.dispatchEvent(new Event('notifications-changed'))
      const result=await readHistory()
      await changed?.()
      if(active.current){setData(result);setSaved(false)}
    } catch(e) {
      if(active.current){setError(e);if(written){setData(null);setMessage('Follow-up saved. Refresh failed; reload before taking another action.')}}
    } finally {if(active.current)setBusy(false)}
  }
  return <section aria-label="Private issue follow-up"><button type="button" disabled={busy} onClick={()=>{if(!open){setOpen(true);void load()}else setOpen(false)}}>{open ? 'Hide issue follow-up' : 'Open issue follow-up'}</button>
    {open && <><h3>Issue persists or recurred</h3><p>Private to the original citizen, admins and government. A government review records follow-up; it does not confirm a repair or reopen the lifecycle.</p>
      <div ref={feedback} tabIndex={-1}><ErrorDisplay error={error}/>{message && <p role="status">{message}</p>}</div><button type="button" disabled={busy} onClick={()=>void load(data?.history.number)}>Reload issue follow-up</button>{busy && <Loading/>}
      {data && !saved && <><p>Follow-up history page {data.history.number+1} · {data.history.totalElements} {data.history.totalElements === 1 ? 'report' : 'reports'}</p>{!data.history.content.length && <p>No issue reports recorded.</p>}
        <div className="follow-up-history">{data.history.content.map(entry=><article key={entry.id}><p>Citizen report: {entry.explanation}</p><p>Reported: <time dateTime={entry.reportedAt}>{new Date(entry.reportedAt).toLocaleString()}</time></p>
          {entry.reviewedAt ? <><p>Government review recorded</p><p>Review note: {entry.reviewNote}</p><time dateTime={entry.reviewedAt}>{new Date(entry.reviewedAt).toLocaleString()}</time></> : <p>Awaiting government review</p>}
          {entry.canReview && <form onSubmit={e=>{e.preventDefault();void send(entry.id)}}><fieldset disabled={busy}><legend>Record government follow-up</legend><label>Government review note <textarea required maxLength={5000} value={reviewNote} onChange={e=>setReviewNote(e.target.value)}/></label><button>Record government review</button></fieldset></form>}
        </article>)}</div>
        {data.canReport && <form onSubmit={e=>{e.preventDefault();void send()}}><fieldset disabled={busy}><legend>Report issue persists or recurred</legend><label>What persists or recurred? <textarea required maxLength={5000} value={explanation} onChange={e=>setExplanation(e.target.value)}/></label><button>Send issue report</button></fieldset></form>}
        <nav aria-label="Follow-up history pagination"><button type="button" disabled={busy || data.history.number===0} onClick={()=>void load(data.history.number-1)}>Previous issue reports</button><button type="button" disabled={busy || data.history.last} onClick={()=>void load(data.history.number+1)}>Next issue reports</button></nav>
      </>}
    </>}
  </section>
}
