import { readFile } from 'node:fs/promises'
import { planConnections, localPlanDays, requiredPlanFormat } from '@/lib/channels/planning'
import { getPublishText } from '@/lib/post-copy'
import { isChannel } from '@/lib/channels/catalog'
import { randomUUID } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { BrandData, CalendarPost } from '@/stores/brand'
import { isPostLiveOrPossiblyLive, mergeAgentCalendar, pickAgentPostUpdates } from '@/lib/agent-calendar-merge'
import { runSpecialistJson } from '@/lib/agent-runtime'
import { normalizePublishPlatformKey } from '@/lib/publish-contract'
import { savedFacts } from '@/lib/required-facts'
import { produceStage2PostSpecialist } from '@/lib/specialist-agents'
import { getTaskPostId, reconcilePostTasks } from '@/lib/task-lifecycle'
import { readOffers } from '@/lib/offers/catalog'
import { offerOnPost } from '@/lib/offers/checks'
import { plannedReelAngle, reelsEnabled } from '@/lib/reels/catalog'
import { offerForSlot } from '@/lib/offers/planning'
import { stripLongDashes } from '@/lib/text-hygiene'
import { isMissingTable } from '@/lib/server/admin'
import { activeAlertTexts, postType } from './autonomy-rules'
import { addAgentItems, type AgentItem } from './state'

export interface PlanChange {
  before: CalendarPost | null
  after: CalendarPost | null
  reason: string
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

export function occupiedDays(post: CalendarPost) {
  return (post.platforms?.length ? post.platforms : [post.platform])
    .map(platform => post.date + ':' + (normalizePublishPlatformKey(platform) || platform.toLowerCase()))
}

export function isProtected(doc: BrandData, post: CalendarPost, scheduled: ReadonlySet<string>) {
  return post.stage1Approved || scheduled.has(post.id) || isPostLiveOrPossiblyLive(post) ||
    (doc.agencyTasks || []).some(task => task.status === 'approved' && getTaskPostId(task) === post.id)
}

export async function scheduledIds(admin: SupabaseClient, brandId: string) {
  const result = await admin.from('scheduled_posts').select('post_id').eq('brand_id', brandId)
    .in('status', ['scheduled', 'running', 'published', 'unknown'])
  if (result.error && !isMissingTable(result.error)) throw new Error('The schedule could not be checked.')
  return new Set<string>((result.data || []).map(row => row.post_id))
}

export function applyPlan(doc: BrandData, changes: PlanChange[], scheduled: ReadonlySet<string>, now: Date): BrandData {
  let calendar = doc.calendar || []
  const items: AgentItem[] = []
  const start = now.toISOString().slice(0, 10)
  const end = new Date(now.getTime() + 14 * 86_400_000).toISOString().slice(0, 10)
  const inWindow = (post: CalendarPost) => post.date >= start && post.date < end
  for (const change of changes) {
    const { before, after, reason } = change
    const postId = before?.id || after?.id
    const live = calendar.find(post => post.id === postId)
    if (!postId || !reason.trim() || (before && after && before.id !== after.id)) continue
    if (before ? !live || !same(live, before) || !inWindow(live) || isProtected(doc, live, scheduled) : !!live) continue
    if (after) {
      const taken = new Set(calendar.filter(post => post.id !== postId).flatMap(occupiedDays))
      if (!inWindow(after) || occupiedDays(after).some(key => taken.has(key))) continue
    }
    const beforeIndex = calendar.findIndex(post => post.id === postId)
    const agent = calendar.filter(post => post.id !== postId)
    if (after) agent.push(after)
    const merged = mergeAgentCalendar({ base: calendar, agent, live: calendar })
    calendar = merged.calendar
    // A new draft's verification comes from Phase 1, after the planner set its day and format.
    if (!before && after?.verificationReport) {
      calendar = calendar.map(post => post.id === postId ? { ...post,
        verificationReport: after.verificationReport, qcScore: after.qcScore, qcPassed: after.qcPassed,
      } : post)
    }
    const result = calendar.find(post => post.id === postId) || null
    if (same(before, result)) continue
    items.push({
      id: 'plan:' + now.toISOString().slice(0, 10) + ':' + postId,
      agent: 'plan', summary: stripLongDashes(reason), createdAt: now.toISOString(), postId: result?.id,
      calendarChange: { before, after: result, beforeIndex },
    })
  }
  if (!items.length) return doc
  const removed = items.flatMap(item => item.calendarChange?.before && !item.calendarChange.after ? [item.calendarChange.before.id] : [])
  return addAgentItems({ ...doc, calendar, agencyTasks: reconcilePostTasks(doc.id, doc.agencyTasks || [], calendar, removed) }, items)
}

type Proposal = { action?: string; postId?: string; date?: string; format?: string; platform?: string; topic?: string; evidenceId?: string; productSlot?: boolean }

export async function runPlan(brand: BrandData, now: Date, admin: SupabaseClient) {
  if (!brand.brandInfo) return { summary: 'Add a brand profile before planning.' }
  const [locked, platforms] = await Promise.all([scheduledIds(admin, brand.id), planConnections(admin, brand)])
  if (!platforms.length) return { summary: 'Connect a publishing channel before planning.' }
  const connected = new Map(platforms.map(platform => [platform.channel, platform.label]))
  const channelGuide = await readFile('src/knowledge-base/19-channel-captions.md', 'utf8')
  const start = now.toISOString().slice(0, 10)
  const end = new Date(now.getTime() + 13 * 86_400_000).toISOString().slice(0, 10)
  const slots = (brand.calendar || []).filter(post => post.date >= start && post.date <= end)
  const observations = (brand.agentItems || []).filter(item => !item.undoneAt &&
    (item.evidence || item.agent === 'competitors' || (item.agent === 'moments' && item.acceptedAt))).slice(-20)
  const beliefs = await admin.from('beliefs').select('kind, polarity, statement').eq('brand_id', brand.id).eq('status', 'active').limit(40)
  if (beliefs.error) throw new Error('The brand rules could not be read.')
  const activeRules = beliefs.data || []
  const facts = savedFacts({ brandInfo: brand.brandInfo, claimBank: brand.claimBank, activeRules })
  const offers = readOffers(brand.brandInfo)
  const result = await runSpecialistJson<{ changes: Proposal[] }>({
    specialist: 'autonomous_plan', maxTokens: 1500, temperature: 0,
    system: channelGuide + ' Use only the connectedChannels supplied. For Google Business Profile use the localPostDates for one photo post in each available week. ' + (reelsEnabled() ? 'Reel is an available format for a visual process, real customer footage, FAQ or offer close-up. Use only confirmed proof. ' : '') + 'Plan up to four useful calendar changes across the next two weeks. Use supplied facts, goals, real performance evidence and accepted suggestions. Never invent claims or copy competitor wording. Keep one slot per platform per day. Keep every locked or drafted slot. Return JSON with changes containing action (move, add or remove), postId for existing slots, date, platform, format, topic for an addition, an optional evidenceId, and productSlot true only for an offer showcase. Keep at least half the calendar non-product (story, education, process or customer questions). Move only for a clear reason. Leave the calendar alone if no change helps.',
    user: JSON.stringify({
      start, end, facts, connectedChannels: platforms, localPostDates: connected.has('google_business_profile') ? localPlanDays(slots, now) : [], catalog: offers.filter(offer => offer.confirmedAt && offer.focus !== 'rest' && !offer.removedAt).slice(0, 50).map(offer => offer.name), goals: brand.brandInfo.primaryGoals, strategy: brand.strategy,
      observations: observations.map(({ id, summary }) => ({ id, summary })),
      calendar: slots.map(post => ({ id: post.id, date: post.date, platform: post.platform, format: post.format, topic: post.topic, ownerFacts: post.ownerFacts,
        locked: !!(isProtected(brand, post, locked) || post.stage2Ready || post.outerCaption) })),
    }),
  })
  if (!result.ok || !Array.isArray(result.data?.changes)) throw new Error('Planning could not finish.')
  const captionKey = (text: string) => text.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim()
  const usedCaptions = new Set(slots.flatMap(post =>
    [post.platform, ...(post.platforms || [])].map(platform => captionKey(getPublishText(post, platform)))).filter(Boolean))
  const changes: PlanChange[] = []
  const suggestions: AgentItem[] = []
  const modelProposals = result.data.changes.slice(0, 4).filter(proposal => proposal && typeof proposal === 'object')
  const localDays = connected.has('google_business_profile') ? localPlanDays(slots, now) : []
  const local = modelProposals.filter(proposal => proposal.action === 'add' && normalizePublishPlatformKey(proposal.platform) === 'google_business_profile')
  const localProposals = localDays.map((date, index) => ({ action: 'add', platform: 'Google Business Profile', date, format: 'Static',
    topic: 'A confirmed local Offer or booking update', ...local[index], ...(local[index] ? { date } : {}) }))
  const proposals: Proposal[] = [...localProposals, ...modelProposals.filter(proposal =>
    normalizePublishPlatformKey(proposal.platform) !== 'google_business_profile' && !slots.some(post => post.id === proposal.postId &&
      [post.platform, ...(post.platforms || [])].some(platform => normalizePublishPlatformKey(platform) === 'google_business_profile')))]
    .slice(0, 4).sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')))
  for (const proposal of proposals) {
    if (!proposal || typeof proposal !== 'object') continue
    const prior = slots.find(post => post.id === proposal.postId)
    const date = proposal.date
    const evidence = observations.find(item => item.id === proposal.evidenceId)
    const context = evidence ? ' ' + evidence.summary : ''
    if (prior && brand.autonomy?.modes[postType(prior, brand)] === 'suggest') continue
    if (proposal.action === 'remove' && prior && !prior.ownerFacts?.length && !prior.stage2Ready && !prior.outerCaption && !isProtected(brand, prior, locked)) {
      changes.push({ before: prior, after: null, reason: 'Removed an unapproved calendar idea to make room in the next two weeks.' + context })
    }
    if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date < start || date > end || !Number.isFinite(Date.parse(date))) continue
    if (proposal.action === 'move' && prior && [prior.platform, ...(prior.platforms || [])].every(platform => connected.has(normalizePublishPlatformKey(platform))) && !prior.stage2Ready && !prior.outerCaption && date !== prior.date && !isProtected(brand, prior, locked)) {
      changes.push({ before: prior, after: { ...prior, date }, reason: 'Moved the ' + prior.format.toLowerCase() + ' draft to ' + date + '.' + context })
    }
    if (proposal.action !== 'add') continue
    const slot = pickAgentPostUpdates(proposal)
    if (!slot.topic || !slot.format || !slot.platform) continue
    const channel = normalizePublishPlatformKey(slot.platform)
    const platform = connected.get(channel)
    if (!platform) continue
    const post: CalendarPost = { id: randomUUID(), date, topic: stripLongDashes(slot.topic).slice(0, 140),
      platform, format: requiredPlanFormat(channel) || slot.format, pillar: 'Plan', productionStatus: 'queued', agentDraft: true, operationalAlerts: activeAlertTexts(brand) }
    const planned = changes.flatMap(change => change.after || [])
    if (channel === 'google_business_profile' || channel === 'pinterest') {
      const usable = offers.filter(offer => offer.confirmedAt && !offer.removedAt &&
        (offer.link || channel === 'google_business_profile' && offer.bookingLink))
      const row = offerForSlot(usable, [...(brand.calendar || []), ...planned], date)
      if (row) {
        post.offerSelection = row.selection
        post.uploadedPhotoUrl = row.photo?.url
        post.topic = row.offer.name + ' · ' + slot.topic
      } else if (channel === 'pinterest') continue
    }
    const productSlot = !post.offerSelection && (proposal.productSlot === true || Boolean(offerOnPost(offers, post)))
    if (productSlot && offers.length) {
      const occupied = slots.filter(item => item.offerSelection).length + planned.filter(item => item.offerSelection).length
      if (occupied >= Math.max(0, Math.floor((slots.length + result.data.changes.filter(change => change.action === 'add').length) / 2))) continue
      const row = offerForSlot(offers, [...(brand.calendar || []), ...planned], date)
      if (!row) continue
      post.offerSelection = row.selection
      post.uploadedPhotoUrl = row.photo?.url
      post.topic = `${row.offer.name}${row.selection.angle ? ` · ${row.selection.angle}` : ''}`
      if (reelsEnabled() && normalizePublishPlatformKey(post.platform) === 'instagram' && row.offer.type === 'product') {
        const angle = plannedReelAngle(brand, row.offer, row.selection.variantId, [...(brand.calendar || []), ...planned], date)
        if (angle) {
          post.reelOption = angle
          if (occupied % 3 !== 2 || post.format === 'Reel') {
            post.format = 'Reel'
            post.offerSelection.angle = angle
            post.topic = `${row.offer.name} · ${angle}`
          }
        }
      }
    }
    if (brand.autonomy?.modes[postType(post, brand)] === 'suggest') {
      suggestions.push({ id: 'plan-idea:' + post.id, agent: 'plan', createdAt: now.toISOString(),
        summary: 'Suggested an idea for the next 14 days.' + context, planSuggestion: { topic: post.topic } })
      continue
    }
    const metric = brand.metricBaselines?.find(baseline => baseline.format === post.format && baseline.platform === post.platform)?.metrics.likes
    const week = new Date(now)
    week.setUTCDate(week.getUTCDate() - (week.getUTCDay() + 6) % 7)
    const weekId = week.toISOString().slice(0, 10)
    if (brand.autonomy?.experiment && metric && metric.count >= 3 && metric.median > 0 &&
      ![...(brand.calendar || []), ...changes.flatMap(change => change.after || [])].some(item => item.experiment?.week === weekId)) {
      post.experiment = { week: weekId, variant: 'question first', metric: 'likes', median: metric.median, sample: metric.count }
    }
    const draft = await produceStage2PostSpecialist({
      brandInfo: brand.brandInfo, strategy: brand.strategy, deck: brand.strategyDeck, claimBank: brand.claimBank,
      inhibitedClaims: brand.inhibitedClaims, activeRules, post, interactive: false,
      revisionInstruction: [
        isChannel(channel) ? channelGuide : '',
        post.experiment ? 'Open with a single real question about the verified subject. Keep the format, timing and facts as planned.' : '',
      ].filter(Boolean).join('\n') || undefined,
    })
    if (!draft.ok) continue
    const checkedCaption = captionKey(getPublishText({ ...post, outerCaption: draft.data.outerCaption,
      platformCaptions: draft.data.platformCaptions }, post.platform))
    if (checkedCaption && usedCaptions.has(checkedCaption)) continue
    if (checkedCaption) usedCaptions.add(checkedCaption)
    const { holdReason, needsDetails, automaticMissingFacts, deliverableMode, visualLayout, assetBrief, innerCopyHeadline, innerCopySubcopy,
      reelShootSheet, carouselSlides, outerCaption, platformCaptions, verificationReport, qcReport } = draft.data
    changes.push({ before: null, after: { ...post, holdReason, needsDetails, automaticMissingFacts, deliverableMode, visualLayout, assetBrief,
      innerCopyHeadline, innerCopySubcopy, reelShootSheet, carouselSlides, outerCaption, platformCaptions,
      verificationReport, qcPassed: qcReport.passed, qcScore: qcReport.score, stage2Ready: true, productionStatus: 'ready',
    }, reason: 'Added a ' + post.format.toLowerCase() + ' draft for ' + date + '.' + context })
  }
  const currentLocks = await scheduledIds(admin, brand.id)
  for (const id of locked) currentLocks.add(id)
  return { items: suggestions, summary: changes.length || suggestions.length ? 'Prepared a plan for the next 14 days.' : 'No calendar changes this week.',
    change: (live: BrandData) => applyPlan(live, changes, currentLocks, now) }
}
