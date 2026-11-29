import type { Metadata } from 'next'
import Link from 'next/link'

export const metadata: Metadata = {
  title: 'Terms of Service | BLANC',
  description: 'Terms of Service for BLANC Autonomous Creative Agency OS.',
}

export default function TermsOfServicePage() {
  return (
    <div className="min-h-screen bg-black text-white px-6 py-14 sm:py-20">
      <div className="max-w-3xl mx-auto space-y-10">
        <header className="space-y-3 border-b border-white/15 pb-8">
          <div className="flex items-center justify-between">
            <Link href="/" className="text-xs font-mono uppercase tracking-[0.22em] text-white/70 hover:text-white">
              BLANC
            </Link>
            <span className="text-xs font-mono text-white/50">Last updated: November 29, 2026</span>
          </div>
          <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight">Terms of Service</h1>
          <p className="text-sm text-white/65 leading-relaxed">
            By accessing or using BLANC (<span className="text-white">https://cadence-ai-one.vercel.app</span>), you
            agree to these Terms of Service.
          </p>
        </header>

        <section className="space-y-3">
          <h2 className="text-lg font-semibold">1. Use of Service</h2>
          <p className="text-sm text-white/75 leading-relaxed">
            BLANC provides AI-assisted marketing strategy, brand memory management, visual generation, and direct
            publishing tools for authorized business and creator accounts. You remain responsible for reviewing and
            approving all content published through your connected social accounts.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="text-lg font-semibold">2. Third-Party Platform Compliance</h2>
          <p className="text-sm text-white/75 leading-relaxed">
            When you connect Meta (Instagram and Facebook Pages) or LinkedIn accounts, you agree to comply with Meta
            Platform Terms, Instagram Community Guidelines, and LinkedIn User Agreements. You must only connect accounts
            and Pages that you own or have explicit administrative authorization to manage.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="text-lg font-semibold">3. Ownership of Content</h2>
          <p className="text-sm text-white/75 leading-relaxed">
            You retain full ownership of all brand materials, logos, copy, and visual outputs created inside your BLANC
            workspace. We claim no ownership over your intellectual property or published posts.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="text-lg font-semibold">4. Termination &amp; Data Deletion</h2>
          <p className="text-sm text-white/75 leading-relaxed">
            You may disconnect your social accounts or request complete deletion of your workspace data at any time via
            our{' '}
            <Link href="/data-deletion" className="underline text-white">
              Data Deletion page
            </Link>{' '}
            or by emailing{' '}
            <a href="mailto:yashranka.sk@gmail.com" className="underline text-white">
              yashranka.sk@gmail.com
            </a>
            .
          </p>
        </section>

        <footer className="pt-8 border-t border-white/15 flex flex-wrap items-center gap-6 text-xs text-white/55 font-mono">
          <Link href="/" className="hover:text-white">Home</Link>
          <Link href="/privacy" className="hover:text-white">Privacy Policy</Link>
          <Link href="/data-deletion" className="hover:text-white">Data Deletion</Link>
        </footer>
      </div>
    </div>
  )
}
