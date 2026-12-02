import type { Metadata } from 'next'
import Link from 'next/link'
import { LegalShell } from '@/components/site/legal'

export const metadata: Metadata = {
  title: 'Data deletion',
  description: 'How to disconnect your accounts and delete your data from Blanc.',
}

export default async function DataDeletionPage({
  searchParams,
}: {
  searchParams: Promise<{ code?: string }>
}) {
  const params = await searchParams
  const confirmationCode = params?.code?.trim()

  return (
    <LegalShell
      title="Data deletion"
      meta="Meta and LinkedIn connections, and your whole account"
      intro={
        <p>
          Blanc stores your Meta and LinkedIn connections only to publish posts you approve. You can delete them, and all of
          your data, using any option below.
        </p>
      }
    >
      {confirmationCode && (
        <div className="s-notice" role="status">
          <b>Deletion request logged.</b> Keep this confirmation code: <code>{confirmationCode}</code>
        </div>
      )}
<section>
          <h2>Option 1: Disconnect inside Blanc</h2>
          <ol>
            <li>
              Open{' '}
              <Link href="/studio?tab=connectors">
                Blanc Connectors &amp; MCP
              </Link>
              .
            </li>
            <li>
              Click <strong>Disconnect Meta</strong> or{' '}
              <strong>Disconnect LinkedIn</strong>.
            </li>
            <li>Your OAuth access token and connected Page/Instagram identifiers are immediately purged.</li>
          </ol>
        </section>

        <section>
          <h2>Option 2: Remove Blanc in Facebook or Meta</h2>
          <ol>
            <li>Go to your Facebook account Settings &amp; Privacy, then click Settings.</li>
            <li>Open <strong>Business Integrations</strong> (or Apps and Websites).</li>
            <li>Find <strong>Blanc</strong> and click <strong>Remove</strong>.</li>
            <li>Meta notifies Blanc, and Blanc deletes the stored connection.</li>
          </ol>
        </section>

        <section>
          <h2>Option 3: Delete your BLANC account</h2>
          <p>
            Sign in and open <Link href="/account">Account</Link> to permanently delete your BLANC login and
            the workspaces you created. Export brand data from Studio’s Help &amp; support tab first if you want a copy.
          </p>
        </section>
    </LegalShell>
  )
}
