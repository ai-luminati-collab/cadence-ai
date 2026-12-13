'use client'

import { uploadChatPhoto } from '@/lib/media-upload'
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
import { acceptScope, acceptSignal, goals, skipSignal } from '@/lib/brand-chat/brain-questions'
import { SetupControls } from './setup-controls'
import type { z } from 'zod'
import type { setupActionSchema } from '@/lib/brand-chat/setup-actions'
import type { AskSubject, KitSectionKey } from '../screens/types'
import { connectorData, kitData, monthData, postData, weekData, type MonthSnapshot, type PostSnapshot } from './live-data'
import BrandKitScreen from '../screens/BrandKitScreen'
import MonthScreen from '../screens/MonthScreen'
import WeekScreen from '../screens/WeekScreen'
import ConnectorsScreen from '../screens/ConnectorsScreen'
import PostDetailScreen from '../screens/PostDetailScreen'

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

function replyChoices(setup: ChatSetup) {
  if (setup.pendingGoalSignal) return [acceptSignal, skipSignal]
  if (setup.onboardingStep === 'goal') return goals
  if (setup.onboardingStep === 'scope' && setup.scopeProposal && setup.recommendation && !setup.pendingPostingScope) return [acceptScope]
  return []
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
    {tab !== 'Home' && <><h2>{tabCopy.heading}</h2>
    <p>{tabCopy.next}</p></>}
    {tab === 'Month' && wait && progress.id !== 'approve_month' && <p>{wait}</p>}
    {tab !== 'Home' && <p className={s.currentStep}>Current step · {progress.label}</p>}
    {pending && !failed && <p role="status">{progress.id === 'research'
      ? 'I’ll look up your business and bring back what I can verify.'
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

export default function LiveProofMap({ initialBrand }: { initialBrand: string }) {
  const [brand, setBrand] = useState(initialBrand)
  const [tab, setTab] = useState<Tab>('Home')
  const [postId, setPostId] = useState('')
  const [post, setPost] = useState<PostSnapshot | null>(null)
  const [month, setMonth] = useState<MonthSnapshot | null>(null)
  const [connectorsOpen, setConnectorsOpen] = useState(false)
  useEffect(() => {
    const key = new URLSearchParams(location.search).get('tab')
    const selected = tabs.find(item => item.toLowerCase().replaceAll(' ', '-') === key)
    if (selected) setTab(selected)
    setPostId(new URLSearchParams(location.search).get('postId') || '')
    setConnectorsOpen(key === 'connectors')
  }, [])
  const [home, setHome] = useState<ChatHome | null>(null)
  const [dashboard, setDashboard] = useState<LiveDashboard | null>(null)
  const [dashboardRevision, refreshDashboard] = useState(0)
  const activeDashboard = Boolean(home?.setup?.brandKit || home?.setup?.firstMonthApprovedAt || connectorsOpen)
  const activeMonth = home?.setup?.monthSession?.id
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
  useEffect(() => {
    if (!brand || !activeMonth) return
    let active = true
    const load = () => request<{ month: MonthSnapshot | null }>(api + '?' + new URLSearchParams({ brandId: brand, action: 'month' }))
      .then(response => { if (active) setMonth(response.month) }).catch(() => undefined)
    void load()
    const timer = setInterval(() => { if (!document.hidden) void load() }, 4500)
    return () => { active = false; clearInterval(timer) }
  }, [brand, activeMonth, dashboardRevision])
  useEffect(() => {
    if (!brand || !postId) return
    let active = true
    const load = () => request<{ post: PostSnapshot }>(api + '?' + new URLSearchParams({ brandId: brand, action: 'post', postId }))
      .then(response => { if (active) setPost(response.post) })
      .catch(issue => { if (active) setError(issue.message) })
    void load()
    const timer = setInterval(() => { if (!document.hidden) void load() }, 4500)
    return () => { active = false; clearInterval(timer) }
  }, [brand, postId, dashboardRevision])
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
      const load = async () => {
        const query = new URLSearchParams({ brandId: brand })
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
    setPostId('')
    setPost(null)
    setConnectorsOpen(false)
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

  async function send(event: FormEvent<HTMLFormElement> | null, chosen?: string) {
    event?.preventDefault()
    const text = (chosen ?? draft).trim()
    if (busy || !text || !brand || !home?.editable || home.pending) return
    const attempt = retry.current?.text === text ? retry.current : { id: crypto.randomUUID(), text }
    retry.current = attempt
    setBusy(true); setError('')
    try {
      const { message } = await request<{ message: ChatMessage }>(api, { brandId: brand, body: text, requestId: attempt.id })
      setHome(current => !current || current.messages.some(row => row.id === message.id)
        ? current : { ...current, messages: [...current.messages, message], pending: true })
      setDraft('')
      retry.current = null
      if (!home.setup || home.setup.firstMonthApprovedAt) requestAnimationFrame(() => plot.current?.scrollTo({ top: plot.current.scrollHeight, behavior: 'instant' }))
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

  function openPost(id: string) {
    if (!id) return
    const url = new URL(location.href)
    url.searchParams.set('postId', id)
    window.history.replaceState(null, '', url)
    setPost(null)
    setPostId(id)
    setConnectorsOpen(false)
    plot.current?.scrollTo(0, 0)
  }

  function openConnectors() {
    const url = new URL(location.href)
    url.searchParams.set('tab', 'connectors')
    url.searchParams.delete('postId')
    window.history.replaceState(null, '', url)
    setPostId('')
    setConnectorsOpen(true)
    plot.current?.scrollTo(0, 0)
  }

  function askAbout(subject: AskSubject) {
    setDraft('About ' + subject.label + ': ')
    move('Home')
    requestAnimationFrame(() => input.current?.focus())
  }

  const uploadPhoto = (file: File) => uploadChatPhoto(file, brand)

  const act = (action: string, data: object = {}) => request(api + '?action=' + action, { brandId: brand, ...data })

  async function saveSetup(change: z.infer<typeof setupActionSchema>['change']) {
    const query = new URLSearchParams({ brandId: brand })
    const version = change.action === 'findings' ? home?.setupVersion : (await request<ChatHome>(api + '?' + query)).setupVersion
    await act('setup', { version, requestId: crypto.randomUUID(), change })
    setHome(await request<ChatHome>(api + '?' + query))
    refreshDashboard(value => value + 1)
  }

  async function approve(ids: string[]) {
    if (!month) throw new Error('Your month is still loading.')
    const ready = month.posts.filter(row => ids.includes(row.post.id) && row.ready && !row.approvedAt
      && !row.post.chatMonth?.reviewFlags.some(flag => !row.post.chatMonth?.confirmedFlags?.includes(flag)))
    if (!ready.length) throw new Error('Finish the checks on a post before approving it.')
    await act('approve-month', { session: month.session.id, posts: ready.map(({ post, version }) => ({ id: post.id, version })) })
    refreshDashboard(value => value + 1)
  }

  function kitEdit(section: KitSectionKey, choice: 'keep' | 'fix' | 'remove' | 'add', itemId?: string, fields?: { title: string; guidance: string }) {
    const position = homeKit?.sections.findIndex(item => item.id === section) ?? -1
    const name = home?.setup?.brandKit?.sections[position]?.name
    if (name) reportAction(saveSetup({ action: 'edit_kit', section: name, choice, itemId, title: fields?.title, detail: fields?.guidance }))
  }

  function flagAction(id: string, decision: 'confirm' | 'fix' | 'leave_held', note?: string) {
    const [target, flag] = id.split(':')
    const row = month?.posts.find(item => item.post.id === target) || (post?.post.id === target ? post : null)
    if (!row) return
    if (decision === 'fix') {
      if (note?.trim()) reportAction(act('post-edit', { postId: target, version: row.version, operation: 'direction', instruction: note }))
      else openPost(target)
      return
    }
    reportAction(act('review-flag', { postId: target, version: row.version, flag, decision }))
  }

  function lessonAction(choice: 'apply' | 'skip' | 'undo', ids: string[]) {
    if (home?.setup?.brandKit && ids.length) reportAction(act('kit-lessons', { kitVersion: home.setup.brandKit.version, ids, choice }))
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
  const homeKit = home && kitData(home, dashboard)
  const sessionVisible = Boolean(month && month.session.id === activeMonth)
  const subpage = Boolean(postId || connectorsOpen)
  const currentPost = post?.post.id === postId ? post : null
  const heldDetailQuestion = currentPost?.post.chatMonth?.held?.question
  const openPostQuestion = heldDetailQuestion && dashboard?.questions.find(question =>
    question.postId === currentPost?.post.id && question.prompt === heldDetailQuestion)
  const settingUp = home?.setup && !home.setup.firstMonthApprovedAt
  const findings = settingUp && home?.setup?.onboardingStep === 'findings'
  const latest = settingUp && !findings ? messages.findLast(message => message.actor === 'blanc') : undefined
  const history = settingUp ? messages.filter(message => message !== latest) : []
  const replyIdeas = settingUp && home?.setup && !home.pending && !busy && !draft.trim() ? replyChoices(home.setup) : []

  return <div className={`blancV3 ${s.shell}`}>
    <header className={s.brand}><Image src={logo} width={108} height={24} alt="Blanc" unoptimized />
      <div><Compass size={20} aria-hidden /> {home?.name ?? 'Your brand'}</div>
    </header>
    <div className={s.plot} ref={plot}>
      <main className={`${s.content} ${s.liveWorkspace}`}>
        {brand && <div className={`${s.mapTop} ${s.liveNav}`}><nav aria-label="Brand workspace">{tabs.map(item =>
          <button key={item} aria-current={tab === item ? 'page' : undefined} onClick={() => move(item)}>{item}</button>)}</nav></div>}
        {error && <p className={s.notice} role="alert">{error}</p>}
        {!brand && <div className={s.livePane}>
          <h1>I’ll look up your business and bring back what I can verify.</h1>
          <p>Paste your website, Instagram profile or business listing.</p>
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
        {home && !subpage && tab === 'Home' && !settingUp && dashboard && <HomeScreen live initialDraft={draft} {...homeData({
          ...home, messages, recommendationTasks: (home.recommendationTasks || []).map(row => row.id === resolvedTask?.id ? resolvedTask : row),
        }, dashboard)}
          onAskAbout={() => undefined}
          onOpenPost={openPost}
          onOpenWeek={() => move('Week')}
          onOpenConnectors={openConnectors}
          onDoneTask={(id, answer) => resolveLiveTask(id, 'done', answer)}
          onSkipTask={id => resolveLiveTask(id, 'skip')}
          onUndo={id => reportAction(request(api + '?action=undo-pause', { brandId: brand, undoId: id }))}
          onMakeMoreLikeThis={id => reportAction(sendFromHome('Plan more posts like ' + id + '.'))}
          onAddExperiment={id => reportAction(sendFromHome('Suggest an experiment based on ' + id + '.'))}
          onCompetitorAction={(id, action) => reportAction(sendFromHome(action === 'make_ours' ? 'Make our own version of ' + id : 'Skip ' + id))}
          onConnectorAction={openConnectors}
          onRetryJob={() => reportAction(act('resume'))}
          onToggleAgent={(job, enabled) => reportAction(request(api + '?action=team-setting', { brandId: brand, job, enabled }))}
          onSendMessage={(body, subject) => sendFromHome(subject ? `About ${subject.label}: ${body}` : body)}
          onPause={(mode, date) => reportAction(sendFromHome(mode === 'until_date' ? `Pause delivery until ${date}.` : 'Pause delivery.'))}
          onResume={() => reportAction(sendFromHome('Resume delivery.'))}
          onShareNow={openPost}
          onMovePost={openPost}
        />}
        {home && (settingUp || !dashboard) && (findings || (!subpage && tab === 'Home')) && <div className={s.livePane} hidden={subpage || tab !== 'Home'}>
          {settingUp && !findings && <SetupProgress setup={home.setup} tab={tab} pending={home.pending} onChat={() => move('Home')} />}
          {latest && <Turn message={latest} />}
          {settingUp && <SetupControls key={home.brandId} home={home} onSave={saveSetup} onOpenConnectors={openConnectors} />}
          {home.setup?.brandKit && home.setup.onboardingStep === 'brand_kit' && <button className={s.back} onClick={() => move(BRAND_KIT_NAME)}>Open Brand Kit</button>}
          {home.setup?.monthSession && <button className={s.primary} onClick={() => move('Month')}>
            {home.setup.monthSession.status === 'building' ? 'See progress by post' : 'Review your month'}
          </button>}
          {history.length > 0 && <details className={s.history}>
            <summary>Earlier messages ({history.length})</summary>
            {history.map(message => <Turn key={message.id} message={message} />)}
          </details>}
          {(older.length ? olderBefore : home.before) && <button className={s.back} onClick={loadOlder}>Show earlier messages</button>}
          <div role="log" aria-label="Conversation with Blanc" className={s.liveLog}>
            {!settingUp && messages.map(message => <Turn key={message.id} message={message}>
              {!settingUp && message.id === latestTaskMessage && taskControl}
            </Turn>)}
          </div>
          {!settingUp && !latestTaskMessage && task?.status === 'open' && taskControl}
          {!settingUp && home.pending && <p className={s.liveProgress} role="status">I’m working on your last message.</p>}
        </div>}
        {home && !subpage && settingUp && tab !== 'Home' && !(tab === 'Month' && sessionVisible)
          && !(tab === BRAND_KIT_NAME && homeKit) && <div className={s.livePane}>
          <h1>{tab}</h1><SetupProgress setup={home.setup} tab={tab} pending={home.pending} onChat={() => move('Home')} />
        </div>}
        {home && !subpage && !settingUp && tab === 'Week' && dashboard && <WeekScreen {...weekData(home, dashboard)}
          onOpenPost={openPost} onSharePost={openPost} onMovePost={openPost} onRunTeam={() => reportAction(act('run-team'))}
          onMarkNoteRead={() => undefined} onDecisionAction={(_, action, note) => reportAction(sendFromHome(note || 'I’ll ' + action + ' the weekly idea.'))}
          onApplyLessonsBatch={ids => lessonAction('apply', ids)} onSkipLessonsBatch={ids => lessonAction('skip', ids)}
          onUndoLesson={id => lessonAction('undo', [id])} onReviseGoal={goal => reportAction(sendFromHome(goal))} onAskAbout={askAbout} />}
        {home && !subpage && tab === 'Month' && sessionVisible && month && month.session.status === 'building' &&
          <div className={s.livePane}>
            <h1>Month</h1>
            <p role="status">{month.posts.filter(row => row.ready).length} of {month.session.postIds.length} posts ready</p>
            {month.posts.map(({ post, ready, slot }) => <button type="button" className={s.back} key={post.id} onClick={() => openPost(post.id)}>
              {slot ? new Date(slot).toLocaleDateString('en-IN', { timeZone: home.setup?.timeZone }) + ' · ' : ''}
              {post.topic} · {ready ? 'Ready' : post.chatMonth?.held?.question || post.productionError || post.pictureError ||
                (post.productionStatus === 'failed' ? 'Caption failed' : post.stage2Ready ? 'Design in progress' : 'Writing')}
            </button>)}
            {home.editable && <button type="button" className={s.primary} disabled={busy} onClick={async () => {
              setBusy(true)
              try { await act('resume') } catch (e) { setError(e instanceof Error ? e.message : 'Try again in a moment.') }
              finally { setBusy(false) }
            }}>Continue queued drafts</button>}
          </div>}
        {home && !subpage && tab === 'Month' && sessionVisible && month && month.session.status !== 'building' && <MonthScreen
          key={month.session.id} {...monthData(home, month, dashboard)} live onApproveBatch={ids => approve(ids)}
          onUndoApproveBatch={() => undefined} onResolveFlag={flagAction} onOpenPost={openPost}
          onRethinkSubmit={reason => reportAction(act('rethink-month', { reason, requestId: crypto.randomUUID() }))}
          onRethinkDecision={decision => { if (decision === 'use_direction' && month.session.rethink) reportAction(act('use-rethink', { requestId: month.session.rethink.requestId })) }}
          onIdeaAction={() => undefined} onOpenNextMonth={() => undefined} onAskAbout={askAbout} />}
        {home && !subpage && !settingUp && tab === 'Month' && !sessionVisible &&
          <div className={s.livePane}><h1>Month</h1><p role="status">I’ll let you know when the finished designs are ready to review.</p></div>}
        {home && !subpage && tab === BRAND_KIT_NAME && homeKit && <BrandKitScreen
          key={homeKit.kitStatus.version} {...homeKit} onUploadPhoto={uploadPhoto} onSelectSection={() => undefined}
          onAddItem={(section, fields) => kitEdit(section, 'add', undefined, fields)}
          onEditItem={(section, id, fields) => kitEdit(section, 'fix', id, fields)}
          onRemoveItem={(section, id) => kitEdit(section, 'remove', id)}
          onReviewDecision={(section, id, decision) => { if (decision !== 'fix') kitEdit(section, decision, id) }}
          onFinishReview={() => reportAction(saveSetup({ action: 'ready_kit' }))}
          onUndoRule={id => lessonAction('undo', [id])}
          onProductAction={(id, action, payload) => {
            const save = act('kit-product', { id, operation: action, ...payload })
            if (action === 'add' || action === 'replace' && payload?.photo) {
              return save.then(() => refreshDashboard(value => value + 1))
            }
            reportAction(save)
          }}
          onAskAbout={askAbout} />}
        {home && connectorsOpen && dashboard && <ConnectorsScreen {...connectorData(home, dashboard)}
          onConnect={() => openStudio('connectors')} onSkipConnect={() => reportAction(saveSetup({ action: 'connect', choice: 'share' }))}
          onFix={(channel, resolution) => { if (resolution !== 'switch_to_share') openStudio('connectors'); else reportAction(act('share-only', { channel })) }}
          onUpdateHandle={(channel, handle) => reportAction(act('connector-profile', { channel, handle }))}
          onShareHandoff={channel => { const row = dashboard.posts.find(item => item.approvedAt && !item.publishedAt && item.post.platform.toLowerCase() === channel); if (row) openPost(row.post.id) }}
          onDisconnect={channel => reportAction((async () => {
            const provider = channel === 'linkedin' ? 'linkedin' : 'meta'
            const response = await fetch('/api/auth/' + provider + '/status?' + new URLSearchParams({ brandId: brand }), { method: 'DELETE' })
            const result = await response.json()
            if (!response.ok) throw new Error(result.error || 'I couldn’t disconnect this channel.')
          })())} onDeleteBrand={() => undefined} onAskAbout={askAbout} />}
        {home && postId && !currentPost && !error && <p className={s.livePane} role="status">Loading your post…</p>}
        {home && currentPost && <PostDetailScreen key={currentPost.post.id + ':' + currentPost.version} {...postData(home, currentPost, dashboard)} live
          onBack={() => move(tab)} onUploadPhoto={uploadPhoto} onOpenMonthApproval={() => move('Month')}
          onApproveException={id => reportAction(approve([id]))}
          onResolveQuestion={home.editable && openPostQuestion ? answer =>
            act('held-question', { id: openPostQuestion.id, choice: answer ? 'answer' : 'skip', answer })
              .then(() => { refreshDashboard(value => value + 1) }) : undefined}
          onSaveCaption={(id, caption) => act('post-edit', { postId: id, version: currentPost.version, operation: 'caption', caption }).then(() => { refreshDashboard(value => value + 1) })}
          onRetryCopy={home.editable ? async id => {
            await act('post-edit', { postId: id, version: currentPost.version, operation: 'retry_copy' })
            refreshDashboard(value => value + 1)
          } : undefined}
          onRetryPicture={id => reportAction(act('post-edit', { postId: id, version: currentPost.version, operation: 'retry_picture' }))}
          onRequestChange={(id, instruction) => reportAction(act('post-edit', { postId: id, version: currentPost.version, operation: 'direction', instruction }))}
          onSwapPicture={() => undefined}
          onUseMyPhoto={(id, payload) => reportAction(act('post-edit', { postId: id, version: currentPost.version, operation: 'photo', ...payload }))}
          onMoveSlot={(id, slotId) => reportAction(act('post-edit', { postId: id, version: currentPost.version, operation: 'move', slotId }))}
          onRemovePost={id => reportAction(act('post-edit', { postId: id, version: currentPost.version, operation: 'hold' }))}
          onRestorePost={id => reportAction(act('post-edit', { postId: id, version: currentPost.version, operation: 'restore' }))}
          onShareNow={(id, liveUrl) => act('mark-shared', { postId: id, liveUrl }).then(() => { refreshDashboard(value => value + 1) })}
          onCarryLessonForward={id => reportAction(sendFromHome('Save what worked in post ' + id + '.'))}
          onUndo={() => undefined} onAskAbout={askAbout} />}
      </main>
    </div>
    {home?.editable && !findings && !subpage && tab === 'Home' && (settingUp || !dashboard) && <div className={s.command}>{replyIdeas.length > 0 && <div aria-label="Suggested replies" style={{ display: 'flex', flexWrap: 'wrap', gap: 8, maxWidth: 830, margin: '0 auto 8px' }}>{replyIdeas.map(idea => <button key={idea} type="button" onClick={() => { void send(null, idea) }} style={{ width: 'auto', height: 'auto', minWidth: 0, background: 'var(--white)', color: 'inherit', border: '1px solid var(--line)', borderRadius: 999, padding: '6px 14px', fontSize: 14, fontWeight: 500, display: 'inline-flex', alignItems: 'center', cursor: 'pointer' }}>{idea}</button>)}</div>}<form onSubmit={send}>
      <label htmlFor="live-message">Message Blanc</label>
      <input id="live-message" ref={input} value={draft} onChange={event => setDraft(event.target.value)}
        maxLength={4000} autoComplete="off" placeholder="Reply to Blanc…" />
      <button aria-label="Send message" disabled={busy || home.pending || !draft.trim()}><Send size={19} /></button>
    </form></div>}
  </div>
}
