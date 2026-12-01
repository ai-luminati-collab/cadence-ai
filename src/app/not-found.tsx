import Link from 'next/link'
import { SiteShell } from '@/components/site/chrome'
import { BlankTile } from '@/components/site/tiles'

export default function NotFound() {
  return (
    <SiteShell>
      <div className="s-wrap s-lost">
        <BlankTile className="s-lost-tile" />
        <h1 className="s-poster">Nothing here yet.</h1>
        <p className="s-lead" style={{ marginTop: 20 }}>
          Suspiciously calm. The page you asked for does not exist.
        </p>
        <p style={{ marginTop: 32 }}>
          <Link href="/" className="s-btn">
            Back to the start
          </Link>
        </p>
      </div>
    </SiteShell>
  )
}
