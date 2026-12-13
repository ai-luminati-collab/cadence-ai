import type { ChatHome } from '@/lib/brand-chat/workflow'
import type { readChatMonth } from '@/lib/brand-chat/month-runtime'
import { BRAND_KIT_NAME } from '@/lib/brand-chat/setup-progress'
import { metricNames } from '@/lib/brand-chat/goal-signal'
import { recommendationReason } from '@/lib/brand-chat/recommendation-metrics'
import { channelLabels } from '@/lib/brand-chat/posting-scope'
import type {
  BrandIdentity, BrandKitScreenProps, ConnectorsScreenProps, KitSectionKey, MonthPostPreview,
  MonthScreenProps, PlatformId, PostDetailScreenProps, ReviewFlagItem, SchedulePostItem, WeekScreenProps,
} from '../screens/types'
import type { LiveDashboard } from './home-data'

export type MonthSnapshot = NonNullable<Awaited<ReturnType<typeof readChatMonth>>>
export type PostSnapshot = MonthSnapshot['posts'][number]

const ids: KitSectionKey[] = ['facts', 'customers', 'why_us', 'voice', 'look', 'gold_examples', 'archetypes', 'calendar', 'guardrails', 'learned']
const platforms: Record<string, PlatformId> = {
  Instagram: 'instagram', Facebook: 'facebook', LinkedIn: 'linkedin', 'WhatsApp Status': 'whatsapp',
  'Google Business Profile': 'google_business', 'YouTube Shorts': 'youtube', Pinterest: 'pinterest', TikTok: 'tiktok',
}
const flagLabels = { face: 'Face', price: 'Price', product: 'New product', claim: 'Claim' }
const displayedDate = (value: string | null | undefined, timeZone: string, options: Intl.DateTimeFormatOptions = { dateStyle: 'medium' }) => {
  if (!value || !Number.isFinite(Date.parse(value))) return ''
  return new Intl.DateTimeFormat('en-IN', { ...options, timeZone }).format(new Date(value))
}

export function identity(home: ChatHome, snapshot?: LiveDashboard | null): BrandIdentity {
  return {
    id: home.brandId, name: home.name, ownerFirstName: home.ownerFirstName, slug: null, category: snapshot?.category || '',
    location: snapshot?.location || '', locale: 'en', currency: '', timeZone: home.setup?.timeZone || 'UTC',
    website: home.setup?.website || '', handle: home.setup?.instagram || '', logoMark: null,
    logoUrl: snapshot?.logoUrl || home.setup?.facts?.find(fact => fact.type === 'Logo')?.image,
    brandColors: { primary: '#343df6', accent: '#ffc9d9', surface: '#fcfaf6' },
  }
}

export function kitData(home: ChatHome, snapshot?: LiveDashboard | null): Pick<BrandKitScreenProps, 'brand' | 'sections' | 'kitStatus' | 'products'> | null {
  const kit = home.setup?.brandKit
  if (!kit) return null
  const zone = home.setup!.timeZone
  const evidence = new Map(kit.evidence.map(entry => [entry.id, entry]))
  return {
    brand: identity(home, snapshot), products: snapshot?.products || [],
    kitStatus: { ready: Boolean(kit.readyAt), version: kit.version, reviewedCount: kit.reviewed.length,
      totalReviewCount: kit.reviewQueue.length, lastUpdated: displayedDate(kit.edits.at(-1)?.at || kit.draftedAt, zone) },
    sections: kit.sections.map((section, index) => {
      const checked = section.items.filter(item => !kit.reviewQueue.includes(item.id) || kit.reviewed.includes(item.id)).length
      return {
        id: ids[index], number: index + 1, title: section.name, summary: '',
        status: !section.items.length ? 'empty' : checked < section.items.length ? 'needs_review' : 'ready',
        emptyQuestion: section.question || '', checkedCount: checked, totalCount: section.items.length,
        items: section.items.map(item => {
          const source = item.evidence.flatMap(id => evidence.get(id) || [])[0]
          return {
            id: item.id, title: item.title, guidance: item.detail,
            needsReview: kit.reviewQueue.includes(item.id) && !kit.reviewed.includes(item.id),
            evidence: { origin: source?.source || 'Source pending', excerpt: source?.quote || '', sourceUrl: source?.url,
              observedDate: displayedDate(source?.date, zone), confidence: source?.confidence === 'high' ? 'High' : source?.confidence === 'medium' ? 'Medium' : 'Needs check',
              confirmed: source?.confirmed || kit.reviewed.includes(item.id) },
          }
        }),
      }
    }),
  }
}

export function scheduleItem(row: PostSnapshot, home: ChatHome, data?: LiveDashboard | null): SchedulePostItem {
  const { post, slot, approvedAt, publishedAt, publishedUrl, ready } = row
  const zone = home.setup?.timeZone || 'UTC'
  const platform = platforms[post.platform] || 'website'
  const deliveryMode = data?.connectors.some(item => item.platform === platform && item.postStatus === 'direct') ? 'auto_publish' : 'ready_to_share'
  const state = post.chatMonth?.shareState
  return {
    id: post.id, deliveryId: post.id, dayLabel: displayedDate(slot, zone, { weekday: 'short' }),
    dateLabel: displayedDate(slot, zone, { month: 'short', day: 'numeric' }), localTime: displayedDate(slot, zone, { timeStyle: 'short' }),
    title: post.topic, platform, platformLabel: post.platform, format: post.format,
    status: publishedAt ? 'sent_confirmed' : state === 'shared' ? 'sent_manual' : state === 'shelved' || state === 'not_shared' ? 'shelved'
      : home.setup?.pause || post.chatMonth?.held ? 'held' : (post.productionStatus === 'failed' || post.pictureError && !ready) ? 'failed' : !ready ? 'preparing'
        : !approvedAt ? 'needs_review' : deliveryMode === 'auto_publish' ? 'scheduled' : 'ready_to_share',
    deliveryMode, thumbnail: post.finishedPictures?.urls[0] || post.reel?.coverUrl || '', thumbnailAlt: post.topic,
    liveUrl: publishedUrl || post.chatMonth?.sharedLink, holdReason: post.chatMonth?.held?.question, failureReason: post.productionError || post.pictureError,
  }
}

function reviewFlags(row: PostSnapshot): ReviewFlagItem[] {
  return (row.post.chatMonth?.reviewFlags || []).map(type => ({
    id: row.post.id + ':' + type, postId: row.post.id, postTitle: row.post.topic, type: type === 'product' ? 'new_product' : type,
    label: flagLabels[type], detail: type === 'face' ? 'Check that you have permission to show this person.'
      : type === 'price' ? 'Check the price before this goes out.' : type === 'product' ? 'Check the name and picture.' : 'Check this claim against the Brand Kit.',
    proofOrConsent: row.post.chatMonth?.held?.question || '',
    status: row.approvedAt || row.post.chatMonth?.confirmedFlags?.includes(type) ? 'confirmed' : row.post.chatMonth?.held ? 'left_held' : 'needs_check',
  }))
}

export function monthData(home: ChatHome, month: MonthSnapshot, snapshot?: LiveDashboard | null):
  Pick<MonthScreenProps, 'brand' | 'monthLabel' | 'planSummary' | 'posts' | 'heldPosts' | 'batchApproval' | 'rethink' | 'nextMonth' | 'ideas'> {
  const zone = home.setup!.timeZone
  const datedPosts = month.posts.map((row): MonthPostPreview => ({
    ...scheduleItem(row, home, snapshot), weekNumber: Math.max(1, Math.min(5,
      Math.floor((Date.parse(row.post.date) - Date.parse(month.session.startedAt.slice(0,10))) / 604800000) + 1)),
    headline: row.post.innerCopyHeadline || '', subline: row.post.innerCopySubcopy || '',
    caption: row.post.outerCaption || '', flags: reviewFlags(row), layoutStyle: 'editorial',
    isRedo: Boolean(row.post.chatMonth?.creativeDirection), holdFallback: row.post.chatMonth?.held ? 'I’ll rework the post if I can remove the detail.' : undefined,
  }))
  const ready = datedPosts.filter(item => item.status === 'needs_review')
  const heldPosts = datedPosts.filter(item => item.status === 'held' || item.status === 'failed')
  const monthLabel = displayedDate(month.session.startedAt, zone, { month: 'long', year: 'numeric' }) || 'Your month'
  const channels = home.setup?.postingScope?.channels || []
  const byWeek = [...new Set(datedPosts.map(post => post.weekNumber))].map(week => {
    const topics = month.posts.filter(row => datedPosts.some(post => post.id === row.post.id && post.weekNumber === week))
    return { week, title: topics[0]?.post.pillar || 'Planned posts', focus: topics.map(row => row.post.topic).slice(0, 3).join(' · ') }
  })
  return {
    brand: identity(home, snapshot), monthLabel,
    planSummary: { themes: byWeek, formatMix: channels.map(row => channelLabels[row.channel] + ' · ' + row.postsPerWeek + ' a week').join(' · '),
      keyDates: month.posts.flatMap(row => row.post.chatMonth?.timelyUntil ? [row.post.topic + ' · ' + row.post.date] : []),
      rationales: (home.setup?.recommendation?.plans || []).map(item => ({
        id: item.channel, because: recommendationReason(home.setup!, item), doing: item.job,
        source: (home.setup?.channelBaselines?.[item.channel] || (item.channel === 'instagram' ? home.setup?.baseline : undefined))?.source ?? '',
        weekTheme: channelLabels[item.channel],
      })) },
    posts: datedPosts.filter(row => row.status !== 'held' && row.status !== 'failed'), heldPosts,
    batchApproval: { readyCount: month.session.status === 'approved' && !ready.length ? month.posts.filter(row => row.approvedAt).length : ready.filter(post => !post.flags.some(flag => flag.status === 'needs_check')).length, heldCount: heldPosts.length, redoCount: datedPosts.filter(row => row.isRedo && row.status === 'preparing').length,
      deliverySummary: 'Approved posts go into your calendar. Share-only posts stay in BLANC until you share them.',
      approved: month.session.status === 'approved' && !ready.length, isFirstMonth: !home.setup?.firstMonthApprovedAt,
      firstPostSummary: [ready[0]?.dateLabel, ready[0]?.localTime].filter(Boolean).join(' · ') },
    rethink: { remainingThisMonth: month.session.rethink ? 0 : 1,
      proposedDirection: month.session.rethink?.reason || '',
      samples: month.rethinkSamples.filter(row => row.ready).map(({ post }) => ({
        id: post.id, title: post.topic, format: post.format, thumbnail: post.finishedPictures?.urls[0] || '', thumbnailAlt: post.topic, caption: post.outerCaption || '',
      })) },
    nextMonth: { monthLabel: 'Next month', opensOn: '', prepStep: 'I’ll let you know when your next month is ready.',
      unapprovedNotice: 'Nothing goes out before you approve it.', evergreenOptIn: Boolean(home.setup?.postingScope?.evergreenContinuity) },
    ideas: [],
  }
}

export function weekData(home: ChatHome, dashboard: LiveDashboard): Pick<WeekScreenProps, 'brand' | 'weekRange' | 'isPaused' | 'days' | 'weeklyNote' | 'resultsAndTargets' | 'decision' | 'editLessons'> {
  const zone = home.setup!.timeZone
  const notes = home.messages.filter(message => message.payload.loopKind === 'week')
  const latest = notes.at(-1)
  const signal = home.setup?.goalSignal
  const read = dashboard.team?.currentSignal
  const day = 86_400_000
  const today = Date.now()
  return {
    brand: identity(home, dashboard), weekRange: 'Next seven days', isPaused: Boolean(home.setup?.pause),
    days: dashboard.posts.filter(row => row.slot && Date.parse(row.slot) >= today - day && Date.parse(row.slot) < today + 7*day).map(row => scheduleItem(row, home, dashboard)),
    weeklyNote: { id: latest?.id || '', weekRange: 'This week', dateLabel: displayedDate(latest?.created_at, zone),
      isQuiet: !latest, headline: latest ? 'Your weekly note' : 'Your first note is coming', summary: latest?.body || 'I’ll add a note after the team checks your channels.',
      credits: latest ? [...new Set([...(latest.payload.role ? [latest.payload.role] : []), ...latest.payload.references?.map(item => item.role) || []])] : [],
      evidencePoints: latest?.payload.references?.map(ref => ({ id: ref.href, label: ref.label, value: ref.role, source: ref.href })) || [],
      read: !latest, nextCheckLabel: 'Monday' },
    decision: null,
    editLessons: (home.setup?.brandKit?.edits || []).flatMap(edit => edit.id && edit.lesson ? [{
      id: edit.id, postTitle: edit.after?.title || edit.before?.title || BRAND_KIT_NAME, editedAt: displayedDate(edit.at, zone),
      before: edit.before?.detail || '', after: edit.after?.detail || '', proposedRule: edit.after?.detail || edit.reason, reason: edit.reason,
      status: edit.lesson === 'candidate' ? 'pending' : edit.lesson,
    }] : []),
    resultsAndTargets: { goalName: home.setup?.goal || 'Your goal', signalLabel: signal ? metricNames[signal.metric] : 'Goal signal',
      isProxy: Boolean(signal?.proxyFor), proxyNote: signal?.proxyFor ? 'This gives us a sign of interest.' : undefined,
      startingValue: signal?.startingValue?.toLocaleString() || '', currentValue: read?.toLocaleString() || '', targetValue: '',
      comparisonPeriod: 'Since setup', source: signal?.sourceType === 'connected' ? 'Connected account' : 'Public profile',
      pendingReason: read == null ? 'The team hasn’t picked up a new reading yet.' : undefined, impactNote: '' },
  }
}

export function postData(home: ChatHome, row: PostSnapshot, dashboard?: LiveDashboard | null): Pick<PostDetailScreenProps, 'brand' | 'post'> {
  const info = scheduleItem(row, home, dashboard)
  const { post } = row
  const zone = home.setup?.timeZone || 'UTC'
  const basename = post.topic.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g,'').slice(0,55) || 'blanc-post'
  const sources = home.setup?.brandKit?.evidence || []
  const uploaded = dashboard?.products || []
  const results = post.performanceMetrics
  return { brand: identity(home, dashboard), post: {
    ...info, revision: 'Revision ' + row.version, variants: [{
      platform: info.platform, platformLabel: info.platformLabel, formatLabel: post.format, aspectRatio: '4:5', dimensions: '',
      supported: true, image: info.thumbnail, imageAlt: info.thumbnailAlt, headline: post.innerCopyHeadline || '', caption: post.outerCaption || '',
      deliveryMode: info.deliveryMode, images: post.finishedPictures?.urls,
    }],
    whyThisPost: { goal: home.setup?.goal || '', observedNumbers: home.setup?.goalSignal ? metricNames[home.setup.goalSignal.metric] : '',
      kitFactsUsed: (post.chatMonth?.evidence || []).flatMap(id => {
        const source = sources.find(entry => entry.id === id)
        if (source) return [{ id, label: source.quote, source: source.url || source.source }]
        const ownerFact = /^owner-answer:\d+$/.test(id) ? post.ownerFacts?.[Number(id.split(':')[1])] : undefined
        return ownerFact ? [{ id, label: ownerFact.text, source: 'Owner answer' }] : []
      }), missingProof: post.chatMonth?.held?.question },
    exceptionFlag: reviewFlags(row).find(flag => flag.status !== 'confirmed'),
    alternatives: [], productPhotos: uploaded.filter(item => item.photo).map(item => ({
      id: item.id, label: item.name, src: item.photo, alt: item.photoAlt, sourceNote: item.confirmed ? 'Confirmed product photo' : 'Product photo',
    })), eligibleSlots: [],
    shareHandoff: { channelLabel: post.platform, instructions: ['Copy the caption and save the picture.', 'Open ' + post.platform + ' and share both when you’re ready.'],
      assetFilename: basename + '.png', sharedConfirmed: post.chatMonth?.shareState === 'shared', sharedLink: post.chatMonth?.sharedLink },
    publishedResult: row.publishedAt || post.chatMonth?.sharedAt ? {
      confirmedBy: row.publishedAt ? 'provider' : 'owner_manual', liveUrl: row.publishedUrl || post.chatMonth?.sharedLink,
      publishedAt: displayedDate(row.publishedAt || post.chatMonth?.sharedAt, zone), metricsLastChecked: dashboard?.team?.checkedAt || '',
      lesson: '', metrics: (results?.availableMetrics || []).flatMap(key => {
        const value = results?.[key as keyof typeof results]
        return typeof value === 'number' ? [{ label: key, value: value.toLocaleString(), source: post.platform }] : []
      }),
    } : undefined,
    failureNote: post.productionStatus === 'failed' && !post.stage2Ready ? post.productionError || 'This caption needs another try.' : post.pictureError,
    copyFailed: post.productionStatus === 'failed' && !post.stage2Ready, pictureFailed: Boolean(post.pictureError && !row.ready),
  } }
}

export function connectorData(home: ChatHome, dashboard: LiveDashboard): Pick<ConnectorsScreenProps, 'brand' | 'connectors' | 'deleteBrandInfo'> {
  return {
    brand: identity(home, dashboard), connectors: dashboard.connectors.map(connector => ({ ...connector,
      capabilities: {
        readNumbers: { state: connector.readStatus === 'connected' ? 'available' : connector.readStatus === 'public_only' ? 'public_only' : 'unavailable', label: connector.readDetail },
        directPublish: { state: connector.postStatus === 'direct' ? 'available' : 'share_only', label: connector.postDetail },
        manualShare: { state: 'available', label: 'Download the finished post and share it yourself.' },
      }, expectedPermissions: [], disconnectConsequences: ['Approved posts for this channel will be ready to share.'],
    })),
    deleteBrandInfo: { isOwnerAuthorized: false, authorityNote: 'Manage brand deletion in workspace settings.',
      scheduledPostsCount: dashboard.posts.filter(row => row.approvedAt && !row.publishedAt).length,
      connectedCount: dashboard.connectors.filter(item => item.readStatus === 'connected').length, consequences: [] },
  }
}
