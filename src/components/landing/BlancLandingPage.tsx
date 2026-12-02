import Link from 'next/link'
import { SITE } from '@/lib/site-config'
import { SiteShell } from '@/components/site/chrome'
import { Composer } from '@/components/site/composer'
import { Field } from '@/components/site/field'
import { Demo } from './Demo'

const WONT: Array<{ title: string; body: string }> = [
  {
    title: 'Post without your yes.',
    body: 'Nothing is approved for you. A scheduled post goes out only because you scheduled it, and only if it still matches what was checked.',
  },
  {
    title: 'Use a fact you did not confirm.',
    body: 'A claim Blanc cannot match to your confirmed facts blocks the post until you fix it or confirm it.',
  },
  {
    title: 'Say a check passed when it did not run.',
    body: 'If the checker is down, the post says "Check did not run" and stays locked.',
  },
  {
    title: 'Post the same thing twice.',
    body: 'Publishing is recorded before it is sent. A second try, on any device, is refused.',
  },
]

function Bean() {
  return (
    <svg className="o-bean" viewBox="0 0 400 400" fill="none" aria-hidden="true">
      <g transform="rotate(34 200 200)">
        <ellipse cx="200" cy="200" rx="128" ry="182" fill="#FF5A36" />
        <path d="M206 18c-52 62 46 104 8 182s-44 118-18 182" stroke="#7A2E17" strokeWidth="22" strokeLinecap="round" />
      </g>
    </svg>
  )
}

const SLIDES = [
  'Five ways to ruin a good coffee bean.',
  'Keep it in the fridge.',
  'Grind a week ahead.',
  'Pour on boiling water.',
  'Store it in a clear jar.',
  'Ignore the roast date.',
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
        <Field layout="hero" />
        <div className="s-wrap s-hero-copy">
          <h1 className="s-poster">Your month of content, planned and drafted.</h1>
          <p className="s-lead">
            Give Blanc your website. It studies your brand, builds the calendar and drafts every post. You approve each
            one.
          </p>
          {isSignedIn ? (
            <p className="s-hero-open">
              <Link href={start} className="s-btn s-btn-big">
                {startLabel}
              </Link>
            </p>
          ) : (
            <Composer label={startLabel} note="Next you create an account. Your website comes with you." />
          )}
        </div>
      </section>

      <section id="how" className="s-sec" aria-labelledby="how-title">
        <div className="s-wrap">
          <div className="s-head">
            <h2 id="how-title" className="s-h1">
              Run a month yourself.
            </h2>
            <p className="s-lead">Marlow Coffee is made up. The four steps are the ones you will do.</p>
          </div>
          <Demo start={start} startLabel={isSignedIn ? 'Open Blanc' : 'Now plan mine'} />
        </div>
      </section>

      <section className="s-sec s-sec-out" aria-labelledby="out-title">
        <div className="s-wrap">
          <div className="s-head">
            <h2 id="out-title" className="s-h1">
              What lands on your desk.
            </h2>
            <p className="s-lead">Whole posts, written for the platform they are going to. Three from Marlow&apos;s month.</p>
          </div>
          <div className="o-grid">
            <article className="o-post o-li" aria-label="Sample LinkedIn post">
              <header>
                <span className="o-ava" aria-hidden="true">M</span>
                <span>
                  <b>Marlow Coffee</b>
                  <small>LinkedIn text, day 4</small>
                </span>
              </header>
              <p>We roast on Tuesdays and ship the same day.</p>
              <p>
                It means no stock on a shelf. It also means that if you order on a Wednesday, you wait six days. We lose
                orders over it.
              </p>
              <p>We kept the rule anyway. Coffee at its best has a date on it, and we would rather you knew ours.</p>
            </article>

            <article className="o-post o-ig" aria-label="Sample Instagram carousel">
              <div className="o-slides" tabIndex={0} role="group" aria-label="Carousel slides, scroll sideways">
                {SLIDES.map((t, i) => (
                  <div key={t} className={`o-slide o-slide-${i}`}>
                    {i === 0 ? <Bean /> : null}
                    <span>{i === 0 ? '' : i}</span>
                    <p>{t}</p>
                  </div>
                ))}
              </div>
              <footer>
                <b>Marlow Coffee</b>
                <small>Instagram carousel, day 3</small>
              </footer>
            </article>

            <article className="o-post o-fb" aria-label="Sample Facebook post">
              <header>
                <span className="o-ava" aria-hidden="true">M</span>
                <span>
                  <b>Marlow Coffee</b>
                  <small>Facebook text, day 7</small>
                </span>
              </header>
              <p>Saturday tasting at the roastery, 10 to 1.</p>
              <p>Three coffees, one table, no sign-up. Bring the beans you have at home and we will brew them side by side.</p>
            </article>
          </div>
        </div>
      </section>

      <section id="wont" className="s-sec s-wont-sec on-dark" aria-labelledby="wont-title">
        <div className="s-wrap s-wont-row">
          <div className="s-wont-head">
            <h2 id="wont-title" className="s-h1">
              What Blanc will not do.
            </h2>
            <p className="s-lead">These are rules in the product, not promises on a slide.</p>
          </div>
          <ul className="s-wont">
            {WONT.map((w) => (
              <li key={w.title}>
                <h3>{w.title}</h3>
                <p>{w.body}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {SITE.price && (
        <section className="s-sec" aria-labelledby="price-title">
          <div className="s-wrap s-price">
            <div>
              <h2 id="price-title" className="s-h1">
                Price.
              </h2>
              <p className="s-lead">{SITE.price.note}</p>
            </div>
            <div>
              <div className="s-price-amount">{SITE.price.amount}</div>
              <p>{SITE.price.per}</p>
            </div>
          </div>
        </section>
      )}

      <section id="faq" className="s-sec" aria-labelledby="faq-title">
        <div className="s-wrap s-faq-row">
          <h2 id="faq-title" className="s-h1">
            Questions.
          </h2>
          <div className="s-faq">
            {FAQ.map((f) => (
              <details key={f.q} name="faq">
                <summary>{f.q}</summary>
                <div className="s-answer">{f.a}</div>
              </details>
            ))}
          </div>
        </div>
      </section>

      <section className="s-end" aria-labelledby="end-title">
        <Field layout="band" />
        <div className="s-wrap s-end-copy">
          <h2 id="end-title" className="s-poster">
            Fill the blank.
          </h2>
          {isSignedIn ? (
            <Link href={start} className="s-btn s-btn-big">
              {startLabel}
            </Link>
          ) : (
            <Composer label={startLabel} />
          )}
        </div>
      </section>
    </SiteShell>
  )
}
