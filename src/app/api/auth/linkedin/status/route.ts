import type { NextRequest } from 'next/server'
import { connectionStatus, disconnect } from '@/lib/server/oauth-finish'

export const GET = (req: NextRequest) => connectionStatus(req, 'linkedin')
export const DELETE = (req: NextRequest) => disconnect(req, 'linkedin')
