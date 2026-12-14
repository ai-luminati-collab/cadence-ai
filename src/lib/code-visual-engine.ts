import Anthropic from '@anthropic-ai/sdk'
import type { MessageParam } from '@anthropic-ai/sdk/resources/messages'
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod'
import type { z } from 'zod'
import { reserveTextCall } from './billing/ai-usage'
import { getAdmin } from './server/admin'
import type { ClaudeCall } from './brand-chat/kit-check'

export { ARTBOARD_DIMENSIONS, sanitizeArtboardHtml, type ArtboardAspect } from './code-visual-utils'

const model = 'claude-opus-5-5'

export async function authorPictureCode<T extends z.ZodType>(
  brandId: string, system: string, input: MessageParam['content'], stableKit: string, schema: T, maxTokens = 4000,
  call?: ClaudeCall,
): Promise<z.infer<T>> {
  const format = zodOutputFormat(schema)
  let response: string
  if (brandId.startsWith('brand_chat_')) {
    const db = getAdmin()
    if (!db) throw new Error('The picture budget could not be checked.')
    const { chatRpc, reserveBrandChatWorkspace } = await import('./brand-chat/production')
    const { chatProviders } = await import('./brand-chat/providers')
    const { claude } = chatProviders(chatRpc(db), { brandId, id: null }, amount => reserveBrandChatWorkspace(db, brandId, amount))
    response = await claude(system, input, stableKit, maxTokens, format, call)
  } else {
    const apiKey = process.env.ANTHROPIC_API_KEY?.trim()
    if (!apiKey) throw new Error('Claude is temporarily unavailable.')
    await reserveTextCall('claude', model, Buffer.byteLength(JSON.stringify([input, system, stableKit, format])), maxTokens)
    const client = new Anthropic({ apiKey, maxRetries: 0, timeout: call?.timeoutMs ?? 32_000 })
    const result = await client.messages.create({
      model, max_tokens: maxTokens, output_config: { effort: call?.effort ?? 'low', format },
      system: [
        { type: 'text', text: stableKit, cache_control: { type: 'ephemeral' } },
        { type: 'text', text: system },
      ],
      messages: [{ role: 'user', content: input }],
    })
    if (result.stop_reason === 'max_tokens' || result.stop_reason === 'refusal') throw new Error('Claude did not finish the picture.')
    response = result.content.flatMap(block => block.type === 'text' ? [block.text] : []).join('\n')
  }
  return schema.parse(JSON.parse(response))
}
