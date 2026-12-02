import type { SupabaseClient } from '@supabase/supabase-js'
import { CHANNEL_NAMES, isChannel } from '@/lib/channels/catalog'
import { openChannelTokens } from '@/lib/channels/connections'
import { revokeTokens } from '@/lib/channels/oauth'
import { inboxAccount, graphInbox, whatsappContext } from '@/lib/inbox/graph'
import { isMissingTable } from '@/lib/server/admin'
import { open } from '@/lib/server/secret-box'
import { openSavedConnection } from '@/lib/server/connections'
import { shopGraph } from '@/lib/offers/shopify'

export async function revokeBrandConnections(db: SupabaseClient, brandId: string, deleting: string[], transport = fetch) {
  const [oauth, older, phones, shop] = await Promise.all([
    db.from('channel_connections').select('channel,vault,targets').eq('brand_id', brandId).not('vault', 'is', null),
    db.from('brand_connections').select('provider,provider_user_id,token_enc').eq('brand_id', brandId),
    db.from('inbox_whatsapp_accounts').select('phone_id').eq('brand_id', brandId).maybeSingle(),
    db.from('offer_shopify_connections').select('shop,token_ciphertext').eq('brand_id', brandId).maybeSingle(),
  ])
  if ([oauth, older, phones, shop].some(result => result.error && !isMissingTable(result.error))) {
    throw new Error('Connected accounts could not be checked for revocation.')
  }
  const review = new Set<string>()
  const deletingSet = new Set(deleting)
  for (const row of oauth.data ?? []) {
    if (!isChannel(row.channel)) continue
    const channel = row.channel
    const tokens = openChannelTokens(brandId, channel, row.vault)
    if (!tokens) { review.add(CHANNEL_NAMES[channel]); continue }
    const other = await db.from('channel_connections').select('brand_id,vault,targets')
      .eq('channel', channel).neq('brand_id', brandId).not('vault', 'is', null)
    const shared = other.data?.some(entry => {
      if (deletingSet.has(entry.brand_id)) return false
      const peer = openChannelTokens(entry.brand_id, channel, entry.vault)
      return peer?.refresh === tokens.refresh || Boolean(tokens.subject && peer?.subject === tokens.subject) ||
        entry.targets?.some((target: { id: string }) => row.targets?.some((current: { id: string }) => current.id === target.id))
    })
    if (other.error || shared || !await revokeTokens(channel, tokens, transport).catch(() => false)) review.add(CHANNEL_NAMES[channel])
  }
  for (const row of older.data ?? []) {
    if (row.provider === 'linkedin') { review.add('LinkedIn'); continue }
    if (row.provider !== 'meta') continue
    const token = openSavedConnection(brandId, 'meta', row.token_enc)
    const peers = await db.from('brand_connections').select('brand_id,token_enc,provider_user_id')
      .eq('provider', 'meta').neq('brand_id', brandId)
    const shared = peers.data?.some(peer => !deletingSet.has(peer.brand_id) &&
      (row.provider_user_id && row.provider_user_id === peer.provider_user_id ||
        token && openSavedConnection(peer.brand_id, 'meta', peer.token_enc) === token))
    if (!token || peers.error || shared) { review.add('Facebook and Instagram'); continue }
    const result = await graphInbox<{ success?: boolean }>(token, 'me/permissions', { method: 'DELETE', transport })
    if (!result.ok || !result.data.success) review.add('Facebook and Instagram')
  }
  if (phones.data) {
    const account = await inboxAccount(db, brandId, 'whatsapp')
    const secret = process.env.BLANC_INBOX_WHATSAPP_APP_SECRET || process.env.META_APP_SECRET
    const id = process.env.BLANC_INBOX_WHATSAPP_APP_ID || process.env.META_APP_ID
    const peers = await db.from('inbox_whatsapp_accounts').select('brand_id,phone_id,token_enc').neq('brand_id', brandId)
    const shared = account && peers.data?.some(row => !deletingSet.has(row.brand_id) &&
      open(row.token_enc, whatsappContext(row.brand_id, row.phone_id)) === account.token)
    if (!account || !secret || !id || peers.error || shared) review.add('WhatsApp')
    else {
      const query = new URLSearchParams({ client_id: id, client_secret: secret, revoke_token: account.token })
      const result = await graphInbox<{ success?: boolean }>(account.token, 'oauth/revoke?' + query, { transport })
      if (!result.ok || !result.data.success) review.add('WhatsApp')
    }
  }
  if (shop.data) {
    const token = open(shop.data.token_ciphertext, 'shopify:' + brandId + ':' + shop.data.shop)
    const result = token && await shopGraph<{ appUninstall: { userErrors: unknown[] } }>(
      { shop: shop.data.shop, token }, 'mutation { appUninstall { userErrors { message } } }', {}, transport).catch(() => null)
    if (!result || result.appUninstall?.userErrors?.length !== 0) review.add('Shopify')
  }
  return [...review]
}
