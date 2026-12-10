import type { Metadata } from 'next'
import Link from 'next/link'
import { SiteShell } from '@/components/site/chrome'

export const metadata: Metadata = {
  title: 'How Blanc works',
  description: 'What Blanc does, what it checks, where your data goes, and what it cannot do yet.',
}

const TOC = [
  ['steps', 'The month in four steps'],
  ['checks', 'What gets checked'],
  ['publishing', 'Publishing today'],
  ['data', 'Your data'],
  ['models', 'The models'],
  ['tools', 'Access for your tools'],
  ['limits', 'What Blanc cannot do yet'],
] as const

export default function DocsPage() {
  return (
    <SiteShell>
      <div className="s-wrap">
        <header className="s-doc-hero">
          <h1 className="s-poster" style={{ fontSize: 'clamp(40px, 6vw, 80px)' }}>
            How Blanc works.
          </h1>
          <p className="s-lead">
            What Blanc does, what it checks, where your data goes, and what it cannot do yet. Everything here is true
            today.
          </p>
        </header>

        <div className="s-doc">
          <nav className="s-toc" aria-label="On this page">
            {TOC.map(([id, label]) => (
              <a key={id} href={`#${id}`}>
                {label}
              </a>
            ))}
          </nav>

          <div className="s-prose">
            <h2 id="steps">The month in four steps</h2>
            <ol>
              <li>
                <strong>Research.</strong> Blanc reads your website and what you tell it, then shows a summary. Each fact has
                a switch: confirm it, fix it or skip it. Skipped claims are never used.
              </li>
              <li>
                <strong>Strategy.</strong> Six slides: positioning, who you speak to, your edge, your voice, content pillars
                with their share of the month, and channels. Pillars always add up to 100%. One correction updates all six
                slides.
              </li>
              <li>
                <strong>Calendar.</strong> One tile per post, with platform, format, topic and a two-line idea. You review the
                calendar, then approve it so Blanc can draft every post.
              </li>
              <li>
                <strong>Approval.</strong> Each draft is checked. You approve it, then publish now or pick a time.
              </li>
            </ol>

            <h2 id="checks">What gets checked</h2>
            <p>Every post goes through two checks before the approve button works.</p>
            <ul>
              <li>
                <strong>Rules, in plain code.</strong> Stock phrases, long dashes, placeholder text such as a bracketed link,
                platform limits, and the words you ban.
              </li>
              <li>
                <strong>Fact check, by a separate AI.</strong> It did not write the post. It compares every claim, number and
                customer story with the facts you confirmed and the claims you skipped.
              </li>
              <li>
                <strong>Text inside graphics.</strong> Words on a graphic are checked like the caption. For AI pictures, Blanc
                reads the text in the image, and says so when it cannot.
              </li>
            </ul>
            <p>
              After any edit, the check no longer covers the post and runs again. If the fact checker cannot run, the post
              says <strong>Check did not run</strong> and stays locked. A check lowers the risk of a wrong claim. It does not
              prove a claim is true, so read every post before you approve it.
            </p>

            <h2 id="publishing">Publishing today</h2>
            <table>
              <thead>
                <tr>
                  <th>Where</th>
                  <th>What works</th>
                  <th>Notes</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>LinkedIn</td>
                  <td>Text, one image, or up to 20 images, to your own profile</td>
                  <td>Company pages need an approval from LinkedIn that Blanc does not have yet.</td>
                </tr>
                <tr>
                  <td>Instagram</td>
                  <td>One image or up to 10</td>
                  <td>
                    Needs a business account linked to a Facebook Page. Open to invited accounts while Meta reviews Blanc.
                  </td>
                </tr>
                <tr>
                  <td>Facebook</td>
                  <td>Text, or up to 10 images, to a Page</td>
                  <td>Open to invited accounts while Meta reviews Blanc.</td>
                </tr>
                <tr>
                  <td>X</td>
                  <td>Not available</td>
                  <td>Copy the post and publish it yourself.</td>
                </tr>
                <tr>
                  <td>Reels and video</td>
                  <td>Not published by Blanc</td>
                  <td>Blanc writes the shoot sheet. You film and post.</td>
                </tr>
              </tbody>
            </table>
            <ul>
              <li>
                <strong>Accounts belong to a brand.</strong> Connect LinkedIn or Meta inside one brand. If you share several
                Facebook Pages, you choose which one belongs to that brand.
              </li>
              <li>
                <strong>Scheduling.</strong> Pick a time up to 90 days ahead. The post goes out within about five minutes of
                it, and only if the text still matches what was checked. If it does not, Blanc holds it and tells you why.
                A post more than six hours late is not sent.
              </li>
              <li>
                <strong>Once only.</strong> A publish is recorded before it is sent. A second attempt, on any device, is
                refused. If Blanc cannot tell whether a post went out, it says so and asks you to look at your account.
              </li>
            </ul>

            <h2 id="data">Your data</h2>
            <ul>
              <li>
                <strong>Where it lives.</strong> Your brands, calendars and drafts are saved in your Blanc account in a
                Supabase database. People see only the workspaces they belong to.
              </li>
              <li>
                <strong>Access tokens.</strong> LinkedIn and Meta tokens are encrypted on our servers and never sent to a
                browser. Disconnecting deletes them. If you remove Blanc in your Meta settings, Meta tells Blanc and the
                stored connection is deleted.
              </li>
              <li>
                <strong>Images you publish.</strong> They are uploaded to Blanc storage at a public web address, because
                Instagram and LinkedIn have to download them.
              </li>
              <li>
                <strong>Deleting.</strong> Follow the steps on the <Link href="/data-deletion">data deletion page</Link>. The{' '}
                <Link href="/privacy">privacy policy</Link> has the rest.
              </li>
            </ul>

            <h2 id="models">The models</h2>
            <ul>
              <li>
                <strong>Writing and checks.</strong> By default Blanc uses open-weight AI models. It sends only the
                brand details a task needs, not your whole account.
              </li>
              <li>
                <strong>Pictures.</strong> When you ask for an AI picture, only the visual brief is sent to our image generator.
              </li>
              <li>
                <strong>Learning from you.</strong> Blanc watches how you edit. After several edits it may propose one rule
                for your Brand Brain. A rule is used only after you approve it.
              </li>
            </ul>

            <h2 id="tools">Access for your tools</h2>
            <ul>
              <li>
                <strong>MCP.</strong> A workspace admin can create a token under Connectors. It works for that workspace
                only. A client using it can read your brains and calendars, propose rules, comment, and approve posts whose
                check has passed. Proposed rules wait for approval in the Brand Brain.
              </li>
              <li>
                <strong>Slack.</strong> Once a Slack app is set up and linked to a brand, an @blanc mention becomes a proposal
                in that brand&apos;s Brand Brain. Every request must be signed by Slack, and a person approves each one.
              </li>
            </ul>

            <h2 id="limits">What Blanc cannot do yet</h2>
            <ul>
              <li>Publish to X or to LinkedIn company pages.</li>
              <li>Post video or Reels.</li>
              <li>Read results for LinkedIn posts. Instagram and Facebook results are read for posts Blanc published.</li>
              <li>Watch your competitors&apos; posts automatically.</li>
              <li>Work with more than one marketing channel. Today Blanc is social media only.</li>
            </ul>
          </div>
        </div>
      </div>
    </SiteShell>
  )
}
