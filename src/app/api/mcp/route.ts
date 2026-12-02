import { safeLog, withApiTelemetry } from '@/lib/monitoring/telemetry'
import { NextRequest, NextResponse } from 'next/server'
import { approveTask, getTaskPostId, type AgencyTask } from '@/lib/task-lifecycle'
import { getAdmin } from '@/lib/server/admin'
import { updateBrandDocument } from '@/lib/server/brand-document'
import { sha256 } from '@/lib/server/secret-box'
import { stripLongDashes } from '@/lib/text-hygiene'
import { getVerificationLabel, getVerificationStatus } from '@/lib/verification-status'

/**
 * BLANC MCP server (JSON-RPC 2.0). A token belongs to ONE workspace and sees only its brands.
 * Tokens are created and revoked by workspace admins under Connectors & MCP.
 */

const PROTOCOL = '2025-03-26'
const brandArg = { brand_id: { type: 'string', description: 'Brand ID from list_brands' } }
const tool = (name: string, description: string, properties: object = {}, required: string[] = []) => ({
  name, description, inputSchema: { type: 'object', properties, required },
})
const TOOLS = [
  tool('list_brands', 'List the active brands in this workspace.'),
  tool('read_brand_brain', 'Read active facts, rules and guardrails of a brand.', brandArg, ['brand_id']),
  tool('propose_brand_belief', 'Propose a fact or rule. A person must approve it in the Brand Brain before BLANC uses it.', {
    ...brandArg,
    kind: { type: 'string', enum: ['fact', 'rule', 'audience_trait', 'lesson'] },
    polarity: { type: 'string', enum: ['do', 'avoid', 'neutral'] },
    statement: { type: 'string' },
  }, ['brand_id', 'statement']),
  tool('get_calendar', 'Read the content calendar with check and publish status.', brandArg, ['brand_id']),
  tool('comment_on_post', 'Leave a comment on a post.', { ...brandArg, post_id: { type: 'string' }, severity: { type: 'string', enum: ['minor', 'major'] }, comment: { type: 'string' } }, ['brand_id', 'post_id', 'comment']),
  tool('approve_post', 'Approve a post. Refused unless its check has passed.', { ...brandArg, post_id: { type: 'string' } }, ['brand_id', 'post_id']),
]

const ok = (id: unknown, result: unknown) => NextResponse.json({ jsonrpc: '2.0', id: id ?? null, result })
const rpcError = (id: unknown, code: number, message: string, status = 200) =>
  NextResponse.json({ jsonrpc: '2.0', id: id ?? null, error: { code, message } }, { status })
const text = (id: unknown, value: unknown, isError = false) =>
  ok(id, { ...(isError ? { isError: true } : {}), content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }] })

export const GET = withApiTelemetry("api/mcp", async function GET() {
  return NextResponse.json({ name: 'blanc-mcp', version: '2.0.0', protocol: PROTOCOL, tools: TOOLS.map((t) => t.name) })
})

export const POST = withApiTelemetry("api/mcp", async function POST(req: NextRequest) {
  const admin = getAdmin()
  const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim()
  if (!admin || !token) return rpcError(null, -32001, 'A workspace token is required.', 401)
  const { data: grant } = await admin.from('workspace_tokens').select('id, workspace_id').eq('token_hash', sha256(token)).is('revoked_at', null).maybeSingle()
  if (!grant) return rpcError(null, -32001, 'This token is not valid.', 401)

  const body = (await req.json().catch(() => null)) as { id?: unknown; method?: string; params?: Record<string, unknown> } | null
  if (!body) return rpcError(null, -32700, 'Invalid JSON.', 400)
  const { id, method, params = {} } = body
  if (method === 'initialize') return ok(id, { protocolVersion: PROTOCOL, capabilities: { tools: {} }, serverInfo: { name: 'blanc-mcp', version: '2.0.0' } })
  if (method?.startsWith('notifications/')) return new NextResponse(null, { status: 202 })
  if (method === 'ping') return ok(id, {})
  if (method === 'tools/list') return ok(id, { tools: TOOLS })
  if (method !== 'tools/call') return rpcError(id, -32601, `Method not found: ${String(method)}`)

  const name = String(params.name || '')
  const args = (params.arguments || {}) as Record<string, unknown>
  await admin.from('workspace_tokens').update({ last_used_at: new Date().toISOString() }).eq('id', grant.id)

  try {
    if (name === 'list_brands') {
      const { data, error } = await admin.from('brands').select('id, name, created_at').eq('workspace_id', grant.workspace_id).is('archived_at', null)
      if (error) throw new Error(error.message)
      return text(id, { brands: data })
    }

    const brandId = String(args.brand_id || '')
    const { data: brand } = await admin.from('brands').select('id').eq('id', brandId).eq('workspace_id', grant.workspace_id).is('archived_at', null).maybeSingle()
    if (!brand) return text(id, 'This brand is not in your workspace.', true)

    if (name === 'read_brand_brain') {
      const { data, error } = await admin.from('beliefs').select('id, kind, polarity, statement, confidence, updated_at').eq('brand_id', brandId).eq('status', 'active').order('confidence', { ascending: false }).limit(100)
      if (error) throw new Error(error.message)
      return text(id, { brand_id: brandId, beliefs: data })
    }

    if (name === 'propose_brand_belief') {
      const statement = stripLongDashes(String(args.statement || '').trim()).slice(0, 600)
      if (statement.length < 6) return text(id, 'The statement is too short.', true)
      const kind = ['fact', 'rule', 'audience_trait', 'lesson'].includes(String(args.kind)) ? String(args.kind) : 'fact'
      const polarity = ['do', 'avoid', 'neutral'].includes(String(args.polarity)) ? String(args.polarity) : 'neutral'
      const { data, error } = await admin.from('beliefs').insert({ brand_id: brandId, kind, polarity, statement, confidence: 0.6, status: 'proposed', origin: 'ai' }).select('id').single()
      if (error) throw new Error(error.message)
      return text(id, { proposed: data.id, note: 'Waiting for approval in the Brand Brain.' })
    }

    if (name === 'get_calendar') {
      const { data, error } = await admin.from('brand_documents').select('data').eq('brand_id', brandId).single()
      if (error) throw new Error(error.message)
      return text(id, {
        brand_id: brandId,
        posts: (data.data?.calendar || []).map((p: Parameters<typeof getVerificationStatus>[0] & Record<string, unknown>) => ({
          id: p.id, date: p.date, platform: p.platform, format: p.format, topic: p.topic, caption: p.outerCaption || null,
          check: getVerificationStatus(p), published: p.publishResults || null,
        })),
      })
    }

    if (name === 'comment_on_post' || name === 'approve_post') {
      const postId = String(args.post_id || '')
      let refused = ''
      const saved = await updateBrandDocument(brandId, (doc) => {
        const post = (doc.calendar || []).find((p) => p.id === postId)
        if (!post) {
          refused = `Post "${postId}" is not in this calendar.`
          return null
        }
        if (name === 'approve_post') {
          const status = getVerificationStatus(post)
          if (status !== 'passed') {
            refused = `Cannot approve: ${getVerificationLabel(status, post.verificationReport?.issues.length || 0)}.`
            return null
          }
          return {
            ...doc,
            calendar: doc.calendar!.map((p) => (p.id === postId ? { ...p, stage1Approved: true } : p)),
            agencyTasks: (doc.agencyTasks || []).map((t: AgencyTask) => (getTaskPostId(t) === postId ? approveTask(t) : t)),
          }
        }
        const severity: 'minor' | 'major' = args.severity === 'major' ? 'major' : 'minor'
        const key = (doc.agencyTasks || []).find((t: AgencyTask) => getTaskPostId(t) === postId)?.id || postId
        const comment = {
          id: `mcp_c_${Date.now()}`, author: 'MCP', severity,
          text: stripLongDashes(String(args.comment || '')).slice(0, 1000),
          routedTo: severity === 'major' ? 'BLANC' : 'Copywriter & Art Director',
          createdAt: new Date().toISOString(),
        }
        const comments = (doc.postComments || {}) as Record<string, unknown[]>
        return { ...doc, postComments: { ...comments, [key]: [...(comments[key] || []), comment] } as typeof doc.postComments }
      })
      if (refused) return text(id, refused, true)
      if (!saved) return text(id, 'Could not save. Please retry.', true)
      return text(id, { ok: true, action: name, post_id: postId })
    }

    return rpcError(id, -32602, `Unknown tool: ${name}`)
  } catch (err) {
    safeLog('failed')
    return text(id, 'The tool call failed. Please retry.', true)
  }
})
