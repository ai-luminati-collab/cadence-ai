// Server-side recipe reader: one vision call turns a post picture into a design recipe.
// Used for a brand's own past posts and for pictures an owner uploads as "make it like this".
// The picture goes to the vision model only; it never reaches the image model.
import { createHash } from 'node:crypto'
import OpenAI from 'openai'
import { reserveAutomaticModelCall } from './agents/ai-budget'
import { getZdrConfig, stripReasoningTags } from './zdr-provider'
import { parseRecipeReply, RECIPE_READER_PROMPT, type DesignRecipe } from './design-recipe'

const DEFAULT_VISION_MODEL = 'mistral-small-3.2-24b-instruct-2506'
const cache = new Map<string, DesignRecipe>()

const usable = (url: string) =>
  /^https:\/\//i.test(url) ? !/\.svg(\?|$)/i.test(url) : /^data:image\/(png|jpe?g|webp);base64,/i.test(url)

/** Reads one picture into a recipe. Null when the picture cannot be read or the answer is too thin to learn from. */
export async function readDesignRecipe(url: string): Promise<DesignRecipe | null> {
  if (typeof url !== 'string' || !usable(url)) return null
  const key = createHash('sha256').update(url).digest('hex')
  const known = cache.get(key)
  if (known) return known
  const cfg = getZdrConfig()
  if (!cfg) return null
  try {
    const model = process.env.SCALEWAY_VISION_MODEL?.trim() || DEFAULT_VISION_MODEL
    await reserveAutomaticModelCall(cfg.provider, model, 16_384, 700)
    const client = new OpenAI({ apiKey: cfg.apiKey, baseURL: cfg.baseURL, timeout: 30_000, maxRetries: 0 })
    const res = await client.chat.completions.create({
      model,
      max_tokens: 700,
      temperature: 0,
      messages: [{ role: 'user', content: [
        { type: 'text', text: RECIPE_READER_PROMPT },
        { type: 'image_url', image_url: { url } },
      ] }],
    })
    const recipe = parseRecipeReply(stripReasoningTags(res.choices[0]?.message?.content || ''))
    if (recipe) cache.set(key, recipe)
    return recipe
  } catch {
    return null
  }
}
