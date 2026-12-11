// The art director: turns a post into one shootable scene before any picture is made.
// It works from BLANC's graphic design skills (src/knowledge-base/design-skills) and the brand's style patterns.
import { describeProfile, recordSceneDiagnostics, type ImageProfile, type PictureLayout } from './image-profile'
import { formatBrandKitForAgent } from './brand-kit'
import { formatReferenceExamples, matchReferenceExamples, type ReferenceLibraryEntry } from './reference-library'
import type { BrandVisualKit } from '@/stores/brand'
import fs from 'fs'
import path from 'path'
import type { callZdrChat } from './zdr-provider'
import { isScreenProductBrand, sceneBriefText, type SceneBrief } from './fal-visual-router'

const SKILLS_DIR = path.join(process.cwd(), 'src', 'knowledge-base', 'design-skills')
let skillsText: string | null = null

/** All design skills, in file order. Read once per server instance. */
export function designSkills(): string {
  if (skillsText !== null) return skillsText
  try {
    skillsText = fs.readdirSync(SKILLS_DIR).filter(name => name.endsWith('.md')).sort()
      .map(name => fs.readFileSync(path.join(SKILLS_DIR, name), 'utf-8').trim()).join('\n\n---\n\n')
  } catch {
    skillsText = ''
  }
  return skillsText
}

/** One design skill by its file number, e.g. '05'. Empty when missing. */
export function designSkill(number: string): string {
  try {
    const name = fs.readdirSync(SKILLS_DIR).find(file => file.startsWith(`${number}-`) && file.endsWith('.md'))
    return name ? fs.readFileSync(path.join(SKILLS_DIR, name), 'utf-8').trim() : ''
  } catch {
    return ''
  }
}

export interface ScenePost {
  platform?: string
  format?: string
  topic: string
  slides?: { headline: string; body?: string }[]
  caption?: string
  headline?: string
  concept?: string
  pillar?: string
}

/** Shared by every place that designs a picture: the skills inform judgement, they do not replace it. */
export const DESIGN_JUDGEMENT = `These skills are a senior designer's judgement, not a checklist to apply the same way every time.
Think first, about THIS brand and THIS post: who will see it, what they should feel in the first second, what would make them stop scrolling, and what the brand's own pictures already feel like.
Then decide the approach that serves this post best. Two posts from the same brand should not look like copies of each other.
Use a guideline when it helps this post; break it when the post is better for it, and say why in your thinking.`

const layouts: PictureLayout[] = ['top-left', 'bottom-band', 'split', 'big-number', 'quote']
const SCENE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['thinking', 'copyIdea', 'connection', 'layout', 'approach', 'subject', 'action', 'place', 'proofDetail', 'composition', 'textSpace', 'camera', 'light', 'colour', 'mood', 'avoid'],
  properties: {
    thinking: { type: 'string' }, copyIdea: { type: 'string' }, connection: { type: 'string' },
    layout: { type: 'string', enum: layouts }, approach: { type: 'string' },
    subject: { type: 'string' }, action: { type: 'string' }, place: { type: 'string' }, proofDetail: { type: 'string' },
    composition: { type: 'string' }, textSpace: { type: 'string' }, camera: { type: 'string' }, light: { type: 'string' },
    colour: { type: 'string' }, mood: { type: 'string' }, avoid: { type: 'array', items: { type: 'string' } },
  },
} as const

export function sceneRequest(params: {
  brandName: string
  industry: string
  post: ScenePost
  aspect?: string
  imageProfile?: ImageProfile
  visualKit?: BrandVisualKit | null
  stylePatterns?: string
  palette?: string[]
  productPhoto?: boolean
  referenceExamples?: ReferenceLibraryEntry[]
}): string {
  const { post } = params
  const kitSummary = formatBrandKitForAgent(params.visualKit, { scope: 'art' })
  const examples = params.referenceExamples ?? matchReferenceExamples({
    industry: params.industry,
    format: post.format,
    platform: post.platform,
    feel: params.imageProfile?.feel,
    stylePatterns: params.stylePatterns,
    productPhoto: params.productPhoto,
    limit: 4,
  })
  const formattedExamples = formatReferenceExamples(examples)
  return [
    `Brand: ${params.brandName}. What it sells: ${params.industry}.`,
    isScreenProductBrand(params.industry)
      ? 'This is an app or software brand: show the life around the product, never its screen.'
      : params.productPhoto ? 'A real photo of the product is attached to the picture model, so the product will appear exactly as it is. Decide how it best serves this post: in use, in its natural place, as the hero, or as a detail.' : '',
    `Post: ${post.platform || 'Instagram'} ${post.format || 'Static'}, ${params.aspect || '4:5'} picture.`,
    `Topic: ${post.topic}`,
    post.headline ? `Headline that will sit on the picture: ${post.headline}` : '',
    post.concept ? `Idea: ${post.concept}` : '',
    post.pillar ? `Theme: ${post.pillar}` : '',
    post.caption ? `Caption: ${post.caption}` : '',
    ...(post.slides || []).map((s, i) => `Slide ${i + 1}: ${s.headline} — ${s.body || ''}`),
    params.imageProfile ? 'Brand image profile: ' + describeProfile(params.imageProfile) : '',
    kitSummary ? `Brand kit:\n${kitSummary}` : '',
    'After thinking, give copyIdea (the one idea the picture must show in a sentence), then connection (how the scene makes that idea visible at a glance).',
    'Choose layout for this post. Match textSpace to it: top-left, bottom third for bottom-band, left or right half for split. Use big-number only for a leading figure or quote for quoted words. Avoid repeating recent compositions.',
    'Reject a person at a laptop, handshake or stock smile unless the post is literally about that moment.',
    params.palette?.length ? `Brand colours: ${params.palette.slice(0, 4).join(', ')}` : '',
    params.stylePatterns ? `Brand style patterns (take the feel, never copy): ${params.stylePatterns}` : '',
    formattedExamples ? `Curated reference examples from BLANC's library (study the craft, framing, light and scroll-stop; never copy any single reference):\n${formattedExamples}` : '',
    'thinking: 2 to 4 sentences on who sees this, what they should feel, what will stop the scroll, and why your approach fits this post.',
    'approach: the kind of picture you chose, in a few words (for example a real moment, product in use, product hero, detail close-up, flat lay, a place or atmosphere, or something better).',
    'Then ONE scene a photographer could shoot in an afternoon, one short phrase per field. avoid: up to 6 things specific to this scene that would make it look fake or off-brand.',
  ].filter(Boolean).join('\n')
}

/** Parses and sanity-checks the art director's reply. Null when unusable, so the caller falls back to the plain prompt. */
export function parseScene(raw: string): SceneBrief | null {
  const start = raw.indexOf('{'), end = raw.lastIndexOf('}')
  if (start < 0 || end <= start) return null
  let data: Record<string, unknown>
  try { data = JSON.parse(raw.slice(start, end + 1)) } catch { return null }
  const text = (key: string) => typeof data[key] === 'string' ? (data[key] as string).trim() : ''
  const layout = text('layout') as PictureLayout
  if (!layouts.includes(layout) || !text('copyIdea') || !text('connection') || !text('textSpace') || !text('thinking')) return null
  const scene: SceneBrief = {
    copyIdea: text('copyIdea'), connection: text('connection'), layout,
    thinking: text('thinking'), approach: text('approach'),
    subject: text('subject'), action: text('action'), place: text('place'), proofDetail: text('proofDetail'),
    composition: text('composition'), textSpace: text('textSpace'), camera: text('camera'), light: text('light'),
    colour: text('colour'), mood: text('mood'),
    avoid: Array.isArray(data.avoid) ? data.avoid.filter((item): item is string => typeof item === 'string' && Boolean(item.trim())).slice(0, 6) : [],
  }
  return sceneBriefText(scene) ? scene : null
}

/** Reads legacy scene outputs in tests. Production photo planning is in the still-picture entry point. */
export async function directScene(params: Parameters<typeof sceneRequest>[0], chat?: typeof callZdrChat): Promise<SceneBrief | null> {
  const skills = designSkills()
  if (!chat || !skills || !params.post.topic?.trim()) return null
  const startedAt = Date.now()
  const controller = new AbortController()
  const state: {
    best: SceneBrief | null
    criticCopy?: number
    criticBrand?: number
    criticNote?: string
    rewritten: boolean
    timedOut: boolean
  } = { best: null, rewritten: false, timedOut: false }
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<SceneBrief | null>(resolve => {
    timer = setTimeout(() => {
      state.timedOut = true
      controller.abort()
      resolve(state.best)
    }, SCENE_TIMEOUT_MS)
  })
  try {
    const result = await Promise.race([late, writeScene(params, skills, chat, controller.signal, state)])
    const elapsedMs = Date.now() - startedAt
    if (result) {
      recordSceneDiagnostics(result, {
        criticCopy: state.criticCopy,
        criticBrand: state.criticBrand,
        criticNote: state.criticNote,
        rewritten: state.rewritten,
        elapsedMs,
        timedOut: state.timedOut,
      })
    }
    if (process.env.NODE_ENV !== 'test') {
      console.info('[BLANC:art-director]', JSON.stringify({
        platform: params.post.platform || '',
        format: params.post.format || '',
        elapsedMs,
        timedOut: state.timedOut,
        ok: Boolean(result),
        rewritten: state.rewritten,
        layout: result?.layout || null,
        approach: result?.approach || '',
        thinking: result?.thinking || '',
        copyIdea: result?.copyIdea || '',
        connection: result?.connection || '',
        textSpace: result?.textSpace || '',
        critic: state.criticCopy !== undefined ? { copy: state.criticCopy, brand: state.criticBrand, note: state.criticNote || '' } : null,
      }))
    }
    return result
  } finally {
    controller.abort()
    clearTimeout(timer)
  }
}

// Enough room for plan (28s primary + fast low-reasoning fallback) + critic + optional rewrite without dropping a valid scene.
const SCENE_TIMEOUT_MS = 50_000


function generic(scene: SceneBrief, post: ScenePost) {
  const copy = [post.headline, post.caption, post.topic, ...post.slides?.map(s => s.headline + ' ' + s.body) || []].join(' ')
  return [/\b(?:person|man|woman|worker|professional|someone)\b.{0,45}\b(?:at|using|on|facing) (?:a |the |their |his |her )?(?:laptop|computer)\b/i,
    /handshake|shaking hands/i, /stock smile|smiling (?:at|into) (?:the )?camera/i]
    .some(pattern => pattern.test(scene.subject + ' ' + scene.action) && !pattern.test(copy))
}

async function writeScene(
  params: Parameters<typeof sceneRequest>[0],
  skills: string,
  chat: typeof callZdrChat,
  signal: AbortSignal,
  state: {
    best: SceneBrief | null
    criticCopy?: number
    criticBrand?: number
    criticNote?: string
    rewritten: boolean
    timedOut: boolean
  },
) {
  const request = sceneRequest(params)
  const plan = async (note = '') => {
    if (signal.aborted) return null
    const res = await chat({
      job: 'art_director', signal,
      system: `You are BLANC's art director. Decide what the picture shows.\n${DESIGN_JUDGEMENT}\n${skills}`,
      user: request + note, jsonSchema: SCENE_SCHEMA as unknown as Record<string, unknown>, maxTokens: 1400, temperature: 0.7,
    })
    return parseScene(res.text)
  }
  const first = await plan().catch(() => null)
  if (!first || signal.aborted) return null
  const stock = generic(first, params.post)
  if (!stock) state.best = first
  let note = stock ? 'Replace the generic subject with visible proof of the headline.' : ''
  try {
    const result = await chat({
      job: 'art_director', signal, temperature: 0, maxTokens: 350,
      system: 'Think first. Score 1 to 5 separately: does the picture say what the headline says (copy), and is it this brand (brand)? Give one actionable note. Never suggest drawing text, letters, logos, brand names, UI cards, summary cards, or printed product cards inside the picture.',
      user: request + '\nProposed scene: ' + JSON.stringify(first),
      jsonSchema: { type: 'object', additionalProperties: false, required: ['thinking', 'copy', 'brand', 'note'],
        properties: { thinking: { type: 'string' }, copy: { type: 'integer', minimum: 1, maximum: 5 },
          brand: { type: 'integer', minimum: 1, maximum: 5 }, note: { type: 'string' } } },
    })
    const score = JSON.parse(result.text)
    state.criticCopy = Number(score.copy)
    state.criticBrand = Number(score.brand)
    state.criticNote = typeof score.note === 'string' ? score.note.trim() : ''
    if (Math.min(score.copy, score.brand) < 4) note += ' ' + (score.note || 'Make the idea and brand more specific.')
  } catch { /* A missing critic must never approve a known stock scene. */ }
  if (!note) return first
  if (signal.aborted) return state.best
  const revised = await plan('\nPrevious scene: ' + JSON.stringify(first) + '\nRewrite once. Critic: ' + note).catch(() => null)
  if (revised && !generic(revised, params.post)) {
    state.rewritten = true
    state.best = revised
    return revised
  }
  return state.best
}
