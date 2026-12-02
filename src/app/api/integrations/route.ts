import { withApiTelemetry } from '@/lib/monitoring/telemetry'
import crypto from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { getAdmin, isMissingTable, SETUP_NEEDED } from '@/lib/server/admin'
import { checkBrandAccess } from '@/lib/server/brand-access'
import { sha256 } from '@/lib/server/secret-box'

const fail = (status: number, error: string) => NextResponse.json({ ok: false, error }, { status })

/** Slack link and MCP tokens for the Connectors screen. */
export const GET = withApiTelemetry("api/integrations", async function GET(req: NextRequest) {
  const brandId = (req.nextUrl.searchParams.get('brandId') || '').trim()
  const access = await checkBrandAccess(brandId, 'read')
  if (!access.ok) return fail(access.status, access.error)
  const admin = getAdmin()
  const empty = { ok: true, ready: false, slackConfigured: Boolean(process.env.SLACK_SIGNING_SECRET), slackLinked: false, tokens: [] }
  if (!admin || !access.workspaceId) return NextResponse.json(empty)
  const [slack, tokens] = await Promise.all([
    admin.from('slack_links').select('team_id').eq('brand_id', brandId).limit(1),
    admin.from('workspace_tokens').select('id, name, created_at, last_used_at').eq('workspace_id', access.workspaceId).is('revoked_at', null).order('created_at'),
  ])
  if (isMissingTable(slack.error) || isMissingTable(tokens.error)) return NextResponse.json(empty)
  return NextResponse.json({ ...empty, ready: true, slackLinked: Boolean(slack.data?.length), tokens: tokens.data || [] })
})

export const POST = withApiTelemetry("api/integrations", async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as { brandId?: string; action?: string; tokenId?: string; name?: string }
  const brandId = String(body.brandId || '')
  const isToken = body.action === 'create_token' || body.action === 'revoke_token'
  const access = await checkBrandAccess(brandId, isToken ? 'admin' : 'brain')
  if (!access.ok) return fail(access.status, access.error)
  const admin = getAdmin()
  if (!admin || !access.workspaceId) return fail(503, SETUP_NEEDED)
  const wrap = (error: { code?: string; message?: string } | null, data: object) =>
    error ? fail(isMissingTable(error) ? 503 : 500, isMissingTable(error) ? SETUP_NEEDED : 'Could not save. Please retry.') : NextResponse.json({ ok: true, ...data })

  if (body.action === 'create_token') {
    const token = `blanc_${crypto.randomBytes(24).toString('base64url')}`
    const { error } = await admin.from('workspace_tokens').insert({
      workspace_id: access.workspaceId,
      name: String(body.name || 'MCP').slice(0, 60),
      token_hash: sha256(token),
      created_by: access.userId,
    })
    return wrap(error, { token }) // shown once, only its hash is kept
  }
  if (body.action === 'revoke_token') {
    const { error } = await admin
      .from('workspace_tokens')
      .update({ revoked_at: new Date().toISOString() })
      .eq('id', String(body.tokenId || ''))
      .eq('workspace_id', access.workspaceId)
    return wrap(error, {})
  }
  if (body.action === 'slack_code') {
    const code = crypto.randomBytes(5).toString('hex').toUpperCase()
    const { error } = await admin.from('slack_link_codes').insert({ code, brand_id: brandId, expires_at: new Date(Date.now() + 30 * 60_000).toISOString() })
    return wrap(error, { code })
  }
  if (body.action === 'slack_unlink') {
    const { error } = await admin.from('slack_links').delete().eq('brand_id', brandId)
    return wrap(error, {})
  }
  return fail(400, 'Unknown action.')
})
