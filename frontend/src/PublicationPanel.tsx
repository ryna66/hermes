import { useState } from 'react'
import type { FormEvent } from 'react'
import { api } from './api'
import { ErrorDisplay } from './components'
import type { PublicationDecision, PublicationHistory, PublicationRequest } from './types'

const decisions: Record<PublicationDecision, string> = {
  NO_CHANGE: 'Keep current visibility', HIDE_REPORT: 'Hide report from the public',
  HIDE_AUDIO: 'Hide public recording', HIDE_TRANSCRIPT: 'Hide public transcript',
}

export default function PublicationPanel({id, moderator = false, changed}: {
  id: string; moderator?: boolean; changed?: () => void | Promise<void>
}) {
  const [open, setOpen] = useState(false)
  const [history, setHistory] = useState<PublicationHistory>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>()
  const [message, setMessage] = useState('')
  const pending = history?.entries.content.find(entry => !entry.reviewedAt)

  async function load(page = 0) {
    setOpen(true); setBusy(true); setError(null)
    try { setHistory(await api.publicationHistory(id, {page})) }
    catch (err) { setError(err) } finally { setBusy(false) }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const text = String(data.get('explanation') ?? '').trim()
    if (!text) { setError(new Error('Enter an explanation.')); return }
    setBusy(true); setError(null); setMessage('')
    try {
      if (moderator) await api.moderatePublication(id, data.get('action') as PublicationDecision, text, pending?.id)
      else await api.publicationRequest(id, data.get('action') as PublicationRequest, text)
      setHistory(undefined)
      setMessage(moderator ? 'Publication review saved.' : 'Request sent to moderators.')
      await changed?.()
      await load()
    } catch (err) { setError(err) } finally { setBusy(false) }
  }

  return <section aria-label="Publication requests">
    {!open && <button type="button" onClick={() => void load()}>{moderator ? 'Review publication' : 'Request a correction or withdrawal'}</button>}
    {message && <p role="status">{message}</p>}<ErrorDisplay error={error}/>
    {open && !busy && (!history || !!error) && <button type="button" onClick={() => void load()}>Load publication history</button>}
    {history && <fieldset disabled={busy}><legend>Private publication history</legend>
      {history.entries.content.length ? <ul>{history.entries.content.map(entry => <li key={entry.id}>
        <time dateTime={entry.createdAt}>{new Date(entry.createdAt).toLocaleString()}</time>
        {entry.request && <p>{entry.request === 'CORRECTION' ? 'Correction request' : 'Withdrawal request'}: {entry.explanation}</p>}
        {entry.decision ? <p>{decisions[entry.decision]}: {entry.reason}</p> : <p>Awaiting moderation</p>}
        {entry.moderatorId && <p>Moderator {entry.moderatorId}</p>}
      </li>)}</ul> : <p>No publication requests or decisions.</p>}
      {history.entries.number > 0 && <button type="button" onClick={() => void load(history.entries.number - 1)}>Previous publication entries</button>}
      {!history.entries.last && <button type="button" onClick={() => void load(history.entries.number + 1)}>Next publication entries</button>}
      {moderator && !history.availableDecisions.length && <p>No public content to hide on this report.</p>}
      {(moderator ? history.availableDecisions.length > 0 : history.canRequest) && <form key={pending?.id ?? 'new'} onSubmit={event => void submit(event)}>
        <label>{moderator ? 'Publication decision' : 'Request type'} <select name="action" defaultValue={moderator ? '' : 'CORRECTION'} required>
          {moderator ? <><option value="">Choose a decision</option>{history.availableDecisions.map(decision =>
            <option key={decision} value={decision}>{decisions[decision]}</option>)}</> : <><option value="CORRECTION">Correction</option><option value="WITHDRAWAL">Withdrawal</option></>}
        </select></label>
        <label>{moderator ? 'Reason for decision' : 'Explain the correction or withdrawal'} <textarea name="explanation" required maxLength={2000}/></label>
        <button type="submit">{moderator ? 'Save publication decision' : 'Send private request'}</button>
      </form>}
    </fieldset>}
  </section>
}
