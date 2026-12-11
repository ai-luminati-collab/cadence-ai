import { getAdmin } from '@/lib/server/admin'
import { chatRpc } from './production'
import { reserveChatSpend } from './spend'

export async function reserveChatPicture(brandId: string | undefined, endpoint: string, references: number, prompt: string) {
  // The new-brand SQL assigns this prefix only to brands entering the chat flow.
  if (!brandId?.startsWith('brand_chat_')) return null
  const admin = getAdmin()
  if (!admin) throw Error('I can’t check the picture budget right now. You can still use an existing photo.')
  // High-quality, one-image request. Keep the conservative reservation until a billing receipt is available.
  const ceiling = 300_000 + 60_000 * references + Buffer.byteLength(prompt) * 5
  return reserveChatSpend(chatRpc(admin), brandId, null, { provider: 'fal', model: endpoint, currency: 'USD', ceiling })
}
