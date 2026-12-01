import type { Metadata } from 'next'
import Link from 'next/link'
import { LegalShell } from '@/components/site/legal'

export const metadata: Metadata = {
  title: 'Privacy policy',
  description: 'How Blanc collects, uses, stores and deletes your data, including Meta and LinkedIn connections.',
}

export default function PrivacyPolicyPage() {
  return (
    <LegalShell
      title="Privacy policy"
      meta="Last updated: December 2, 2026"
      intro={
        <p>
          This policy explains how Blanc (&quot;we&quot;, &quot;our&quot; or &quot;us&quot;), operated at https://cadence-ai-one.vercel.app,
          collects, uses, stores and deletes information when you use it and connect Meta (Instagram Business and Facebook
          Pages) or LinkedIn accounts.
        </p>
      }
    >
<section>
          <h2>1. Information we collect</h2>
          <ul>
            <li>
              <strong>Account and workspace information:</strong> Name, email address, brand
              profile details, product descriptions, uploaded brand logos, content strategies, and draft posts that you
              voluntarily submit inside Blanc.
            </li>
            <li>
              <strong>Meta (Instagram and Facebook Page) data:</strong> When you explicitly
              authorize Blanc via Meta Unified Login, we receive an OAuth access token and basic identifiers for the
              Facebook Pages and linked Instagram Business or Creator accounts you select (such as Page ID, Page name,
              Instagram Business Account ID, and Instagram username). We request only the permissions needed to publish
              user-approved content: <code>instagram_basic</code>,{' '}
              <code>instagram_content_publish</code>,{' '}
              <code>pages_show_list</code>,{' '}
              <code>pages_read_engagement</code>, and{' '}
              <code>pages_manage_posts</code>.
            </li>
            <li>
              <strong>LinkedIn data:</strong> When you authorize Blanc via LinkedIn OAuth 2.0, we
              receive your OpenID profile identifier (member URN), display name, email address, and an access token
              scoped to <code>openid</code>, <code>profile</code>,{' '}
              <code>email</code>, and <code>w_member_social</code> solely
              to publish posts you approve.
            </li>
          </ul>
        </section>

        <section>
          <h2>2. How we use your data</h2>
          <ul>
            <li>To draft, organize, and render brand-consistent marketing copy and visual assets inside your workspace.</li>
            <li>
              To publish posts to your connected Instagram Business account, Facebook Page, or LinkedIn profile{' '}
              <strong>only after your explicit approval</strong>. Blanc never auto-publishes
              content without human sign-off.
            </li>
            <li>To display your connected account status and allow instant 1-click disconnection at any time.</li>
          </ul>
        </section>

        <section>
          <h2>3. Data sharing and model privacy</h2>
          <p>
            We never sell, rent, or trade your personal information, OAuth tokens, or Meta/LinkedIn platform data to
            data brokers or third-party advertisers. OAuth access tokens are encrypted and stored on our servers, readable by no browser, solely to fulfill
            actions you initiate. We do not use Meta or LinkedIn platform data to train public foundation models.
          </p>
        </section>

        <section>
          <h2>4. Data retention, revocation and deletion</h2>
          <p>
            You can revoke Blanc&apos;s access to Meta or LinkedIn at any time in one click from{' '}
            <Link href="/studio?tab=connectors">
              Connectors &amp; MCP
            </Link>{' '}
            inside Blanc, which immediately deletes your stored OAuth session token. You can also remove Blanc directly
            from your Facebook Business Integrations settings or LinkedIn Permitted Services settings. Full step-by-step
            deletion instructions are available on our{' '}
            <Link href="/data-deletion">
              User Data Deletion page
            </Link>
            .
          </p>
        </section>

        <section>
          <h2>5. Contact</h2>
          <p>
            For privacy questions, security disclosures, or data deletion requests, contact the Blanc team at{' '}
            <a href="mailto:yashranka.sk@gmail.com">
              yashranka.sk@gmail.com
            </a>
            .
          </p>
        </section>
    </LegalShell>
  )
}
