import type { Metadata } from 'next'
import Link from 'next/link'
import { LegalShell } from '@/components/site/legal'

export const metadata: Metadata = {
  title: 'Terms of service',
  description: 'The terms for using Blanc.',
}

export default function TermsOfServicePage() {
  return (
    <LegalShell
      title="Terms of service"
      meta="Last updated: November 29, 2026"
      intro={<p>By using Blanc (https://cadence-ai-one.vercel.app), you agree to these terms.</p>}
    >
<section>
          <h2>1. Use of the service</h2>
          <p>
            Blanc provides AI-assisted marketing strategy, brand memory management, visual generation, and direct
            publishing tools for authorized business and creator accounts. You remain responsible for reviewing and
            approving all content published through your connected social accounts.
          </p>
        </section>

        <section>
          <h2>2. Third-party platform compliance</h2>
          <p>
            When you connect Meta (Instagram and Facebook Pages) or LinkedIn accounts, you agree to comply with Meta
            Platform Terms, Instagram Community Guidelines, and LinkedIn User Agreements. You must only connect accounts
            and Pages that you own or have explicit administrative authorization to manage.
          </p>
        </section>

        <section>
          <h2>3. Ownership of content</h2>
          <p>
            You retain full ownership of all brand materials, logos, copy, and visual outputs created inside your Blanc
            workspace. We claim no ownership over your intellectual property or published posts.
          </p>
        </section>

        <section>
          <h2>4. Termination and data deletion</h2>
          <p>
            You may disconnect your social accounts or request complete deletion of your workspace data at any time via
            our{' '}
            <Link href="/data-deletion">
              Data Deletion page
            </Link>{' '}
            or by emailing{' '}
            <a href="mailto:yashranka.sk@gmail.com">
              yashranka.sk@gmail.com
            </a>
            .
          </p>
        </section>
    </LegalShell>
  )
}
