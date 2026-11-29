import type { Metadata } from 'next'
import Link from 'next/link'

export const metadata: Metadata = {
  title: 'User Data Deletion | BLANC',
  description: 'How to revoke access and delete your Meta, Instagram, Facebook, and LinkedIn data from BLANC.',
}

export default async function DataDeletionPage({
  searchParams,
}: {
  searchParams: Promise<{ code?: string }>
}) {
  const params = await searchParams
  const confirmationCode = params?.code?.trim()

  return (
    <div className="min-h-screen bg-black text-white px-6 py-14 sm:py-20">
      <div className="max-w-3xl mx-auto space-y-10">
        <header className="space-y-3 border-b border-white/15 pb-8">
          <div className="flex items-center justify-between">
            <Link href="/" className="text-xs font-mono uppercase tracking-[0.22em] text-white/70 hover:text-white">
              BLANC
            </Link>
            <span className="text-xs font-mono text-white/50">Meta &amp; LinkedIn Data Deletion</span>
          </div>
          <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight">User Data Deletion Instructions</h1>
          <p className="text-sm text-white/65 leading-relaxed">
            BLANC stores Meta (Instagram &amp; Facebook Page) and LinkedIn OAuth credentials only to publish posts you
            explicitly approve. You can delete all connected tokens and workspace data immediately using any option below.
          </p>
        </header>

        {confirmationCode && (
          <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-5 space-y-1.5">
            <div className="text-xs font-mono uppercase tracking-wider text-emerald-300">
              Deletion Request Logged
            </div>
            <p className="text-sm text-white/90">
              Your Meta data deletion callback was received and processed. Confirmation code:{' '}
              <code className="px-2 py-0.5 rounded bg-black/50 text-emerald-200 font-mono">{confirmationCode}</code>
            </p>
          </div>
        )}

        <section className="space-y-3">
          <h2 className="text-lg font-semibold">Option 1: Instant Disconnect Inside BLANC</h2>
          <ol className="list-decimal pl-5 space-y-2 text-sm text-white/75 leading-relaxed">
            <li>
              Open{' '}
              <Link href="/studio?tab=connectors" className="underline text-white">
                BLANC Connectors &amp; MCP
              </Link>
              .
            </li>
            <li>
              Click <strong className="text-white">Disconnect Meta</strong> or{' '}
              <strong className="text-white">Disconnect LinkedIn</strong>.
            </li>
            <li>Your OAuth access token and connected Page/Instagram identifiers are immediately purged.</li>
          </ol>
        </section>

        <section className="space-y-3">
          <h2 className="text-lg font-semibold">Option 2: Revoke Directly From Facebook / Meta</h2>
          <ol className="list-decimal pl-5 space-y-2 text-sm text-white/75 leading-relaxed">
            <li>Go to your Facebook account Settings &amp; Privacy, then click Settings.</li>
            <li>Open <strong className="text-white">Business Integrations</strong> (or Apps and Websites).</li>
            <li>Locate <strong className="text-white">BLANC</strong> and click <strong className="text-white">Remove</strong>.</li>
            <li>Meta automatically notifies our deletion callback endpoint to purge associated session data.</li>
          </ol>
        </section>

        <section className="space-y-3">
          <h2 className="text-lg font-semibold">Option 3: Full Account &amp; Workspace Deletion by Email</h2>
          <p className="text-sm text-white/75 leading-relaxed">
            To permanently delete your entire BLANC workspace, Brand Brain memory, and stored drafts, email{' '}
            <a href="mailto:yashranka.sk@gmail.com?subject=BLANC%20Data%20Deletion%20Request" className="underline text-white">
              yashranka.sk@gmail.com
            </a>{' '}
            from your registered account email. All workspace records are permanently removed within 48 hours.
          </p>
        </section>

        <footer className="pt-8 border-t border-white/15 flex flex-wrap items-center gap-6 text-xs text-white/55 font-mono">
          <Link href="/" className="hover:text-white">Home</Link>
          <Link href="/privacy" className="hover:text-white">Privacy Policy</Link>
          <Link href="/terms" className="hover:text-white">Terms of Service</Link>
        </footer>
      </div>
    </div>
  )
}
