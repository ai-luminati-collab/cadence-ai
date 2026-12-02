import { normalizePublishPlatformKey, STALE_PUBLISHING_MS } from '@/lib/publish-contract'
import { isChannel } from '@/lib/channels/catalog'
import { getAdmin, isMissingTable } from './admin'

export type Claim =
  | { kind: 'claimed'; id: string | null }
  | { kind: 'published'; externalId: string | null; url: string | null }
  | { kind: 'in_progress' }
  | { kind: 'unknown' }
  | { kind: 'error' }

/**
 * Claim the right to publish one post on one platform. The database allows one claim only, on any
 * device. `confirmedNotLive` is set when the founder checked the account and pressed "It is not live".
 */
export async function claimPublish(params: {
  brandId: string
  postId: string
  platform: string
  userId: string | null
  confirmedNotLive: boolean
}): Promise<Claim> {
  const admin = getAdmin()
  if (!admin || !params.postId) return { kind: 'claimed', id: null }
  const platform = normalizePublishPlatformKey(params.platform)
  const row = { brand_id: params.brandId, post_id: params.postId, platform }

  for (let attempt = 0; attempt < 2; attempt++) {
    const { data, error } = await admin
      .from('publish_ledger')
      .insert({ ...row, status: 'publishing', requested_by: params.userId })
      .select('id')
      .single()
    if (data) return { kind: 'claimed', id: data.id }
    if (isMissingTable(error)) return { kind: 'claimed', id: null } // before the migration: browser guards still apply
    if (error?.code !== '23505') return { kind: 'error' }

    const { data: existing } = await admin
      .from('publish_ledger')
      .select('id, status, started_at, external_id, url')
      .match(row)
      .in('status', ['publishing', 'published', 'unknown'])
      .maybeSingle()
    if (!existing) continue
    if (existing.status === 'published') return { kind: 'published', externalId: existing.external_id, url: existing.url }
    const stillRunning = existing.status === 'publishing' && Date.now() - Date.parse(existing.started_at) < STALE_PUBLISHING_MS
    if (stillRunning) return { kind: 'in_progress' }
    if (!params.confirmedNotLive) return { kind: 'unknown' }
    if (isChannel(platform)) {
      const delivery = await admin.from('channel_deliveries').select('provider_id,completed_at').eq('ledger_id', existing.id).maybeSingle()
      if (delivery.error || delivery.data?.provider_id && !delivery.data.completed_at) return { kind: 'in_progress' }
    }
    await admin
      .from('publish_ledger')
      .update({ status: 'failed', finished_at: new Date().toISOString() })
      .eq('id', existing.id)
      .eq('status', existing.status)
  }
  return { kind: 'error' }
}

export async function finishPublish(
  id: string | null,
  result: { status: 'published' | 'unknown' | 'failed'; externalId?: string | null; url?: string | null }
): Promise<void> {
  if (!id) return
  await getAdmin()
    ?.from('publish_ledger')
    .update({ status: result.status, external_id: result.externalId ?? null, url: result.url ?? null, finished_at: new Date().toISOString() })
    .eq('id', id)
    .eq('status', 'publishing')
}

/** The founder checked the account and says the post is live. */
export async function markLive(brandId: string, postId: string, platform: string): Promise<boolean> {
  const admin = getAdmin()
  const key = normalizePublishPlatformKey(platform)
  if (admin && isChannel(key)) {
    const pending = await admin.from('channel_deliveries').select('ledger_id').match({ brand_id: brandId, post_id: postId, channel: key })
      .not('provider_id', 'is', null).is('completed_at', null).limit(1)
    if (pending.error || pending.data?.length) return false
  }
  await admin?.from('publish_ledger').update({ status: 'published', finished_at: new Date().toISOString() })
    .match({ brand_id: brandId, post_id: postId, platform: normalizePublishPlatformKey(platform) })
    .in('status', ['publishing', 'unknown'])
  return true
}
