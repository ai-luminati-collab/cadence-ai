import { reviewCharge } from './review-budget'
import { randomUUID } from 'node:crypto'
import type { ChatRpc } from './workflow'

type Provider = 'apify' | 'claude' | 'scaleway' | 'fal'
type Receipt = Record<string, string | number>
type Charge = {
  provider: Provider; model: string; currency: 'USD' | 'EUR'; ceiling: number;
}

export class ChatSpendLimit extends Error { readonly name = 'ChatSpendLimit' }

export async function reserveChatSpend(rpc: ChatRpc, brandId: string, runId: string | null, charge: Charge) {
  const review = reviewCharge(charge.provider, charge.currency, charge.ceiling)
  const id = review?.id ?? randomUUID()
  const allowed = await rpc<boolean>('reserve_chat_spend', {
    p_brand: brandId, p_id: id, p_run: runId, p_provider: charge.provider,
    p_model: charge.model, p_currency: charge.currency, p_reserved: charge.ceiling,
  })
  if (!allowed) throw new ChatSpendLimit(charge.provider === 'fal'
    ? 'You’ve reached this month’s picture budget. I’ll keep the post for when the budget resets.'
    : 'I can’t make another paid request for this brand right now. Your work is saved.')
  review?.accepted()
  return Object.assign(
    async (actual: number, receipt: Receipt) => {
      const saved = await rpc<boolean>('settle_chat_spend', { p_id: id, p_actual: actual, p_receipt: receipt })
      if (!saved) throw Error('Provider spend could not be reconciled.')
      review?.settled(actual)
    },
    {
      noteRun: async (requestId: string) => {
        await rpc<boolean>(charge.provider === 'fal' ? 'note_chat_fal_run' : 'note_chat_apify_run', { p_id: id, p_provider_run: requestId })
      },
    },
  )
}
