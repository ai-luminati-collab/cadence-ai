'use client'

import Image from 'next/image'
import Link from 'next/link'
import { ArrowRight, Compass, Send } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { RecommendationTask } from '@/lib/brand-chat/recommendation'
import type { ChatHome, ChatMessage, ChatSetup, ShowBrand } from '@/lib/brand-chat/workflow'
import { BRAND_KIT_NAME, monthWaitCopy, setupProgressFor } from '@/lib/brand-chat/setup-progress'
import { logo } from '../data'
import s from './map.module.css'
import HomeScreen from '../screens/HomeScreen'
import { homeData, type LiveDashboard } from './home-data'
import { SetupControls } from './setup-controls'

const tabs = ['Home', 'Week', 'Month', BRAND_KIT_NAME] as const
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
    if (ref.href.startsWith('/studio?') || ref.href.startsWith('/brand-chat?') || ref.href.startsWith('/lab/chat-v3/proof-map?')) return <Link key={ref.href} href={ref.href} className={s.refLink}>{ref.label} <ArrowRight size={14} /></Link>
    if (/^https:\/\/(?:www\.)?instagram\.com\//.test(ref.href)) return <a key={ref.href} href={ref.href} className={s.refLink} target="_blank" rel="noreferrer">{ref.label} <ArrowRight size={14} /></a>
    return null
  })
}

function Turn({ message, children }: { message: ChatMessage; children?: React.ReactNode }) {
  const body = message.body
  return <article className={s.liveTurn} data-owner={message.actor === 'owner'}>
    <strong>{message.actor === 'owner' ? 'You' : 'Blanc'}</strong>
    {message.payload.role && <small> · {message.payload.role}</small>}
    <p>{body}</p>
    <SafeLinks message={message} />
    {children}
  </article>
}

function SetupProgress({ setup, tab, pending, onChat }: {
  setup: ChatSetup | null; tab: Tab; pending: boolean; onChat: () => void;
}) {
  const progress = setupProgressFor(setup)
  const failed = pending ? undefined : setup?.failedStep
  const revisingScope = progress.id === 'scope' && Boolean(setup?.pendingPostingScope)
  const reviewingScope = progress.id === 'scope' && Boolean(setup?.scopeProposal) && !revisingScope
  const current = failed === 'research' ? 'Retry the business research'
    : failed === 'recommendation' ? 'Retry the plan for this month'
    : setup?.pendingGoalSignal ? 'Choose the number to watch'
    : revisingScope ? 'Updating your posting plan'
    : reviewingScope ? 'Review your posting plan'
    : progress.heading
  const next = failed === 'research' ? 'Ask me to try again. The first look usually takes about 2 minutes.'
    : failed === 'recommendation' ? revisingScope
      ? 'I kept your changes. Ask me to try the updated plan again.'
      : 'Ask me to try again with the numbers I have.'
    : setup?.pendingGoalSignal ? 'Reply with the number you prefer. Then we can agree on what to post.'
    : revisingScope ? 'I’ll check that the recommendation fits your changes before saving it.'
    : reviewingScope ? 'Say yes to use this plan, or tell me what you’d change.'
    : progress.next
  const wait = monthWaitCopy(setup?.monthWait)
  const monthCopy = progress.id === 'approve_month' ? progress.next
    : progress.id === 'prepare_month'
      ? 'I’m preparing the designs in the background. I’ll let you know here when you can review them all at once.'
      : 'I’ll prepare your posts after the Brand Kit review and account choices. I’ll let you know here, and you can review everything all at once in about 2 minutes.'
  const kitReviewed = ['connect', 'prepare_month', 'approve_month'].includes(progress.id)
  const tabCopy = {
    Home: { heading: current, next },
    Week: { heading: 'See what’s going out this week',
      next: 'Your first week fills in as soon as you approve the month. You’ll see what’s scheduled and what needs sharing.' },
    Month: { heading: 'Review your first month', next: monthCopy },
    [BRAND_KIT_NAME]: {
      heading: kitReviewed ? 'Your Brand Kit' : 'Review your Brand Kit',
      next: kitReviewed ? 'Your Brand Kit is ready. I’ll use it to prepare this month’s posts.'
        : progress.id === 'brand_kit' ? progress.next
        : 'After you settle the posting plan and choose a look, you’ll check what I learned about your business. Set aside about 3 minutes.',
    },
  }[tab]
  return <section className={s.setupProgress} aria-label="Setup progress">
    <p className={s.setupCount}>Step {progress.number} of {progress.total}</p>
    <h2>{tabCopy.heading}</h2>
    <p>{tabCopy.next}</p>
    {tab === 'Month' && wait && progress.id !== 'approve_month' && <p>{wait}</p>}
    {tab !== 'Home' && <p className={s.currentStep}>Current step · {progress.label}</p>}
    {pending && !failed && <p role="status">{progress.id === 'research'
      ? 'I’m looking through your website and Instagram.'
      : revisingScope ? 'I’m updating the channel recommendations.'
      : progress.id === 'scope' && !setup?.recommendation ? 'I’m working out where to focus first.'
      : 'I’m working on your last message.'}</p>}
    {tab !== 'Home' && <button className={s.back} onClick={onChat}>Back to the conversation</button>}
  </section>
}

function OneTimeTask({ task, editable, busy, onChoice }: {
  task: RecommendationTask; editable: boolean; busy: boolean;
  onChoice: (choice: 'done' | 'skip') => void;
}) {
  const field = useRef<HTMLInputElement>(null)
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'manual'>('idle')

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(task.href)
      setCopyState('copied')
    } catch {
      field.current?.focus()
      field.current?.select()
      setCopyState('manual')
    }
  }

  if (task.status !== 'open') {
    return <p className={s.taskReceipt} role="status">{task.status === 'answered'
      ? 'Done. I’ll use your posting plan and Brand Kit to prepare the posts.'
      : 'We’ll carry on with the posts we planned.'}</p>
  }
  return <div className={s.oneTimeTask}>
    <strong>{task.prompt}</strong>
    <p>In Instagram, go to Edit profile → Links and paste in this link.</p>
    <div className={s.bookingLink}>
      <input ref={field} aria-label="Booking link" value={task.href} readOnly />
      <button type="button" className={s.back} onClick={copyLink}>Copy</button>
    </div>
    {copyState !== 'idle' && <small role="status">{copyState === 'copied'
      ? 'Booking link copied.'
      : 'Copy the selected link.'}</small>}
    {editable && <div className={s.taskActions}>
      <button type="button" className={s.primary} onClick={() => onChoice('done')} disabled={busy}>Done</button>
      <button type="button" className={s.back} onClick={() => onChoice('skip')} disabled={busy}>Skip</button>
    </div>}
  </div>
}

function BrandKit({ setup }: { setup: ChatSetup | null }) {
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
    <h1>{BRAND_KIT_NAME}</h1>
    {setup?.kitCheck && <p><b>{setup.kitCheck.ready ? 'Brand Kit checked' : 'Brand Kit still needs a check'}</b>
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
  useEffect(() => {
    const key = new URLSearchParams(location.search).get('tab')
    const selected = tabs.find(item => item.toLowerCase().replaceAll(' ', '-') === key)
    if (selected) setTab(selected)
  }, [])
  const [home, setHome] = useState<ChatHome | null>(null)
  const [dashboard, setDashboard] = useState<LiveDashboard | null>(null)
  const [dashboardRevision, refreshDashboard] = useState(0)
  const activeDashboard = home?.setup?.firstMonthApprovedAt
  useEffect(() => {
    if (!brand || !activeDashboard) return
    let active = true
    const load = () => request<{ dashboard: LiveDashboard | null }>(api + '?' + new URLSearchParams({ brandId: brand, action: 'dashboard' }))
      .then(data => { if (active) setDashboard(data.dashboard) })
      .catch(() => undefined)
    void load()
    const timer = setInterval(() => { if (!document.hidden) void load() }, 15_000)
    return () => { active = false; clearInterval(timer) }
  }, [brand, activeDashboard, dashboardRevision])
  const [older, setOlder] = useState<ChatMessage[]>([])
  const [olderBefore, setOlderBefore] = useState<number | null>(null)
  const [workspaces, setWorkspaces] = useState<Workspace[]>([])
  const [workspace, setWorkspace] = useState('')
  const [website, setWebsite] = useState('')
  const [draft, setDraft] = useState('')
  const [error, setError] = useState('')
  const [legacy, setLegacy] = useState('')
  const [busy, setBusy] = useState(false)
  const [checking, setChecking] = useState(!initialBrand)
  const [resolvingTask, setResolvingTask] = useState(false)
  const [resolvedTask, setResolvedTask] = useState<RecommendationTask | null>(null)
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
    const url = new URL(location.href)
    url.searchParams.set('tab', next.toLowerCase().replaceAll(' ', '-'))
    url.searchParams.delete('postId')
    window.history.replaceState(null, '', url)
    setTab(next)
    plot.current?.scrollTo(0, 0)
  }

  async function start(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true); setError(''); setLegacy('')
    try {
      const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
      const result = await request<ShowBrand>(api + '?action=start', { workspaceId: workspace, website, timeZone })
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

  async function resolveTask(task: RecommendationTask, choice: 'done' | 'skip') {
    if (resolvingTask || !home?.editable) return
    setResolvingTask(true)
    setError('')
    try {
      const result = await request<{ task: RecommendationTask }>(api + '?action=recommendation-task',
        { brandId: brand, taskId: task.id, choice })
      setResolvedTask(result.task)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'I couldn’t save that choice. Try again.')
    } finally {
      setResolvingTask(false)
    }
  }

  async function sendFromHome(body: string) {
    if (!home?.editable) throw new Error('You need edit access to send a message.')
    const attempt = retry.current?.text === body ? retry.current : { id: crypto.randomUUID(), text: body }
    retry.current = attempt
    const { message } = await request<{ message: ChatMessage }>(api, { brandId: brand, body, requestId: attempt.id })
    retry.current = null
    setHome(current => !current || current.messages.some(row => row.id === message.id)
      ? current : { ...current, messages: [...current.messages, message], pending: true })
  }

  function openStudio(target: string, postId?: string) {
    window.location.assign('/studio?' + new URLSearchParams({ brandId: brand, tab: target, ...(postId ? { postId } : {}) }))
  }

  function reportAction(action: Promise<unknown>) {
    setError('')
    void action.then(() => refreshDashboard(value => value + 1)).catch(issue => setError(issue.message || 'Try again.'))
  }

  function resolveLiveTask(id: string, choice: 'done' | 'skip', answer?: string) {
    const booking = home?.recommendationTasks?.find(task => task.id === id)
    if (booking) reportAction(resolveTask(booking, choice))
    else reportAction(request(api + '?action=held-question', { brandId: brand, id, answer, choice: choice === 'done' ? 'answer' : 'skip' }))
  }

  const messages = [...new Map([...older, ...(home?.messages ?? [])].map(message => [message.id, message])).values()]
  const latestTaskMessage = messages.findLast(message => message.payload.recommendationTask)?.id
  const firstTask = home?.recommendationTasks?.[0]
  const task = firstTask && firstTask.id === resolvedTask?.id ? resolvedTask : firstTask
  const taskControl = task && <OneTimeTask task={task} editable={Boolean(home?.editable)} busy={resolvingTask}
    onChoice={choice => resolveTask(task, choice)} />
  const weekly = messages.filter(message => message.kind === 'digest' && message.payload.role === 'Analyst')
  const settingUp = home?.setup && !home.setup.firstMonthApprovedAt

  return <div className={`blancV3 ${s.shell}`}>
    <header className={s.brand}><Image src={logo} width={108} height={24} alt="Blanc" unoptimized />
      <div><Compass size={20} aria-hidden /> {home?.name ?? 'Your brand'}</div>
    </header>
    <div className={s.plot} ref={plot}>
      <main className={s.content}>
        {brand && <div className={`${s.mapTop} ${s.liveNav}`}><nav aria-label="Brand workspace">{tabs.map(item =>
          <button key={item} aria-current={tab === item ? 'page' : undefined} onClick={() => move(item)}>{item}</button>)}</nav></div>}
        {error && <p className={s.notice} role="alert">{error}</p>}
        {!brand && <div className={s.livePane}>
          <h1>Tell me about your brand</h1>
          <p>Paste your website, Instagram profile or business listing. I’ll look up your business and bring back what I find.</p>
          {checking && <p role="status">Opening your workspace…</p>}
          {!checking && !workspaces.length && !error && <p>Chat onboarding is currently closed for this workspace.</p>}
          {!!workspaces.length && <form className={s.liveSetup} onSubmit={start}>
            {workspaces.length > 1 && <label>Workspace<select value={workspace} onChange={event => setWorkspace(event.target.value)}>
              {workspaces.map(choice => <option key={choice.id} value={choice.id}>{choice.name}</option>)}
            </select></label>}
            <label>Business link<input required value={website} onChange={event => setWebsite(event.target.value)} placeholder="yourbrand.com" maxLength={2000} /></label>
            <button className={s.primary} disabled={busy}>{busy ? 'Looking up your business…' : 'Look up my business'}</button>
          </form>}
          {legacy && <p>This website is already in your workspace. <Link href={'/studio?' + new URLSearchParams({ brandId: legacy })}>Open the existing brand</Link></p>}
        </div>}
        {brand && !home && !error && <p role="status" className={s.livePane}>Opening your conversation…</p>}
        {home && tab === 'Home' && !settingUp && dashboard && <HomeScreen live {...homeData({
          ...home, messages, recommendationTasks: (home.recommendationTasks || []).map(row => row.id === resolvedTask?.id ? resolvedTask : row),
        }, dashboard)}
          onAskAbout={() => undefined}
          onOpenPost={postId => openStudio('chat', postId)}
          onOpenWeek={() => move('Week')}
          onOpenConnectors={() => openStudio('connectors')}
          onDoneTask={(id, answer) => resolveLiveTask(id, 'done', answer)}
          onSkipTask={id => resolveLiveTask(id, 'skip')}
          onUndo={id => reportAction(request(api + '?action=undo-pause', { brandId: brand, undoId: id }))}
          onMakeMoreLikeThis={id => reportAction(sendFromHome('Plan more posts like ' + id + '.'))}
          onAddExperiment={id => reportAction(sendFromHome('Suggest an experiment based on ' + id + '.'))}
          onCompetitorAction={(id, action) => reportAction(sendFromHome(action === 'make_ours' ? 'Make our own version of ' + id : 'Skip ' + id))}
          onConnectorAction={() => openStudio('connectors')}
          onRetryJob={() => reportAction(request(api + '?' + new URLSearchParams({ brandId: brand, resume: '1' })))}
          onToggleAgent={(job, enabled) => reportAction(request(api + '?action=team-setting', { brandId: brand, job, enabled }))}
          onSendMessage={(body, subject) => sendFromHome(subject ? `About ${subject.label}: ${body}` : body)}
          onPause={(mode, date) => reportAction(sendFromHome(mode === 'until_date' ? `Pause delivery until ${date}.` : 'Pause delivery.'))}
          onResume={() => reportAction(sendFromHome('Resume delivery.'))}
          onShareNow={id => openStudio('calendar', id)}
          onMovePost={id => openStudio('calendar', id)}
        />}
        {home && tab === 'Home' && (settingUp || !dashboard) && <div className={s.livePane}>
          {settingUp && <SetupProgress setup={home.setup} tab={tab} pending={home.pending} onChat={() => move('Home')} />}
          {settingUp && <SetupControls home={home} onSave={async change => {
            const query = new URLSearchParams({ brandId: brand })
            const latest = await request<ChatHome>(api + '?' + query)
            await request(api + '?action=setup', { brandId: brand, version: latest.setupVersion, requestId: crypto.randomUUID(), change })
            setHome(await request<ChatHome>(api + '?' + query))
          }} />}
          {(older.length ? olderBefore : home.before) && <button className={s.back} onClick={loadOlder}>Show earlier messages</button>}
          <div role="log" aria-label="Conversation with Blanc" className={s.liveLog}>
            {messages.map(message => <Turn key={message.id} message={message}>
              {!settingUp && message.id === latestTaskMessage && taskControl}
            </Turn>)}
          </div>
          {!settingUp && !latestTaskMessage && task?.status === 'open' && taskControl}
          {!settingUp && home.pending && <p className={s.liveProgress} role="status">I’m working on your last message.</p>}
        </div>}
        {home && settingUp && tab !== 'Home' && <div className={s.livePane}>
          <h1>{tab}</h1><SetupProgress setup={home.setup} tab={tab} pending={home.pending} onChat={() => move('Home')} />
        </div>}
        {home && !settingUp && tab === 'Week' && <div className={s.livePane}><h1>Week</h1>
          {weekly.length ? weekly.map(message => <Turn key={message.id} message={message} />) : <p>Your weekly notes will appear here after the first team run.</p>}
        </div>}
        {home && !settingUp && tab === 'Month' && <div className={s.livePane}><h1>Month</h1><p>Your monthly plan will appear here once it’s ready.</p></div>}
        {home && !settingUp && tab === BRAND_KIT_NAME && <>
          {home.setup?.brandKit && <Link className={s.refLink} href={'/lab/brand-brain?' + new URLSearchParams({ brandId: brand })}>
            Explore the Brand Kit <ArrowRight size={14} />
          </Link>}
          <BrandKit setup={home.setup} />
        </>}
      </main>
    </div>
    {home?.editable && tab === 'Home' && (settingUp || !dashboard) && <div className={s.command}><form onSubmit={send}>
      <label htmlFor="live-message">Message Blanc</label>
      <input id="live-message" ref={input} value={draft} onChange={event => setDraft(event.target.value)}
        maxLength={4000} placeholder="Pick up the conversation…" />
      <button aria-label="Send message" disabled={busy || !draft.trim()}><Send size={19} /></button>
    </form></div>}
  </div>
}
