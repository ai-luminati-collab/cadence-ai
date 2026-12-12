import { withApiTelemetry } from '@/lib/monitoring/telemetry'
import { brandPlanGate, withBrandLimit } from '@/lib/billing/limits'
import { channelEnabled } from '@/lib/channels/catalog'
import { after } from 'next/server'
import { z } from 'zod'
import { checkBrandAccess, type BrandNeed } from '@/lib/server/brand-access'
import { getAdmin } from '@/lib/server/admin'
import { approvedTemplateText, connectInboxWhatsApp } from '@/lib/inbox/whatsapp'
import { inboxAccount } from '@/lib/inbox/graph'
import { orderHashes } from '@/lib/sales/orders'
import { deleteInboxCustomer } from '@/lib/inbox/intake'
import { readInboxMessage, submitInboxReply, type InboxTrustRow } from '@/lib/inbox/service'
import { inboxOwnerView, learnInboxReply, processInboxMessage } from '@/lib/inbox/worker'
import { autoTypes, inboxEnabled, inboxPlatforms, inboxRetention, inboxSelect, inboxTypes, type InboxMessage } from '@/lib/inbox/types'

export const runtime = 'nodejs'
export const maxDuration = 240
const pageSize = 30
const noStore = { 'Cache-Control': 'private, no-store' }
const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: noStore })
const fail = (error: string, status = 503) => reply({ error }, status)
const unavailable = () => fail('BLANC could not complete the inbox request.')
const brandId = z.string().trim().min(1).max(150)
const template = z.object({ name: z.string().regex(/^[a-z0-9_]{1,512}$/), language: z.string().regex(/^[a-z]{2,3}(?:_[A-Z]{2,4})?$/) })
const common = z.object({ brandId })
const message = common.extend({ id: z.uuid() })
const input = z.discriminatedUnion('action', [
  message.extend({ action: z.literal('reply'), text: z.string().trim().min(1).max(1000).optional() }),
  message.extend({ action: z.literal('private'), text: z.string().trim().min(1).max(1000).optional() }),
  message.extend({ action: z.literal('hide') }),
  message.extend({ action: z.literal('delete') }),
  message.extend({ action: z.literal('template'), template, templateText: z.string().min(1).max(1000), consent: z.literal(true) }),
  message.extend({ action: z.literal('skip') }),
  message.extend({ action: z.literal('retry') }),
  common.extend({ action: z.literal('erase'), threadId: z.uuid(),
    shopifyOrders: z.array(z.string().regex(/^(?:gid:\/\/shopify\/Order\/)?[1-9]\d{0,29}$/)).max(30).optional() }),
  common.extend({ action: z.literal('trust'), type: z.enum(autoTypes), enabled: z.boolean() }),
  common.extend({ action: z.literal('connect-whatsapp'), phoneId: z.string().regex(/^\d{1,40}$/), wabaId: z.string().regex(/^\d{1,40}$/),
    token: z.string().trim().min(10).max(4096) }),
])
const listQuery = common.extend({ mode: z.enum(['capability', 'template']).optional(), platform: z.enum(inboxPlatforms).optional(),
  type: z.enum(inboxTypes).optional(), needsMe: z.enum(['true', 'false']).optional(),
  offset: z.coerce.number().int().min(0).max(100_000).default(0) })

export const GET = withApiTelemetry("api/inbox", async function GET(req: Request) {
  if (!inboxEnabled()) {
    return reply({
      enabled: false,
      items: [],
      hasMore: false,
      trust: [],
      canPublish: false,
      canManage: false,
      canEraseOrders: false,
      whatsappConnected: false,
      templates: [],
    })
  }
  const query = Object.fromEntries(new URL(req.url).searchParams)
  const parsed = listQuery.safeParse(query)
  if (!parsed.success) return fail('Choose a brand and valid filters.', 400)
  const { brandId, mode, platform, type, needsMe, offset } = parsed.data
  try {
    const access = await checkBrandAccess(brandId, 'read')
    if (!access.ok || !access.userId) return fail('Sign in with access to this brand.', 403)
    if (mode === 'capability') return reply({ enabled: true })
    const admin = getAdmin()
    if (!admin) return unavailable()
    if (mode === 'template') {
      const selected = template.safeParse(query)
      const allowed = await checkBrandAccess(brandId, 'publish')
      if (!allowed.ok || !allowed.userId) return fail('Publishing permission is required.', 403)
      if (!selected.success) return fail('Choose an approved template.', 400)
      const whatsapp = await inboxAccount(admin, brandId, 'whatsapp')
      const text = whatsapp && await approvedTemplateText(whatsapp, selected.data)
      return text ? reply({ text }) : fail('This template is no longer available or approved.', 409)
    }
    let rows = admin.from('inbox_messages').select(inboxSelect).eq('brand_id', brandId)
      .gte('received_at', new Date(Date.now() - inboxRetention).toISOString())
      .order('received_at', { ascending: false }).order('id', { ascending: false }).range(offset, offset + pageSize)
    const google = channelEnabled('google_business_profile')
    if (!google) rows = rows.neq('thread.platform', 'google_business_profile')
    if (platform) rows = rows.eq('thread.platform', platform)
    if (type) rows = type === 'other' ? rows.or('type.eq.other,type.is.null') : rows.eq('type', type)
    if (needsMe === 'true') rows = rows.in('status', ['review', 'uncertain'])
    const [items, trust, whatsApp, publisher, manager] = await Promise.all([
      rows, admin.from('inbox_reply_trust').select('type,approvals,enabled_by').eq('brand_id', brandId),
      admin.from('inbox_whatsapp_accounts').select('templates').eq('brand_id', brandId).maybeSingle(),
      checkBrandAccess(brandId, 'publish'), checkBrandAccess(brandId, 'admin'),
    ])
    if (items.error || trust.error || whatsApp.error) return unavailable()
    const orderConnection = manager.ok && manager.userId
      ? await admin.from('offer_shopify_connections').select('orders_authorized').eq('brand_id', brandId).maybeSingle() : null
    return reply({ canEraseOrders: Boolean(orderConnection?.data?.orders_authorized), items: ((items.data || []) as unknown as InboxMessage[]).slice(0, pageSize).map(inboxOwnerView),
      hasMore: (items.data?.length || 0) > pageSize,
      trust: autoTypes.filter(type => google || type !== 'google review').map(type => {
        const row = (trust.data as InboxTrustRow[]).find(setting => setting.type === type)
        return { type, approvals: row?.approvals || 0, enabled: Boolean(row?.enabled_by) }
      }),
      canPublish: publisher.ok && !!publisher.userId, canManage: manager.ok && !!manager.userId,
      whatsappConnected: Boolean(whatsApp.data), templates: whatsApp.data?.templates || [] })
  } catch {
    return unavailable()
  }
})

export const POST = withApiTelemetry("api/inbox", async function POST(req: Request) {
  if (!inboxEnabled()) return fail('Inbox is disabled.', 404)
  if (req.headers.get('origin') && req.headers.get('origin') !== new URL(req.url).origin) return fail('Open Studio to make this change.', 403)
  const parsed = input.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return fail('Choose a valid inbox action.', 400)
  const body = parsed.data
  const need: BrandNeed = ['trust', 'erase', 'connect-whatsapp'].includes(body.action) ? 'admin' : 'publish'
  try {
    const access = await checkBrandAccess(body.brandId, need)
    if (!access.ok || !access.userId) return fail('Your workspace role cannot make this inbox change.', 403)
    const admin = getAdmin()
    if (!admin) return unavailable()
    switch (body.action) {
      case 'erase': {
        if (body.shopifyOrders?.length) {
          const shop = await admin.from('offer_shopify_connections').select('shop,orders_authorized').eq('brand_id', body.brandId).maybeSingle()
          if (shop.error || !shop.data?.orders_authorized) return fail('Connect the Shopify store before erasing its orders.', 409)
          const result = await admin.rpc('erase_inbox_customer_and_orders', { p_brand: body.brandId, p_thread: body.threadId,
            p_hashes: orderHashes(body.brandId, shop.data.shop, body.shopifyOrders) })
          if (result.error) return unavailable()
          return result.data ? reply({ ok: true }) : fail('The customer’s messages are already gone.', 404)
        }
        return await deleteInboxCustomer(admin, body.brandId, body.threadId) ? reply({ ok: true }) : fail('The customer’s messages are already gone.', 404)
      }
      case 'trust': {
        const limit = body.enabled && await brandPlanGate(admin, body.brandId, 'inboxAutoSend')
        if (limit) return fail(limit, 409)
        if (body.type === 'google review' && !channelEnabled('google_business_profile')) return fail('Google Business Profile is turned off.', 409)
        const result = await admin.rpc('inbox_set_auto', { p_brand: body.brandId, p_type: body.type, p_actor: access.userId, p_enabled: body.enabled })
        if (result.error) return unavailable()
        return result.data === true ? reply({ ok: true }) : fail('Auto-send requires 10 unedited approvals for this reply type.', 409)
      }
      case 'connect-whatsapp': {
        const connected = await withBrandLimit(admin, body.brandId, 'channels',
          () => connectInboxWhatsApp(admin, body.brandId, body.phoneId, body.wabaId, body.token), ['whatsapp'])
        if (!connected.ok) return fail(connected.error, 409)
        return connected.value ? reply({ ok: true })
          : fail('Could not verify this WhatsApp phone, business account, or token.', 422)
      }
      case 'skip':
      case 'retry': {
        const row = await readInboxMessage(admin, body.brandId, body.id)
        if (!row || row.status !== 'review') return fail('This item is no longer awaiting review.', 409)
        const result = await admin.from('inbox_messages')
          .update({ status: body.action === 'skip' ? 'skipped' : 'queued', owner_note: null })
          .eq('id', body.id).eq('status', 'review').eq('brand_id', body.brandId).select('id').maybeSingle()
        if (!result.data) return fail('This item changed. Refresh the inbox.', 409)
        if (body.action === 'retry') after(() => processInboxMessage(admin, body.id))
        return reply({ ok: true })
      }
      default: {
        const row = await readInboxMessage(admin, body.brandId, body.id)
        if (!row) return fail('This inbox item could not be found.', 404)
        const result = await submitInboxReply(admin, row, { ...body, actor: access.userId })
        if ('error' in result) return fail(result.error, result.status)
        after(() => learnInboxReply(admin, body.brandId, body.id).catch(() => undefined))
        return reply(result)
      }
    }
  } catch {
    return unavailable()
  }
})
