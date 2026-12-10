import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, ApiError, transcribeAudio } from './api'
import { ErrorDisplay } from './components'
import { categories, categoryLabels } from './challenge-options'
import VoiceNote from './VoiceNote'
import LocationPicker from './LocationPicker'
import type { Category, Challenge, ChallengeInput } from './types'

import { audioTypes, photoTypes, validateChallenge } from './challenge-validation'
import type { ChallengeError, ChallengeFields } from './challenge-validation'

export default function SubmitChallenge() {
  const [fields, setFields] = useState<ChallengeFields>({title:'', description:'', district:'', affectedPeople:'1', latitude:'', longitude:'', category:''})
  const [photo, setPhoto] = useState<File>(); const [audio, setAudio] = useState<File>()
  const [publishAudio, setPublishAudio] = useState(false)
  const [errors, setErrors] = useState<ChallengeError[]>([]); const [error, setError] = useState<unknown>(null)
  const [busy, setBusy] = useState(false); const [transcribing, setTranscribing] = useState(false)
  const [message, setMessage] = useState(''); const [created, setCreated] = useState<Challenge | null>(null)
  const [recording, setRecording] = useState(false); const [starting, setStarting] = useState(false)
  const recorder = useRef<MediaRecorder | null>(null); const stream = useRef<MediaStream | null>(null)
  const mounted = useRef(true)
  const feedback = useRef<HTMLDivElement>(null); const confirmation = useRef<HTMLHeadingElement>(null)
  useEffect(() => {if (errors.length || error) feedback.current?.focus()}, [errors, error])
  useEffect(() => {if (created) confirmation.current?.focus()}, [created])
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; if (recorder.current?.state === 'recording') recorder.current.stop(); stream.current?.getTracks().forEach(t => t.stop()) } }, [])
  const change = (key: keyof ChallengeFields, value: string) => setFields(f => ({...f, [key]:value}))
  const location = (latitude: string, longitude: string) => setFields(f => ({...f, latitude, longitude}))
  const inputProps = (field: ChallengeError['field']) => ({id:`report-${field}`, 'aria-invalid': errors.some(e => e.field === field),
    'aria-describedby': errors.map((e,i) => e.field === field ? `report-error-${i}` : '').filter(Boolean).join(' ') || undefined})
  async function record() {
    setError(null); setStarting(true)
    try {
      if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) throw new Error('Recording is unavailable in this browser. Upload an audio file instead.')
      const media = await navigator.mediaDevices.getUserMedia({audio:true})
      if (!mounted.current) { media.getTracks().forEach(t => t.stop()); return }
      stream.current = media
      const instance = new MediaRecorder(media); recorder.current = instance
      const chunks: Blob[] = []
      instance.ondataavailable = event => { if (event.data.size) chunks.push(event.data) }
      instance.onstop = () => {
        media.getTracks().forEach(t => t.stop())
        if (mounted.current) {
          const type = (instance.mimeType || chunks[0]?.type || 'audio/webm').split(';')[0]
          setAudio(new File(chunks, 'voice-note', {type})); setPublishAudio(false); setRecording(false)
        }
      }
      instance.onerror = () => { media.getTracks().forEach(t => t.stop()); if (mounted.current) { setRecording(false); setError(new Error('Recording failed. Upload audio or enter the description manually.')) } }
      instance.start(); setRecording(true)
    } catch (err) { stream.current?.getTracks().forEach(t => t.stop()); if (mounted.current) setError(err) }
    finally { if (mounted.current) setStarting(false) }
  }
  async function transcribe() {
    setError(null); setMessage('')
    if (!audio || audio.size < 1 || audio.size > 1048576 || !/^audio\/[A-Za-z0-9.+-]+$/.test(audio.type.split(';')[0])) {
      setError(new Error('Choose audio containing 1 to 1048576 bytes with an audio media type to transcribe.')); return
    }
    setTranscribing(true)
    try {
      const result = await transcribeAudio(audio)
      if (result.status !== 'MANUAL_ENTRY' && result.text?.trim()) change('description', result.text)
      setMessage(result.message)
    } catch (err) { setError(err); setMessage('Please enter the problem description manually.') }
    finally { setTranscribing(false) }
  }
  async function submit() {
    setError(null); const invalid = validateChallenge(fields, photo, audio); setErrors(invalid)
    if (invalid.length) return
    setBusy(true)
    const input: ChallengeInput = {...fields, latitude:Number(fields.latitude), longitude:Number(fields.longitude), affectedPeople:Number(fields.affectedPeople), category: fields.category ? fields.category as Category : null}
    if (audio) input.publishAudio = publishAudio
    try { setCreated(await api.submitChallenge(input, photo, audio)) }
    catch (err) {
      setError(err)
      if (err instanceof ApiError) setErrors(err.fieldErrors.filter(e => [...Object.keys(fields), 'photo', 'audio'].includes(e.field)) as ChallengeError[])
    } finally { setBusy(false) }
  }
  if (created) return <section className="citizen-content"><h1 ref={confirmation} tabIndex={-1}>Your report was submitted.</h1>
    <p role="status">{created.aiStatus === 'MANUAL_REVIEW' ? 'Your report is saved and awaiting manual review by a moderator.' : 'A moderator will review your report before it appears publicly.'}</p>
    <p><Link to={`/challenges/${encodeURIComponent(created.id)}`}>View your challenge</Link></p><Link to="/my-challenges">Follow progress in My challenges</Link></section>
  return <div className="citizen-content"><h1>Submit challenge</h1><p>Describe the problem, choose its location and review what visitors will see before submitting.</p>
    <div ref={feedback} tabIndex={-1} className={errors.length || error ? 'submission-feedback' : undefined}>
      <ErrorDisplay error={error}/>{errors.length > 0 && <section role="alert" aria-label="Report corrections"><h2>Check the following fields</h2><ul>{errors.map((e,i) => <li key={i} id={`report-error-${i}`}><a href={`#report-${e.field}`} onClick={event => {event.preventDefault(); document.getElementById(`report-${e.field}`)?.focus()}}>{e.message}</a></li>)}</ul></section>}
    </div>
    <form noValidate onSubmit={e => {e.preventDefault(); void submit()}} aria-busy={busy}><fieldset disabled={busy}><legend>Report a problem</legend>
    <fieldset><legend>Problem details</legend>
    <label>Title <input {...inputProps('title')} required maxLength={255} value={fields.title} onChange={e => change('title', e.target.value)}/></label>
    <label>Description <textarea {...inputProps('description')} required maxLength={10000} rows={6} value={fields.description} onChange={e => change('description', e.target.value)}/></label>
    <p>Title and description together can contain up to 10,000 characters, including the space between them.</p>
    <label>Affected people <input {...inputProps('affectedPeople')} required type="number" min={1} max={2147483647} step={1} value={fields.affectedPeople} onChange={e => change('affectedPeople', e.target.value)}/></label>
    <label>Category (optional) <select {...inputProps('category')} value={fields.category} onChange={e => change('category', e.target.value)}><option value="">No category suggestion</option>{categories.map(c => <option key={c} value={c}>{categoryLabels[c]}</option>)}</select></label>
    </fieldset>
    <fieldset><legend>Location</legend>
    <label>District <input {...inputProps('district')} required maxLength={255} value={fields.district} onChange={e => change('district', e.target.value)}/></label>
    <p>Enter coordinates directly, use your location or select a point on the map. Visitors see only the district.</p>
    <button type="button" onClick={() => {setError(null); if (!navigator.geolocation) {setError(new Error('Geolocation is unavailable. Enter coordinates or select the map.')); return} navigator.geolocation.getCurrentPosition(p => location(String(p.coords.latitude), String(p.coords.longitude)), e => setError(new Error(`Unable to get your location: ${e.message}`)))}}>Use my location</button>
    <div className="coordinate-fields"><label>Latitude <input {...inputProps('latitude')} required type="number" min={-90} max={90} step="any" value={fields.latitude} onChange={e => change('latitude', e.target.value)}/></label>
    <label>Longitude <input {...inputProps('longitude')} required type="number" min={-180} max={180} step="any" value={fields.longitude} onChange={e => change('longitude', e.target.value)}/></label></div>
    <LocationPicker latitude={fields.latitude} longitude={fields.longitude} onChange={location}/>
    </fieldset>
    <fieldset><legend>Optional evidence</legend>
    <label>Photo (optional) <input {...inputProps('photo')} type="file" accept={photoTypes.join(',')} onChange={e => setPhoto(e.target.files?.[0])}/></label>
    <fieldset disabled={transcribing || recording || starting}><legend>Voice note (optional)</legend><label>Upload audio <input {...inputProps('audio')} type="file" accept={audioTypes.join(',')} onChange={e => {setAudio(e.target.files?.[0]); setPublishAudio(false); setMessage('')}}/></label><button type="button" onClick={() => void record()}>Record audio</button><button type="button" disabled={!audio} onClick={() => void transcribe()}>{transcribing ? 'Transcribing…' : 'Transcribe audio'}</button></fieldset>
    {recording && <button type="button" onClick={() => recorder.current?.stop()}>Stop recording</button>}
    {audio && <><VoiceNote audio={audio}/><p>Selected audio: {audio.name} ({audio.size} bytes).</p>
      <label className="recording-consent"><input type="checkbox" checked={publishAudio} onChange={e => setPublishAudio(e.target.checked)}/> Allow visitors to play this recording after validation</label>
      <button type="button" disabled={recording || transcribing} onClick={() => {setAudio(undefined); setPublishAudio(false); setMessage('')}}>Remove audio</button></>}
    <p>Upload PNG, JPEG, WebP or GIF photos and WAV, WebM, Ogg, MP3 or M4A audio, up to 1 MiB each. Transcription supports audio up to 1 MiB, in English. You can edit the description after transcription.</p>{message && <p role="status">{message}</p>}
    </fieldset>
    <section aria-label="Public preview"><h2>Public preview after moderator validation</h2>
      <dl><dt>Title</dt><dd>{fields.title.trim() || 'Add a title'}</dd><dt>Description</dt><dd>{fields.description.trim() || 'Add a description'}</dd>
        <dt>Location</dt><dd>{fields.district.trim() || 'Add a district'}</dd><dt>Affected people</dt><dd>{fields.affectedPeople}</dd>
        <dt>Voice note</dt><dd>{audio ? publishAudio ? 'Visitors can play it' : 'Private to you and moderators' : 'None'}</dd></dl>
      <p>Visitors see your district. You, moderators and the assigned university can see the exact location. Only you and moderators can access the photo. You can publish a reviewed transcript separately from the report page.</p>
    </section>
    <button className="primary-action" disabled={transcribing || recording || starting}>{busy ? 'Submitting…' : 'Submit challenge'}</button>
  </fieldset></form></div>
}
