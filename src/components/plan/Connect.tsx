'use client'
import { useEffect, useState } from 'react'
import { names } from '@/lib/plan/model'
import type { Platform } from '@/lib/v1/contract'
import { fake } from '@/components/onboarding/owner'
export function Connect({
  brandId,
  platform,
  onLinked,
}: {
  brandId: string
  platform: Platform
  onLinked?: (url: string) => void
}) {
  const [connected, set] = useState(false)
  const [error, fail] = useState(false)
  const provider = platform === 'linkedin' ? 'linkedin' : 'meta'
  const base = '/api/auth/' + provider
  useEffect(() => {
    if (fake || platform === 'x') return
    let alive = true
    async function check() {
      try {
        const r = await fetch(base + '/status?brandId=' + encodeURIComponent(brandId))
        const data = await r.json()
        if (!alive || !r.ok) return
        const ok = platform === 'instagram' ? !!data.igUsername : !!data.connected
        set(ok)
        if (ok && platform === 'instagram') onLinked?.('https://www.instagram.com/' + data.igUsername + '/')
      } catch {
        if (alive) fail(true)
      }
    }
    void check()
    window.addEventListener('focus', check)
    return () => {
      alive = false
      window.removeEventListener('focus', check)
    }
  }, [base, brandId, platform, onLinked])
  if (platform === 'x') return <small>Share by hand</small>
  if (connected) return <small>Connected</small>
  return (
    <>
      <button
        onClick={() => {
          if (fake) {
            set(true)
            return
          }
          fail(
            !window.open(
              base + '/connect?brandId=' + encodeURIComponent(brandId) + '&popup=1',
              'blanc_connect_' + provider,
              'popup=yes,width=620,height=720',
            ),
          )
        }}
      >
        Connect {names[platform]}
      </button>
      {error && <small>Allow pop-ups and try again.</small>}
    </>
  )
}
