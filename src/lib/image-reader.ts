import OpenAI from 'openai'
import { reserveAutomaticModelCall } from './agents/ai-budget'
import { getZdrConfig, stripReasoningTags } from './zdr-provider'

const DEFAULT_VISION_MODEL = 'mistral-small-3.2-24b-instruct-2506'

/** Read the words inside an AI-made image with the open-weight vision model. */
export async function readImageText(url: string): Promise<{ ok: true; text: string } | { ok: false }> {
  const cfg = getZdrConfig()
  if (!cfg || !/^(?:https:\/\/|data:image\/jpeg;base64,)/i.test(url)) return { ok: false }
  try {
    const model = process.env.SCALEWAY_VISION_MODEL?.trim() || DEFAULT_VISION_MODEL
    await reserveAutomaticModelCall(cfg.provider, model, 16_384, 400)
    const client = new OpenAI({ apiKey: cfg.apiKey, baseURL: cfg.baseURL, timeout: 20_000, maxRetries: 0 })
    const res = await client.chat.completions.create({
      model,
      max_tokens: 400,
      temperature: 0,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: 'Copy out every word and number visible in this image, exactly as written. If there is no text, reply NONE.' },
            { type: 'image_url', image_url: { url } },
          ],
        },
      ],
    })
    const text = stripReasoningTags(res.choices[0]?.message?.content || '').trim()
    if (!text || res.choices[0]?.finish_reason === 'length') return { ok: false }
    return { ok: true, text: /^none\.?$/i.test(text) ? '' : text.slice(0, 1200) }
  } catch {
    return { ok: false }
  }
}
