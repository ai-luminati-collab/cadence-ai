'use client'
import { useEffect, useRef, useState } from 'react'
import { fake } from './owner'
export function Voice({ value, onChange }: { value: string; onChange: (s: string) => void }) {
  const current = useRef<MediaRecorder | null>(null)
  const live = useRef(true)
  const [state, set] = useState('idle')
  useEffect(() => {
    live.current = true
    return () => {
      live.current = false
      const r = current.current
      if (r) {
        r.onstop = null
        r.stream.getTracks().forEach((t) => t.stop())
      }
    }
  }, [])
  async function record() {
    if (state === 'recording') {
      current.current?.stop()
      return
    }
    if (fake) {
      onChange('We bake a fresh batch for our neighbours each morning.')
      return
    }
    let stream: MediaStream | undefined
    try {
      set('requesting')
      stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      if (!live.current) {
        stream.getTracks().forEach((t) => t.stop())
        return
      }
      const r = new MediaRecorder(stream)
      current.current = r
      const chunks: Blob[] = []
      r.ondataavailable = (e) => chunks.push(e.data)
      r.onstop = async () => {
        r.stream.getTracks().forEach((t) => t.stop())
        set('sending')
        try {
          const audio = await new Promise<string>((resolve, reject) => {
            const f = new FileReader()
            f.onload = () => resolve(String(f.result).split(',')[1])
            f.onerror = reject
            f.readAsDataURL(new Blob(chunks, { type: r.mimeType }))
          })
          const response = await fetch('/api/transcribe', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ audio }),
            signal: AbortSignal.timeout(30000),
          })
          const data = await response.json()
          if (!response.ok || !data.text) throw Error()
          onChange(data.text)
          set('idle')
        } catch {
          set('error')
        }
      }
      r.start()
      set('recording')
      setTimeout(() => {
        if (r.state === 'recording') r.stop()
      }, 30000)
    } catch {
      stream?.getTracks().forEach((t) => t.stop())
      set('error')
    }
  }
  return (
    <div>
      <textarea
        aria-label="Your words"
        maxLength={500}
        value={value}
        placeholder="Type it here"
        onChange={(e) => onChange(e.target.value)}
      />
      <button type="button" disabled={state === 'sending' || state === 'requesting'} onClick={record}>
        {state === 'requesting'
          ? 'Allow the microphone to record.'
          : state === 'recording'
            ? 'Stop recording'
            : state === 'sending'
              ? 'I’m writing it down. About 30 seconds.'
              : 'Record a voice note'}
      </button>
      {state === 'error' && <p role="alert">I couldn’t hear that. Try again or type it here.</p>}
    </div>
  )
}
