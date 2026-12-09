'use client'

import React, { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Check, ExternalLink, Loader2, X } from 'lucide-react'
import { findPages, type Platform } from './onboarding-api'

const PLATFORM_OPTIONS: Array<{
  key: Platform
  label: string
  oauthProvider: 'meta' | 'linkedin' | null
  placeholder: string
}> = [
  {
    key: 'instagram',
    label: 'Instagram',
    oauthProvider: 'meta',
    placeholder: 'https://www.instagram.com/yourbrand/',
  },
  {
    key: 'linkedin',
    label: 'LinkedIn',
    oauthProvider: 'linkedin',
    placeholder: 'https://www.linkedin.com/company/yourbrand/',
  },
  {
    key: 'facebook',
    label: 'Facebook',
    oauthProvider: 'meta',
    placeholder: 'https://www.facebook.com/yourbrand/',
  },
  {
    key: 'x',
    label: 'X',
    oauthProvider: null,
    placeholder: 'https://x.com/yourbrand',
  },
]

function isValidLinkedInPageLink(value: string): boolean {
  const trimmed = value.trim()
  if (!trimmed) return true
  const normalized = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : /^(?:www\.)?(?:[a-z]{2,3}\.)?linkedin\.com\//i.test(trimmed)
      ? `https://${trimmed}`
      : ''
  if (!normalized) return false
  try {
    const url = new URL(normalized)
    const host = url.hostname.toLowerCase()
    if (!/^(?:www\.|[a-z]{2,3}\.)?linkedin\.com$/.test(host)) return false
    const parts = url.pathname.split('/').filter(Boolean)
    return parts.length >= 2 && (parts[0] === 'company' || parts[0] === 'in')
  } catch {
    return false
  }
}

export interface StepPlatformsProps {
  brandId: string
  brandName: string
  website?: string
  selectedPlatforms: string[]
  platformHandles: Record<string, string>
  onChange: (nextPlatforms: string[], nextHandles: Record<string, string>) => void
  onBack: () => void
  onContinue: () => void
}

export function StepPlatforms({
  brandId,
  brandName,
  website,
  selectedPlatforms,
  platformHandles,
  onChange,
  onBack,
  onContinue,
}: StepPlatformsProps) {
  const [lookingUp, setLookingUp] = useState(false)
  const [lookupDone, setLookupDone] = useState(false)
  const [connected, setConnected] = useState<{ meta: boolean; linkedin: boolean }>({
    meta: false,
    linkedin: false,
  })
  const [connectError, setConnectError] = useState<string | null>(null)
  // Meta is connected but the shared Page has no Instagram professional account linked to it.
  const [metaWithoutInstagram, setMetaWithoutInstagram] = useState(false)
  const fetchedForBrandRef = useRef<string | null>(null)
  const handlesRef = useRef(platformHandles)
  const platformsRef = useRef(selectedPlatforms)

  useEffect(() => {
    handlesRef.current = platformHandles
  }, [platformHandles])

  useEffect(() => {
    platformsRef.current = selectedPlatforms
  }, [selectedPlatforms])

  const refreshConnectionStatus = useCallback(async () => {
    if (!brandId) return
    const qs = `?brandId=${encodeURIComponent(brandId)}`
    const [m, l] = await Promise.all([
      fetch(`/api/auth/meta/status${qs}`)
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
      fetch(`/api/auth/linkedin/status${qs}`)
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
    ])
    setConnected({
      meta: Boolean(m?.connected),
      linkedin: Boolean(l?.connected),
    })
    // The connected account is the real one: fill the Instagram link from it when the field is still empty.
    const igUsername = typeof m?.igUsername === 'string' ? m.igUsername.trim() : ''
    setMetaWithoutInstagram(Boolean(m?.connected) && !igUsername)
    if (igUsername && !handlesRef.current.instagram?.trim()) {
      const next = { ...handlesRef.current, instagram: `https://www.instagram.com/${igUsername}/` }
      handlesRef.current = next
      onChange(platformsRef.current, next)
    }
  }, [brandId, onChange])

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void refreshConnectionStatus()
    }, 0)
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== window.location.origin) return
      const data = e.data as { type?: string; provider?: 'meta' | 'linkedin'; ok?: boolean; error?: string } | null
      if (data?.type === 'blanc:oauth-done') {
        if (data.ok && data.provider) {
          setConnected((prev) => ({ ...prev, [data.provider!]: true }))
          setConnectError(null)
        } else if (data.error) {
          setConnectError(data.error)
        }
        void refreshConnectionStatus()
      }
    }
    const onFocus = () => void refreshConnectionStatus()
    window.addEventListener('message', onMessage)
    window.addEventListener('focus', onFocus)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('message', onMessage)
      window.removeEventListener('focus', onFocus)
    }
  }, [refreshConnectionStatus])

  // Automatically look up the brand's own pages once per brand
  useEffect(() => {
    if (!brandId || !brandName.trim()) return
    if (fetchedForBrandRef.current === brandId) return

    let cancelled = false
    const run = async () => {
      await Promise.resolve()
      if (cancelled) return
      fetchedForBrandRef.current = brandId
      setLookingUp(true)
      try {
        const found = await findPages(brandId, brandName, website)
        if (cancelled) {
          fetchedForBrandRef.current = null
          return
        }
        if (found?.handles) {
          const merged: Record<string, string> = { ...handlesRef.current }
          for (const [k, v] of Object.entries(found.handles)) {
            if (v && !merged[k]) merged[k] = v
          }
          onChange(platformsRef.current, merged)
        }
      } finally {
        if (!cancelled) {
          setLookingUp(false)
          setLookupDone(true)
        }
      }
    }
    void run()

    return () => {
      cancelled = true
    }
  }, [brandId, brandName, website, onChange])

  const isTicked = (label: string) =>
    selectedPlatforms.some((p) => p.toLowerCase() === label.toLowerCase())

  const togglePlatform = (label: string) => {
    const exists = isTicked(label)
    const next = exists
      ? selectedPlatforms.filter((p) => p.toLowerCase() !== label.toLowerCase())
      : [...selectedPlatforms, label]
    onChange(next, platformHandles)
  }

  const updateHandle = (key: Platform, value: string) => {
    const next = { ...platformHandles }
    if (value.trim()) next[key] = value
    else delete next[key]
    onChange(selectedPlatforms, next)
  }

  const openConnectPopup = (provider: 'meta' | 'linkedin') => {
    setConnectError(null)
    const url = `/api/auth/${provider}/connect?brandId=${encodeURIComponent(brandId)}&popup=1`
    const popup = window.open(url, `blanc_connect_${provider}`, 'popup=yes,width=620,height=720,noopener=no')
    if (popup) {
      const timer = window.setInterval(() => {
        if (popup.closed) {
          window.clearInterval(timer)
          void refreshConnectionStatus()
        }
      }, 600)
    }
  }

  return (
    <div className="ob-stack" data-testid="step-platforms">
      <div className="space-y-3">
        <p className="ob-kicker">Your platforms</p>
        <h1 className="ob-title">Where will {brandName || 'your brand'} post?</h1>
        <p className="ob-lead">
          Tick the channels you want in your plan and calendar. BLANC looks up your pages automatically so you can confirm or fix them.
        </p>
      </div>

      {connectError && (
        <div role="alert" className="ob-notice-err">
          {connectError}
        </div>
      )}

      <div className="space-y-3">
        {PLATFORM_OPTIONS.map((opt) => {
          const checked = isTicked(opt.label)
          const handleVal = platformHandles[opt.key] || ''
          const isConnected = opt.oauthProvider ? connected[opt.oauthProvider] : false

          return (
            <div key={opt.key} className="ob-platform-row" data-checked={checked ? 'true' : 'false'}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <label className="inline-flex items-center gap-3 cursor-pointer text-lg font-medium select-none">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => togglePlatform(opt.label)}
                    className="w-5 h-5 accent-[#2a3bff] cursor-pointer"
                  />
                  <span>{opt.label}</span>
                </label>

                {checked && opt.oauthProvider && (
                  isConnected ? (
                    <span className="ob-chip-good" data-testid={`connected-${opt.key}`}>
                      <Check className="w-4 h-4" /> Connected
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => openConnectPopup(opt.oauthProvider!)}
                      className="s-btn-line ob-btn-sm"
                      data-testid={`connect-${opt.key}`}
                    >
                      Connect {opt.label} <ExternalLink className="w-3.5 h-3.5" />
                    </button>
                  )
                )}

                {checked && !opt.oauthProvider && (
                  <span className="text-sm" style={{ color: 'var(--soft)' }}>
                    Direct posting comes later
                  </span>
                )}
              </div>

              {checked && (
                <div className="space-y-2 pt-1">
                  {lookingUp && !handleVal ? (
                    <p className="text-sm inline-flex items-center gap-2" style={{ color: 'var(--soft)' }}>
                      <Loader2 className="w-4 h-4 animate-spin" /> Looking up your {opt.label} page...
                    </p>
                  ) : (
                    <>
                      {!handleVal && opt.key === 'instagram' && metaWithoutInstagram ? (
                        <p className="text-sm font-medium" style={{ color: 'var(--soft)' }} data-testid="meta-no-instagram">
                          Facebook is connected, but no Instagram account came with it. In Instagram, switch to a professional
                          account and link it to your Facebook Page, then connect again. Or paste your Instagram link here.
                        </p>
                      ) : !handleVal && lookupDone && (
                        <p className="text-sm font-medium" style={{ color: 'var(--soft)' }} data-testid={`not-found-${opt.key}`}>
                          Not found. Paste your {opt.label} link if you have one (optional).
                        </p>
                      )}
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          aria-label={`${opt.label} page link`}
                          value={handleVal}
                          onChange={(e) => updateHandle(opt.key, e.target.value)}
                          placeholder={opt.placeholder}
                          className="ob-input flex-1"
                        />
                        {handleVal && (
                          <button
                            type="button"
                            onClick={() => updateHandle(opt.key, '')}
                            aria-label={`Remove ${opt.label} page`}
                            className="ob-icon-remove"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                      {opt.key === 'linkedin' && handleVal.trim() && !isValidLinkedInPageLink(handleVal) && (
                        <p
                          className="text-sm font-medium"
                          style={{ color: '#b42318' }}
                          data-testid="linkedin-link-hint"
                        >
                          Paste the full LinkedIn page link
                        </p>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>
          )
        })}
      </div>

      <div className="ob-nav-bar">
        <button type="button" onClick={onBack} className="s-btn-line">
          <ArrowLeft className="w-4 h-4 mr-1.5" /> Back
        </button>
        <div className="ob-nav-right">
          <button
            type="button"
            onClick={onContinue}
            disabled={selectedPlatforms.length === 0}
            className="s-btn"
          >
            Continue <ArrowRight className="w-4 h-4 ml-1.5" />
          </button>
        </div>
      </div>
    </div>
  )
}
