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
  const picker = useRef<HTMLInputElement>(null)
  async function transcribe(blob: Blob) {
    if (!blob.size || blob.size > 3_000_000) {
      set('invalid')
      return
    }
    set('sending')
    try {
      const audio = await new Promise<string>((resolve, reject) => {
        const f = new FileReader()
        f.onload = () => resolve(String(f.result).split(',')[1])
        f.onerror = reject
        f.readAsDataURL(blob)
      })
      const data = fake
        ? { text: 'We bake fresh bread every morning.' }
        : await (async () => {
            const response = await fetch('/api/transcribe', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ audio }),
              signal: AbortSignal.timeout(30000),
            })
            if (!response.ok) throw Error()
            return response.json()
          })()
      if (!data.text) throw Error()
      if (live.current) {
        onChange(data.text)
        set('idle')
      }
    } catch {
      if (live.current) set('error')
    }
  }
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
        await transcribe(new Blob(chunks, { type: r.mimeType }))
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
      <input
        type="file"
        hidden
        ref={picker}
        accept="audio/webm,.webm"
        aria-label="Saved voice note"
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (!file) return
          if (!/\.webm$/i.test(file.name)) return set('invalid')
          void transcribe(file)
        }}
      />
      <button
        type="button"
        disabled={['recording', 'sending', 'requesting'].includes(state)}
        onClick={() => picker.current?.click()}
      >
        Choose a WebM voice note
      </button>
      {state === 'invalid' && <p role="alert">Choose a WebM recording up to 3 MB.</p>}
      {state === 'error' && <p role="alert">I couldn’t hear that. Try again or type it here.</p>}
    </div>
  )
}
