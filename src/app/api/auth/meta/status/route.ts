import type { NextRequest } from 'next/server'
import { chooseAccount, connectionStatus, disconnect } from '@/lib/server/oauth-finish'

export const GET = (req: NextRequest) => connectionStatus(req, 'meta')
export const DELETE = (req: NextRequest) => disconnect(req, 'meta')
/** Choose which shared Page belongs to this brand. */
export const POST = (req: NextRequest) => chooseAccount(req)
