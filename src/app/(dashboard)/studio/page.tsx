'use client'

import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Send, Mic, Square, Loader2, Sparkles, ShieldAlert, ArrowRight } from 'lucide-react'
import { useBrandStore, type CalendarPost } from '@/stores/brand'
import { detectSectorCartridge } from '@/lib/sector-cartridges'
import {
  applyTaskRevision,
  approveTask,
  deriveTeamStatuses,
  spawnPostTasksFromCalendar,
  type AgencyTask,
  type SpecialistRole,
} from '@/lib/task-lifecycle'
import {
  chatWithNiks,
  commitVerifiedResearch,
  recordInlineTaskEdit,
  runTaskQCGate,
} from '@/actions/agencySuite'
import { generatePostContent } from '@/actions/content'
import type { BrandResearch } from '@/actions/research'
import { generateStaticVisual, generateCarouselVisuals } from '@/actions/imageGen'
import { parseStreamedResponse } from '@/lib/streaming-fetch'
import { TeamBanner } from '@/components/studio/TeamBanner'
import { ReviewPanel } from '@/components/studio/ReviewPanel'
import { BrandBrainDrawer } from '@/components/studio/BrandBrainDrawer'

export default function NiksStudioPage() {
  const router = useRouter()
  const {
    brands,
    activeBrandId,
    setStrategy,
    setCalendar,
    saveDraft,
    setResearchData,
    setResearchVerified,
    setBlancModeActive,
    setAgencyTasks,
    upsertAgencyTask,
    appendNiksMessage,
  } = useBrandStore()

  const [mounted, setMounted] = useState(false)
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null)
  const [input, setInput] = useState('')
  const [sending, setSending] = useState(false)
  const [busyTaskId, setBusyTaskId] = useState<string | null>(null)
  const [activeRole, setActiveRole] = useState<SpecialistRole | null>(null)
  const [brainOpen, setBrainOpen] = useState(false)
  const [brainPulsing, setBrainPulsing] = useState(false)
  const [isRecording, setIsRecording] = useState(false)
  const [toast, setToast] = useState<string | null>(null)

  const mediaRecorderRef = useRef<MediaRecorder | null>(null)
  const audioChunksRef = useRef<Blob[]>([])
  const chatEndRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => setMounted(true), [])

  const activeBrand = activeBrandId ? brands[activeBrandId] : null
  const brandInfo = activeBrand?.brandInfo
  const strategy = activeBrand?.strategy
  const blancMode = Boolean(activeBrand?.blancModeActive)

  const cartridge = useMemo(
    () => detectSectorCartridge(brandInfo?.industry, strategy?.oneLineStrategy || brandInfo?.usp),
    [brandInfo?.industry, brandInfo?.usp, strategy?.oneLineStrategy]
  )

  const showToast = (msg: string) => {
    setToast(msg)
    setTimeout(() => setToast(null), 2600)
  }

  const pulseBrain = () => {
    setBrainPulsing(true)
    setTimeout(() => setBrainPulsing(false), 2600)
  }

  // Bootstrap tasks from existing brand data on first visit to /studio
  useEffect(() => {
    if (!mounted || !activeBrand || !brandInfo) return
    const existing = activeBrand.agencyTasks || []
    if (existing.length > 0) {
      if (!selectedTaskId) setSelectedTaskId(existing[0].id)
      return
    }

    const now = new Date().toISOString()
    const initialTasks: AgencyTask[] = []

    if (activeBrand.researchData) {
      initialTasks.push({
        id: 'task_research',
        brandId: activeBrand.id,
        stage: 'research',
        assignedRole: 'niks',
        title: `${brandInfo.name} — Brand Research Dossier`,
        subtitle: 'Verify & edit before strategy locks into Brand Brain',
        status: activeBrand.researchVerified ? 'approved' : 'needs_review',
        currentVersion: 1,
        payload: activeBrand.researchData as Record<string, unknown>,
        versions: [
          {
            version: 1,
            payload: activeBrand.researchData as Record<string, unknown>,
            changeSummary: 'Deep research synthesized',
            authorRole: 'niks',
            createdAt: now,
          },
        ],
        updatedAt: now,
      })
    }

    if (strategy) {
      const stratPayload: Record<string, unknown> = {
        oneLineStrategy: strategy.oneLineStrategy || '',
        targetAudience: strategy.targetAudience || '',
        coreNarratives: strategy.coreNarratives || '',
        persona: strategy.persona || '',
        competitorAnalysis: strategy.competitorAnalysis || '',
      }
      initialTasks.push({
        id: 'task_strategy',
        brandId: activeBrand.id,
        stage: 'strategy',
        assignedRole: 'niks',
        title: `${brandInfo.name} — Content Strategy Deck`,
        subtitle: 'Social-only Phase 1 positioning, ICPs & voice',
        status: activeBrand.calendar?.length ? 'approved' : 'needs_review',
        currentVersion: 1,
        payload: stratPayload,
        versions: [
          {
            version: 1,
            payload: stratPayload,
            changeSummary: 'Initial NIKS strategy pitch',
            authorRole: 'niks',
            createdAt: now,
          },
        ],
        updatedAt: now,
      })
    }

    if (activeBrand.calendar?.length) {
      const twoWeeks = activeBrand.calendar.slice(0, 10)
      initialTasks.push({
        id: 'task_calendar_2w',
        brandId: activeBrand.id,
        stage: 'calendar',
        assignedRole: 'planner',
        title: `First 2-Week Social Calendar (${twoWeeks.length} posts)`,
        subtitle: 'Sequenced across your primary social platforms',
        status: 'needs_review',
        currentVersion: 1,
        payload: { posts: twoWeeks },
        versions: [
          {
            version: 1,
            payload: { posts: twoWeeks },
            changeSummary: '2-week calendar built',
            authorRole: 'planner',
            createdAt: now,
          },
        ],
        updatedAt: now,
      })

      const postTasks = spawnPostTasksFromCalendar(activeBrand.id, twoWeeks, 10).map((pt) => {
        const saved = pt.linkedPostId ? activeBrand.contentDrafts?.[pt.linkedPostId] : undefined
        if (!saved) return pt
        const enriched = {
          ...pt.payload,
          hook: saved.hooks?.[saved.approvedHookIndex ?? 0] || saved.hooks?.[0] || '',
          caption: saved.caption || '',
          hashtags: saved.hashtags || '',
          visualDirective: saved.visualDescription || '',
          generatedVisuals: saved.generatedVisuals || [],
        }
        return { ...pt, status: 'needs_review' as const, payload: enriched }
      })
      initialTasks.push(...postTasks)
    }

    if (initialTasks.length > 0) {
      setAgencyTasks(initialTasks)
      setSelectedTaskId(initialTasks.find((t) => t.status === 'needs_review')?.id || initialTasks[0].id)
    }

    if (!activeBrand.niksMessages || activeBrand.niksMessages.length === 0) {
      appendNiksMessage({
        id: `msg_welcome_${Date.now()}`,
        mode: 'normal',
        role: 'niks',
        deskLabel: cartridge.specialistTitles.niks,
        content: activeBrand.researchData && !activeBrand.researchVerified
          ? `I've finished deep research on ${brandInfo.name}. Review the Research Dossier on the right — edit anything directly or tell me what's off. Once you approve it, I'll pitch your social content strategy.`
          : strategy
            ? `Your ${cartridge.label} team is briefed and standing by. Review the active deliverable on the right — edit any line directly, send a voice note, or tell me what to sharpen.`
            : `Welcome to ${brandInfo.name}. Let's start with deep brand research so I never guess at your positioning.`,
        createdAt: now,
      })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mounted, activeBrand?.id])

  const tasks = useMemo(() => activeBrand?.agencyTasks || [], [activeBrand?.agencyTasks])
  const messages = activeBrand?.niksMessages || []
  const selectedTask = tasks.find((t) => t.id === selectedTaskId) || tasks[0] || null

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages.length, sending])

  const statuses = useMemo(() => deriveTeamStatuses(tasks, activeRole), [tasks, activeRole])

  if (!mounted) return null

  if (!activeBrand || !brandInfo) {
    return (
      <div
        className="min-h-screen flex flex-col items-center justify-center p-8 text-center space-y-4"
        style={{ backgroundColor: 'var(--studio-bg)', color: 'var(--studio-ink)' }}
      >
        <h1 className="text-2xl font-semibold tracking-tight">No active brand selected</h1>
        <p className="text-sm max-w-md" style={{ color: 'var(--studio-ink-muted)' }}>
          Start a new guided kickoff with deep research, or pick an existing brand from your workspace.
        </p>
        <div className="flex items-center gap-3">
          <button
            onClick={() => router.push('/onboarding/v2')}
            className="px-5 py-2.5 rounded-xl text-xs font-medium inline-flex items-center gap-2"
            style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-surface)' }}
          >
            Start Guided Kickoff <ArrowRight className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => router.push('/dashboard')}
            className="px-4 py-2.5 rounded-xl border text-xs font-medium"
            style={{ borderColor: 'var(--studio-border-strong)' }}
          >
            All Brands
          </button>
        </div>
      </div>
    )
  }

  // ── VOICE NOTE RECORDING (reuses existing /api/transcribe!) ──
  const toggleVoiceRecording = async () => {
    if (isRecording) {
      mediaRecorderRef.current?.stop()
      setIsRecording(false)
      return
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const recorder = new MediaRecorder(stream)
      audioChunksRef.current = []
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) audioChunksRef.current.push(e.data)
      }
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop())
        const blob = new Blob(audioChunksRef.current, { type: 'audio/webm' })
        const fd = new FormData()
        fd.append('audio', blob, 'voice-note.webm')
        try {
          const res = await fetch('/api/transcribe', { method: 'POST', body: fd })
          const json = await res.json()
          if (json?.text) {
            setInput((prev) => (prev ? `${prev} ${json.text}` : json.text))
            showToast('Voice note transcribed')
          }
        } catch {
          showToast('Could not transcribe voice note')
        }
      }
      mediaRecorderRef.current = recorder
      recorder.start()
      setIsRecording(true)
    } catch {
      showToast('Microphone permission denied')
    }
  }

  // ── SEND MESSAGE TO NIKS (NORMAL OR BLANC MODE) ──
  const handleSend = async (e?: React.FormEvent, overrideText?: string) => {
    e?.preventDefault()
    const text = (overrideText ?? input).trim()
    if (!text || sending) return
    setInput('')
    setSending(true)
    setActiveRole(blancMode ? 'niks' : selectedTask?.assignedRole || 'niks')

    appendNiksMessage({
      id: `u_${Date.now()}`,
      mode: blancMode ? 'blanc' : 'normal',
      role: 'user',
      content: text,
      linkedTaskId: selectedTask?.id ?? null,
      createdAt: new Date().toISOString(),
    })

    try {
      const res = await chatWithNiks(
        {
          brandId: activeBrand.id,
          mode: blancMode ? 'blanc' : 'normal',
          userMessage: text,
          activeTaskId: selectedTask?.id ?? null,
          activeTaskTitle: selectedTask?.title ?? null,
          activeTaskStage: selectedTask?.stage ?? null,
          activeTaskPayload: selectedTask?.payload ?? null,
          recentHistory: messages.slice(-8).map((m) => ({ role: m.role, content: m.content })),
        },
        brandInfo,
        strategy
      )

      if (!res.success || !res.data) {
        appendNiksMessage({
          id: `err_${Date.now()}`,
          mode: blancMode ? 'blanc' : 'normal',
          role: 'system',
          content: res.error || 'NIKS could not respond right now. Try again.',
          createdAt: new Date().toISOString(),
        })
        return
      }

      const data = res.data
      if (data.updatedPayload && selectedTask) {
        const revised = applyTaskRevision(selectedTask, {
          newPayload: data.updatedPayload,
          authorRole: data.delegatedTo,
          changeSummary: data.changeSummary || 'Revised from founder feedback',
          feedbackPrompt: text,
          qcReport: data.qcReport ?? null,
          nextStatus: 'needs_review',
        })
        upsertAgencyTask(revised)
        if (selectedTask.stage === 'research') {
          setResearchData(data.updatedPayload)
        }
      }

      if (data.proposedBelief) {
        pulseBrain()
      }

      appendNiksMessage({
        id: `n_${Date.now()}`,
        mode: blancMode ? 'blanc' : 'normal',
        role: 'niks',
        deskLabel: data.deskLabel,
        content: data.reply,
        linkedTaskId: selectedTask?.id ?? null,
        createdAt: new Date().toISOString(),
      })
    } finally {
      setSending(false)
      setActiveRole(null)
    }
  }

  // ── INLINE EDIT HANDLER (CLOSES LOOP 2) ──
  const handleInlineEdit = async (task: AgencyTask, field: string, before: string, after: string) => {
    const nextValue = field === 'coreProducts'
      ? after.split(/[\n,]/).map((s) => s.trim()).filter(Boolean)
      : after
    const updatedPayload = { ...task.payload, [field]: nextValue }
    const revised = applyTaskRevision(task, {
      newPayload: updatedPayload,
      authorRole: 'user',
      changeSummary: `Founder edited ${field} inline`,
      nextStatus: task.status,
    })
    upsertAgencyTask(revised)

    if (task.stage === 'research') {
      setResearchData(updatedPayload)
    }

    const signal = await recordInlineTaskEdit({
      brandId: activeBrand.id,
      taskId: task.id,
      field,
      before,
      after,
    }).catch(() => null)

    if (signal?.isSubstantialEdit) {
      pulseBrain()
      appendNiksMessage({
        id: `sys_${Date.now()}`,
        mode: 'normal',
        role: 'system',
        content: `Captured inline edit on "${task.title}" (${field}) — proposed a learning rule in Brand Brain.`,
        linkedTaskId: task.id,
        createdAt: new Date().toISOString(),
      })
    }
  }

  // ── APPROVE & CASCADE PIPELINE ──
  const handleApproveTask = async (task: AgencyTask) => {
    const approved = approveTask(task)
    upsertAgencyTask(approved)

    // 1. Research approved → Seed Reasons Graph & generate Strategy Deck
    if (task.stage === 'research') {
      setResearchVerified(true)
      setBusyTaskId(task.id)
      setActiveRole('niks')
      try {
        await commitVerifiedResearch(activeBrand.id, task.payload as unknown as BrandResearch)
        pulseBrain()

        const existingStrat = tasks.find((t) => t.stage === 'strategy')
        if (!existingStrat) {
          appendNiksMessage({
            id: `sys_s_${Date.now()}`,
            mode: 'normal',
            role: 'system',
            content: 'Verified Research locked into Brand Brain. NIKS is drafting your Social Content Strategy Deck…',
            createdAt: new Date().toISOString(),
          })
          const resp = await fetch('/api/generate-strategy', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ brandInfo, researchData: task.payload }),
          })
          const parsed = await parseStreamedResponse(resp)
          if (parsed?.success && parsed.data) {
            setStrategy(parsed.data)
            const now = new Date().toISOString()
            const stratTask: AgencyTask = {
              id: 'task_strategy',
              brandId: activeBrand.id,
              stage: 'strategy',
              assignedRole: 'niks',
              title: `${brandInfo.name} — Content Strategy Deck`,
              subtitle: 'Social-only Phase 1 positioning, ICPs & voice',
              status: 'needs_review',
              currentVersion: 1,
              payload: {
                oneLineStrategy: parsed.data.oneLineStrategy || '',
                targetAudience: parsed.data.targetAudience || '',
                coreNarratives: parsed.data.coreNarratives || '',
                persona: parsed.data.persona || '',
                competitorAnalysis: parsed.data.competitorAnalysis || '',
              },
              versions: [{ version: 1, payload: parsed.data, changeSummary: 'Drafted from verified research', authorRole: 'niks', createdAt: now }],
              updatedAt: now,
            }
            upsertAgencyTask(stratTask)
            setSelectedTaskId(stratTask.id)
            showToast('Strategy Deck ready for review')
          }
        } else {
          setSelectedTaskId(existingStrat.id)
        }
      } finally {
        setBusyTaskId(null)
        setActiveRole(null)
      }
      return
    }

    // 2. Strategy approved → Planner generates 2-Week Social Calendar
    if (task.stage === 'strategy') {
      setBusyTaskId(task.id)
      setActiveRole('planner')
      try {
        const start = new Date()
        const end = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000)
        appendNiksMessage({
          id: `sys_cal_${Date.now()}`,
          mode: 'normal',
          role: 'system',
          content: 'Strategy approved and locked into Brand Brain. Planner is sequencing your first 2-week social calendar…',
          createdAt: new Date().toISOString(),
        })

        const resp = await fetch('/api/generate-calendar', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            brandInfo,
            strategy: { ...(strategy || {}), ...task.payload },
            startDate: start.toISOString().split('T')[0],
            endDate: end.toISOString().split('T')[0],
            frequency: '3x per week',
          }),
        })
        const parsed = await parseStreamedResponse(resp)
        const posts: CalendarPost[] = Array.isArray(parsed?.data) ? parsed.data.slice(0, 10) : []
        if (posts.length > 0) {
          setCalendar(posts)
          const now = new Date().toISOString()
          const calTask: AgencyTask = {
            id: 'task_calendar_2w',
            brandId: activeBrand.id,
            stage: 'calendar',
            assignedRole: 'planner',
            title: `First 2-Week Social Calendar (${posts.length} posts)`,
            subtitle: `${start.toISOString().split('T')[0]} → ${end.toISOString().split('T')[0]}`,
            status: 'needs_review',
            currentVersion: 1,
            payload: { posts },
            versions: [{ version: 1, payload: { posts }, changeSummary: 'Planner built 2-week sprint', authorRole: 'planner', createdAt: now }],
            updatedAt: now,
          }
          upsertAgencyTask(calTask)
          setSelectedTaskId(calTask.id)
          showToast(`2-Week Calendar ready (${posts.length} posts)`)
        }
      } finally {
        setBusyTaskId(null)
        setActiveRole(null)
      }
      return
    }

    // 3. Calendar approved → Spawn Copy + Art Tasks
    if (task.stage === 'calendar') {
      const posts = (Array.isArray(task.payload?.posts) ? task.payload.posts : activeBrand.calendar || []) as CalendarPost[]
      const spawned = spawnPostTasksFromCalendar(activeBrand.id, posts, 10)
      const keep = tasks.filter((t) => t.stage !== 'copy' && t.stage !== 'visual').map((t) => (t.id === task.id ? approved : t))
      const merged = [...keep, ...spawned]
      setAgencyTasks(merged)
      if (spawned[0]) setSelectedTaskId(spawned[0].id)
      appendNiksMessage({
        id: `sys_spawn_${Date.now()}`,
        mode: 'normal',
        role: 'system',
        content: `Calendar approved. Assigned ${spawned.length} post tasks to Copywriter & Art Director.`,
        createdAt: new Date().toISOString(),
      })
      showToast(`${spawned.length} post tasks queued`)
      return
    }

    // 4. Post approved → jump to next pending task
    const nextPending = tasks.find((t) => t.id !== task.id && t.status !== 'approved')
    if (nextPending) setSelectedTaskId(nextPending.id)
    showToast('Approved!')
  }

  // ── SPECIALIST COPY + QC EXECUTION ──
  const handleGeneratePostCopy = async (task: AgencyTask) => {
    if (!strategy) return
    setBusyTaskId(task.id)
    setActiveRole('copywriter')
    try {
      const p = task.payload || {}
      const postObj: CalendarPost = {
        id: String(p.postId || task.linkedPostId || task.id),
        date: String(p.date || new Date().toISOString().split('T')[0]),
        platform: String(p.platform || 'Instagram'),
        format: (p.format as CalendarPost['format']) || 'Carousel',
        pillar: String(p.pillar || 'Brand'),
        topic: String(p.topic || task.title),
      }
      const res = await generatePostContent(brandInfo, strategy, postObj, activeBrand.toneFingerprint)
      if (res?.success && res.data) {
        setActiveRole('qc_gate')
        const nextPayload = {
          ...p,
          hook: res.data.hooks?.[0] || '',
          caption: res.data.caption || '',
          hashtags: res.data.hashtags || '',
          visualDirective: res.data.visualDescription || '',
        }
        const qc = await runTaskQCGate({ payload: nextPayload }, brandInfo, strategy)
        const revised = applyTaskRevision(task, {
          newPayload: nextPayload,
          authorRole: 'copywriter',
          changeSummary: 'Copywriter drafted post + QC verified',
          qcReport: qc,
          nextStatus: 'needs_review',
        })
        upsertAgencyTask(revised)
        saveDraft(postObj.id, res.data)
        showToast(qc.summary)
      }
    } finally {
      setBusyTaskId(null)
      setActiveRole(null)
    }
  }

  // ── SPECIALIST ART DIRECTOR + VISION QC ──
  const handleGeneratePostVisual = async (task: AgencyTask) => {
    if (!strategy) return
    setBusyTaskId(task.id)
    setActiveRole('art_director')
    try {
      const p = task.payload || {}
      const postObj: CalendarPost = {
        id: String(p.postId || task.linkedPostId || task.id),
        date: String(p.date || new Date().toISOString().split('T')[0]),
        platform: String(p.platform || 'Instagram'),
        format: (p.format as CalendarPost['format']) || 'Static',
        pillar: String(p.pillar || 'Brand'),
        topic: String(p.topic || task.title),
      }
      const draftObj = {
        hooks: [String(p.hook || '')],
        caption: String(p.caption || ''),
        visualDescription: String(p.visualDirective || task.title),
        hashtags: String(p.hashtags || ''),
        platformFields: {
          creativeHeadline: String(p.hook || task.title),
          coverSlide: String(p.hook || task.title),
          visualDirective: String(p.visualDirective || task.title),
        },
      }
      const newImages: string[] = []
      if (postObj.format === 'Carousel') {
        const res = await generateCarouselVisuals(postObj, draftObj, brandInfo, strategy, 3, 'gpt-image-2')
        if (res?.success && res.imageUrls?.length) newImages.push(...res.imageUrls)
      } else {
        const res = await generateStaticVisual(postObj, draftObj, brandInfo, strategy, 'gpt-image-2')
        if (res?.success && res.imageUrl) newImages.push(res.imageUrl)
      }
      if (newImages.length > 0) {
        setActiveRole('qc_gate')
        const nextPayload = {
          ...p,
          generatedVisuals: [...newImages, ...((Array.isArray(p.generatedVisuals) ? p.generatedVisuals : []) as string[])],
        }
        const qc = await runTaskQCGate({ payload: nextPayload }, brandInfo, strategy)
        const revised = applyTaskRevision(task, {
          newPayload: nextPayload,
          authorRole: 'art_director',
          changeSummary: `Art Director rendered ${newImages.length} visual(s) + Vision QC checked`,
          qcReport: qc,
          nextStatus: 'needs_review',
        })
        upsertAgencyTask(revised)
        showToast(qc.summary)
      }
    } finally {
      setBusyTaskId(null)
      setActiveRole(null)
    }
  }

  const handleRunQC = async (task: AgencyTask) => {
    setBusyTaskId(task.id)
    setActiveRole('qc_gate')
    try {
      const qc = await runTaskQCGate(task, brandInfo, strategy)
      upsertAgencyTask({ ...task, qcReport: qc, updatedAt: new Date().toISOString() })
      showToast(qc.summary)
    } finally {
      setBusyTaskId(null)
      setActiveRole(null)
    }
  }

  const toggleBlanc = () => {
    const next = !blancMode
    setBlancModeActive(next)
    appendNiksMessage({
      id: `blanc_${Date.now()}`,
      mode: next ? 'blanc' : 'normal',
      role: 'niks',
      deskLabel: next ? 'Blanc Mode · Brain Surgery' : cartridge.specialistTitles.niks,
      content: next
        ? 'Blanc Mode active. Production paused. Tell me straight what feels off — tone, hooks, visuals, or ICP — and we will diagnose and fix the root belief in the Brand Brain.'
        : 'Exited Blanc Mode. Back to execution with your updated Brand Brain.',
      createdAt: new Date().toISOString(),
    })
  }

  return (
    <div
      className="h-screen w-full flex overflow-hidden"
      style={{ backgroundColor: 'var(--studio-bg)', color: 'var(--studio-ink)' }}
    >
      {/* 1. SLIM LEFT TEAM BANNER */}
      <TeamBanner
        brandName={brandInfo.name}
        cartridge={cartridge}
        statuses={statuses}
        beliefCount={(brandInfo.knowledgeRules?.length || 0) + (brandInfo.aiKnowledgeBase?.length || 0)}
        brainPulsing={brainPulsing}
        blancMode={blancMode}
        onOpenBrain={() => setBrainOpen(true)}
        onToggleBlanc={toggleBlanc}
      />

      {/* 2. CENTER: SINGLE NIKS CHAT THREAD (+ INTEGRATED BLANC MODE) */}
      <main className="flex-1 min-w-0 h-full flex flex-col">
        {/* Top Context Header */}
        <header
          className="px-5 py-3 border-b flex items-center justify-between gap-3"
          style={{
            borderColor: 'var(--studio-border)',
            backgroundColor: blancMode ? 'var(--studio-blanc-bg)' : 'var(--studio-surface)',
          }}
        >
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs font-semibold">
              <span>{blancMode ? 'NIKS · Blanc Mode (Brain Surgery)' : cartridge.specialistTitles.niks}</span>
            </div>
            <div className="text-[11px] truncate" style={{ color: 'var(--studio-ink-muted)' }}>
              {selectedTask ? `Focused on: ${selectedTask.title} (v${selectedTask.currentVersion})` : 'Single point of contact for your agency team'}
            </div>
          </div>

          {blancMode && (
            <button
              onClick={toggleBlanc}
              className="shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium border"
              style={{ borderColor: 'var(--studio-blanc)', color: 'var(--studio-blanc)' }}
            >
              <ShieldAlert className="w-3.5 h-3.5" /> Exit Blanc Mode
            </button>
          )}
        </header>

        {/* Messages */}
        <div className="flex-1 overflow-y-auto px-5 py-6 space-y-5 max-w-2xl w-full mx-auto">
          {messages.map((m) => {
            if (m.role === 'system') {
              return (
                <div
                  key={m.id}
                  className="text-xs pl-3 py-0.5 border-l-2"
                  style={{ borderColor: 'var(--studio-border-strong)', color: 'var(--studio-ink-muted)' }}
                >
                  {m.content}
                </div>
              )
            }
            if (m.role === 'user') {
              return (
                <div key={m.id} className="flex justify-end">
                  <div
                    className="max-w-[85%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed"
                    style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-surface)' }}
                  >
                    {m.content}
                  </div>
                </div>
              )
            }
            return (
              <div key={m.id} className="space-y-1">
                <div className="text-[11px] font-medium" style={{ color: 'var(--studio-ink-muted)' }}>
                  {m.deskLabel || 'NIKS'}
                </div>
                <div
                  className="rounded-2xl border px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap"
                  style={{
                    backgroundColor: 'var(--studio-surface)',
                    borderColor: m.mode === 'blanc' ? 'var(--studio-blanc)' : 'var(--studio-border)',
                  }}
                >
                  {m.content}
                </div>
              </div>
            )
          })}

          {sending && (
            <div className="flex items-center gap-2 text-xs" style={{ color: 'var(--studio-ink-muted)' }}>
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>NIKS is coordinating with the team & QC Gate…</span>
            </div>
          )}
          <div ref={chatEndRef} />
        </div>

        {/* Input Composer (OpenAI / Anthropic Calm Pill) */}
        <div className="p-4 border-t" style={{ borderColor: 'var(--studio-border)', backgroundColor: 'var(--studio-surface)' }}>
          <form onSubmit={handleSend} className="max-w-2xl mx-auto flex items-center gap-2">
            <button
              type="button"
              onClick={toggleVoiceRecording}
              title={isRecording ? 'Stop voice note' : 'Record voice note'}
              className={`p-2.5 rounded-xl border transition-colors ${
                isRecording ? 'bg-rose-600 text-white border-rose-600' : ''
              }`}
              style={!isRecording ? { borderColor: 'var(--studio-border)', color: 'var(--studio-ink-muted)' } : undefined}
            >
              {isRecording ? <Square className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            </button>

            <input
              ref={inputRef}
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={
                blancMode
                  ? 'Tell NIKS exactly what feels wrong so we fix the Brand Brain…'
                  : selectedTask
                    ? `Talk to NIKS about "${selectedTask.title}"…`
                    : 'Tell NIKS what you want to work on…'
              }
              className="flex-1 rounded-xl border px-3.5 py-2.5 text-sm focus:outline-none"
              style={{
                backgroundColor: 'var(--studio-bg)',
                borderColor: 'var(--studio-border)',
                color: 'var(--studio-ink)',
              }}
            />

            <button
              type="submit"
              disabled={sending || !input.trim()}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-medium disabled:opacity-45"
              style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-surface)' }}
            >
              <Send className="w-3.5 h-3.5" /> Send
            </button>
          </form>
        </div>
      </main>

      {/* 3. RIGHT: VERSIONED REVIEW PANEL */}
      <ReviewPanel
        tasks={tasks}
        selectedTaskId={selectedTask?.id ?? null}
        busyTaskId={busyTaskId}
        onSelectTask={setSelectedTaskId}
        onInlineEdit={handleInlineEdit}
        onApproveTask={handleApproveTask}
        onRequestFeedback={(task) => {
          setSelectedTaskId(task.id)
          inputRef.current?.focus()
        }}
        onGeneratePostCopy={handleGeneratePostCopy}
        onGeneratePostVisual={handleGeneratePostVisual}
        onRunQC={handleRunQC}
      />

      {/* SLIDE-OVER BRAND BRAIN (REASONS GRAPH) */}
      <BrandBrainDrawer
        open={brainOpen}
        brandId={activeBrand.id}
        brandName={brandInfo.name}
        fallbackRules={brandInfo.aiKnowledgeBase || []}
        onClose={() => setBrainOpen(false)}
        onBeliefMutated={(flagged) => {
          if (flagged > 0) showToast(`${flagged} downstream item(s) flagged for re-check`)
        }}
      />

      {/* Subtle Toast */}
      {toast && (
        <div
          className="fixed bottom-5 right-5 z-50 px-3.5 py-2 rounded-xl border shadow-lg text-xs inline-flex items-center gap-2"
          style={{
            backgroundColor: 'var(--studio-surface)',
            borderColor: 'var(--studio-border-strong)',
          }}
        >
          <Sparkles className="w-3.5 h-3.5" />
          <span>{toast}</span>
        </div>
      )}
    </div>
  )
}
