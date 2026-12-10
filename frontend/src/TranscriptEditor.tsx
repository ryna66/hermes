import { useState } from 'react'
import { api, transcribeAudio } from './api'
import { ErrorDisplay } from './components'
import type { Challenge } from './types'

export default function TranscriptEditor({id, published, publicReport, onPublish}: {
  id: string; published: string | null; publicReport?: boolean; onPublish: (saved: Challenge) => void
}) {
  const [text, setText] = useState(published ?? '')
  const [previous, setPrevious] = useState(published)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>()
  const [message, setMessage] = useState('')

  async function generate() {
    setBusy(true); setError(null); setMessage('')
    try {
      const draft = await transcribeAudio(await api.audio(id))
      if (draft.status !== 'MANUAL_ENTRY' && draft.text?.trim()) {
        setText(draft.text)
        setMessage('Review the draft before publishing.')
      } else setMessage('Transcription unavailable. Listen to the recording and enter the transcript manually.')
    } catch (e) { setError(e) } finally { setBusy(false) }
  }

  async function publish() {
    setBusy(true); setError(null); setMessage('')
    try {
      const saved = await api.publishTranscript(id, text.trim(), previous)
      onPublish(saved)
      setPrevious(saved.publishedTranscript ?? null)
      setText(saved.publishedTranscript ?? '')
      setMessage(saved.publicReport === false ? 'Transcript saved for publication after validation.' : 'Your transcript was published.')
    } catch (e) { setError(e) } finally { setBusy(false) }
  }

  return <fieldset disabled={busy}><legend>Review voice-note transcript</legend>
    {publicReport === false && <p>The reviewed transcript becomes public when a moderator validates the report.</p>}
    <button type="button" disabled={!!text.trim()} onClick={generate}>Generate transcript draft</button>
    <label>Transcript to publish <textarea maxLength={5000} value={text} onChange={e => {setText(e.target.value); setMessage('')}}/></label>
    <button type="button" disabled={!text.trim() || text.length > 5000 || text.trim() === published} onClick={publish}>Publish transcript</button>
    <ErrorDisplay error={error}/>{message && <p role="status">{message}</p>}
  </fieldset>
}
