import Anthropic from '@anthropic-ai/sdk'
import type { MessageParam, OutputConfig } from '@anthropic-ai/sdk/resources/messages'
import OpenAI from 'openai'
import { APIFY_POST_ACTORS, apifyInput, parseApifyPostRows } from '@/lib/competitors/apify'
import { formatName, postLink, type CompetitorPost } from '@/lib/competitors/data'
import { getZdrConfig } from '@/lib/zdr-provider'
import { chatFailureDetails } from './chat-failure'
import { reserveChatSpend } from './spend'
import type { ClaudeCall } from './kit-check'
import { blancPersona } from './persona'
import type { ChatRpc } from './workflow'
import { apifyCharge, apifyFinished, apifyId, apifyObject as object, apifyRead } from './apify-run'

const opus = 'claude-opus-5-5'
// More thinking takes longer. Calls without a step-specific setting keep the old 32 s limit.
const effortTimeout: Record<NonNullable<ClaudeCall['effort']>, number> = { low: 32_000, medium: 80_000, high: 140_000 }
const qwen = 'qwen3.5-397b-a17b'
const profileActor = 'apify~instagram-profile-scraper'
const profileCeiling = 150_000

type ChargeWorkspace = (amount: number) => Promise<void>
export class ClaudeUnavailable extends Error { readonly name = 'ClaudeUnavailable' }

async function releaseRejected(error: unknown, settle: (actual: number, receipt: Record<string, string | number>) => Promise<void>): Promise<never> {
  const code = error && typeof error === 'object' && 'status' in error ? error.status : null
  if (typeof code === 'number' && [400, 401, 402, 403, 404, 413, 422].includes(code)) {
    await settle(0, chatFailureDetails(error))
  }
  throw error
}
const knownCount = (value: unknown) => Number.isSafeInteger(value) && Number(value) >= 0 ? Number(value) : undefined

export function chatProviders(rpc: ChatRpc, run: { brandId: string; id: string | null }, chargeWorkspace: ChargeWorkspace) {
  async function claude(system: string, user: MessageParam['content'], stableKit?: string, max = 900, format?: OutputConfig['format'], call: ClaudeCall = {}) {
    const key = process.env.ANTHROPIC_API_KEY?.trim()
    if (!key) throw new ClaudeUnavailable('Claude is unavailable.')
    const effort = call.effort ?? 'low'
    const promptContent = typeof user === 'string' ? user : JSON.stringify(user.filter(block => block.type !== 'image'))
    const imageTokens = typeof user === 'string' ? 0 : user.filter(block => block.type === 'image').length * 1600
    // The persona leads every call; with a kit it shares the kit's cached block.
    const lead = stableKit ? blancPersona + '\n\n' + stableKit : blancPersona
    // Reserve conservatively for text, framing and reference thumbnails. Thinking counts toward max.
    const ceiling = (Buffer.byteLength(system + promptContent + lead + JSON.stringify(format ?? '')) + 512 + imageTokens) * 5 + max * 20
    await chargeWorkspace(ceiling / 1_000_000)
    const settle = await reserveChatSpend(rpc, run.brandId, run.id, { provider: 'claude', model: opus, currency: 'USD', ceiling })
    const started = Date.now()
    const client = new Anthropic({ apiKey: key, maxRetries: 0, timeout: call.timeoutMs ?? effortTimeout[effort] })
    const response = await client.messages.create({
      model: opus, max_tokens: max,
      output_config: { effort, ...(format ? { format } : {}) },
      system: [{ type: 'text', text: lead, ...(stableKit ? { cache_control: { type: 'ephemeral' as const } } : {}) }, { type: 'text', text: system }],
      messages: [{ role: 'user', content: user }],
    }).catch(async error => {
      // A failed call leaves a line too, so a stopped step shows its cause. Never the prompt or the provider's body.
      console.warn('blanc_claude_failed ' + JSON.stringify({ step: call.step ?? 'unnamed', brand: run.brandId, effort,
        ms: Date.now() - started, ...chatFailureDetails(error) }))
      if (error instanceof Anthropic.APIConnectionError || (error instanceof Anthropic.APIError
        && (error.status === 408 || error.status === 429 || (error.status ?? 0) >= 500))) {
        throw new ClaudeUnavailable('Claude is temporarily unavailable.', { cause: error })
      }
      return releaseRejected(error, settle)
    })
    const {
      input_tokens: input, output_tokens: output,
      cache_creation_input_tokens: written, cache_read_input_tokens: read,
    } = response.usage
    const actual = Math.ceil(input * 4 + output * 20 + (written ?? 0) * 5 + (read ?? 0) * 0.2)
    await settle(actual, {
      requestId: response.id, input, output, cacheWritten: written ?? 0, cacheRead: read ?? 0,
      stopReason: response.stop_reason ?? 'unknown',
    })
    // One line per call, so a month's time and cost can be read from the logs. Never the prompt.
    console.info('blanc_claude_call ' + JSON.stringify({
      step: call.step ?? 'unnamed', brand: run.brandId, effort, ms: Date.now() - started, input, output,
      cacheRead: read ?? 0, cacheWritten: written ?? 0, reservedMicros: ceiling, settledMicros: actual, stop: response.stop_reason,
    }))
    if (response.stop_reason === 'max_tokens' || response.stop_reason === 'refusal') throw Error('Claude did not finish the response.')
    return response.content.flatMap(block => block.type === 'text' ? [block.text] : []).join('\n')
  }

  async function scaleway(system: string, user: string, max = 500) {
    const configuration = getZdrConfig()
    if (!configuration || configuration.provider !== 'scaleway') throw Error('Scaleway is unavailable.')
    const ceiling = Math.ceil((Buffer.byteLength(system + user) + 512) * 0.6 + max * 3.6)
    await chargeWorkspace(ceiling / 1_000_000)
    const settle = await reserveChatSpend(rpc, run.brandId, run.id, { provider: 'scaleway', model: qwen, currency: 'EUR', ceiling })
    const client = new OpenAI({ apiKey: configuration.apiKey, baseURL: configuration.baseURL, maxRetries: 0, timeout: 18_000 })
    const response = await client.chat.completions.create({
      model: qwen, temperature: 0.2, max_tokens: max, messages: [{ role: 'system', content: system }, { role: 'user', content: '/no_think\n' + user }],
    }).catch(error => releaseRejected(error, settle))
    if (response.usage) {
      const { prompt_tokens: input, completion_tokens: output } = response.usage
      await settle(Math.ceil(input * 0.6 + output * 3.6), { requestId: response.id, input, output })
    }
    return response.choices[0]?.message?.content?.trim() ?? ''
  }

  async function readActorDataset(actorName: string, input: Record<string, unknown>, maxItems: number) {
    await chargeWorkspace(profileCeiling / 1_000_000)
    const settle = await reserveChatSpend(rpc, run.brandId, run.id, {
      provider: 'apify', model: actorName, currency: 'USD', ceiling: profileCeiling,
    })
    const opened = object(await apifyRead(
      `/actors/${actorName}/runs?waitForFinish=18&maxItems=${maxItems}&maxTotalChargeUsd=0.15&timeout=45`,
      { method: 'POST', body: JSON.stringify(input) }, 24_000,
    ).catch(error => releaseRejected(error, settle)))
    let actor = object(opened.data)
    const id = apifyId(actor.id)
    if (!id) throw Error('Apify did not return a run ID.')
    await settle.noteRun(id)
    if (!apifyFinished(actor.status) || apifyCharge(actor) === null) {
      const refreshed = await apifyRead('/actor-runs/' + id + '?waitForFinish=23', {}, 28_000).catch(() => null)
      if (refreshed) actor = object(object(refreshed).data)
    }
    const actual = apifyCharge(actor)
    if (actual !== null) await settle(actual, { requestId: id, status: String(actor.status) })
    const dataset = apifyId(actor.defaultDatasetId)
    if (actor.status !== 'SUCCEEDED' || !dataset) throw Error('Apify did not finish the account read.')
    return apifyRead(`/datasets/${dataset}/items?clean=true&limit=${maxItems}`)
  }

  async function search(queries: string[]) {
    if (!queries.length) return []
    const dataset = await readActorDataset('apify~google-search-scraper', {
      queries: queries.slice(0, 3).join('\n'), maxPagesPerQuery: 1, languageCode: 'en',
      mobileResults: false, saveHtml: false, saveHtmlToKeyValueStore: false,
    }, 3)
    return (Array.isArray(dataset) ? dataset : []).flatMap(value => {
      const row = object(value)
      const query = String(object(row.searchQuery).term ?? '')
      return (Array.isArray(row.organicResults) ? row.organicResults : []).slice(0, 6).flatMap(value => {
        const item = object(value)
        if (typeof item.url !== 'string' || !item.url.startsWith('https://')) return []
        return [{ url: item.url, title: String(item.title ?? '').slice(0, 200), description: String(item.description ?? '').slice(0, 350), query }]
      })
    })
  }

  async function publicPosts(platform: 'facebook' | 'linkedin', profile: string) {
    const input = apifyInput(platform, profile)
    if (!input) return []
    return parseApifyPostRows(platform, await readActorDataset(APIFY_POST_ACTORS[platform], input, 20))
  }

  async function instagram(handle: string) {
    const rows = await readActorDataset(profileActor, { usernames: [handle], includeRelatedProfiles: false }, 1)
    const profile = object(Array.isArray(rows) ? rows[0] : null)
    if (String(profile.username).toLowerCase() !== handle || profile.private === true) throw Error('The public profile was unavailable.')
    const posts: CompetitorPost[] = []
    for (const value of Array.isArray(profile.latestPosts) ? profile.latestPosts.slice(0, 20) : []) {
      const post = object(value)
      const permalink = postLink(String(post.url ?? ''))
      const format = formatName(post.productType === 'clips' ? 'reel' : String(post.type ?? ''))
      if (!permalink || permalink.platform !== 'instagram' || typeof post.timestamp !== 'string' || !format) continue
      posts.push({
        link: permalink.url, date: post.timestamp, format, likes: knownCount(post.likesCount),
        comments: knownCount(post.commentsCount), views: knownCount(post.videoPlayCount) ?? knownCount(post.videoViewCount),
        firstLine: typeof post.caption === 'string' ? post.caption.split('\n')[0].slice(0, 240) : undefined,
      })
    }
    const links = Array.isArray(profile.externalUrls) ? profile.externalUrls.map(value => object(value).url) : []
    const bioLink = [profile.externalUrl, ...links].find(value => typeof value === 'string' && value.trim()) as string | undefined
    const includesBio = Array.isArray(profile.externalUrls) || Object.hasOwn(profile, 'externalUrl')
    return { name: typeof profile.fullName === 'string' ? profile.fullName.slice(0, 100) : undefined,
      bio: typeof profile.biography === 'string' ? profile.biography.slice(0, 350) : undefined, followers: knownCount(profile.followersCount) ?? null, posts, bioLink: bioLink?.trim() ?? (includesBio ? null : undefined) }
  }
  return { claude, scaleway, instagram, publicPosts, search }
}
