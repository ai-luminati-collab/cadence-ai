'use client'
import { useState, useEffect, useRef, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import { Logo } from '@/components/site/chrome'
import { START_SITE_KEY } from '@/lib/site-config'
import { isOnboardingComplete } from '@/lib/brand-kit'
import { syncBrandsFromServer, useBrandStore } from '@/stores/brand'
import { Plan } from '@/components/plan/Plan'
import { goals, networks, type Seed } from '@/lib/plan/model'
import { labelFor } from '@/lib/plan/understanding'
import { Read, type Reading } from '@/components/onboarding/Read'
import { FirstPosts } from '@/components/onboarding/FirstPosts'
import { Review } from '@/components/onboarding/Review'
import { runBackgroundResearch } from '@/components/onboarding/onboarding-api'
import { fake, sync } from '@/components/onboarding/owner'
import '@/components/plan/plan.css'

type Brand = { id: string; url: string; name: string }
// The first screen takes a website. Social pages are found from it, so the flow works for brands without Instagram.
const SOCIAL = /(^|\.)(instagram|facebook|linkedin|tiktok|x|twitter|youtube|threads)\.com$/i
export default function DayOne() {
  const router = useRouter()
  const [site, type] = useState('')
  const [brand, start] = useState<Brand>()
  const [reading, set] = useState<Reading>()
  const [tone, tune] = useState<string[]>()
  const [plan, edit] = useState<Seed>()
  const [finished, end] = useState<boolean>()
  const [busy, wait] = useState(false)
  const [error, fail] = useState('')
  const [shown, rename] = useState('')
  const started = useRef(false)
  const pending = useRef<Brand | null>(null)
  useEffect(() => {
    const hint = localStorage.getItem(START_SITE_KEY)
    const brandId = new URLSearchParams(location.search).get('brandId')
    async function resume() {
      if (hint) type(hint)
      if (!brandId) return
      if (!fake) await syncBrandsFromServer()
      const store = useBrandStore.getState()
      const target = store.brands[brandId]
      if (!target?.brandInfo) return
      store.setActiveBrand(brandId)
      if (isOnboardingComplete(target)) {
        // Preserve existing Studio bookmarks for brands still at the old strategy fork.
        if (target.onboardingStage === 'fork')
          router.push(`/studio?kickoff=fork&brandId=${encodeURIComponent(brandId)}`)
        else router.replace('/studio?tab=calendar&brandId=' + encodeURIComponent(brandId))
        return
      }
      // Onboarding reads a website. A brand saved with only a social link starts at the website box instead.
      const url = target.brandInfo.website
      if (url) start({ id: brandId, url, name: target.brandInfo.name })
    }
    void resume().catch(() => fail('I couldn’t open that brand. Try again.'))
  }, [router])
  async function submit() {
    let url: URL
    try {
      const value = site.trim()
      if (value.startsWith('@')) throw Error('social')
      url = new URL(/^https?:\/\//i.test(value) ? value : 'https://' + value)
      if (SOCIAL.test(url.hostname)) throw Error('social')
      if (!url.hostname.includes('.') || url.username || url.password || url.port || url.protocol !== 'https:')
        throw Error()
      url.search = ''
      url.hash = ''
    } catch (e) {
      fail(
        e instanceof Error && e.message === 'social'
          ? 'Paste your website, like yourcompany.com. I’ll find your social pages from there.'
          : 'That doesn’t look like a website link. Try something like yourcompany.com.',
      )
      return
    }
    wait(true)
    fail('')
    try {
      const name = url.hostname.replace(/^www\./, '').split('.')[0]
      const id = pending.current?.url === url.href ? pending.current.id : 'brand_' + Date.now()
      if (pending.current?.id !== id) {
        pending.current = { id, name, url: url.href }
        useBrandStore.getState().createBrand(id, {
          name,
          website: url.href,
          platformHandles: {},
          industry: '',
          primaryAudiences: [],
          primaryGoals: [],
          tone: [],
          communicationStyle: '',
          platforms: [],
          referenceUrls: [],
          onboarding: { step: 1, done: [], startedAt: new Date().toISOString() },
        })
      }
      await sync()
      localStorage.removeItem(START_SITE_KEY)
      history.replaceState(null, '', '/onboarding/v2?brandId=' + encodeURIComponent(id))
      start({ id, name, url: url.href })
    } catch {
      fail('I couldn’t save your brand. Check your connection and try again.')
    } finally {
      wait(false)
    }
  }
  const deep = useCallback(() => {
    if (started.current || !brand || !reading || fake) return
    started.current = true
    void runBackgroundResearch({
      brandName: reading.understanding.name || reading.facts.find((f) => f.type === 'Name')?.value || brand.name,
      website: brand.url,
      goal: reading.answers.goal?.[0],
      extractedProducts: reading.answers.push,
    })
      .then((r) => {
        if (r.ok && useBrandStore.getState().brands[brand.id])
          useBrandStore.getState().setResearchDataForBrand(brand.id, r.data)
      })
      .catch(() => console.warn('Background research did not finish'))
  }, [brand, reading])
  const id = brand?.id || ''
  const goalId = reading?.answers.goal?.find((v): v is Seed['goal'] => v in goals)
  const goalWords = reading?.answers.goal?.filter((v) => !(v in goals)).join('. ')
  const seed: Seed = {
    brandId: id,
    industry:
      reading?.understanding.industry ||
      reading?.facts.find((f) => f.type === 'Industry')?.value ||
      reading?.facts
        .filter((f) => f.type === 'Voice' || f.type === 'Product')
        .map((f) => f.value)
        .join(' ') ||
      '',
    goal: goalId || (goalWords ? 'other' : 'stay_consistent'),
    goalNote: goalWords || undefined,
    pushProducts: reading?.answers.push || [],
    direction: reading?.answers.story?.join(' '),
    involvement: 'every_post',
    linked: networks.filter((k) => reading?.facts.some((f) => f.platform === k)),
    peers: reading?.peers || [],
    neverId: reading?.neverId,
  }
  function prepare(data: Reading) {
    const store = useBrandStore.getState()
    const info = store.brands[id].brandInfo
    const u = data.understanding
    const a = data.answers
    const audience = labelFor(u, 'audience', a.audience)
    const goal = labelFor(u, 'goal', a.goal)
    // Everything the writer should know, in the owner's words where we have them.
    const notes = [
      u.what && 'What we do: ' + u.what,
      u.who && 'Who it is for: ' + u.who,
      (a.proof?.length || u.proof.length) && 'What we can say: ' + (labelFor(u, 'proof', a.proof).join('; ') || u.proof.join('; ')),
      a.coming?.length && 'Coming up: ' + labelFor(u, 'coming', a.coming).join('; '),
      a.story?.length && 'In the owner’s words: ' + a.story.join(' '),
      a.never?.length && 'Never: ' + a.never.join('; '),
      u.sounds.length && 'Lines from our site: ' + u.sounds.join(' / '),
    ].filter(Boolean)
    if (info)
      store.setBrandInfoForBrand(id, {
        ...info,
        name: u.name || data.facts.find((f) => f.type === 'Name')?.value || info.name,
        industry: u.industry || data.facts.find((f) => f.type === 'Industry')?.value || info.industry,
        usp: u.why || info.usp,
        primaryAudiences: audience.length ? audience : u.who ? [u.who] : info.primaryAudiences,
        primaryGoals: goal.length ? goal : info.primaryGoals,
        tone: u.tone.length ? u.tone : info.tone,
        communicationStyle: labelFor(u, 'voice', a.voice)[0] || u.voice || info.communicationStyle,
        competitors: a.competitor?.join(', ') || info.competitors,
        extraNotes: notes.length ? notes.join('\n') : info.extraNotes,
        platformHandles: {
          ...info.platformHandles,
          ...Object.fromEntries(data.facts.filter((f) => f.platform).map((f) => [f.platform, f.value])),
        },
      })
    const existing = store.brands[id].visualKit
    const palette = data.facts.filter((f) => f.type === 'Colour').map((f) => f.value)
    const font = data.facts.find((f) => f.type === 'Font')?.value
    const logo = data.facts.find((f) => f.type === 'Logo')?.image
    if (!existing?.approvedAt)
      store.setVisualKitForBrand(id, {
        directionMode: 'prompt',
        styleScreenshots: [],
        ...existing,
        palette: palette.length ? palette : existing?.palette,
        font: font || existing?.font,
        logoDataUrl: logo || existing?.logoDataUrl,
        productShots: [
          ...data.facts
            .filter((f) => f.type === 'Product' && f.image && f.productId)
            .map((f) => ({ id: f.productId!, name: f.value.split(' · ')[0], dataUrl: f.image })),
          ...(existing?.productShots || []),
        ],
      })
    set(data)
  }
  async function finish(email: boolean) {
    const store = useBrandStore.getState()
    const info = store.brands[id].brandInfo
    if (!info) throw Error()
    const now = new Date().toISOString()
    store.setActiveBrand(id)
    store.setBrandInfoForBrand(id, {
      ...info,
      onboarding: {
        startedAt: info.onboarding?.startedAt || now,
        step: 6,
        done: ['read', 'posts', 'tune', 'review', 'plan'],
        finishedAt: now,
      },
    })
    store.setOnboardingStageForBrand(id, 'live')
    store.completeOnboarding()
    await sync()
    end(email)
  }
  const step = finished !== undefined ? 5 : plan ? 4 : tone ? 3 : reading ? 2 : brand ? 1 : 0
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [step])
  // A single failed or timed-out card must never abort the others. FirstPosts settles each request independently.
  return (
    <main className="day">
      <div className="wrap">
        <header>
          <Logo width={115} />
          <small>
            {shown || (brand ? brand.name : 'Your first month')} · Step {step + 1} of 6
          </small>
        </header>
        {!brand ? (
          <form
            className="entry"
            onSubmit={(e) => {
              e.preventDefault()
              void submit()
            }}
          >
            <h1>
              <label htmlFor="site">Your website.</label>
            </h1>
            <p>I’ll read it, ask you a few sharp questions, then show you three posts. You can change anything.</p>
            <div className="buttons">
              <input
                id="site"
                autoCapitalize="none"
                spellCheck={false}
                placeholder="yourcompany.com"
                value={site}
                onChange={(e) => type(e.target.value)}
              />
              <button className="primary" disabled={!site.trim() || busy}>
                {busy ? 'Saving…' : 'Get started'}
              </button>
            </div>
            {error && <p role="alert">{error}</p>}
          </form>
        ) : !reading ? (
          <Read {...brand} done={prepare} onName={rename} />
        ) : !tone ? (
          <FirstPosts
            brandId={id}
            facts={reading.facts}
            answers={reading.answers}
            understanding={reading.understanding}
            onReady={deep}
            onDone={tune}
          />
        ) : !plan ? (
          <Review
            facts={reading.facts}
            seed={seed}
            tone={tone}
            answers={reading.answers}
            understanding={reading.understanding}
            done={edit}
          />
        ) : finished === undefined ? (
          <Plan seed={plan} finish={finish} />
        ) : (
          <section>
            <h1>Your first month.</h1>
            <p>Your plan is saved.</p>
            {finished && <p>Next week will be ready by tomorrow morning. I’ll email you.</p>}
            <button
              className="primary"
              onClick={() => router.push('/studio?tab=calendar&brandId=' + encodeURIComponent(id))}
            >
              Open my calendar
            </button>
          </section>
        )}
      </div>
    </main>
  )
}
