// The art director: turns a post into one shootable scene before any picture is made.
// It works from BLANC's graphic design skills (src/knowledge-base/design-skills) and the brand's style patterns.
import fs from 'fs'
import path from 'path'
import { callZdrChat } from './zdr-provider'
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

const SCENE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['thinking', 'approach', 'subject', 'action', 'place', 'proofDetail', 'composition', 'textSpace', 'camera', 'light', 'colour', 'mood', 'avoid'],
  properties: {
    thinking: { type: 'string' }, approach: { type: 'string' },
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
  stylePatterns?: string
  palette?: string[]
  productPhoto?: boolean
}): string {
  const { post } = params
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
    post.caption ? `Caption: ${post.caption.slice(0, 900)}` : '',
    params.palette?.length ? `Brand colours: ${params.palette.slice(0, 4).join(', ')}` : '',
    params.stylePatterns ? `Brand style patterns (take the feel, never copy): ${params.stylePatterns}` : '',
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
  const scene: SceneBrief = {
    thinking: text('thinking'), approach: text('approach'),
    subject: text('subject'), action: text('action'), place: text('place'), proofDetail: text('proofDetail'),
    composition: text('composition'), textSpace: text('textSpace'), camera: text('camera'), light: text('light'),
    colour: text('colour'), mood: text('mood'),
    avoid: Array.isArray(data.avoid) ? data.avoid.filter((item): item is string => typeof item === 'string' && Boolean(item.trim())).slice(0, 6) : [],
  }
  return sceneBriefText(scene) ? scene : null
}

/** One scene per post. Null on any failure: a picture is still made from the plain prompt. */
export async function directScene(params: Parameters<typeof sceneRequest>[0]): Promise<SceneBrief | null> {
  const skills = designSkills()
  if (!skills || !params.post.topic?.trim()) return null
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), SCENE_TIMEOUT_MS) })
  try {
    return await Promise.race([late, writeScene(params, skills)])
  } finally {
    clearTimeout(timer)
  }
}

// The picture itself needs most of the time budget, so the scene gets a short window.
const SCENE_TIMEOUT_MS = 25_000

async function writeScene(params: Parameters<typeof sceneRequest>[0], skills: string): Promise<SceneBrief | null> {
  try {
    const res = await callZdrChat({
      job: 'art_director',
      system: `You are BLANC's art director. Before any picture is made, you think about the post and decide what the picture shows.\n\n${DESIGN_JUDGEMENT}\n\n${skills}`,
      user: sceneRequest(params),
      jsonSchema: SCENE_SCHEMA as unknown as Record<string, unknown>,
      maxTokens: 1400,
      temperature: 0.7,
    })
    return parseScene(res.text)
  } catch {
    return null
  }
}
