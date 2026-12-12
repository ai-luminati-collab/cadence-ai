import type { OwnerQuestion, PostRequest, PostFormat, Platform } from '@/lib/v1/contract'
import type { Fact } from './reader'
import { goals } from './model'
import { clean, labelFor, type AskKey, type Understanding } from './understanding'

export type Answers = Partial<Record<Key, string[]>>
export type Key = AskKey | 'conflict'
type Template = 'goal' | 'push' | 'never' | 'story' | 'competitor' | 'conflict'
export function conflict(facts: Fact[]) {
  const site = facts
    .filter((f) => f.type === 'Voice')
    .map((f) => f.value)
    .join(' ')
  const captions = facts.filter((f) => f.type === 'Caption').map((f) => f.value)
  if (!site || captions.length < 5) return
  const most = (test: RegExp) => captions.filter((c) => test.test(c)).length >= captions.length * 0.8
  const craft = /handmade|handcrafted|made by hand|artisan/i
  const deals = /\d+\s*%\s*off|buy one.*get one|half price|flash sale/i
  const offices = /office catering|corporate lunches|business catering/i
  const student = /student (meal|lunch|deal|special)|campus lunch/i
  if (craft.test(site) && !deals.test(site) && most(deals) && !most(craft))
    return {
      prompt:
        'Your website talks about craft. Your recent posts are mostly discounts. Which should your posts lead with?',
      options: ['Craft', 'Discounts'],
    }
  if (offices.test(site) && !student.test(site) && most(student) && !most(offices))
    return {
      prompt: 'Your site talks to offices. Your posts talk to students. Who should I write for?',
      options: ['Offices', 'Students'],
    }
  if (
    /\b(the|your|our|with|from|and|for)\b/i.test(site) &&
    site.length > 70 &&
    !/\p{Script=Devanagari}/u.test(site) &&
    most(/(?:^|\s)(?:है|हैं|आप|हम|और|का|के|की|लिए|से|में)(?:\s|[।,.?]|$)/u)
  )
    return {
      prompt: 'Your site is in English and your posts are in Hindi. Which should I write in?',
      options: ['English', 'Hindi', 'Both'],
    }
}
const chips = (labels: string[]) => labels.map((label) => ({ label, value: label }))
export function question(brandId: string, key: Template, facts: Fact[]): OwnerQuestion {
  const base: OwnerQuestion = {
    brandId,
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
    source: 'onboarding',
    kind: 'question',
    status: 'open',
    multi: false,
    allowText: false,
    allowVoice: false,
    prompt: '',
    answers: [],
  }
  switch (key) {
    case 'goal':
      return {
        ...base,
        prompt: 'What should your posts do for you in the next 3 months?',
        answers: Object.entries(goals)
          .slice(0, 5)
          .map(([value, label]) => ({ value, label })),
        savesTo: { plan: 'goal' },
      }
    case 'push': {
      const products = [
        ...new Map(
          facts
            .filter((f) => f.type === 'Product')
            .sort((a, b) => Number(!!a.image) - Number(!!b.image))
            .map((f) => [f.value.split(' · ')[0], f]),
        ).values(),
      ].slice(0, 6)
      const photos = facts.filter((f) => f.type === 'Caption' && f.image).slice(0, 6)
      return {
        ...base,
        prompt: 'What should I put first?',
        multi: true,
        allowText: true,
        answers: products.length
          ? products.map((f) => ({ value: f.value.split(' · ')[0], label: f.value, imageUrl: f.image }))
          : photos.length
            ? photos.map((f) => ({ label: f.value.slice(0, 70), value: f.value.slice(0, 70), imageUrl: f.image }))
            : chips(['Best sellers', 'New arrivals', 'How we work']),
        savesTo: { plan: 'pushProducts' },
      }
    }
    case 'never':
      return {
        ...base,
        prompt: 'Anything I should never do?',
        multi: true,
        answers: chips([
          'Talk discounts',
          'Show prices',
          'Use emojis',
          'Do memes',
          'Mention competitors',
          'Show staff faces',
        ]),
        allowText: true,
        savesTo: { belief: { kind: 'rule', polarity: 'avoid' } },
      }
    case 'story': {
      const lines = facts
        .filter((f) => f.type === 'Voice' || f.type === 'Caption')
        .map((f) => f.value)
        .slice(0, 2)
      return {
        ...base,
        prompt: 'In your own words, what should people know about you?',
        answers: chips(lines.length ? lines : ['We’re all about the details.', 'We like to keep things simple.']),
        allowText: true,
        allowVoice: true,
        savesTo: { belief: { kind: 'fact', polarity: 'neutral' } },
      }
    }
    case 'competitor':
      return {
        ...base,
        prompt: 'Who do you lose customers to?',
        answers: chips(['Local shops', 'Online stores', 'No one in particular']),
        allowText: true,
        savesTo: { belief: { kind: 'audience_trait', polarity: 'neutral' } },
      }
    case 'conflict': {
      const split = conflict(facts)
      if (!split) throw Error('No disagreement')
      return {
        ...base,
        prompt: split.prompt,
        answers: chips(split.options),
        savesTo: { belief: { kind: 'rule', polarity: 'do' } },
      }
    }
  }
}
const slot: Record<PostFormat, number> = { static: 0, carousel: 1, reel: 2, text: 0 }

/** Sample posts go on the next free-looking days (tomorrow, then every other day), never all on today. */
export function sampleDate(index: number, now = new Date()) {
  const d = new Date(now)
  d.setDate(d.getDate() + 1 + index * 2)
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-')
}

/**
 * The brief for one of the first three posts. It is built from what the owner chose and what Claude read,
 * in plain words. Question text never ends up in a post.
 */
export function makeBrief(
  brandId: string,
  platform: Platform,
  format: PostFormat,
  facts: Fact[],
  a: Answers,
  u?: Understanding,
): PostRequest {
  const i = slot[format] ?? 0
  const ideas = [...new Set([...(a.push || []), ...(u?.asks.push.options.map((o) => o.label) || [])])]
  const name = u?.name || facts.find((f) => f.type === 'Name')?.value
  const topic = clean(ideas[i] || ideas[0] || name || 'Meet the team', 200)
  const productName = (f: Fact) => f.value.split(' · ')[0]
  const chosen = facts.filter(
    (f) => f.type === 'Product' && [topic, ...(a.push || [])].some((t) => t === productName(f) || t.includes(productName(f))),
  )
  const audience = labelFor(u, 'audience', a.audience).join(', ') || u?.who
  const goal = labelFor(u, 'goal', a.goal)[0]
  const voice = labelFor(u, 'voice', a.voice)[0] || u?.voice
  const proof = labelFor(u, 'proof', a.proof).slice(0, 2)
  const sample = a.story?.[0] || u?.sounds[0] || facts.find((f) => f.type === 'Voice')?.value
  const angle = [
    audience && 'For ' + audience,
    goal && 'Goal: ' + goal,
    a.conflict?.join(' '),
    format === 'static' ? 'One clear point' : format === 'carousel' ? 'A short guide, one idea per slide' : 'A look behind the scenes',
    voice && 'Sound: ' + voice,
    sample && 'In the owner’s words: ' + clean(sample, 300),
  ]
    .filter(Boolean)
    .join('. ')
  return {
    brandId,
    format,
    platform,
    source: 'onboarding',
    lane: 'now',
    scheduledFor: sampleDate(i),
    brief: {
      topic,
      angle,
      avoid: a.never,
      ...(proof.length ? { mustUse: proof } : {}),
      productIds: chosen.flatMap((f) => (f.productId ? [f.productId] : [])),
    },
  }
}
