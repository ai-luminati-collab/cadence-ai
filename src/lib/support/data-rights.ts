import type { SupabaseClient } from '@supabase/supabase-js'
import { createHash } from 'node:crypto'
import type { BrandData } from '@/stores/brand'
import { isMissingTable } from '@/lib/server/admin'
import { inboxSelect, type InboxMessage } from '@/lib/inbox/types'
import { inboxOwnerView } from '@/lib/inbox/worker'
import { open, seal } from '@/lib/server/secret-box'
import { sendEmail } from '@/lib/monitoring/alerts'
import { revokeBrandConnections } from './revocation'
import { paddle, razorpay } from '@/lib/billing/payment-api'

type Row = Record<string, unknown>
type Media = { bucket: string; path: string }
const pageSize = 250

async function scopedRows(db: SupabaseClient, table: string, column: string, id: string, order: string, fields = '*') {
  const rows: Row[] = []
  for (let offset = 0; ; offset += pageSize) {
    const result = await db.from(table).select(fields).eq(column, id).order(order).range(offset, offset + pageSize - 1)
    if (result.error) {
      if (!offset && isMissingTable(result.error)) return rows
      throw new Error('Brand data could not be read.')
    }
    const page = (result.data ?? []) as unknown as Row[]
    rows.push(...page)
    if (page.length < pageSize) return rows
  }
}

const privateKeys = /^(?:vault|token|token_hash|token_enc|token_ciphertext|refresh_token|access_token|accessToken|refreshToken|client_secret|clientSecret|api_key|apiKey|password|secret|code_verifier|verifier|content_enc|draft_enc|sent_enc)$/i
export function exportSafe(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(exportSafe)
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).filter(([key]) =>
    !privateKeys.test(key)).map(([key, field]) => [key, exportSafe(field)]))
  return value
}

const tables = {
  brands: ['id', 'id'], brand_documents: ['brand_id', 'brand_id'], change_log: ['brand_id', 'id'],
  beliefs: ['brand_id', 'id'], belief_links: ['brand_id', 'entity_id'], agency_tasks: ['brand_id', 'id'], niks_messages: ['brand_id', 'id'],
  brand_connections: ['brand_id', 'id'], channel_connections: ['brand_id', 'channel'],
  channel_post_settings: ['brand_id', 'post_id'], channel_deliveries: ['brand_id', 'ledger_id'],
  agent_autopilot_settings: ['brand_id', 'post_type'], agent_runs: ['brand_id', 'id'],
  publish_ledger: ['brand_id', 'id'], scheduled_posts: ['brand_id', 'id'], reel_jobs: ['brand_id', 'id'],
  inbox_threads: ['brand_id', 'id'], inbox_reply_trust: ['brand_id', 'type'],
  inbox_whatsapp_accounts: ['brand_id', 'brand_id'], offer_shopify_connections: ['brand_id', 'brand_id'],
  boost_settings: ['brand_id', 'brand_id'], boosts: ['brand_id', 'id'], boost_reservations: ['brand_id', 'boost_id'],
  sales_links: ['brand_id', 'id'], sales_orders: ['brand_id', 'order_hash'], sales_order_erasures: ['brand_id', 'order_hash'],
  inbox_deleted_customers: ['brand_id', 'customer_key'], brand_feedback: ['brand_id', 'updated_at'],
  brand_os_events: ['brand_id', 'id'], brand_os_snapshots: ['brand_id', 'id'], convergence_metrics: ['brand_id', 'id'],
  integration_health: ['brand_id', 'channel'], slack_links: ['brand_id', 'team_id'],
} as const

function legacyReelPrefixes(brandId: string, doc: Row[], reels: Row[]) {
  const data = doc[0]?.data as BrandData | undefined
  const ids = new Set([...(data?.calendar ?? []).map(post => post.id), ...reels.map(reel => reel.post_id as string)])
  return [...ids].filter(Boolean).map(id => createHash('sha256').update(JSON.stringify([brandId, id])).digest('hex'))
}

export async function brandMedia(db: SupabaseClient, brandId: string, doc: Row[], reels: Row[]) {
  const prefixes = legacyReelPrefixes(brandId, doc, reels)
  const all: Media[] = []
  let after = ''
  for (;;) {
    const found = await db.rpc('brand_media_inventory', { p_brand: brandId, p_legacy_inputs: prefixes, p_after: after })
    if (found.error) throw new Error('Brand media could not be read.')
    const page = (found.data ?? []) as Media[]
    all.push(...page)
    const last = page.at(-1)
    if (page.length < pageSize || !last) return all
    after = last.bucket + '/' + last.path
  }
}

async function mediaLinks(db: SupabaseClient, assets: Media[]) {
  const links = assets.filter(file => file.bucket !== 'reel-inputs').map(file => ({
    ...file, url: db.storage.from(file.bucket).getPublicUrl(file.path).data.publicUrl,
  }))
  const inputs = assets.filter(file => file.bucket === 'reel-inputs')
  for (let i = 0; i < inputs.length; i += 100) {
    const result = await db.storage.from('reel-inputs').createSignedUrls(inputs.slice(i, i + 100).map(file => file.path), 3600)
    if (result.error || result.data?.some(item => !item.path || !item.signedUrl)) throw new Error('Private media links could not be created.')
    for (const item of result.data ?? []) links.push({ bucket: 'reel-inputs', path: item.path!, url: item.signedUrl })
  }
  return links
}

export async function exportBrand(db: SupabaseClient, brandId: string) {
  const records: Record<string, Row[]> = {}
  const entries = Object.entries(tables)
  for (let i = 0; i < entries.length; i += 8) {
    for (const [table, rows] of await Promise.all(entries.slice(i, i + 8).map(async ([table, [column, order]]) =>
      [table, await scopedRows(db, table, column, brandId, order)] as const))) records[table] = rows
  }
  if (!records.brands.length) return null
  const edges = [
    ['belief_versions', 'belief_id', 'version', 'beliefs'], ['belief_evidence', 'belief_id', 'id', 'beliefs'],
    ['belief_dependencies', 'belief_id', 'depends_on', 'beliefs'], ['agency_task_versions', 'task_id', 'version', 'agency_tasks'],
    ['task_belief_links', 'task_id', 'belief_id', 'agency_tasks'], ['sales_clicks', 'link_id', 'id', 'sales_links'],
  ] as const
  for (const [table, column, order, parent] of edges) {
    records[table] = []
    const ids = records[parent].map(row => row.id as string)
    for (let i = 0; i < ids.length; i += 8) {
      records[table].push(...(await Promise.all(ids.slice(i, i + 8).map(id =>
        scopedRows(db, table, column, id, order)))).flat())
    }
  }
  const inbox = await scopedRows(db, 'inbox_messages', 'brand_id', brandId, 'id', inboxSelect)
  const assets = await brandMedia(db, brandId, records.brand_documents, records.reel_jobs)
  return { version: 1, exportedAt: new Date().toISOString(), brandId,
    data: exportSafe({ ...records, inbox_messages: inbox.map(row => inboxOwnerView(row as unknown as InboxMessage)) }),
    media: await mediaLinks(db, assets) }
}

async function cancelWorkspaceRenewal(db: SupabaseClient, workspaceId: string) {
  const sub = await db.from('workspace_subscriptions').select('provider,subscription_id,status,cancel_at_period_end')
    .eq('workspace_id', workspaceId).maybeSingle()
  if (sub.error && !isMissingTable(sub.error)) throw new Error('Subscription status could not be checked.')
  const row = sub.data
  if (!row?.subscription_id || row.status === 'canceled' || row.cancel_at_period_end) return
  const id = encodeURIComponent(row.subscription_id)
  if (row.provider === 'razorpay') await razorpay('subscriptions/' + id + '/cancel', { cancel_at_cycle_end: 0 })
  if (row.provider === 'paddle') await paddle('subscriptions/' + id + '/cancel', { effective_from: 'immediately' })
  await db.from('workspace_subscriptions').update({ status: 'canceled' })
    .eq('workspace_id', workspaceId).eq('subscription_id', row.subscription_id)
}

async function removeMedia(db: SupabaseClient, files: Media[]) {
  const folders = new Map<string, Media[]>()
  for (const item of files) {
    const assets = folders.get(item.bucket) ?? []
    assets.push(item)
    folders.set(item.bucket, assets)
  }
  for (const [bucket, assets] of folders) {
    for (let i = 0; i < assets.length; i += 100) {
      const result = await db.storage.from(bucket).remove(assets.slice(i, i + 100).map(file => file.path))
      if (result.error) throw new Error('Media could not be removed.')
    }
  }
}

const recipientContext = (id: string) => 'account-deletion:' + id
export async function sendDeletionConfirmations(db: SupabaseClient, userId?: string,
  notify: typeof sendEmail = sendEmail) {
  const result = await db.rpc('pending_deletion_confirmations', { p_user: userId })
  if (result.error) return false
  let sent = false
  for (const row of result.data ?? []) {
    const email = open(row.recipient_enc, recipientContext(row.user_id))
    if (!email || !await notify(email, 'BLANC account deleted', 'Your BLANC login and workspaces you created have been deleted.',
      'account-deletion/' + row.user_id)) continue
    sent = true
    await db.from('account_deletion_confirmations').delete().eq('user_id', row.user_id)
  }
  return sent
}

export async function deleteAccount(db: SupabaseClient, user: { id: string; email?: string }, adapters = {
  revoke: revokeBrandConnections, cancel: cancelWorkspaceRenewal, confirm: sendDeletionConfirmations,
}) {
  const workspaces = await scopedRows(db, 'workspaces', 'created_by', user.id, 'id', 'id')
  const brands = (await Promise.all(workspaces.map(workspace => scopedRows(db, 'brands', 'workspace_id', workspace.id as string, 'id', 'id')))).flat()
  const ids = brands.map(brand => brand.id as string)
  for (let i = 0; i < ids.length; i += 100) {
    const pause = await db.from('brands').update({ automation_paused_at: new Date().toISOString() }).in('id', ids.slice(i, i + 100))
    if (pause.error) throw new Error('Account deletion could not pause automation.')
  }
  for (const workspace of workspaces) await adapters.cancel(db, workspace.id as string)
  const retained = new Set<string>()
  for (const brandId of ids) {
    const [doc, reels] = await Promise.all([
      scopedRows(db, 'brand_documents', 'brand_id', brandId, 'brand_id'),
      scopedRows(db, 'reel_jobs', 'brand_id', brandId, 'id'),
    ])
    for (const provider of await adapters.revoke(db, brandId, ids)) retained.add(provider)
    await removeMedia(db, await brandMedia(db, brandId, doc, reels))
  }
  const erased = await db.rpc('erase_owned_workspaces', { p_user: user.id, p_email: user.email ?? null,
    p_recipient: user.email ? seal(user.email, recipientContext(user.id)) : null })
  if (erased.error) throw new Error('Workspace deletion could not finish.')
  const identity = await db.auth.admin.deleteUser(user.id)
  if (identity.error) throw new Error('Login deletion could not finish. Try again.')
  const confirmationSent = await adapters.confirm(db, user.id).catch(() => false)
  return { deleted: true, confirmationSent, providerReview: [...retained] }
}
