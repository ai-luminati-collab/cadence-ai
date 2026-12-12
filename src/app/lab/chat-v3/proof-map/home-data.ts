import type { CalendarPost } from '@/stores/brand'
import type { ChatHome, ChatSetup } from '@/lib/brand-chat/workflow'
import { chatJobs } from '@/lib/brand-chat/roles'
import { metricNames } from '@/lib/brand-chat/goal-signal'
import { channelLabels, type RecommendationChannel } from '@/lib/brand-chat/posting-scope'
import type { HomeScreenProps, PerformancePostSummary, PlatformId, SchedulePostItem } from '../screens/types'

export type LiveDashboard = {
  category: string; location: string; logoUrl?: string;
  posts: { post: CalendarPost; slot: string | null; approvedAt: string | null; publishedAt: string | null; publishedUrl: string | null; ready: boolean; version: number }[];
  questions: { id: string; prompt: string; postId?: string | null; expiresAt?: string | null; choices?: string[] }[];
  products?: import('../screens/types').ProductLibraryItem[];
  connectors: HomeScreenProps['connectors'];
  competitor?: HomeScreenProps['competitor'];
  team?: { checkedAt?: string; pausedJobs: string[]; failedJobs: string[]; currentSignal?: number | null; readings?: ChatSetup['channelBaselines'] };
}

const known: Record<string, PlatformId> = {
  instagram: 'instagram', facebook: 'facebook', linkedin: 'linkedin', 'whatsapp status': 'whatsapp',
  'google business profile': 'google_business', 'youtube shorts': 'youtube', pinterest: 'pinterest', tiktok: 'tiktok',
}

function time(value: string, timeZone: string, options: Intl.DateTimeFormatOptions = { dateStyle: 'medium' }) {
  if (!Number.isFinite(Date.parse(value))) return ''
  return new Intl.DateTimeFormat('en', { ...options, timeZone }).format(new Date(value))
}

export function homeData(home: ChatHome, data: LiveDashboard, now = new Date()) {
  const setup = home.setup!
  const zone = setup.timeZone
  const timeline = data.posts
    .filter(row => row.slot && Date.parse(row.slot) >= now.getTime() - 86_400_000 && Date.parse(row.slot) < now.getTime() + 7 * 86_400_000)
    .map(({ post, slot, approvedAt, publishedAt, publishedUrl, ready }): SchedulePostItem => {
      const platform = known[post.platform.toLowerCase()] ?? 'website'
      const shared = post.chatMonth?.shareState === 'shared'
      const manual = !data.connectors.some(connector => connector.platform === platform && connector.postStatus === 'direct')
      return {
        id: post.id, deliveryId: post.id, dayLabel: time(slot!, zone, { weekday: 'short' }), dateLabel: time(slot!, zone, { day: 'numeric', month: 'short' }),
        localTime: time(slot!, zone, { timeStyle: 'short' }), title: post.topic, platform, platformLabel: post.platform, format: post.format,
        deliveryMode: manual ? 'ready_to_share' : 'auto_publish',
        status: publishedAt ? 'sent_confirmed' : shared ? 'sent_manual'
          : post.chatMonth?.shareState === 'shelved' || post.chatMonth?.shareState === 'not_shared' ? 'shelved'
          : setup.pause || post.chatMonth?.held ? 'held' : post.productionStatus === 'failed' ? 'failed'
            : !ready ? 'preparing' : !approvedAt ? 'needs_review' : manual ? 'ready_to_share' : 'scheduled',
        thumbnail: post.finishedPictures?.urls[0] || post.reel?.coverUrl || '',
        thumbnailAlt: post.topic, liveUrl: publishedUrl || undefined,
        holdReason: post.chatMonth?.held?.question, failureReason: post.pictureError,
        ...(shared && post.chatMonth?.sharedLink ? { liveUrl: post.chatMonth.sharedLink } : {}),
      }
    })
  const next = timeline.find(post => !['sent_confirmed', 'sent_manual', 'shelved'].includes(post.status))
  const approvedDate = setup.firstMonthApprovedAt || now.toISOString()
  const roi = setup.goalSignal
  const measured = data.team?.currentSignal ?? roi?.startingValue
  const publicReadings = { instagram: setup.baseline, ...setup.channelBaselines, ...data.team?.readings }
  const metrics = (Object.entries(publicReadings) as [RecommendationChannel, NonNullable<ChatSetup['baseline']> | undefined][])
    .flatMap(([channel, reading]) => {
      if (!reading || reading.type === 'unavailable') return []
      const label = channelLabels[channel]
      const first = channel === 'instagram' ? setup.baseline : setup.channelBaselines?.[channel]
      for (const key of ['followers', 'comments', 'likes', 'views'] as const) {
        const value = reading[key]
        if (typeof value !== 'number' || channel === 'instagram' && roi?.metric === key) continue
        const from = reading.type === first?.type && reading.source === first?.source && reading.date !== first?.date
          ? first?.[key] : undefined
        const change = typeof from === 'number' ? value - from : null
        return [{
          id: channel + ':' + key, label: label + ' ' + (key === 'followers' ? 'followers' : 'average ' + key),
          value: value.toLocaleString(), rawValue: value, updatedAt: time(reading.date, zone),
          source: reading.type === 'connected' ? 'Connected account' : 'Public profile',
          trend: change === null ? '' : change === 0 ? 'Steady' : (change > 0 ? '+' : '') + change.toLocaleString(),
          trendDirection: change === null ? 'pending' as const : change > 0 ? 'up' as const : change < 0 ? 'down' as const : 'flat' as const,
          period: key === 'followers' ? 'Latest reading' : 'Posts from the last 28 days',
          comparison: change === null ? '' : 'Since setup',
          meaning: key === 'followers' ? 'How many accounts follow you.' : 'Measured on posts with visible counts.',
          blancTake: '', unavailable: false,
        }]
      }
      return []
    })
  const tasks: HomeScreenProps['tasks'] = [
    ...(home.recommendationTasks || []).filter(task => task.status === 'open').map(task => ({
      id: task.id, priority: 2, title: task.prompt, unlocks: 'Add it in Instagram under Edit profile, then Links.',
      kind: 'confirm' as const, role: 'Strategist' as const, targetId: task.id, copyUrl: task.href, canSkip: true, doneLabel: 'Saved',
    })),
    ...data.questions.map(task => ({
      id: task.id, priority: 1, title: task.prompt, unlocks: 'I can finish the held post once I have this detail.',
      kind: 'answer' as const, role: 'Writer' as const, targetId: task.postId || task.id, quickAnswers: task.choices,
      deadline: task.expiresAt ? time(task.expiresAt, zone) : undefined, canSkip: true, safeDefault: 'I’ll remove the detail and rewrite the post.', doneLabel: 'Saved',
    })),
  ].sort((a, b) => a.priority - b.priority)
  const noPost: PerformancePostSummary = {
    id: '', postId: '', title: 'Waiting for post results', publishedAt: '', platformLabel: '', thumbnail: '', thumbnailAlt: '',
    metricLabel: '', metricValue: '', comparisonNote: '', reason: 'I’ll show what worked once there are comparable results.', source: '', insufficientData: true,
  }
  type MeasuredPost = { post: CalendarPost; value: number; publishedAt: string; publishedUrl: string | null }
  const comparisonGroups = new Map<string, MeasuredPost[]>()
  for (const { post, publishedAt, publishedUrl } of data.posts) {
    const signals = post.performanceMetrics
    if (!publishedAt || !signals?.availableMetrics?.includes('views') || !Number.isFinite(signals.views)
      || Date.parse(publishedAt) < now.getTime() - 30 * 86_400_000) continue
    const key = post.platform + ':' + post.format
    const group = comparisonGroups.get(key) || []
    group.push({ post, value: signals.views, publishedAt, publishedUrl })
    comparisonGroups.set(key, group)
  }
  const group = [...comparisonGroups.values()].filter(rows => rows.length >= 2)
    .sort((a, b) => b.length - a.length)[0]
  const measuredPosts = group?.sort((a, b) => b.value - a.value) || []
  const summary = (row?: MeasuredPost): PerformancePostSummary => row ? ({
    id: row.post.id, postId: row.post.id, title: row.post.topic, publishedAt: time(row.publishedAt, zone),
    platformLabel: row.post.platform, thumbnail: row.post.finishedPictures?.urls[0] || row.post.reel?.coverUrl || '', thumbnailAlt: row.post.topic,
    metricLabel: 'Views', metricValue: row.value.toLocaleString(),
    comparisonNote: `Among ${measuredPosts.length} ${row.post.format.toLowerCase()} posts on ${row.post.platform} in the last 30 days`,
    reason: '', source: row.publishedUrl || '', insufficientData: false,
  }) : noPost
  return {
    brand: { id: home.brandId, slug: null, name: home.name, ownerFirstName: home.ownerFirstName, category: data.category, location: data.location,
      locale: 'en', currency: '', timeZone: zone, website: setup.website, handle: setup.instagram, logoMark: null,
      logoUrl: data.logoUrl, brandColors: { primary: '#343df6', accent: '#ffc9d9', surface: '#fcfaf6' } },
    whatsNext: {
      mode: setup.pause ? 'paused' : next?.status === 'held' ? 'held' : next?.status === 'failed' ? 'failed' : next ? 'post' : 'preparing',
      postId: next?.id, title: next?.title || 'Your next post will appear here', dateTime: next ? next.dateLabel + ' · ' + next.localTime : '',
      channelLabel: next?.platformLabel || '', deliveryModeLabel: next?.status === 'ready_to_share' ? 'Ready to share' : '',
      detail: next ? '' : 'Check Week for the latest schedule.', actionLabel: 'Open post',
      thumbnail: next?.thumbnail || undefined, thumbnailAlt: next?.thumbnailAlt,
    },
    schedule: { weekRange: 'Next seven days', lastChecked: '', posts: timeline },
    last30Days: { periodLabel: 'Your goal and signal', stageNote: setup.goal || '',
      views: ['All channels', ...new Set(metrics.map(metric => channelLabels[metric.id.split(':')[0] as RecommendationChannel]))],
      activeView: 'All channels', metrics: [...(roi ? [{
        id: roi.metric, label: metricNames[roi.metric].replace(/^(average .*?) on Instagram (posts|reels)$/, 'Instagram $1'), value: measured !== undefined && measured !== null ? measured.toLocaleString() : 'Waiting for data',
        rawValue: measured ?? null, trend: '', trendDirection: 'pending', updatedAt: roi.observedAt ? time(roi.observedAt, zone) : '',
        source: roi.sourceType === 'public' ? 'Public profile' : roi.sourceType === 'connected' ? 'Connected account' : 'Owner',
        period: data.team?.currentSignal != null ? 'Latest reading' : 'Starting point', comparison: '', meaning: roi.proxyFor ? `A signal of interest. It doesn’t measure ${roi.proxyFor} directly.` : '',
        blancTake: '', unavailable: measured === null || measured === undefined,
      } satisfies HomeScreenProps['last30Days']['metrics'][number]] : []), ...metrics] },
    topPost: summary(measuredPosts[0]), quietestPost: summary(measuredPosts.length > 1 ? measuredPosts.at(-1) : undefined),
    tasks, connectors: data.connectors, competitor: data.competitor || {
      id: 'watch', rivalName: '', platformLabel: '', observedAt: '', exampleTitle: '', finding: 'No competitor finding to review yet.',
      blancTake: '', sourceLabel: '', isQuiet: true,
    },
    teamActivity: home.messages.filter(message => message.actor === 'blanc' && message.payload.role && message.payload.references?.length)
      .slice(-5).reverse().map(message => ({
        id: message.id, role: message.payload.role!, action: message.body, outputLabel: message.payload.references![0].label,
        outputId: message.payload.references![0].href, completedAt: time(message.created_at, zone), nextRun: '',
      })),
    agents: (Object.entries(chatJobs) as [keyof typeof chatJobs, string][]).map(([role, jobKey]) => ({
      id: jobKey, role, jobKey, summary: ({
        Strategist: 'Plans the month and adjusts the schedule.',
        Writer: 'Writes and checks the captions.',
        Designer: 'Makes and checks the finished pictures.',
        'Trend scout': 'Finds timely ideas from confirmed dates.',
        'Competitor watch': 'Looks for changes at the competitors you chose.',
        Analyst: 'Checks the number you’re watching.',
      })[role],
      cadence: ['moments', 'competitors', 'refresh-metrics'].includes(jobKey) ? 'Every Monday' : 'While the month is being prepared',
      lastOutput: data.team?.failedJobs.includes(jobKey) ? 'Last check didn’t finish'
        : home.messages.findLast(message => message.payload.role === role)?.body.split('\n')[0] || '',
      optional: ['moments', 'competitors', 'refresh-metrics'].includes(jobKey),
      enabled: !data.team?.pausedJobs.includes(jobKey),
    })),
    chat: {
      turns: home.messages.flatMap(message => message.actor === 'system' ? [] : [{
        id: message.id, actor: message.actor, role: message.payload.role, body: message.body,
        timestamp: time(message.created_at, zone, { dateStyle: 'short', timeStyle: 'short' }),
        links: message.payload.references, emailPreview: message.payload.emailPreview,
        receipt: message.payload.pauseUndo ? {
          id: message.payload.pauseUndo, summary: '', why: '', timestamp: message.created_at,
          reversible: setup.pauseUndo?.id === message.payload.pauseUndo,
        } : undefined,
      }]),
      openPoints: tasks.filter(task => task.kind === 'answer').map(task => ({ id: task.id, prompt: task.title, role: task.role, unlocks: task.unlocks })),
    },
    pauseState: { isPaused: Boolean(setup.pause), pausedUntil: setup.pause?.until ? time(setup.pause.until, zone) : undefined, pausedManually: !setup.pause?.until,
      heldCount: timeline.filter(post => post.status === 'held').length, heldTitles: timeline.filter(post => post.status === 'held').map(post => post.title),
      resumePreview: 'I’ll move evergreen posts into open slots and hold time-sensitive prices for review.',
      lastConfirmedAt: time(setup.pause?.at || approvedDate, zone),
    },
  } satisfies Omit<HomeScreenProps, 'live' | keyof Pick<HomeScreenProps, 'onAskAbout' | 'onOpenPost' | 'onOpenWeek' | 'onOpenConnectors'
    | 'onDoneTask' | 'onSkipTask' | 'onUndo' | 'onMakeMoreLikeThis' | 'onAddExperiment' | 'onCompetitorAction' | 'onConnectorAction'
    | 'onRetryJob' | 'onToggleAgent' | 'onSendMessage' | 'onPause' | 'onResume' | 'onShareNow' | 'onMovePost'>>
}
