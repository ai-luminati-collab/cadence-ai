import { withApiTelemetry } from '@/lib/monitoring/telemetry'
import type { NextRequest } from 'next/server'
import { connectionStatus, disconnect } from '@/lib/server/oauth-finish'

export const GET = withApiTelemetry("api/auth/linkedin/status", (req: NextRequest) => connectionStatus(req, 'linkedin'))
export const DELETE = withApiTelemetry("api/auth/linkedin/status", (req: NextRequest) => disconnect(req, 'linkedin'))
