'use client'

import { useRouter } from 'next/navigation'
import { useId, useState } from 'react'
import { START_SITE_KEY } from '@/lib/site-config'

/** The blank to fill. Keeps the website on this device so onboarding can start with it. */
export function Composer({ label, note }: { label: string; note?: string }) {
  const id = useId()
  const router = useRouter()
  const [site, setSite] = useState('')

  function start(e: React.FormEvent) {
    e.preventDefault()
    const value = site.trim()
    try {
      if (value) localStorage.setItem(START_SITE_KEY, value)
      else localStorage.removeItem(START_SITE_KEY)
    } catch {
      /* Storage is blocked: the visitor types the website again after signing up. */
    }
    router.push('/login?new=1')
  }

  return (
    <div className="s-composer-wrap">
      <form className="s-composer" onSubmit={start}>
        <label htmlFor={id}>Your website</label>
        <input
          id={id}
          type="text"
          inputMode="url"
          autoComplete="url"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          placeholder="yourbrand.com"
          value={site}
          onChange={(e) => {
            setSite(e.target.value)
            window.dispatchEvent(new Event('blanc:key'))
          }}
        />
        <button type="submit" className="s-btn">
          {label}
        </button>
      </form>
      {note && <p className="s-composer-note">{note}</p>}
    </div>
  )
}
