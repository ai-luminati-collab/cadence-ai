import Link from 'next/link'
import { SITE } from '@/lib/site-config'
import { SiteShell } from '@/components/site/chrome'
import { MonthTiles, Tile, type TileSpec } from '@/components/site/tiles'

/* eslint-disable @next/next/no-img-element */

type Status = 'planned' | 'drafted' | 'check' | 'approved'
const STATUS_WORD: Record<Status, string> = {
  planned: 'Planned',
  drafted: 'Drafted',
  check: 'Needs a check',
  approved: 'Approved',
}

function Chip({ status, className = '' }: { status: Status; className?: string }) {
  return <span className={`s-chip s-chip-${status} ${className}`}>{STATUS_WORD[status]}</span>
}

const SAMPLE: Array<{ day: string; where: string; line: string; status: Status; note?: string }> = [
  { day: 'Mon 3', where: 'Instagram carousel', line: 'Five ways to ruin a good coffee bean.', status: 'approved' },
  { day: 'Tue 4', where: 'LinkedIn text', line: 'We roast on Tuesdays and ship the same day.', status: 'approved' },
  { day: 'Thu 6', where: 'Instagram static', line: 'The grinder is the first thing to upgrade.', status: 'drafted' },
  { day: 'Fri 7', where: 'Facebook text', line: 'Saturday tasting at the roastery, 10 to 1.', status: 'approved' },
  {
    day: 'Mon 10',
    where: 'LinkedIn carousel',
    line: 'What a small roaster learned from three years of returns.',
    status: 'check',
    note: 'The draft says "returns fell 40%". That number is not in Marlow’s facts. Confirm it or cut it.',
  },
  { day: 'Wed 12', where: 'Instagram static', line: 'Washed or natural? Pick one and we will explain.', status: 'drafted' },
  { day: 'Thu 13', where: 'LinkedIn text', line: 'Why we stopped selling the 1 kg bag.', status: 'planned' },
  { day: 'Sat 15', where: 'Instagram carousel', line: 'Our roast dates, explained on one slide.', status: 'planned' },
]

const WONT: Array<{ title: string; body: string; tile: TileSpec }> = [
  {
    title: 'Post without your yes.',
    body: 'Nothing is approved for you. A scheduled post goes out only because you scheduled it, and only if it still matches what was checked.',
    tile: { shape: 'bowl', bg: 'blue', fg: 'blush', turn: 0 },
  },
  {
    title: 'Use a fact you did not confirm.',
    body: 'A claim Blanc cannot match to your confirmed facts blocks the post until you fix it or confirm it.',
    tile: { shape: 'foot', bg: 'sun', fg: 'ink', turn: 0 },
  },
  {
    title: 'Say a check passed when it did not run.',
    body: 'If the checker is down, the post says "Check did not run" and stays locked.',
    tile: { shape: 'round', bg: 'tomato', fg: 'vanilla', turn: 0 },
  },
  {
    title: 'Post the same thing twice.',
    body: 'Publishing is recorded before it is sent. A second try, on any device, is refused.',
    tile: { shape: 'arch', bg: 'pine', fg: 'mint', turn: 0 },
  },
]

const FAQ: Array<{ q: string; a: React.ReactNode }> = [
  {
    q: 'Where does Blanc publish?',
    a: (
      <>
        <p>Blanc plans for LinkedIn, Instagram and Facebook. It publishes to your LinkedIn profile today.</p>
        <p>
          Instagram and Facebook publishing is open to accounts we have invited while Meta reviews Blanc. For X, you copy
          the post and publish it yourself.
        </p>
      </>
    ),
  },
  {
    q: 'Will it post without asking?',
    a: (
      <p>
        No. Every post needs your approval. If you schedule a post, it goes out at the time you chose, and only if it
        still matches the text that was checked.
      </p>
    ),
  },
  {
    q: 'What does Blanc need to start?',
    a: <p>Your website and a few sentences about what you sell. Blanc researches the rest and asks you to confirm it.</p>,
  },
  {
    q: 'Where does my data go?',
    a: (
      <>
        <p>
          Your brands and drafts are saved in your Blanc account. To write, Blanc sends the brand details it needs to
          open models hosted by Scaleway. If you ask for an AI picture, the brief goes to fal.ai.
        </p>
        <p>
          LinkedIn and Meta access tokens are encrypted. You can disconnect an account in one click, and delete your data
          from the <Link href="/data-deletion">data deletion page</Link>. The details are in the{' '}
          <Link href="/docs">docs</Link>.
        </p>
      </>
    ),
  },
  {
    q: 'Who is Blanc for?',
    a: <p>Founders and small teams who care how their brand looks and have no marketing department.</p>,
  },
  {
    q: 'Will it sound like a machine?',
    a: (
      <p>
        Blanc blocks stock phrases and long dashes, and it learns from your edits. It cannot invent your voice from
        nothing, though. The more of your own words you give it, the more it sounds like you.
      </p>
    ),
  },
]

export function BlancLandingPage({ isSignedIn }: { isSignedIn: boolean }) {
  const start = isSignedIn ? '/dashboard' : '/login?new=1'
  const startLabel = isSignedIn ? 'Open Blanc' : 'Plan my month'

  return (
    <SiteShell signedIn={isSignedIn}>
      <section className="s-hero">
        <div className="s-wrap">
          <h1 className="s-poster">Your month of content, planned and drafted.</h1>
          <p className="s-lead">
            Blanc studies your brand, builds the calendar and drafts every post. You approve each one.
          </p>
          <div className="s-hero-actions">
            <Link href={start} className="s-btn">
              {startLabel}
            </Link>
            <Link href="#how" className="s-btn-line">
              See how it works
            </Link>
          </div>
          <p className="s-small s-hero-note">Blanc plans for LinkedIn, Instagram and Facebook.</p>
        </div>
        <div className="s-month-wrap">
          <div className="s-wrap s-month-caption s-kicker">
            <span>30 tiles. 30 days.</span>
            <span>One tile stays blank. That one is yours.</span>
          </div>
          <MonthTiles />
        </div>
      </section>

      <section id="how" className="s-band s-band-paper" aria-labelledby="how-title">
        <div className="s-wrap">
          <div className="s-section-head">
            <h2 id="how-title" className="s-h1">
              How a month gets made.
            </h2>
            <p className="s-lead">Blanc does the work. You say yes at every step.</p>
          </div>
        </div>
      </section>

      <section className="s-band s-band-blush" aria-label="Step 1, research">
        <div className="s-wrap s-step">
          <div>
            <span className="s-step-num">1</span>
            <h3 className="s-h1">Blanc reads your brand first.</h3>
            <p>
              Give it your website and what you sell. It studies your product, your competitors and your buyers, then
              shows you a short summary.
            </p>
            <p>Every fact on it has a switch. You confirm it, fix it or throw it out. Nothing goes further until you do.</p>
            <ul className="s-step-points">
              <li>Facts you confirm are the only facts Blanc may use.</li>
              <li>Facts you throw out are never used.</li>
            </ul>
          </div>
          <div className="s-spec" role="img" aria-label="Sample research summary with confirmed and unconfirmed facts">
            <div className="s-spec-head">
              <span>Research summary</span>
              <span>Sample brand</span>
            </div>
            <div className="s-spec-body">
              <div className="s-row">
                <div>
                  <b>Roasts every Tuesday and ships the same day.</b>
                  <small>From marlowcoffee.example, About page</small>
                </div>
                <span className="s-chip s-chip-approved">Confirmed</span>
              </div>
              <div className="s-row">
                <div>
                  <b>Sells whole beans and ground coffee, no pods.</b>
                  <small>From the shop page</small>
                </div>
                <span className="s-chip s-chip-approved">Confirmed</span>
              </div>
              <div className="s-row">
                <div>
                  <b>Ships to 12 countries.</b>
                  <small>Found once, on a 2021 press page</small>
                </div>
                <span className="s-chip s-chip-check">Needs your answer</span>
              </div>
              <div className="s-row">
                <div>
                  <b>The main competitor is a subscription roaster.</b>
                  <small>Blanc&apos;s reading of the category</small>
                </div>
                <span className="s-chip s-chip-drafted">Fix or keep</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="s-band s-band-sun" aria-label="Step 2, strategy">
        <div className="s-wrap s-step">
          <div>
            <span className="s-step-num">2</span>
            <h3 className="s-h1">Then a strategy you can argue with.</h3>
            <p>
              Blanc proposes six slides: who you speak to, what you stand for, how you sound, and the content pillars it
              will plan around.
            </p>
            <p>Change a pillar, a percentage or a word. Tell it a fact is wrong and it fixes every slide.</p>
            <ul className="s-step-points">
              <li>Pillars always add up to 100%.</li>
              <li>One correction updates all six slides.</li>
            </ul>
          </div>
          <div className="s-spec" role="img" aria-label="Sample strategy slide with three content pillars">
            <div className="s-spec-head">
              <span>Slide 5 of 6: Pillars</span>
              <span>Sample brand</span>
            </div>
            <div className="s-spec-body">
              <div className="s-pillar">
                <span className="s-pillar-pct">40%</span>
                <div>
                  <b>Proof</b>
                  <br />
                  Real orders, real roasts and the mistakes we made.
                </div>
              </div>
              <div className="s-pillar">
                <span className="s-pillar-pct">35%</span>
                <div>
                  <b>Craft</b>
                  <br />
                  How the coffee is made, in plain words.
                </div>
              </div>
              <div className="s-pillar">
                <span className="s-pillar-pct">25%</span>
                <div>
                  <b>People</b>
                  <br />
                  The team and the customers behind it.
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="s-band s-band-mint" aria-label="Step 3, calendar">
        <div className="s-wrap s-step">
          <div>
            <span className="s-step-num">3</span>
            <h3 className="s-h1">A calendar, one tile per post.</h3>
            <p>
              Blanc fills the month: platform, format, topic and a two-line idea for each day. Click a tile to read it,
              change it or ask Blanc about it.
            </p>
            <p>Approve the calendar and it drafts every post.</p>
            <ul className="s-step-points">
              <li>Each day shows its status in colour and in words.</li>
              <li>Nothing is approved for you.</li>
            </ul>
          </div>
          <div className="s-spec" role="img" aria-label="Sample week of the calendar with a status on each day">
            <div className="s-spec-head">
              <span>Week of the 3rd</span>
              <span>Sample brand</span>
            </div>
            <div className="s-week">
              {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => (
                <div key={d} className="s-wd">
                  {d}
                </div>
              ))}
              <div className="d-approved" data-day="Mon">
                <i>Approved</i>Carousel
              </div>
              <div className="d-drafted" data-day="Tue">
                <i>Drafted</i>LinkedIn text
              </div>
              <div className="d-blank" data-day="Wed">
                <i>Blank</i>Yours
              </div>
              <div className="d-planned" data-day="Thu">
                <i>Planned</i>Static
              </div>
              <div className="d-check" data-day="Fri">
                <i>Needs a check</i>Text
              </div>
              <div className="d-planned" data-day="Sat">
                <i>Planned</i>Carousel
              </div>
              <div className="d-planned" data-day="Sun">
                <i>Planned</i>Static
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="s-band s-band-blue on-blue" aria-label="Step 4, approve">
        <div className="s-wrap s-step">
          <div>
            <span className="s-step-num">4</span>
            <h3 className="s-h1">You approve. Then it goes out.</h3>
            <p>
              Each draft is checked before you see an approve button. Blanc compares every claim with the facts you
              confirmed, blocks banned phrases and flags numbers it cannot match.
            </p>
            <p>
              If you edit a post, the check runs again. A post that has not been checked cannot be approved or published.
            </p>
            <ul className="s-step-points">
              <li>Publish now, or pick a time.</li>
              <li>Each post goes out once, even from two devices.</li>
            </ul>
          </div>
          <div className="s-spec" role="img" aria-label="Sample post whose check found a number it could not match, so approval is locked">
            <div className="s-spec-head">
              <span>LinkedIn carousel, Mon 10</span>
              <span className="s-chip s-chip-check">Needs a check</span>
            </div>
            <div className="s-spec-body">
              <ul className="s-checklist">
                <li>
                  <span className="s-mark s-mark-ok">&#10003;</span>
                  <span>No banned phrases.</span>
                </li>
                <li>
                  <span className="s-mark s-mark-ok">&#10003;</span>
                  <span>Tone matches the rules you set.</span>
                </li>
                <li>
                  <span className="s-mark s-mark-no">&#10005;</span>
                  <span>
                    <b>&quot;Returns fell 40%&quot;</b> is not in your facts. Confirm it or cut it.
                  </span>
                </li>
              </ul>
              <div className="s-actions">
                <span className="s-fake-btn s-fake-btn-off">Approve</span>
                <span className="s-fake-btn s-fake-btn-off">Publish to LinkedIn</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="s-band s-band-paper" aria-labelledby="sample-title">
        <div className="s-wrap">
          <div className="s-sample-head">
            <div>
              <span className="s-sample-tag">Sample brand</span>
              <h2 id="sample-title" className="s-h1">
                A month, as Blanc hands it over.
              </h2>
            </div>
            <p className="s-lead">
              Marlow Coffee is made up for this page. Eight of the thirty posts Blanc planned are shown, each with the
              status it would have.
            </p>
          </div>
          <div className="s-table">
            {SAMPLE.map((p) => (
              <div key={p.day} className="s-post">
                <div className="s-post-day">{p.day}</div>
                <div className="s-post-meta s-small">{p.where}</div>
                <div className="s-post-main">
                  <div className="s-post-line">{p.line}</div>
                  {p.note && <div className="s-post-note">{p.note}</div>}
                </div>
                <div className="s-post-chip">
                  <Chip status={p.status} />
                </div>
              </div>
            ))}
            <div className="s-post s-post-blank">
              <div className="s-post-day">Sat 22</div>
              <div className="s-post-meta s-small">Any platform</div>
              <div className="s-post-main">
                <div className="s-post-line">
                  <span className="s-blank-box" aria-hidden="true" />
                  Still blank. Yours to decide.
                </div>
              </div>
              <div className="s-post-chip" />
            </div>
          </div>
        </div>
      </section>

      <section id="wont" className="s-band s-band-ink on-dark" aria-labelledby="wont-title">
        <div className="s-wrap">
          <div className="s-section-head">
            <h2 id="wont-title" className="s-h1">
              What Blanc will not do.
            </h2>
            <p className="s-lead">These are rules in the product, not promises on a slide.</p>
          </div>
          <div className="s-wont">
            {WONT.map((w) => (
              <div key={w.title}>
                <Tile spec={w.tile} className="s-wont-tile" />
                <h3 className="s-h2">{w.title}</h3>
                <p>{w.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {SITE.price && (
        <section className="s-band s-band-sun" aria-labelledby="price-title">
          <div className="s-wrap s-price">
            <div>
              <h2 id="price-title" className="s-h1">
                Price.
              </h2>
              <p className="s-lead">{SITE.price.note}</p>
            </div>
            <div>
              <div className="s-price-amount">{SITE.price.amount}</div>
              <p className="s-kicker">{SITE.price.per}</p>
            </div>
          </div>
        </section>
      )}

      <section id="faq" className="s-band s-band-paper" aria-labelledby="faq-title">
        <div className="s-wrap">
          <div className="s-section-head">
            <h2 id="faq-title" className="s-h1">
              Questions.
            </h2>
          </div>
          <div className="s-faq">
            {FAQ.map((f) => (
              <details key={f.q}>
                <summary>{f.q}</summary>
                <div className="s-answer">{f.a}</div>
              </details>
            ))}
          </div>
        </div>
      </section>

      <section className="s-loader" aria-label="Fill the blank">
        <div className="s-wrap">
          <img src="/brand/blanc-loader.svg" alt="" width={1000} height={200} />
          <div className="s-loader-cta">
            <h2 className="s-h1">Fill the blank.</h2>
            <Link href={start} className="s-btn">
              {startLabel}
            </Link>
          </div>
        </div>
      </section>
    </SiteShell>
  )
}
