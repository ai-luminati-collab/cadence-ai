import { z } from 'zod'
import type { Offer } from './catalog'

export const accuracyOutput = z.object({ complete: z.boolean(), visibleText: z.array(z.string()).optional(),
  matches: z.array(z.object({ index: z.number().int().nonnegative(), observed: z.string(), matches: z.boolean(), issue: z.string().optional() })),
  issue: z.string().optional() })
type Accuracy = z.infer<typeof accuracyOutput>

// Exact details (label text, numbers) are checked in code against everything the model transcribed from the new image,
// so a model that merges rows or says "matches" cannot pass a wrong label. "SPF 50" must appear as a whole token run.
const squash = (value: string) => value.normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase()
const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const containsExact = (texts: string[], value: string) => {
  const target = squash(value)
  if (!target) return false
  // Boundaries are spaces or quoting punctuation only, so "SPF 500" and "PA+++++" do not pass for "SPF 50" and "PA++++".
  const pattern = new RegExp(`(?:^|[\\s"'“”‘’,;:()\\[\\]|/])${escape(target)}(?:$|[\\s"'“”‘’,;:.!?()\\[\\]|/])`, 'u')
  return texts.some(text => pattern.test(squash(text)))
}

export function compareSceneDetails(details: Offer['detailList'], verdict: Accuracy): string | null {
  if (!verdict.complete) return verdict.issue || 'The product or a required detail was obscured.'
  const texts = [...(verdict.visibleText || []), ...verdict.matches.map(item => item.observed)]
  for (const [index, detail] of details.entries()) {
    const rows = verdict.matches.filter(item => item.index === index)
    if (detail.exact) {
      if (!containsExact(texts, detail.value)) {
        const seen = rows[0]?.observed || (verdict.visibleText || []).join(' | ') || 'an unreadable detail'
        return `${detail.feature} should read ${detail.value}. Observed ${seen}.`.slice(0, 500)
      }
      continue
    }
    if (rows.length !== 1 || !rows[0].matches || !rows[0].observed.trim()) {
      return `${detail.feature} should be ${detail.value}. Observed ${rows[0]?.observed || 'nothing for this detail'}.`.slice(0, 500)
    }
  }
  return null
}

