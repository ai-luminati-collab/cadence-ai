'use client'

import Image from 'next/image'
import Link from 'next/link'
import { ArrowRight, Compass, Send } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { ChatHome, ChatMessage, ChatSetup, ShowBrand } from '@/lib/brand-chat/workflow'
import { logo } from '../data'
import s from './map.module.css'

const tabs = ['Home', 'Week', 'Month', 'Kit'] as const
type Tab = typeof tabs[number]
type Workspace = { id: string; name: string }
const api = '/api/brand-chat'

async function request<T>(url: string, data?: object): Promise<T> {
  const response = await fetch(url, data ? {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
  } : { cache: 'no-store' })
  const result = await response.json()
  if (!response.ok) throw new Error(result.error ?? 'Something went wrong. Try again.')
  return result
}

function SafeLinks({ message }: { message: ChatMessage }) {
  return message.payload.references?.map(ref => {
    if (ref.href.startsWith('/studio?')) return <Link key={ref.href} href={ref.href} className={s.refLink}>{ref.label} <ArrowRight size={14} /></Link>
    if (/^https:\/\/(?:www\.)?instagram\.com\//.test(ref.href)) return <a key={ref.href} href={ref.href} className={s.refLink} target="_blank" rel="noreferrer">{ref.label} <ArrowRight size={14} /></a>
    return null
  })
}

function Turn({ message }: { message: ChatMessage }) {
  const body = message.kind === 'job_update' && message.seq === 1
    ? 'I’ll take a look at your site and Instagram so we can decide where to start.'
    : message.body
  return <article className={s.liveTurn} data-owner={message.actor === 'owner'}>
    <strong>{message.actor === 'owner' ? 'You' : 'Blanc'}</strong>
    {message.payload.role && <small> · {message.payload.role}</small>}
    <p>{body}</p>
    <SafeLinks message={message} />
  </article>
}

function SetupProgress({ setup, tab, pending, onChat }: {
  setup: ChatSetup | null; tab: Tab; pending: boolean; onChat: () => void;
}) {
  const step = setup?.stage
  const failed = setup?.failedStep
  const heading = failed === 'research' ? 'Let’s try the research again'
    : failed === 'recommendation' ? 'Your goal is saved'
    : step === 'reading' ? 'Getting to know your business'
    : step === 'goal' ? 'Choose a goal for this month'
    : step === 'kit_review' ? 'Your goal is saved'
    : 'Getting your first month ready'
  const next = {
    Home: 'After setup you’ll see what’s going out next and anything that needs your attention.',
    Week: 'Your first scheduled posts will appear here after you approve Month.',
    Month: 'You’ll review the finished designs together when they’re ready.',
    Kit: 'Next you’ll check your brand guide, then we can plan your posts.',
  }[tab]
  return <section className={s.liveSection} aria-label="Setup progress">
    <h2>{heading}</h2>
    <p>{next}</p>
    {failed && <p>Ask me to try again in the conversation.</p>}
    {pending && !failed && <p role="status">{step === 'reading'
      ? 'I’m looking through your website and Instagram.'
      : 'I’m working on your last message.'}</p>}
    {tab !== 'Home' && <button className={s.back} onClick={onChat}>Back to the conversation</button>}
  </section>
}

function Kit({ setup }: { setup: ChatSetup | null }) {
  const baseline = setup?.baseline
  const facts = setup?.facts ?? []
  const factsBy = (types: string[]) => facts.filter(fact => types.includes(fact.type))
  const look = factsBy(['Colour', 'Font', 'Logo', 'Photo'])
  const factsList = (rows: typeof facts) => rows.map((fact, index) => <li key={index}>
    {fact.type === 'Photo' && fact.image ? <a href={fact.image}>Photo of {fact.value}</a> : fact.value}
    {' · '}<a href={fact.source}>Source</a>
    {baseline && <small> · {baseline.date.slice(0, 10)} · Awaiting confirmation</small>}
  </li>)
  const sections = [
    { title: 'Facts', value: factsBy(['Name', 'Industry', 'Product', 'Account']), ask: 'What should I know about what you sell, where and when?' },
    { title: 'Customers', ask: 'Who comes to you most often, and what brings them in?' },
    { title: 'Why us', ask: 'What do customers tell you made them choose you?' },
    { title: 'Voice', value: factsBy(['Voice', 'Caption']), ask: 'Which line sounds most like your business?' },
    { title: 'Look', value: look, ask: 'Which photos and visual details best represent your brand?' },
    { title: 'Gold examples', ask: 'Which existing post would you be happy for Blanc to use as a reference?' },
    { title: 'Post archetypes', ask: 'What’s one story about the business you’d like to share regularly?' },
    { title: 'Calendar', ask: 'What dates should Blanc plan around this month?' },
    { title: 'Guardrails', ask: 'What should Blanc always leave out of your marketing?' },
    { title: 'Learned from your edits', ask: 'What should Blanc remember from your first edit?' },
  ]
  const metrics = baseline ? [
    ['Instagram followers', baseline.followers], ['Posts per week', baseline.postsPerWeek],
    ['Average likes', baseline.likes], ['Average comments', baseline.comments], ['Average views', baseline.views],
    ['Strongest measured format', baseline.strongestFormat], ['Google rating', baseline.rating], ['Google reviews', baseline.reviewCount],
  ] as const : []
  return <div className={s.livePane}>
    <h1>Brand kit</h1>
    {setup?.kitCheck && <p><b>{setup.kitCheck.ready ? 'Kit checked' : 'Kit still needs a check'}</b>
      {' · '}{setup.kitCheck.checkedAt.slice(0, 10)}
      {!setup.kitCheck.ready && <span> · {setup.kitCheck.question ? 'I’m waiting on one answer.' : 'I couldn’t finish the review.'}</span>}
    </p>}
    {setup?.goal && <p><b>Owner goal</b> · {setup.goal} <small>· {setup.goalDate?.slice(0, 10)} · Owner said it</small></p>}
    {baseline && <section className={s.liveSection}>
      <h2>Where we stand</h2>
      <p>{baseline.sample} posts in the 28-day sample · {baseline.date.slice(0, 10)} · <a href={baseline.source}>Instagram profile</a></p>
      {baseline.ownerQuote && <p>The follower count was shared in chat. <q>{baseline.ownerQuote.replace(/^[.\s]+/, '')}</q></p>}
      <dl>{metrics.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value ?? 'Unavailable'}</dd></div>)}</dl>
    </section>}
    {sections.map(section => <section className={s.liveSection} key={section.title}>
      <h2>{section.title}</h2>
      {section.value?.length ? <ul>{factsList(section.value)}</ul> : <p>Not known yet. {section.ask}</p>}
    </section>)}
  </div>
}

export default function LiveProofMap({ initialBrand }: { initialBrand: string }) {
  const [brand, setBrand] = useState(initialBrand)
  const [tab, setTab] = useState<Tab>('Home')
  const [home, setHome] = useState<ChatHome | null>(null)
  const [older, setOlder] = useState<ChatMessage[]>([])
  const [olderBefore, setOlderBefore] = useState<number | null>(null)
  const [workspaces, setWorkspaces] = useState<Workspace[]>([])
  const [workspace, setWorkspace] = useState('')
  const [website, setWebsite] = useState('')
  const [instagram, setInstagram] = useState('')
  const [draft, setDraft] = useState('')
  const [error, setError] = useState('')
  const [legacy, setLegacy] = useState('')
  const [busy, setBusy] = useState(false)
  const [checking, setChecking] = useState(!initialBrand)
  const input = useRef<HTMLInputElement>(null)
  const plot = useRef<HTMLDivElement>(null)
  const retry = useRef<{ id: string; text: string } | null>(null)

  useEffect(() => {
    let active = true
    if (brand) {
      let lastResume = 0
      const load = async () => {
        const query = new URLSearchParams({ brandId: brand })
        if (Date.now() - lastResume >= 8000) {
          lastResume = Date.now()
          query.set('resume', '1')
        }
        const response = await request<ChatHome>(api + '?' + query)
        if (active) setHome(current => current && current.messages.at(-1) && response.messages.at(-1) &&
          current.messages.at(-1)!.seq > response.messages.at(-1)!.seq ? current : response)
      }
      load().catch(e => { if (active) setError(e.message) })
      const timer = setInterval(() => { if (!document.hidden) load().catch(() => undefined) }, 1800)
      return () => { active = false; clearInterval(timer) }
    }
    request<{ workspaces: Workspace[] }>(api + '?action=workspaces').then(data => {
      if (active) { setWorkspaces(data.workspaces); setWorkspace(data.workspaces[0]?.id ?? '') }
    }).catch(e => { if (active) setError(e.message) }).finally(() => { if (active) setChecking(false) })
    return () => { active = false }
  }, [brand])

  function move(next: Tab) {
    setTab(next)
    plot.current?.scrollTo(0, 0)
  }

  async function start(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true); setError(''); setLegacy('')
    try {
      const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
      const result = await request<ShowBrand>(api + '?action=start', { workspaceId: workspace, website, instagram, timeZone })
      if (result.chat) {
        const url = new URL(window.location.href)
        url.searchParams.set('brandId', result.brandId)
        window.history.replaceState(null, '', url)
        setBrand(result.brandId)
      } else setLegacy(result.brandId)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'I couldn’t start the account read.')
    } finally { setBusy(false) }
  }

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const text = draft.trim()
    if (busy || !text || !brand || !home?.editable) return
    const attempt = retry.current?.text === text ? retry.current : { id: crypto.randomUUID(), text }
    retry.current = attempt
    setBusy(true); setError('')
    try {
      const { message } = await request<{ message: ChatMessage }>(api, { brandId: brand, body: text, requestId: attempt.id })
      setHome(current => !current || current.messages.some(row => row.id === message.id)
        ? current : { ...current, messages: [...current.messages, message], pending: true })
      setDraft('')
      retry.current = null
      requestAnimationFrame(() => plot.current?.scrollTo({ top: plot.current.scrollHeight, behavior: 'instant' }))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'I couldn’t send that. Try again.')
    } finally {
      setBusy(false)
      input.current?.focus()
    }
  }

  async function loadOlder() {
    const before = older.length ? olderBefore : home?.before
    if (!before) return
    try {
      const previous = await request<ChatHome>(api + '?' + new URLSearchParams({ brandId: brand, before: String(before) }))
      setOlder(current => [...previous.messages, ...current])
      setOlderBefore(previous.before)
    } catch (e) { setError(e instanceof Error ? e.message : 'I couldn’t load older messages.') }
  }

  const messages = [...new Map([...older, ...(home?.messages ?? [])].map(message => [message.id, message])).values()]
  const weekly = messages.filter(message => message.kind === 'digest' && message.payload.role === 'Analyst')
  const settingUp = home?.setup && !home.setup.firstMonthApprovedAt

  return <div className={`blancV3 ${s.shell}`}>
    <header className={s.brand}><Image src={logo} width={108} height={24} alt="Blanc" unoptimized />
      <div><Compass size={20} /> {home?.name ?? 'Proof Map'}</div>
    </header>
    <div className={s.plot} ref={plot}>
      <main className={s.content}>
        <div className={s.mapTop}><span>Proof Map</span>{brand && <nav aria-label="Proof Map">{tabs.map(item =>
          <button key={item} aria-current={tab === item ? 'page' : undefined} onClick={() => move(item)}>{item}</button>)}</nav>}</div>
        {error && <p className={s.notice} role="alert">{error}</p>}
        {!brand && <div className={s.livePane}>
          <h1>Tell me about your brand</h1>
          <p>Share your website and Instagram handle. I’ll find what I can and come back with one question.</p>
          {checking && <p role="status">Opening your workspace…</p>}
          {!checking && !workspaces.length && !error && <p>Chat onboarding is currently closed for this workspace.</p>}
          {!!workspaces.length && <form className={s.liveSetup} onSubmit={start}>
            {workspaces.length > 1 && <label>Workspace<select value={workspace} onChange={event => setWorkspace(event.target.value)}>
              {workspaces.map(choice => <option key={choice.id} value={choice.id}>{choice.name}</option>)}
            </select></label>}
            <label>Website<input required value={website} onChange={event => setWebsite(event.target.value)} placeholder="yourbrand.com" maxLength={2000} /></label>
            <label>Instagram handle<input required value={instagram} onChange={event => setInstagram(event.target.value)} placeholder="@yourbrand" maxLength={31} /></label>
            <button className={s.primary} disabled={busy}>{busy ? 'Starting the account read…' : 'Start account read'}</button>
          </form>}
          {legacy && <p>This website is already in your workspace. <Link href={'/studio?' + new URLSearchParams({ brandId: legacy })}>Open the existing brand</Link></p>}
        </div>}
        {brand && !home && !error && <p role="status" className={s.livePane}>Opening your conversation…</p>}
        {home && tab === 'Home' && <div className={s.livePane}>
          {settingUp && <SetupProgress setup={home.setup} tab={tab} pending={home.pending} onChat={() => move('Home')} />}
          {(older.length ? olderBefore : home.before) && <button className={s.back} onClick={loadOlder}>Show earlier messages</button>}
          <div role="log" aria-label="Conversation with Blanc" className={s.liveLog}>
            {messages.map(message => <Turn key={message.id} message={message} />)}
          </div>
          {!settingUp && home.pending && <p className={s.liveProgress} role="status">I’m working on your last message.</p>}
        </div>}
        {home && settingUp && tab !== 'Home' && <div className={s.livePane}>
          <h1>{tab}</h1><SetupProgress setup={home.setup} tab={tab} pending={home.pending} onChat={() => move('Home')} />
        </div>}
        {home && !settingUp && tab === 'Week' && <div className={s.livePane}><h1>Week</h1>
          {weekly.length ? weekly.map(message => <Turn key={message.id} message={message} />) : <p>Your weekly notes will appear here after the first team run.</p>}
        </div>}
        {home && !settingUp && tab === 'Month' && <div className={s.livePane}><h1>Month</h1><p>Your monthly plan will appear here once it’s ready.</p></div>}
        {home && !settingUp && tab === 'Kit' && <Kit setup={home.setup} />}
      </main>
    </div>
    {home?.editable && tab === 'Home' && <div className={s.command}><form onSubmit={send}>
      <label htmlFor="live-message">Message Blanc</label>
      <input id="live-message" ref={input} value={draft} onChange={event => setDraft(event.target.value)}
        maxLength={4000} placeholder="Pick up the conversation…" />
      <button aria-label="Send message" disabled={busy || !draft.trim()}><Send size={19} /></button>
    </form></div>}
  </div>
}
