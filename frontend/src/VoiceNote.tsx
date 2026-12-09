import { useEffect, useRef } from 'react'

export default function VoiceNote({audio}: {audio: Blob}) {
  const player = useRef<HTMLAudioElement>(null)
  useEffect(() => {
    const url = URL.createObjectURL(audio)
    player.current!.src = url
    return () => URL.revokeObjectURL(url)
  }, [audio])
  return <audio controls ref={player} aria-label="Citizen voice note"/>
}
