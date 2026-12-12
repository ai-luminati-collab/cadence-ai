'use client'

import Image from 'next/image'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { MapPin } from 'lucide-react'
import { BRANDS, BUSINESS_LIST, STATE_LIST } from './sample-data'
import type { BusinessSlug, SampleState } from './types'
import s from './screens.module.css'

export type ScreenKey = 'home' | 'brand-kit' | 'week' | 'month' | 'post-detail' | 'connectors'

const NAV_ITEMS: Array<{ key: ScreenKey; label: string; href: string }> = [
  { key: 'home', label: 'Home', href: '/lab/chat-v3/screens/home' },
  { key: 'week', label: 'Week', href: '/lab/chat-v3/screens/week' },
  { key: 'month', label: 'Month', href: '/lab/chat-v3/screens/month' },
  { key: 'brand-kit', label: 'Brand Kit', href: '/lab/chat-v3/screens/brand-kit' },
  { key: 'post-detail', label: 'Post detail', href: '/lab/chat-v3/screens/post-detail' },
  { key: 'connectors', label: 'Connectors', href: '/lab/chat-v3/screens/connectors' },
]

export function parseBusiness(raw: string | null): BusinessSlug {
  if (raw === 'northline' || raw === 'kora-clay' || raw === 'grey-soul') return raw
  return 'grey-soul'
}

export function parseState(raw: string | null): SampleState {
  if (
    raw === 'normal' ||
    raw === 'first_week' ||
    raw === 'quiet' ||
    raw === 'failed' ||
    raw === 'held' ||
    raw === 'paused'
  ) {
    return raw
  }
  return 'normal'
}

export function LabShell({
  activeScreen,
  business,
  sampleState,
  capture,
  lastEvent,
  children,
}: {
  activeScreen: ScreenKey
  business: BusinessSlug
  sampleState: SampleState
  capture: boolean
  lastEvent: string
  children: React.ReactNode
}) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const brand = BRANDS[business]

  function updateQuery(nextBusiness: BusinessSlug, nextState: SampleState) {
    const params = new URLSearchParams(searchParams.toString())
    params.set('brand', nextBusiness)
    params.set('state', nextState)
    router.replace(`?${params.toString()}`, { scroll: false })
  }

  function navHref(base: string) {
    const params = new URLSearchParams({ brand: business, state: sampleState })
    if (capture) params.set('capture', '1')
    return `${base}?${params.toString()}`
  }

  return (
    <div className={s.shell}>
      <a href="#main-content" className={s.skipLink}>
        Skip to main content
      </a>

      <header className={s.topBar}>
        <div className={s.brandLockup}>
          <Image src="/brand/blanc-logo.svg" width={96} height={22} alt="Blanc" unoptimized />
          <div className={s.brandDivider}>
            <span className={s.brandName}>{brand.name}</span>
            <span className={s.brandLocation}>
              <MapPin size={13} aria-hidden="true" style={{ display: 'inline', verticalAlign: '-2px' }} />{' '}
              {brand.location}
            </span>
          </div>
        </div>

        <nav className={s.navTabs} aria-label="Workspace screens">
          {NAV_ITEMS.map((item) => (
            <Link
              key={item.key}
              href={navHref(item.href)}
              prefetch={false}
              className={s.navTab}
              aria-current={activeScreen === item.key ? 'page' : undefined}
            >
              {item.label}
            </Link>
          ))}
        </nav>
      </header>

      {!capture && (
        <div className={s.labToolbar} role="region" aria-label="Sample data switcher">
          <div className={s.labControls}>
            <label htmlFor="lab-brand-select">
              Business
              <select
                id="lab-brand-select"
                value={business}
                onChange={(e) => updateQuery(parseBusiness(e.target.value), sampleState)}
              >
                {BUSINESS_LIST.map((b) => (
                  <option key={b.slug} value={b.slug}>
                    {b.label}
                  </option>
                ))}
              </select>
            </label>

            <label htmlFor="lab-state-select">
              State
              <select
                id="lab-state-select"
                value={sampleState}
                onChange={(e) => updateQuery(business, parseState(e.target.value))}
              >
                {STATE_LIST.map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className={s.labLog} data-testid="lab-callback-log" role="status" aria-live="polite">
            {lastEvent ? `Callback: ${lastEvent}` : 'Interactive preview · Every button fires its callback'}
          </div>
        </div>
      )}

      <div className={s.plot}>
        <main id="main-content" className={s.canvas} tabIndex={-1}>
          {children}
        </main>
      </div>
    </div>
  )
}
