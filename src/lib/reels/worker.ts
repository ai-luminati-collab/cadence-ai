import { normalizePublishPlatformKey } from '@/lib/publish-contract'
import { tagLink } from '@/lib/sales/links'
import sharp from 'sharp'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createHash } from 'node:crypto'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { BrandData, CalendarPost } from '@/stores/brand'
import { automationPaused } from '@/lib/monitoring/automation'
import { monitorEvent, withWorkerTelemetry } from '@/lib/monitoring/telemetry'
import { monthlyBudgetMessage, reserveJobAi } from '@/lib/billing/ai-usage'
import { agentBudget, reserveAgentCost } from '@/lib/agents/ai-budget'
import { activeAlertTexts } from '@/lib/agents/autonomy-rules'
import { approvedOfferScenes, offerFacts, referenceKey, sceneRefs, selectedPrice } from '@/lib/offers/catalog'
import { readOfferPhoto } from '@/lib/offers/website'
import { computePostTextFingerprint } from '@/lib/verification-status'
import { isPostLiveOrPossiblyLive } from '@/lib/agent-calendar-merge'
import { runPostVerificationAudit } from '@/lib/post-audit'
import { readImageText } from '@/lib/image-reader'
import { transcribeAudio } from '@/lib/transcription'
import { reelOffer, reelPhotoSources } from './catalog'
import { downloadReelAsset, falMotion, motionEnabled, privateClip } from './media'
import { checkedMotion, motionModels } from './motion'
import { reelMusic } from './music'
import { reelJobColumns, savedReelForPost, type ReelJob } from './records'
import { finishReel, inspectVideo, makeTemplate, prepareOwnerClips, sampleReelFrames, withReelFiles } from './render'
import type { ReelAsset, ReelCue, ReelMotionAttempt } from './types'

const dataImage = (bytes: Buffer) => 'data:image/jpeg;base64,' + bytes.toString('base64')

function copyCues(post: CalendarPost, duration: number, endCard: string) {
  const lines = (post.reelShootSheet?.shots || []).map(shot => shot.onScreenText.trim()).filter(Boolean).slice(0, 4)
  const finish = duration - (endCard ? 3 : 0)
  const width = (finish - 1.5) / Math.max(1, lines.length)
  return [...lines.map((text, i) => ({ text, start: 1.5 + i * width, end: 1.5 + (i + 1) * width })),
    ...(endCard ? [{ text: endCard, start: finish, end: duration }] : [])]
}

async function renderJob(admin: SupabaseClient, job: ReelJob, deadline: number) {
  const { data: row } = await admin.from('brand_documents').select('data').eq('brand_id', job.brand_id).maybeSingle()
  const brand = row?.data as BrandData | undefined
  const post = brand?.calendar?.find(item => item.id === job.post_id)
  if (!brand?.brandInfo || !post || isPostLiveOrPossiblyLive(post) || post.format !== 'Reel' ||
      computePostTextFingerprint(post) !== job.request.draftHash) throw new Error('The draft changed. Check it and start a new render.')
  const { variantId, mode, clipPaths } = job.request
  const offer = reelOffer(brand, post)
  if (post.offerSelection && !offer) throw new Error('Confirm the linked Offer card first.')
  const photos = offer ? reelPhotoSources(offer, variantId) : []
  const cover = offer ? photos[0]?.url : post.uploadedPhotoUrl
  if (!cover) throw new Error('Add a real cover photo before rendering a reel.')
  const scenes = offer ? approvedOfferScenes(offer, variantId).slice(-2).reverse() : []
  const sources = [...new Set([cover, ...photos.slice(1, 4).map(photo => photo.url), ...scenes.map(scene => scene.url)])]
  const sourceUrls = mode === 'owner' ? [cover] : sources
  const logoTitle = (post.innerCopyHeadline || offer?.name || post.outerCaption?.split('\n')[0] || '').trim().slice(0, 100)
  const music = reelMusic(job.request.musicId)
  const price = offer && selectedPrice(offer, variantId)
  const destination = offer?.bookingLink || offer?.link
  const endCard = normalizePublishPlatformKey(post.platform) !== 'tiktok' && job.request.endCard && price && destination ? `${price}\n${tagLink(destination, post.platform, post.id, 'social', offer?.noTracking)}` : ''
  const media = admin.storage.from('reel-renders')
  const outputPath = `${job.brand_id}/${job.id}`
  const motionAttempts: ReelMotionAttempt[] = []

  await reserveAgentCost(mode === 'owner' ? 0.035 : 0.02)
  if (mode === 'owner' && !clipPaths.length) throw new Error('Upload your own clips first.')
  const [{ data: rules, error }, musicBytes, photoBytes] = await Promise.all([
    admin.from('beliefs').select('kind,polarity,statement').eq('brand_id', job.brand_id).eq('status', 'active').limit(40),
    music ? downloadReelAsset(music.url, 10_000_000, target => target.href === music.url) : undefined,
    Promise.all(sourceUrls.map(readOfferPhoto)),
  ])
  if (error) throw new Error('Brand rules could not be read.')
  if (musicBytes && music?.sha256 && createHash('sha256').update(musicBytes).digest('hex') !== music.sha256)
    throw new Error('Choose another track. The source file does not match its licence record.')

  return withReelFiles(async dir => {
    let bakedIn: string[] = []
    let motionText: string[] = []
    let reusedApproval: string | undefined
    let subtitles: ReelCue[] = []
    let clip: Awaited<ReturnType<typeof prepareOwnerClips>> | undefined
    let motion: Buffer | undefined
    if (mode === 'owner') {
      clip = await prepareOwnerClips(dir, await Promise.all(clipPaths.map(path => privateClip(admin, path))))
      if (clip.audio) {
        await reserveAgentCost(0.005)
        const transcript = await transcribeAudio(new File([new Uint8Array(clip.audio)], 'owner.wav', { type: 'audio/wav' }), true)
        subtitles = (transcript.segments || []).flatMap(segment => segment.text.trim() && segment.end > segment.start
          ? [{ start: Math.max(0, segment.start), end: Math.min(clip!.seconds, segment.end), text: segment.text.trim() }] : [])
        if (!subtitles.length && transcript.text.trim()) throw new Error('The clip audio could not be transcribed. Check it or use a silent clip.')
      }
      const frames = await sampleReelFrames(dir, clip.file, 'owner-text')
      const results = await Promise.all(frames.map(frame => readImageText(dataImage(frame.bytes))))
      if (results.some(result => !result.ok)) throw new Error('Words in the footage could not be checked.')
      bakedIn = results.flatMap(result => result.ok && result.text ? [result.text] : [])
    } else if (mode === 'motion' && job.request.motionFrom) {
      const { data } = await admin.from('reel_jobs').select(reelJobColumns)
        .eq('id', job.request.motionFrom).eq('brand_id', job.brand_id).maybeSingle()
      const previous = data as ReelJob | null
      const approved = previous && savedReelForPost(previous, brand, post)
      if (!approved?.reusableMotion || !approved.approvedAt) throw new Error('Choose an approved AI insert for this offer.')
      reusedApproval = approved.approvedAt
      motion = await privateClip(admin, `motion/${job.brand_id}/${approved.id}.mp4`)
      motionText = previous?.artifact?.motionText || []
      bakedIn = [...motionText]
      motionAttempts.push(...approved.motionAttempts)
    } else if (mode === 'motion' && offer && motionEnabled()) {
      const refs = sceneRefs(offer, variantId)
      // Prefer the checked portrait scene when available. Otherwise use the best real photo.
      const image = scenes[0]?.url || cover
      let acceptedText: string[] = []
      const result = await checkedMotion({
        offer, refs, image, first: job.request.model ?? (scenes.length ? motionModels[0] : motionModels[1]),
        generate: async (model, input) => {
          if (deadline - Date.now() < 100_000) throw new Error('The render needs the remaining time.')
          await reserveAgentCost(model === motionModels[0] ? 0.60 : 0.45)
          return falMotion(model, input, deadline - 65_000)
        },
        sample: async (bytes, attempt) => {
          const file = `motion-check-${attempt}.mp4`
          await writeFile(join(dir, file), bytes)
          const probe = await inspectVideo(dir, file)
          if (probe.duration < 3 || probe.duration > 6.10) throw new Error('The motion has an invalid length.')
          const frames = await sampleReelFrames(dir, file, `motion-frame-${attempt}`)
          const results = await Promise.all(frames.map(frame => readImageText(dataImage(frame.bytes))))
          acceptedText = results.flatMap(result => result.ok && result.text ? [result.text] : [])
          return frames.map((frame, i) => ({ index: frame.index, seconds: frame.seconds,
            image: results[i].ok ? dataImage(frame.bytes) : '' }))
        },
        record: async attempt => {
          motionAttempts.push(attempt)
          const saved = await admin.from('reel_jobs').update({ motion_attempts: motionAttempts }).eq('id', job.id).eq('status', 'running')
          if (saved.error) throw new Error('The frame check could not be saved.')
        },
      })
      motion = result.clip
      if (motion) {
        motionText = acceptedText
        bakedIn = [...motionText]
      }
    }

    const sourceText = await Promise.all(photoBytes.map(async photo => {
      const jpeg = await sharp(photo, { limitInputPixels: 40_000_000 }).rotate().resize({ width: 1000, height: 1000, fit: 'inside', withoutEnlargement: true }).jpeg().toBuffer()
      return readImageText(dataImage(jpeg))
    }))
    if (sourceText.some(result => !result.ok)) throw new Error('Words in the reel photos could not be checked.')
    bakedIn.push(...sourceText.flatMap(result => result.ok && result.text ? [result.text] : []))

    const duration = clip?.seconds ?? 15
    const hook = logoTitle || ' '
    const cards = copyCues(post, duration, endCard)
    const reel: ReelAsset = {
      id: job.id, url: media.getPublicUrl(outputPath + '.mp4').data.publicUrl,
      coverUrl: media.getPublicUrl(outputPath + '.jpg').data.publicUrl,
      mode: mode === 'motion' && !motion ? 'template' : mode, sourceUrls,
      offerReference: offer ? referenceKey(offer, variantId) : undefined,
      onScreenText: [...new Set([hook, ...cards.map(cue => cue.text), ...subtitles.map(cue => cue.text), ...bakedIn].filter(line => line.trim()))],
      ownerTranscript: subtitles.length ? subtitles.map(cue => cue.text) : undefined,
      duration, aiMade: !!motion || mode !== 'owner' && scenes.some(scene => scene.aiMade),
      costClass: job.request.motionFrom ? 'template' : mode, music, motionAttempts, reusableMotion: Boolean(motion), motionText,
    }
    const checked = await runPostVerificationAudit({
      brandInfo: brand.brandInfo!, activeRules: rules || [], claimBank: brand.claimBank,
      inhibitedClaims: [...(brand.inhibitedClaims || []), ...(post.momentContext?.restrictedNames || [])],
      ownerFacts: post.ownerFacts?.map(fact => fact.text),
      extraSavedFacts: offer ? offerFacts(offer, variantId) : [],
      operationalAlerts: activeAlertTexts(brand, post),
      content: { ...post, reel, outerCaption: post.outerCaption || '' },
    })
    if (!checked.verificationReport.passed) {
      return { status: 'held', verification: checked.verificationReport, note: checked.verificationReport.issues.find(issue => issue.severity === 'blocker')?.reason || 'The reel could not pass verification.' }
    }
    const color = brand.brandInfo?.primaryColorHex || brand.visualKit?.palette?.[0]
    const file = clip?.file ?? await makeTemplate(dir, photoBytes, motion, 15, color)
    const rendered = await finishReel(dir, file, photoBytes[0], { hook, subtitles, cards }, musicBytes, color)
    if (motion) {
      const savedInsert = await admin.storage.from('reel-inputs').upload(`motion/${job.brand_id}/${job.id}.mp4`, motion,
        { contentType: 'video/mp4', upsert: false })
      if (savedInsert.error) throw new Error('The checked motion insert could not be saved.')
    }
    const coverUpload = await media.upload(outputPath + '.jpg', rendered.cover, { contentType: 'image/jpeg', upsert: false })
    if (coverUpload.error) throw new Error('The reel cover could not be saved.')
    const upload = await media.upload(outputPath + '.mp4', rendered.bytes, { contentType: 'video/mp4', upsert: false })
    if (upload.error) throw new Error('The finished reel could not be saved.')
    return { status: 'ready', artifact: { ...reel, duration: rendered.duration }, verification: checked.verificationReport,
      note: mode === 'motion' && !motion ? 'The AI insert could not be used. This reel uses the photo template.' : null,
      approved_at: reusedApproval || null }
  }, deadline)
}

export const runReelJob = withWorkerTelemetry('reels', async (admin: SupabaseClient, jobId: string) => {
  const now = new Date()
  const claimed = await admin.from('reel_jobs').update({ status: 'running', started_at: now.toISOString() })
    .eq('id', jobId).eq('status', 'queued').select(reelJobColumns).maybeSingle()
  if (claimed.error || !claimed.data) return
  const job = claimed.data as ReelJob
  if (await automationPaused(admin, job.brand_id)) {
    await admin.from('reel_jobs').update({ status: 'failed', note: 'Automation is paused for this brand.' }).eq('id', jobId)
    return
  }
  const reservation = await admin.from('agent_runs').insert({
    brand_id: job.brand_id, agent: 'reel', window_key: job.id, status: 'running',
  }).select('id').single()
  let result: { status: string; note?: string | null } = { status: 'failed', note: 'The daily AI budget could not be checked.' }
  if (reservation.data) {
    const deadline = Date.now() + 270_000
    const reserve = (amount: number) => reserveJobAi(admin, job.brand_id, reservation.data.id, amount)
    try {
      result = await agentBudget.run({ reserve, deadline, exhausted: false }, () => renderJob(admin, job, deadline))
    } catch (error) {
      const reason = error instanceof Error ? error.message : ''
      const safe = reason === monthlyBudgetMessage || /^(?:The (?:draft changed|daily AI budget|media file|reel (?:cover|did not)|clip audio|finished reel)|BLANC could not process|Brand rules could not|Confirm the|Add a real|Words in|Upload |Choose )/.test(reason)
      result = { status: 'failed', note: safe ? reason : 'The reel could not be rendered. Check your clips and photos and try again.' }
    }
    await admin.from('agent_runs').update({ status: result.status === 'ready' ? 'completed' : result.status === 'held' ? 'blocked' : 'failed',
      summary: result.note || 'Rendered reel.', finished_at: new Date().toISOString() }).eq('id', reservation.data.id)
  }
  if (result.status === 'failed' && result.note !== monthlyBudgetMessage) await monitorEvent('worker_error', 'reels', job.brand_id, admin)
  await admin.from('reel_jobs').update(result).eq('id', jobId).eq('status', 'running')
})
