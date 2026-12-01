import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { stripLongDashes } from '@/lib/text-hygiene'
import { getVerificationLabel, getVerificationStatus, type VerifiablePostLike } from '@/lib/verification-status'

/**
 * Native BLANC MCP Server (Streamable HTTP / JSON-RPC 2.0)
 *
 * Allows Claude Desktop, Cursor, or Antigravity to read/update your Brand Brain,
 * inspect or comment on your Calendar, approve posts, and trigger research scans.
 *
 * Security:
 * - Requires Authorization: Bearer <CADENCE_MCP_TOKEN> (never anonymous).
 * - Uses Supabase service role scoped strictly to requested workspace/brand.
 */

const MCP_PROTOCOL_VERSION = '2025-03-26'

const MCP_TOOLS = [
  {
    name: 'list_brands',
    description: 'List active brands in this BLANC workspace.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'read_brand_brain',
    description: 'Read all active verified facts, Do Playbook rules, and Avoid Guardrails from a brand Brain.',
    inputSchema: {
      type: 'object',
      properties: { brand_id: { type: 'string', description: 'Brand ID from list_brands' } },
      required: ['brand_id'],
    },
  },
  {
    name: 'add_brand_belief',
    description: 'Add a permanent verified fact, Do rule, or Avoid guardrail into the 3D Brand Brain.',
    inputSchema: {
      type: 'object',
      properties: {
        brand_id: { type: 'string' },
        kind: { type: 'string', enum: ['fact', 'rule', 'constitution', 'audience_trait', 'lesson', 'user_preference'] },
        polarity: { type: 'string', enum: ['do', 'avoid', 'neutral'] },
        statement: { type: 'string' },
      },
      required: ['brand_id', 'statement'],
    },
  },
  {
    name: 'get_calendar',
    description: 'Fetch scheduled posts and draft/approval statuses for a brand.',
    inputSchema: {
      type: 'object',
      properties: { brand_id: { type: 'string' } },
      required: ['brand_id'],
    },
  },
  {
    name: 'comment_on_post',
    description: 'Drop a minor (Copywriter/Art Director) or major (BLANC) comment on a calendar post.',
    inputSchema: {
      type: 'object',
      properties: {
        brand_id: { type: 'string' },
        post_id: { type: 'string' },
        severity: { type: 'string', enum: ['minor', 'major'] },
        comment: { type: 'string' },
      },
      required: ['brand_id', 'post_id', 'comment'],
    },
  },
  {
    name: 'approve_post',
    description: 'Explicitly approve a calendar post and stamp approval time.',
    inputSchema: {
      type: 'object',
      properties: { brand_id: { type: 'string' }, post_id: { type: 'string' } },
      required: ['brand_id', 'post_id'],
    },
  },
]

function getAdminSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) return null
  return createClient(url, key, { auth: { persistSession: false } })
}

function isAuthorized(req: NextRequest): { ok: boolean; reason?: string } {
  const expected = process.env.CADENCE_MCP_TOKEN?.trim()
  if (!expected) {
    return { ok: false, reason: 'CADENCE_MCP_TOKEN is not configured on the server yet.' }
  }
  const auth = req.headers.get('authorization') || ''
  const token = auth.replace(/^Bearer\s+/i, '').trim()
  if (!token || token !== expected) {
    return { ok: false, reason: 'Invalid or missing Bearer token.' }
  }
  return { ok: true }
}

function rpcOk(id: unknown, result: unknown) {
  return NextResponse.json({ jsonrpc: '2.0', id: id ?? null, result })
}

function rpcError(id: unknown, code: number, message: string, status = 200) {
  return NextResponse.json(
    { jsonrpc: '2.0', id: id ?? null, error: { code, message: stripLongDashes(message) } },
    { status }
  )
}

export async function GET() {
  return NextResponse.json({
    name: 'cadence-mcp',
    version: '1.0.0',
    protocol: MCP_PROTOCOL_VERSION,
    configured: Boolean(process.env.CADENCE_MCP_TOKEN && process.env.SUPABASE_SERVICE_ROLE_KEY),
    tools: MCP_TOOLS.map((t) => t.name),
  })
}

export async function POST(req: NextRequest) {
  const auth = isAuthorized(req)
  if (!auth.ok) {
    return rpcError(null, -32001, auth.reason || 'Unauthorized', 401)
  }

  let body: { id?: unknown; method?: string; params?: Record<string, unknown> }
  try {
    body = await req.json()
  } catch {
    return rpcError(null, -32700, 'Parse error: invalid JSON body.', 400)
  }

  const { id, method, params = {} } = body

  if (method === 'initialize') {
    return rpcOk(id, {
      protocolVersion: MCP_PROTOCOL_VERSION,
      capabilities: { tools: {} },
      serverInfo: { name: 'cadence-mcp', version: '1.0.0' },
    })
  }

  if (method === 'notifications/initialized' || method === 'ping') {
    return rpcOk(id, {})
  }

  if (method === 'tools/list') {
    return rpcOk(id, { tools: MCP_TOOLS })
  }

  if (method !== 'tools/call') {
    return rpcError(id, -32601, `Method not found: ${String(method)}`)
  }

  const toolName = String(params.name || '')
  const args = (params.arguments || {}) as Record<string, unknown>
  const db = getAdminSupabase()
  if (!db) {
    return rpcOk(id, {
      isError: true,
      content: [{ type: 'text', text: 'SUPABASE_SERVICE_ROLE_KEY is not configured in Vercel yet.' }],
    })
  }

  try {
    if (toolName === 'list_brands') {
      const { data, error } = await db
        .from('brands')
        .select('id, name, industry, archived_at, updated_at')
        .is('archived_at', null)
        .order('updated_at', { ascending: false })
        .limit(25)
      if (error) throw new Error(error.message)
      return rpcOk(id, { content: [{ type: 'text', text: JSON.stringify({ brands: data || [] }, null, 2) }] })
    }

    if (toolName === 'read_brand_brain') {
      const brandId = String(args.brand_id || '')
      const { data, error } = await db
        .from('beliefs')
        .select('id, kind, polarity, statement, confidence, status, origin, updated_at')
        .eq('brand_id', brandId)
        .neq('status', 'retired')
        .order('confidence', { ascending: false })
        .limit(60)
      if (error) throw new Error(error.message)
      return rpcOk(id, { content: [{ type: 'text', text: JSON.stringify({ brand_id: brandId, beliefs: data || [] }, null, 2) }] })
    }

    if (toolName === 'add_brand_belief') {
      const brandId = String(args.brand_id || '')
      const statement = stripLongDashes(String(args.statement || '').trim())
      if (!brandId || !statement) throw new Error('brand_id and statement are required.')

      const { data: brandRow } = await db.from('brands').select('workspace_id').eq('id', brandId).single()
      if (!brandRow) throw new Error(`Brand ${brandId} not found.`)

      const { data, error } = await db
        .from('beliefs')
        .insert({
          workspace_id: brandRow.workspace_id,
          brand_id: brandId,
          kind: String(args.kind || 'fact'),
          polarity: String(args.polarity || 'do'),
          statement,
          confidence: 0.92,
          status: 'active',
          origin: 'user',
        })
        .select('id, kind, polarity, statement')
        .single()
      if (error) throw new Error(error.message)
      return rpcOk(id, { content: [{ type: 'text', text: JSON.stringify({ added: data }, null, 2) }] })
    }

    if (toolName === 'get_calendar') {
      const brandId = String(args.brand_id || '')
      const { data, error } = await db.from('brand_states').select('data').eq('brand_id', brandId).single()
      if (error) throw new Error(error.message)
      const stateData = (data?.data || {}) as Record<string, unknown>
      return rpcOk(id, {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              {
                brand_id: brandId,
                calendar: stateData.calendar || [],
                tasks: stateData.agencyTasks || [],
              },
              null,
              2
            ),
          },
        ],
      })
    }

    if (toolName === 'comment_on_post' || toolName === 'approve_post') {
      const brandId = String(args.brand_id || '')
      const postId = String(args.post_id || '')
      const { data, error } = await db.from('brand_states').select('data, version').eq('brand_id', brandId).single()
      if (error || !data) throw new Error('Brand state not found.')

      const stateData = { ...(data.data as Record<string, unknown>) }
      const tasks = Array.isArray(stateData.agencyTasks) ? [...(stateData.agencyTasks as Record<string, unknown>[])] : []

      if (toolName === 'approve_post') {
        const calendar = Array.isArray(stateData.calendar)
          ? (stateData.calendar as Array<Record<string, unknown>>)
          : []
        const matchedTask = tasks.find((t) => t.id === postId || t.linkedPostId === postId)
        const taskLinkedPostId =
          typeof matchedTask?.linkedPostId === 'string'
            ? matchedTask.linkedPostId
            : typeof (matchedTask?.payload as Record<string, unknown> | undefined)?.postId === 'string'
              ? String((matchedTask?.payload as Record<string, unknown>).postId)
              : ''
        const calPost =
          calendar.find((c) => c.id === postId) ||
          (taskLinkedPostId ? calendar.find((c) => c.id === taskLinkedPostId) : undefined)

        if (!calPost) {
          return rpcOk(id, {
            isError: true,
            content: [{ type: 'text', text: `Cannot approve: post "${postId}" was not found in this brand's calendar.` }],
          })
        }

        const verifStatus = getVerificationStatus(calPost as unknown as VerifiablePostLike)
        if (verifStatus !== 'passed') {
          const issueCount = Array.isArray((calPost.verificationReport as { issues?: unknown[] } | undefined)?.issues)
            ? ((calPost.verificationReport as { issues?: unknown[] }).issues || []).length
            : 0
          return rpcOk(id, {
            isError: true,
            content: [
              {
                type: 'text',
                text: `Cannot approve post "${postId}": verification status is "${verifStatus}" (${getVerificationLabel(verifStatus, issueCount)}). Run verification and ensure it passes before approving.`,
              },
            ],
          })
        }

        const now = new Date().toISOString()
        stateData.calendar = calendar.map((c) =>
          c.id === calPost.id ? { ...c, stage1Approved: true } : c
        )
        stateData.agencyTasks = tasks.map((t) =>
          t.id === postId || t.linkedPostId === postId || t.linkedPostId === calPost.id
            ? { ...t, status: 'approved', updatedAt: now }
            : t
        )
      } else {
        const commentsMap = { ...((stateData.postComments as Record<string, unknown[]>) || {}) }
        const existing = Array.isArray(commentsMap[postId]) ? [...commentsMap[postId]] : []
        const severity = args.severity === 'major' ? 'major' : 'minor'
        existing.push({
          id: `mcp_c_${Date.now()}`,
          author: 'Claude (MCP)',
          severity,
          text: stripLongDashes(String(args.comment || '')),
          routedTo: severity === 'major' ? 'BLANC' : 'Copywriter & Art Director',
          createdAt: new Date().toISOString(),
        })
        commentsMap[postId] = existing
        stateData.postComments = commentsMap
      }

      const { error: upErr } = await db
        .from('brand_states')
        .update({ data: stateData, version: Number(data.version || 0) + 1 })
        .eq('brand_id', brandId)
      if (upErr) throw new Error(upErr.message)

      return rpcOk(id, {
        content: [{ type: 'text', text: JSON.stringify({ ok: true, action: toolName, brand_id: brandId, post_id: postId }) }],
      })
    }

    return rpcError(id, -32602, `Unknown tool: ${toolName}`)
  } catch (err) {
    return rpcOk(id, {
      isError: true,
      content: [{ type: 'text', text: stripLongDashes(err instanceof Error ? err.message : 'Tool call failed.') }],
    })
  }
}
