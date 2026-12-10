import type { OwnerQuestion, BrandPlan, PostRequest, PostFormat, Platform } from '@/lib/v1/contract'
import type { Fact } from './reader'
import { goals } from './model'

export type Answers = Partial<Record<Key, string[]>>
export type Key = 'goal' | 'push' | 'never' | 'story' | 'competitor' | 'conflict'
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
export function question(brandId: string, key: Key, facts: Fact[]): OwnerQuestion {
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
        prompt: "Tell me about your place like you'd tell a friend. 30 seconds.",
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
export function makeBrief(
  brandId: string,
  platform: Platform,
  format: PostFormat,
  facts: Fact[],
  a: Answers,
): PostRequest {
  const chosen = facts.filter((f) => f.type === 'Product' && a.push?.includes(f.value.split(' · ')[0]))
  const topic = a.push?.join(', ') || facts.find((f) => f.type === 'Name')?.value || 'Meet the team'
  const sample = a.story?.[0] || facts.find((f) => f.type === 'Voice' || f.type === 'Caption')?.value
  const goal = goals[a.goal?.[0] as BrandPlan['goal']]
  const angle = [
    goal,
    a.conflict?.join(' '),
    format === 'static' ? 'One detail' : format === 'carousel' ? 'A short guide' : 'A look behind the scenes',
    sample && 'Voice sample: ' + sample,
  ]
    .filter(Boolean)
    .join('. ')
  return {
    brandId,
    format,
    platform,
    source: 'onboarding',
    lane: 'now',
    brief: { topic, angle, avoid: a.never, productIds: chosen.flatMap((f) => (f.productId ? [f.productId] : [])) },
  }
}
