import type { ReactNode } from 'react'
import { SiteShell } from './chrome'

/** Frame for the legal pages: a title, a date, a short intro, then plain text. */
export function LegalShell({
  title,
  meta,
  intro,
  children,
}: {
  title: string
  meta: string
  intro?: ReactNode
  children: ReactNode
}) {
  return (
    <SiteShell>
      <div className="s-wrap">
        <header className="s-legal-top">
          <h1 className="s-poster" style={{ fontSize: 'clamp(40px, 6vw, 80px)' }}>
            {title}
          </h1>
          <p className="s-legal-meta">{meta}</p>
          {intro && <div className="s-lead" style={{ marginTop: 20 }}>{intro}</div>}
        </header>
        <div className="s-legal-body">
          <div className="s-prose">{children}</div>
        </div>
      </div>
    </SiteShell>
  )
}
