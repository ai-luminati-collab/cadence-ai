'use client'

import { BillingMessage } from './BillingMessage'

import { ItemFeedback } from './ItemFeedback'

import { normalizePublishPlatformKey } from '@/lib/publish-contract'
import { useEffect, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { compressAndUploadBrandImage } from '@/lib/media-upload'
import { flushBrandSync } from '@/lib/sync/brandSync'
import { computePostTextFingerprint, getVerificationStatus } from '@/lib/verification-status'
import { useBrandStore, type CalendarPost, type VerificationReport } from '@/stores/brand'
import type { ReelAsset, ReelMode, ReelMusic, ReelMotionAttempt } from '@/lib/reels/types'

type Job = {
  status: 'queued' | 'running' | 'ready' | 'held' | 'failed'
  artifact?: ReelAsset
  verification?: VerificationReport
  note?: string
  motionAttempts?: ReelMotionAttempt[]
}
type Setup = { enabled?: boolean; motion: boolean; tracks: Array<Pick<ReelMusic, 'id' | 'title' | 'creator' | 'licenseUrl'>>; library: ReelAsset[]; job: Job | null }
const labels: Record<ReelMode, string> = { owner: 'Owner clips · editing', template: 'Photo template · low cost', motion: 'AI motion insert · higher cost' }

type Props = {
  brandId: string; post: CalendarPost; linkedOffer: boolean; blocked: boolean
  onChange: (patch: Partial<CalendarPost>, summary?: string) => void
}

export function ReelEditor({ brandId, post, linkedOffer, blocked, onChange }: Props) {
  const [setup, setSetup] = useState<Setup>()
  const [job, setJob] = useState<Job | null>(null)
  const [files, setFiles] = useState<File[]>([])
  const [mode, setMode] = useState<ReelMode>('template')
  const [motionFrom, setMotionFrom] = useState('')
  const [hasClipRights, setClipRights] = useState(false)
  const [musicId, setMusic] = useState('')
  const [endCard, setEndCard] = useState(false)
  const [working, setWorking] = useState(false)
  const [notice, setNotice] = useState('')
  const pending = job?.status === 'queued' || job?.status === 'running'
  const selected = post.reel
  const preview = job?.artifact || selected
  const inserts = setup?.library.filter(asset => asset.reusableMotion) || []
  const endpoint = '/api/reels?' + new URLSearchParams({ brandId, postId: post.id })

  useEffect(() => {
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    async function refresh() {
      const response = await fetch(endpoint, { signal: controller.signal }).catch(() => null)
      if (!response?.ok || controller.signal.aborted) return
      const data: Setup = await response.json()
      if (controller.signal.aborted) return
      if (data.enabled === false) {
        setSetup(undefined)
        setJob(null)
        return
      }
      setSetup(data)
      setJob(data.job)
      if (data.job?.status === 'queued' || data.job?.status === 'running') timer = setTimeout(() => { void refresh() }, 2500)
    }
    timer = setTimeout(() => { void refresh() }, pending ? 1500 : 150)
    return () => { controller.abort(); clearTimeout(timer) }
  }, [endpoint, pending, working])

  async function request(data: Record<string, unknown>) {
    const response = await fetch('/api/reels', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ brandId, postId: post.id, ...data }) })
    const result = await response.json()
    if (!response.ok) throw new Error(result.error || 'The reel could not be saved.')
    return result
  }

  async function uploadCover(file?: File) {
    if (!file || blocked) return
    setNotice('')
    setWorking(true)
    try {
      const url = await compressAndUploadBrandImage(file, brandId)
      if (!url.startsWith('https://')) throw new Error('The cover photo could not be saved to media storage.')
      onChange({ uploadedPhotoUrl: url, reel: undefined, stage1Approved: false, verificationReport: undefined }, 'Added a reel cover photo')
    } catch {
      setNotice('The cover photo could not be saved.')
    } finally {
      setWorking(false)
    }
  }

  async function render() {
    setWorking(true)
    setNotice('')
    try {
      if (mode === 'owner' && !hasClipRights) throw new Error('Confirm you can use the original footage and audio commercially.')
      if (mode === 'owner' && (!files.length || files.length > 3 || files.some(file => file.size > 35_000_000))) {
        throw new Error('Choose up to three MP4 or MOV clips under 35 MB each.')
      }
      if (!await flushBrandSync(useBrandStore.getState().brands)) throw new Error('Save the draft before rendering.')
      const clipPaths = mode === 'owner' ? await Promise.all(files.map(async file => {
        const contentType = /\.mov$/i.test(file.name) || file.type === 'video/quicktime' ? 'video/quicktime' : 'video/mp4'
        const signed = await request({ action: 'upload', contentType, bytes: file.size })
        const { error } = await createClient().storage.from('reel-inputs').uploadToSignedUrl(signed.path, signed.token, file, { contentType })
        if (error) throw new Error('A clip could not be uploaded.')
        return signed.path as string
      })) : []
      const result = await request({ action: 'enqueue', mode, endCard, musicId: musicId || undefined, clipPaths, motionFrom: motionFrom || undefined,
        draftHash: computePostTextFingerprint(post) })
      setJob(result.job)
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'The reel could not be started.')
    } finally {
      setWorking(false)
    }
  }

  function selectVideo(asset: ReelAsset, verification?: VerificationReport) {
    const verified = verification && getVerificationStatus({ ...post, reel: asset, verificationReport: verification }) === 'passed'
    onChange({ reel: asset, aiMadeVisual: asset.aiMade, stage1Approved: false,
      qcPassed: Boolean(verified), verificationReport: verified ? verification : undefined }, 'Selected the reel for this post')
  }

  async function approve(asset: ReelAsset) {
    setWorking(true)
    setNotice('')
    try {
      const saved = await request({ action: 'approve', id: asset.id })
      const artifact: ReelAsset = saved.artifact
      if (selected?.id === artifact.id) onChange({ reel: artifact, aiMadeVisual: artifact.aiMade }, 'Approved the reel footage')
      else selectVideo(artifact, job?.verification)
      setJob(current => current?.artifact?.id === artifact.id ? { ...current, artifact } : current)
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'The reel could not be approved.')
    } finally {
      setWorking(false)
    }
  }

  if (!setup) return null
  if (post.format !== 'Reel') {
    return <button type="button" className="rounded-lg border px-3 py-2 text-xs" disabled={blocked}
      onClick={() => onChange({ format: 'Reel', deliverableMode: 'reel_shoot', stage1Approved: false }, 'Chose the Reel format')}>
      Make a reel{post.reelOption ? ` · ${post.reelOption}` : ''}
    </button>
  }

  return (
    <section className="space-y-4 rounded-2xl border p-4 text-sm" aria-label="Reel production">
      <h3 className="font-semibold">Render a reel</h3>
      {preview && <div className="space-y-2">
        <video controls playsInline preload="metadata" poster={preview.coverUrl} src={preview.url}
          className="max-h-[420px] w-full rounded-lg bg-slate-100" aria-label="Reel preview" />
        <div className="flex flex-wrap gap-2 text-xs">
          <span>{labels[preview.costClass]}</span>
          {preview.aiMade && <span className="rounded border px-1.5">Includes AI-made footage</span>}
          {preview.approvedAt && <span>Footage approved</span>}
          {preview.music && <a href={preview.music.licenseUrl} target="_blank" rel="noreferrer" className="underline">
            {preview.music.title} · {preview.music.license}
          </a>}
        </div>
        <ItemFeedback key={preview.id} brandId={brandId} kind="reel" subject={preview.id} />
        {!blocked && <div className="flex flex-wrap gap-2">
          {selected?.id !== preview.id && <button type="button" className="rounded border px-3 py-1.5"
            onClick={() => selectVideo(preview, job?.verification)}>Use this reel</button>}
          {!preview.approvedAt && <button type="button" className="rounded border px-3 py-1.5"
            disabled={working} onClick={() => void approve(preview)}>Approve footage</button>}
        </div>}
      </div>}
      {setup.library.length > 0 && !blocked && <label className="block">
        Reuse approved footage
        <select className="ml-2 rounded border p-1" value={selected?.id || ''} onChange={event => {
          const asset = setup.library.find(reel => reel.id === event.target.value)
          if (asset) {
            setJob(null)
            selectVideo(asset)
          }
        }}>
          <option value="">Choose a reel</option>
          {setup.library.map(reel => <option key={reel.id} value={reel.id}>
            {labels[reel.mode]} · {reel.approvedAt?.slice(0, 10)}
          </option>)}
        </select>
      </label>}
      {(!blocked && !pending) && <div className="space-y-3">
        <label className="block">Footage
          <select value={mode} onChange={event => setMode(event.target.value as ReelMode)} className="ml-2 rounded border p-1">
            <option value="owner">{labels.owner}</option>
            <option value="template">{labels.template}</option>
            {(setup.motion || inserts.length > 0) && <option value="motion">{labels.motion}</option>}
          </select>
        </label>
        {mode === 'owner' && <div className="space-y-2">
          <label className="block">Original phone clips
            <input type="file" accept="video/mp4,video/quicktime,.mov,.mp4" multiple className="ml-2 max-w-full"
              onChange={event => { setFiles(Array.from(event.target.files || [])); setClipRights(false) }} />
          </label>
          <label className="block"><input type="checkbox" checked={hasClipRights} onChange={event => setClipRights(event.target.checked)} />
            {' '}I can use the footage and recorded audio commercially</label>
        </div>}
        {mode === 'motion' && inserts.length > 0 && <label className="block">Motion insert
          <select value={motionFrom} onChange={event => setMotionFrom(event.target.value)} className="ml-2 rounded border p-1">
            <option value="" disabled={!setup.motion}>Generate a new insert</option>
            {inserts.map(item => <option value={item.id} key={item.id}>Approved insert · {item.approvedAt?.slice(0, 10)} · low cost</option>)}
          </select>
        </label>}
        {!linkedOffer && <label className="block">Real cover photo
          <input type="file" accept="image/jpeg,image/png,image/webp" className="ml-2 max-w-full"
            disabled={working} onChange={event => void uploadCover(event.target.files?.[0])} />
        </label>}
        {linkedOffer && normalizePublishPlatformKey(post.platform) !== 'tiktok' && <label className="block"><input type="checkbox" checked={endCard} onChange={event => setEndCard(event.target.checked)} /> Include confirmed price and link</label>}
        {setup.tracks.length > 0 && <label className="block">Music
          <select value={musicId} onChange={event => setMusic(event.target.value)} className="ml-2 rounded border p-1">
            <option value="">No music</option>
            {setup.tracks.map(track => <option key={track.id} value={track.id}>{track.title} · {track.creator} · CC0</option>)}
          </select>
        </label>}
        <button type="button" className="rounded-lg border px-3 py-2" disabled={working || !post.outerCaption || mode === 'motion' && !setup.motion && !motionFrom}
          onClick={() => void render()}>{working ? 'Preparing…' : 'Render reel'}</button>
      </div>}
      {(job?.motionAttempts || preview?.motionAttempts || []).length > 0 && <details className="text-xs">
        <summary>Motion frame checks</summary>
        <ul className="list-disc space-y-2 pl-4 pt-2">
          {(job?.motionAttempts || preview?.motionAttempts || []).map((attempt, index) => <li key={index}>
            {attempt.model}
            {attempt.issue && <p>{attempt.issue}</p>}
            <ul className="list-disc pl-4">
              {attempt.frames.map(frame => <li key={frame.frame}>Frame {frame.frame} · {frame.atSeconds}s · {frame.passed ? 'Passed' : frame.issue || 'Held'}</li>)}
            </ul>
          </li>)}
        </ul>
      </details>}
      <div role="status" className="text-xs"><BillingMessage text={notice || job?.note || (pending ? 'Rendering and checking the reel…' : '')} /></div>
    </section>
  )
}
