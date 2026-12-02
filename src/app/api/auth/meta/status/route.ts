import { withApiTelemetry } from '@/lib/monitoring/telemetry'
import type { NextRequest } from 'next/server'
import { chooseAccount, connectionStatus, disconnect } from '@/lib/server/oauth-finish'

export const GET = withApiTelemetry("api/auth/meta/status", (req: NextRequest) => connectionStatus(req, 'meta'))
export const DELETE = withApiTelemetry("api/auth/meta/status", (req: NextRequest) => disconnect(req, 'meta'))
/** Choose which shared Page belongs to this brand. */
export const POST = withApiTelemetry("api/auth/meta/status", (req: NextRequest) => chooseAccount(req))
