import { withApiTelemetry } from '@/lib/monitoring/telemetry'
import { brandPlanGate } from '@/lib/billing/limits'
import { z } from 'zod'
import { getAdmin } from '@/lib/server/admin'
import { checkBrandAccess } from '@/lib/server/brand-access'
import { getConnection } from '@/lib/server/connections'
import { boostInput, boostPlatforms, boostsEnabled, budgetDefaults } from '@/lib/boosts/rules'
import { metaBoostApi } from '@/lib/boosts/meta'
import { boostBrand, BoostError, boostSettings, patchBoost, provisionBoost, quoteBoost, validateBoost, type BoostRow } from '@/lib/boosts/service'

export const maxDuration = 120
export const runtime = 'nodejs'
const base = z.object({ brandId: z.string().min(1).max(150) })
const postFields = { postId: z.string().min(1).max(150), platform: z.enum(boostPlatforms) }
const input = z.discriminatedUnion('action', [
  base.extend({ action: z.literal('settings'), accountId: z.string().regex(/^act_\d+$/), market: z.string().regex(/^[A-Z]{2}$/),
    monthlyCap: z.number().int().min(1).max(1_000_000_000), targetCost: z.number().int().min(1).max(10_000_000) }).strict(),
  base.extend({ action: z.literal('quote'), ...postFields, settings: boostInput }).strict(),
  base.extend({ action: z.enum(['approve', 'decline', 'resume']), id: z.uuid() }).strict(),
])
const reply = (data: unknown, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } })
const fail = (error: string, status = 409) => reply({ error }, status)

async function context(brandId: string) {
  const access = await checkBrandAccess(brandId, 'admin')
  if (!access.ok) return fail(access.error, access.status)
  if (!access.userId) return fail('Sign in as a workspace admin.', 401)
  const admin = getAdmin()
  if (!admin) return fail('Boost storage is unavailable.', 503)
  const connection = await getConnection(brandId, 'meta')
  return { admin, connection, actor: access.userId }
}

export const GET = withApiTelemetry("api/boosts", async function GET(req: Request) {
  if (!boostsEnabled()) return reply({ enabled: false })
  const brandId = new URL(req.url).searchParams.get('brandId')
  if (!brandId || !base.safeParse({ brandId }).success) return fail('Choose a brand.', 400)
  try {
    const access = await context(brandId)
    if (access instanceof Response) return access
    const { admin, connection } = access
    if (new URL(req.url).searchParams.get('mode') === 'capability') return reply({ enabled: true })
    const [{ brand }, settings, campaigns, accounts] = await Promise.all([
      boostBrand(admin, brandId), boostSettings(admin, brandId),
      admin.from('boosts').select('id,post_id,status,quote,pause_reason,insights,ends_at').eq('brand_id', brandId)
        .not('approved_at', 'is', null).order('approved_at', { ascending: false }).limit(25),
      connection ? metaBoostApi(connection.accessToken).accounts().catch(() => null) : Promise.resolve(null),
    ])
    const ledger = await admin.from('publish_ledger').select('post_id,platform').eq('brand_id', brandId).eq('status', 'published')
      .in('platform', [...boostPlatforms]).order('finished_at', { ascending: false }).limit(100)
    if (ledger.error || campaigns.error) throw new Error()
    const ads = (accounts || []).map(account => ({ id: account.id, name: account.name, currency: account.currency,
      defaults: budgetDefaults(account.currency, settings?.market || '', Number(account.min_daily_budget) || 0) }))
    const posts = (ledger.data || []).flatMap(entry => {
      const post = brand.calendar?.find(post => post.id === entry.post_id)
      return post?.offerSelection && post.format !== 'Story' ? [{ id: post.id, title: post.topic, platform: entry.platform }] : []
    })
    return reply({ enabled: true, settings, ads, posts, campaigns: campaigns.data, connected: !!connection, adsAvailable: !!accounts })
  } catch (error) {
    return fail(error instanceof BoostError ? error.message : 'Boosts could not be loaded.', error instanceof BoostError ? 409 : 503)
  }
})

export const POST = withApiTelemetry("api/boosts", async function POST(req: Request) {
  if (!boostsEnabled()) return fail('Boosts are disabled.', 404)
  if (req.headers.get('origin') && req.headers.get('origin') !== new URL(req.url).origin) return fail('Open Studio to make this change.', 403)
  const parsed = input.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return fail('Choose a valid budget and a broad audience age 18 or older.', 400)
  const args = parsed.data
  try {
    const access = await context(args.brandId)
    if (access instanceof Response) return access
    const { admin, actor, connection } = access
    const now = new Date()
    const { brand, version } = await boostBrand(admin, args.brandId)
    if (args.action === 'decline') {
      const result = await admin.from('boosts').update({ status: 'declined' }).eq('id', args.id).eq('brand_id', args.brandId)
        .eq('quoted_by', actor).eq('status', 'quote').select('id').maybeSingle()
      return result.data ? reply({ ok: true }) : fail('This approval card is no longer open.')
    }
    const limit = await brandPlanGate(admin, args.brandId, 'boosts')
    if (limit) return fail(limit)
    if (!connection?.pageId) return fail('Connect the brand’s Meta Page first.')
    const api = metaBoostApi(connection.accessToken)
    if (args.action === 'settings') {
      const account = (await api.accounts()).find(account => account.id === args.accountId)
      if (!account) return fail('Choose an accessible, active Meta ad account.')
      const result = await admin.rpc('save_boost_settings', { p_brand: args.brandId, p_account: account.id,
        p_currency: account.currency, p_market: args.market, p_cap: args.monthlyCap, p_target: args.targetCost })
      if (result.error) throw new Error()
      return result.data ? reply({ ok: true }) : fail('Existing budget reservations prevent this cap or currency change.')
    }
    if (args.action === 'quote') {
      const settings = await boostSettings(admin, args.brandId)
      if (!settings) return fail('Set the brand’s paying ad account, monthly cap and target cost first.')
      const quote = await quoteBoost(admin, brand, args.postId, args.platform, settings, connection, args.settings, now)
      const inserted = await admin.from('boosts').insert({ brand_id: args.brandId, post_id: args.postId, quoted_by: actor, quote,
        starts_at: quote.startsAt, ends_at: quote.endsAt, expires_at: new Date(now.getTime() + 10 * 60_000).toISOString(),
        lifetime_budget: quote.dailyBudget * quote.days }).select('id').single()
      if (inserted.error) throw new Error()
      return reply({ id: inserted.data.id, quote })
    }
    const existing = await admin.from('boosts').select('*').eq('id', args.id).eq('brand_id', args.brandId).maybeSingle()
    if (existing.error) throw new Error()
    const row = existing.data as BoostRow | null
    if (!row) return fail('This boost could not be found.', 404)
    if (args.action === 'resume') {
      if (row.status !== 'paused' || !row.campaign_id || !row.approved_at || !row.approved_by ||
        Date.parse(row.ends_at) <= now.getTime()) return fail('This boost cannot be resumed.')
      await validateBoost(admin, brand, row, connection, now)
      await patchBoost(admin, row, { status: 'resuming', resumed_by: actor, resumed_at: now.toISOString() })
      try {
        await api.setCampaignStatus(row.campaign_id, 'ACTIVE')
        await patchBoost(admin, row, { status: 'active', pause_reason: null }, 'resuming')
        return reply({ ok: true })
      } catch {
        await patchBoost(admin, row, { status: 'attention' }, 'resuming').catch(() => undefined)
        return fail('Meta did not confirm the resume. Review this campaign in Ads Manager.', 502)
      }
    }
    if (row.status !== 'quote' || row.quoted_by !== actor || Date.parse(row.expires_at) <= now.getTime()) {
      return fail('This approval card is no longer current. Review a fresh one.')
    }
    await validateBoost(admin, brand, row, connection, now)
    const result = await admin.rpc('approve_boost', { p_brand: args.brandId, p_id: row.id, p_actor: actor, p_version: version })
    if (result.error) throw new Error()
    if (result.data === 'cap') return fail('This boost would exceed the brand’s monthly cap. Reduce its budget or choose fewer days.')
    if (result.data === 'duplicate') return fail('This post already has an open boost.')
    if (result.data !== 'approved') return fail('The approval card changed or expired. Review a new card.')
    const approved = await admin.from('boosts').select('*').eq('brand_id', args.brandId).eq('id', row.id).single()
    if (approved.error) throw new Error()
    try {
      await provisionBoost(approved.data as BoostRow, api, fields => patchBoost(admin, row, fields, 'provisioning'))
      return reply({ ok: true })
    } catch {
      await patchBoost(admin, row, { status: 'attention' }, 'provisioning').catch(() => undefined)
      return fail('Meta did not confirm setup. The budget stays reserved. Check the campaign in Ads Manager.', 502)
    }
  } catch (error) {
    return fail(error instanceof BoostError ? error.message : 'BLANC could not complete this boost request.', error instanceof BoostError ? 409 : 503)
  }
})
