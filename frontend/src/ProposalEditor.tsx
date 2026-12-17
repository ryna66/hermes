import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { api } from './api'
import { ErrorDisplay, Loading } from './components'
import type { Project } from './types'

function value(form: FormData, key: string) { return String(form.get(key) ?? '').trim() }
function notify() { window.dispatchEvent(new Event('notifications-changed')) }
export function EditorFeedback({error, message}: {error: unknown; message: string}) {
  const feedback=useRef<HTMLDivElement>(null)
  useEffect(()=>{if(error || message)feedback.current?.focus()},[error,message])
  return <div className="editor-feedback" ref={feedback} tabIndex={-1}><ErrorDisplay error={error}/>{message && <p role="status">{message}</p>}</div>
}

export function ProposalEditor({challengeId, project, created, saved, pilot, cancel}: {pilot?:boolean; challengeId: string; project?: Project; created?: (project: Project) => void; saved?: (project: Project) => void; cancel?: () => void}) {
  const [proposal,setProposal] = useState(project?.proposalText ?? '')
  const [draftStatus,setDraftStatus] = useState<string | null>(null)
  const beforeDraft = useRef('')
  const [busy,setBusy] = useState(false); const [error,setError] = useState<unknown>(null); const [message,setMessage] = useState('')
  const editor=useRef<HTMLTextAreaElement>(null)
  useEffect(()=>{if(!busy && draftStatus && !error)editor.current?.focus()},[busy,draftStatus,error])
  async function generate() {
    setBusy(true); setError(null); setMessage('')
    try {
      const result = await api.draft(challengeId)
      beforeDraft.current = proposal
      setProposal(result.proposal)
      setDraftStatus(result.aiStatus)
    }
    catch(e) { setError(e) } finally { setBusy(false) }
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); setError(null); setMessage('')
    const form=new FormData(e.currentTarget)
    if (!proposal.trim() || (!project && (!value(form,'title') || !value(form,'teamName')))) {setError(new Error('Project title, proposal and team name must not be blank.')); return}
    setBusy(true)
    try {
      if (project) { const result=await api.editProject(project.id,{proposalText:proposal.trim()}); saved?.(result); setDraftStatus(null); setMessage('Your proposal was saved.') }
      else { const result=await api.createProject(challengeId,{title:value(form,'title'),proposalText:proposal.trim(),teamName:value(form,'teamName'), ...(pilot && {proposalMinutes:Number(form.get('minutes'))})}); created?.(result) }
      notify()
    } catch(e) { setError(e) } finally { setBusy(false) }
  }
  return <section aria-label="Proposal review"><h2>Proposal review</h2><p>{project ? 'Generate or edit a draft, review the text, then save the proposal explicitly.' : 'Review the proposal and team details before creating the project.'}</p><EditorFeedback error={error} message={message}/><form onSubmit={submit}><fieldset disabled={busy}><legend>Proposal</legend>
    {!project && <><label>Project title <input name="title" required maxLength={255}/></label><label>Team name <input name="teamName" required maxLength={255}/></label></>}
    <button type="button" disabled={draftStatus !== null} onClick={() => void generate()}>Generate draft</button>
    {draftStatus && <button type="button" onClick={() => {setProposal(beforeDraft.current);setDraftStatus(null)}}>Discard draft</button>}
    {draftStatus !== null && <p role="status">DRAFT — the team must review and edit this generated proposal before submission. AI status: {draftStatus}. Discard this draft to generate another.</p>}
    {draftStatus === 'TEMPLATE_FALLBACK' && <p>A template fallback was used. Check the proposed scope and methods before saving.</p>}
    {pilot && <label>Faculty minutes on detailed proposal <input name="minutes" type="number" min="0" required/></label>}
    <label>Proposal text <textarea ref={editor} required rows={10} value={proposal} onChange={e => setProposal(e.target.value)}/></label>
    <button className="primary-action" type="submit">{project ? 'Save proposal' : 'Create project'}</button>{cancel && <button type="button" onClick={cancel}>Cancel</button>}</fieldset></form>{busy && <Loading/>}</section>
}
