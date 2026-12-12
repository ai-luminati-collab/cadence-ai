import Link from 'next/link'
import type { Metadata } from 'next'
import s from './screens.module.css'

export const metadata: Metadata = {
  title: 'Blanc · Main screens',
  robots: { index: false, follow: false },
}

const ROUTES = [
  { href: '/lab/chat-v3/screens/home', title: 'Home', desc: 'What’s next, 7-day schedule, last 30 days, top & quietest post, tasks, connectors, competitors, team, chat, pause & resume.' },
  { href: '/lab/chat-v3/screens/brand-kit', title: 'Brand Kit', desc: 'Ten marketer-synthesised sections, in-place Add/Edit/Remove, tucked evidence, product library, and reserved 3D brand brain space.' },
  { href: '/lab/chat-v3/screens/week', title: 'Week', desc: 'Seven-day schedule, weekly note, at most one decision with deadline & default, edit lessons, and results vs targets.' },
  { href: '/lab/chat-v3/screens/month', title: 'Month', desc: 'Because X doing Y plan, finished post previews, review flags, held posts, single batch approval, rethink, and next month.' },
  { href: '/lab/chat-v3/screens/post-detail', title: 'Post detail', desc: 'Native platform previews, why this post, caption edit, swap picture, use my photo, move, remove, share now, and published result.' },
  { href: '/lab/chat-v3/screens/connectors', title: 'Connectors', desc: 'Honest read, direct publish, private upload, and share-only capabilities with Connect, Fix, Share, Disconnect, and Delete brand.' },
]

export default function ScreensIndexPage() {
  return (
    <div className={s.shell}>
      <div className={s.plot}>
        <main className={s.canvas}>
          <div className={s.nameplate}>
            <span className={s.eyebrow}>Blanc · Owner screens</span>
            <h1 className={s.h1}>Six screens after setup</h1>
            <p className={s.lead}>Open any screen below to inspect all three businesses across all six states.</p>
          </div>
          <div className={s.connectorGrid}>
            {ROUTES.map((route) => (
              <section key={route.href} className={s.section}>
                <h2 className={s.h2}>{route.title}</h2>
                <p style={{ margin: '8px 0 12px' }}>{route.desc}</p>
                <Link href={route.href} className={s.primaryBtn}>
                  Open {route.title}
                </Link>
              </section>
            ))}
          </div>
        </main>
      </div>
    </div>
  )
}
