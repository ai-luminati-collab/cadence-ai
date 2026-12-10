import Anthropic from '@anthropic-ai/sdk'
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod'
import { z } from 'zod'
import { extractWebsiteDeep } from '@/lib/jina'
import { BANNED_WORDS } from '@/lib/ideas/voice'
import type { Fact } from './reader'
import {
  basicUnderstanding,
  clean,
  goalIds,
  type Ask,
  type AskKey,
  type GoalId,
  type Option,
  type Understanding,
} from './understanding'

const MODEL = 'claude-opus-5-5'

const ask = z.object({
  prompt: z.string(),
  why: z.string(),
  options: z.array(z.string()),
})
const reading = z.object({
  name: z.string(),
  industry: z.string(),
  what: z.string(),
  who: z.string(),
  why: z.string(),
  proof: z.array(z.string()),
  voice: z.string(),
  tone: z.array(z.string()),
  sounds: z.array(z.string()),
  goal: z.object({
    prompt: z.string(),
    why: z.string(),
    options: z.array(z.object({ id: z.enum(goalIds as [GoalId, ...GoalId[]]), label: z.string() })),
  }),
  audience: ask,
  push: ask,
  proof_question: ask,
  coming: ask,
  voice_question: ask,
  never: ask,
  story: z.object({ prompt: z.string(), why: z.string() }),
  competitor: ask,
})

const SYSTEM = `You are BLANC, a social media manager who is about to take over a company's posts.
You have just read the company's website. Write down what you understood and the questions you would ask the owner in a short chat before writing their first posts.

How to write:
- Talk like a sharp person who did their homework. Plain words. No marketing language, no hype, no emojis, no exclamation marks.
- Never use these words: ${[...BANNED_WORDS, 'game-changer', 'innovative', 'revolutionize', 'synergy'].join(', ')}.
- Only say what the pages support. Never invent numbers, customers, awards or features. If you are unsure, say less.
- Fit the business. A software company gets software questions (sign-ups, demos, features, the job buyers are trying to get done). A café gets café questions. Never offer shop options like "best sellers" or "new arrivals" to a business that does not sell products.
- Use the company's real products, features, audiences and words from the pages, so the owner feels you actually read their site.

What to write:
- name: the brand name as people say it (for example "Gist", not the domain "readthegist").
- industry: 2 to 4 words.
- what, who, why: one sentence each, at most 20 words. What they do, who it is for, why people pick them.
- proof: up to 5 short claims the pages clearly support, like "Processed in Europe" or "First month free". Empty if there are none.
- voice: one sentence on how their site sounds. tone: 3 single words.
- sounds: up to 2 short lines copied exactly from the pages that show their voice. Whole sentences only, never menu or footer text.

Questions. Each prompt is one question, at most 14 words, and uses the brand name where it reads naturally. Each why is at most 12 words, says what you will do with the answer, in first person ("So I write for the people who buy."). Options are concrete for this company, at most 8 words, no full stops, 3 to 5 per question. The owner can always add their own answer, so options are suggestions, not a cage.
- goal: what the posts should achieve in the next 3 months. Give one option for each of these ids, worded for this business: more_orders (sales, sign-ups, bookings or demo calls, whichever fits), launch (launch something new), look_premium (be seen as the best at what they do), stay_consistent (post regularly without the effort), more_followers (grow an audience of the right people), other ("Something else").
- audience: 3 to 5 specific groups who would buy or use this, taken from the pages.
- push: 4 or 5 ideas for the very first posts. Each is a specific post, not a category, built on a real feature, product, use case or belief from the pages.
- proof_question: ask what they can proudly claim. Options are claims from the pages, or the kinds of proof worth asking for when the pages show none.
- coming: ask what is coming up in the next 6 weeks. Options are things likely for this kind of business, plus "Nothing planned yet".
- voice_question: ask how the posts should sound. First option: "Like our website" plus a few words on how it sounds. Then 2 or 3 options like "Like Notion: calm and clear", using real, well-known brands whose voice would suit this audience.
- never: 4 to 6 things to never do in posts that matter for this kind of business.
- story: invite the owner to say, in their own words, why the company exists or what people get wrong about it. No options.
- competitor: ask who buyers compare them with. Options are real alternatives a buyer would consider, named on the pages if possible, plus "No one in particular".`

export async function understandBrand(input: {
  url: string
  name: string
  facts: Fact[]
  signal?: AbortSignal
}): Promise<Understanding> {
  const fallback = basicUnderstanding(input.name, input.facts)
  const key = process.env.ANTHROPIC_API_KEY?.trim()
  if (!key) {
    console.warn('[understand] no Anthropic key, using the basic questions')
    return fallback
  }
  const pages = await extractWebsiteDeep(input.url, 4).catch(() => null)
  const known = input.facts
    .filter((f) => ['Name', 'Industry', 'Product', 'Account'].includes(f.type))
    .slice(0, 30)
    .map((f) => `${f.type}: ${clean(f.value, 200)}`)
  if (!pages && !known.length) return fallback
  const client = new Anthropic({ apiKey: key, maxRetries: 1, timeout: 80_000 })
  const started = Date.now()
  try {
    const response = await client.messages.parse(
      {
        model: MODEL,
        max_tokens: 12000,
        output_config: { effort: 'medium', format: zodOutputFormat(reading) },
        system: SYSTEM,
        messages: [
          {
            role: 'user',
            content: [
              `Website: ${input.url}`,
              known.length ? `What we already found:\n${known.join('\n')}` : '',
              pages ? `The pages:\n${pages.slice(0, 40000)}` : 'The pages could not be read. Work from what we found and keep it short.',
            ]
              .filter(Boolean)
              .join('\n\n'),
          },
        ],
      },
      { signal: input.signal },
    )
    const r = response.parsed_output
    console.info('[understand]', {
      ms: Date.now() - started,
      stop: response.stop_reason,
      input: response.usage.input_tokens,
      output: response.usage.output_tokens,
    })
    if (!r) return fallback
    const opts = (labels: string[]) =>
      [...new Set(labels.map((l) => clean(l, 90)).filter(Boolean))].slice(0, 6).map((label) => ({ label, value: label }))
    const goalOptions = goalIds
      .filter((id) => id !== 'other')
      .map((id) => ({ value: id, label: clean(r.goal.options.find((o) => o.id === id)?.label || '', 70) }))
      .filter((o) => o.label)
    const name = clean(r.name, 60) || input.name
    // A blank prompt or a near-empty list falls back to the plain version of that one question.
    const merge = (key: AskKey, a: { prompt: string; why: string }, options: Option[]): Ask => ({
      prompt: clean(a.prompt, 200) || fallback.asks[key].prompt,
      why: clean(a.why, 140) || fallback.asks[key].why,
      options: key === 'story' ? [] : options.length >= 2 ? options : fallback.asks[key].options,
    })
    return {
      source: 'claude',
      name,
      industry: clean(r.industry, 60),
      what: clean(r.what, 200),
      who: clean(r.who, 200),
      why: clean(r.why, 200),
      proof: r.proof.map((p) => clean(p, 90)).filter(Boolean).slice(0, 5),
      voice: clean(r.voice, 200),
      tone: r.tone.map((t) => clean(t, 24)).filter(Boolean).slice(0, 3),
      sounds: r.sounds.map((s) => clean(s, 200)).filter(Boolean).slice(0, 2),
      asks: {
        goal: merge('goal', r.goal, goalOptions.length >= 3 ? goalOptions : []),
        audience: merge('audience', r.audience, opts(r.audience.options)),
        push: merge('push', r.push, opts(r.push.options)),
        proof: merge('proof', r.proof_question, opts(r.proof_question.options)),
        coming: merge('coming', r.coming, opts(r.coming.options)),
        voice: merge('voice', r.voice_question, opts(r.voice_question.options)),
        never: merge('never', r.never, opts(r.never.options)),
        story: merge('story', r.story, []),
        competitor: merge('competitor', r.competitor, opts(r.competitor.options)),
      },
    }
  } catch (e) {
    console.error('[understand] Claude failed, using the basic questions', {
      ms: Date.now() - started,
      error: e instanceof Error ? e.message.slice(0, 200) : String(e),
    })
    return fallback
  }
}
