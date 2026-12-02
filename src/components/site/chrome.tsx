import Link from 'next/link'
import type { ReactNode } from 'react'
import { SITE } from '@/lib/site-config'
import { NavMenu } from './nav-menu'

/* eslint-disable @next/next/no-img-element */

export const NAV_LINKS = [
  { href: '/#how', label: 'How it works' },
  { href: '/#wont', label: 'What it won’t do' },
  { href: '/#faq', label: 'Questions' },
] as const

export function Logo({ tone = 'colour', width = 132 }: { tone?: 'colour' | 'paper' | 'ink'; width?: number }) {
  const file = tone === 'colour' ? 'blanc-logo.svg' : tone === 'paper' ? 'blanc-solid-paper.svg' : 'blanc-solid-ink.svg'
  return <img src={`/brand/${file}`} alt="Blanc" width={width} height={Math.round(width / 5)} className="s-logo" />
}

export function SiteNav({ signedIn = false }: { signedIn?: boolean }) {
  const action = signedIn
    ? { href: '/dashboard', label: 'Open Blanc' }
    : { href: '/login?new=1', label: 'Plan my month' }
  return (
    <header className="s-nav">
      <div className="s-wrap s-nav-row">
        <Link href="/" className="s-nav-logo" aria-label="Blanc, home">
          <Logo />
        </Link>
        <nav className="s-nav-links" aria-label="Main">
          {NAV_LINKS.map((l) => (
            <Link key={l.href} href={l.href}>
              {l.label}
            </Link>
          ))}
        </nav>
        <div className="s-nav-actions">
          {!signedIn && (
            <Link href="/login" className="s-nav-login">
              Log in
            </Link>
          )}
          <Link href={action.href} className="s-btn" aria-label={action.label}>
            <span className="w-long">{action.label}</span>
            <span className="w-short">{signedIn ? 'Open' : 'Start'}</span>
          </Link>
          <NavMenu links={[...NAV_LINKS, { href: '/docs', label: 'Docs' }, ...(signedIn ? [] : [{ href: '/login', label: 'Log in' }])]} />
        </div>
      </div>
    </header>
  )
}

export function SiteFooter() {
  return (
    <footer className="s-footer">
      <div className="s-wrap s-footer-row">
        <div className="s-footer-brand">
          <Logo tone="paper" width={132} />
          <p>Blanc plans and drafts your social posts. You approve every one.</p>
        </div>
        <nav aria-label="Footer" className="s-footer-links">
          <Link href="/docs">Docs</Link>
          <Link href="/privacy">Privacy</Link>
          <Link href="/terms">Terms</Link>
          <Link href="/data-deletion">Data deletion</Link>
          <a href={`mailto:${SITE.contactEmail}`}>Contact</a>
        </nav>
      </div>
    </footer>
  )
}

/** Small legal links for pages that have no full footer. */
export function SiteFooterLinks() {
  return (
    <p className="s-small" style={{ marginTop: 36, display: 'flex', gap: 20, flexWrap: 'wrap' }}>
      <Link href="/">Home</Link>
      <Link href="/privacy">Privacy</Link>
      <Link href="/terms">Terms</Link>
    </p>
  )
}

/** Shared frame: skip link, nav, content, footer. */
export function SiteShell({ children, signedIn = false }: { children: ReactNode; signedIn?: boolean }) {
  return (
    <div className="site">
      <a href="#main" className="s-skip">
        Skip to content
      </a>
      <SiteNav signedIn={signedIn} />
      <main id="main">{children}</main>
      <SiteFooter />
    </div>
  )
}
