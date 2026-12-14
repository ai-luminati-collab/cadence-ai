import type { ChatBrandKit } from './brand-kit-document'

/** Deleted items stay in revision history, outside future model inputs. */
export function activeEvidence(kit: ChatBrandKit) {
  const used = new Set(kit.sections.flatMap(section => section.items.flatMap(item => item.evidence)))
  return kit.evidence.filter(item => used.has(item.id))
}
