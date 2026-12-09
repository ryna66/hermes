import { useEffect, useRef, useState } from 'react'
import { API_URL, api } from './api'
import { ErrorDisplay } from './components'
import type { Challenge } from './types'

function ReportAudio({id, publicAudio}: {id: string; publicAudio: boolean}) {
  const [seconds, setSeconds] = useState<number | null>(null)
  const [recording, setRecording] = useState<Blob>()
  const player = useRef<HTMLAudioElement>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<unknown>()
  useEffect(() => {
    if (!recording || !player.current) return
    const url = URL.createObjectURL(recording)
    player.current.src = url
    return () => URL.revokeObjectURL(url)
  }, [recording])
  async function loadPrivateAudio() {
    setLoading(true); setError(null)
    try { setRecording(await api.audio(id)) } catch (err) { setError(err) } finally { setLoading(false) }
  }
  async function readDuration(player: HTMLAudioElement) {
    if (Number.isFinite(player.duration)) {
      setSeconds(Math.floor(player.duration))
    } else if (typeof OfflineAudioContext !== 'undefined') {
      // Some MediaRecorder WebM files omit duration from their headers.
      try {
        const bytes = await (recording ?? await api.audio(id)).arrayBuffer()
        const decoded = await new OfflineAudioContext(1, 1, 44100).decodeAudioData(bytes)
        setSeconds(Math.floor(decoded.duration))
      } catch { /* Playback can still supply the elapsed time when it ends. */ }
    }
  }
  if (!publicAudio && !recording) return <><button type="button" disabled={loading} onClick={() => void loadPrivateAudio()}>Load private voice note</button><ErrorDisplay error={error}/></>
  return <><audio ref={player} controls preload="metadata" aria-label="Citizen voice note"
    src={publicAudio ? `${API_URL}/api/challenges/${encodeURIComponent(id)}/audio` : undefined}
    onLoadedMetadata={e => void readDuration(e.currentTarget)}
    onDurationChange={e => {if (Number.isFinite(e.currentTarget.duration)) setSeconds(Math.floor(e.currentTarget.duration))}}
    onEnded={e => {if (Number.isFinite(e.currentTarget.currentTime)) setSeconds(Math.floor(e.currentTarget.currentTime))}}/>
    <p>Duration: {seconds === null ? 'Unavailable' : `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`}</p></>
}

export default function ChallengeDescription({challenge, publicAudio = challenge.publicAudio === true}: {
  challenge: Pick<Challenge, 'id' | 'description' | 'hasAudio' | 'publicAudio' | 'publishedTranscript'>; publicAudio?: boolean
}) {
  return <>
    <p>{challenge.description}</p>
    {challenge.hasAudio && <ReportAudio key={`${challenge.id}:${publicAudio}`} id={challenge.id} publicAudio={publicAudio}/>}
    {challenge.publishedTranscript && <p><strong>Transcript: </strong>{challenge.publishedTranscript}</p>}
  </>
}
