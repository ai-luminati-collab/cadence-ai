import type { NextRequest } from 'next/server'
import { getAdmin } from '@/lib/server/admin'
import { refuseUnlessCron } from '@/lib/server/cron-auth'
import { runDueAgents } from '@/lib/agents/scheduler'

export const maxDuration = 300
export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const refused = refuseUnlessCron(req)
  if (refused) return refused
  const admin = getAdmin()
  if (!admin) return Response.json({ enabled: false, ran: 0 })
  try {
    return Response.json(await runDueAgents(admin, new Date()))
  } catch {
    return Response.json({ error: 'BLANC could not run the background jobs.' }, { status: 503 })
  }
}
