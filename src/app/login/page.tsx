import { Metadata } from 'next'
import { SiteNav, SiteFooterLinks } from '@/components/site/chrome'
import { TileStrip } from '@/components/site/tiles'
import { LoginForm } from './components/login-form'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Log in',
  description: 'Log in to Blanc. Your brands and calendars are saved to your account.',
}

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ new?: string }> }) {
  const params = await searchParams
  return (
    <div className="site">
      <a href="#main" className="s-skip">
        Skip to content
      </a>
      <SiteNav />
      <main id="main" className="s-auth">
        <aside className="s-auth-side on-blue">
          <div className="s-auth-side-text">
            <p className="s-poster">Fill the blank.</p>
            <p className="s-lead">Blanc plans and drafts your social posts. You approve every one.</p>
          </div>
          <TileStrip count={14} seed={21} blank={4} />
        </aside>
        <section className="s-auth-main">
          <div>
            <LoginForm initialSignUp={params.new === '1'} />
            <SiteFooterLinks />
          </div>
        </section>
      </main>
    </div>
  )
}
