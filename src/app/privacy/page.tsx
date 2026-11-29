import type { Metadata } from 'next'
import Link from 'next/link'

export const metadata: Metadata = {
  title: 'Privacy Policy | BLANC',
  description: 'Privacy Policy for BLANC Autonomous Creative Agency OS, including Meta Instagram, Facebook Pages, and LinkedIn integrations.',
}

export default function PrivacyPolicyPage() {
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
          <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight">Privacy Policy</h1>
          <p className="text-sm text-white/65 leading-relaxed">
            This Privacy Policy explains how BLANC (&quot;we&quot;, &quot;our&quot;, or &quot;us&quot;), operated at{' '}
            <span className="text-white">https://cadence-ai-one.vercel.app</span>, collects, uses, stores, and deletes
            information when you use our platform and connect third-party social publishing accounts including Meta
            (Instagram Business and Facebook Pages) and LinkedIn.
          </p>
        </header>

        <section className="space-y-3">
          <h2 className="text-lg font-semibold">1. Information We Collect</h2>
          <ul className="list-disc pl-5 space-y-2 text-sm text-white/75 leading-relaxed">
            <li>
              <strong className="text-white">Account &amp; Workspace Information:</strong> Name, email address, brand
              profile details, product descriptions, uploaded brand logos, content strategies, and draft posts that you
              voluntarily submit inside BLANC.
            </li>
            <li>
              <strong className="text-white">Meta (Instagram &amp; Facebook Page) Data:</strong> When you explicitly
              authorize BLANC via Meta Unified Login, we receive an OAuth access token and basic identifiers for the
              Facebook Pages and linked Instagram Business or Creator accounts you select (such as Page ID, Page name,
              Instagram Business Account ID, and Instagram username). We request only the permissions needed to publish
              user-approved content: <code className="text-white">instagram_basic</code>,{' '}
              <code className="text-white">instagram_content_publish</code>,{' '}
              <code className="text-white">pages_show_list</code>,{' '}
              <code className="text-white">pages_read_engagement</code>, and{' '}
              <code className="text-white">pages_manage_posts</code>.
            </li>
            <li>
              <strong className="text-white">LinkedIn Data:</strong> When you authorize BLANC via LinkedIn OAuth 2.0, we
              receive your OpenID profile identifier (member URN), display name, email address, and an access token
              scoped to <code className="text-white">openid</code>, <code className="text-white">profile</code>,{' '}
              <code className="text-white">email</code>, and <code className="text-white">w_member_social</code> solely
              to publish posts you approve.
            </li>
          </ul>
        </section>

        <section className="space-y-3">
          <h2 className="text-lg font-semibold">2. How We Use Your Data</h2>
          <ul className="list-disc pl-5 space-y-2 text-sm text-white/75 leading-relaxed">
            <li>To draft, organize, and render brand-consistent marketing copy and visual assets inside your workspace.</li>
            <li>
              To publish posts to your connected Instagram Business account, Facebook Page, or LinkedIn profile{' '}
              <strong className="text-white">only after your explicit approval</strong>. BLANC never auto-publishes
              content without human sign-off.
            </li>
            <li>To display your connected account status and allow instant 1-click disconnection at any time.</li>
          </ul>
        </section>

        <section className="space-y-3">
          <h2 className="text-lg font-semibold">3. Data Sharing &amp; Model Privacy</h2>
          <p className="text-sm text-white/75 leading-relaxed">
            We never sell, rent, or trade your personal information, OAuth tokens, or Meta/LinkedIn platform data to
            data brokers or third-party advertisers. OAuth access tokens are stored exclusively in encrypted{' '}
            <code className="text-white">httpOnly</code> server cookies and server-side infrastructure solely to fulfill
            actions you initiate. We do not use Meta or LinkedIn platform data to train public foundation models.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="text-lg font-semibold">4. Data Retention, Revocation &amp; Deletion</h2>
          <p className="text-sm text-white/75 leading-relaxed">
            You can revoke BLANC&apos;s access to Meta or LinkedIn at any time in one click from{' '}
            <Link href="/studio?tab=connectors" className="underline text-white">
              Connectors &amp; MCP
            </Link>{' '}
            inside BLANC, which immediately deletes your stored OAuth session token. You can also remove BLANC directly
            from your Facebook Business Integrations settings or LinkedIn Permitted Services settings. Full step-by-step
            deletion instructions are available on our{' '}
            <Link href="/data-deletion" className="underline text-white">
              User Data Deletion page
            </Link>
            .
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="text-lg font-semibold">5. Contact</h2>
          <p className="text-sm text-white/75 leading-relaxed">
            For privacy questions, security disclosures, or data deletion requests, contact the BLANC team at{' '}
            <a href="mailto:yashranka.sk@gmail.com" className="underline text-white">
              yashranka.sk@gmail.com
            </a>
            .
          </p>
        </section>

        <footer className="pt-8 border-t border-white/15 flex flex-wrap items-center gap-6 text-xs text-white/55 font-mono">
          <Link href="/" className="hover:text-white">Home</Link>
          <Link href="/terms" className="hover:text-white">Terms of Service</Link>
          <Link href="/data-deletion" className="hover:text-white">Data Deletion</Link>
        </footer>
      </div>
    </div>
  )
}
