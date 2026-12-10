import { requireUser } from '@/lib/auth/session'
import { getAdmin } from '@/lib/server/admin'
import { workspaceEntitlement } from '@/lib/billing/entitlements'
import { billingEnabled, findPlan, planConfig } from '@/lib/billing/plans'
import type { Limits } from './model'
export async function access(brandId: string, write: boolean) {
  const { user, supabase } = await requireUser()
  const { data } = await supabase
    .from('brands')
    .select('workspace_id')
    .eq('id', brandId)
    .is('archived_at', null)
    .maybeSingle()
  if (!data || (write && !(await supabase.rpc('ws_can', { ws: data.workspace_id, need: 'edit' })).data))
    throw Error('Access denied')
  const admin = getAdmin()
  if (!admin) throw Error('No server connection')
  const entitlement = billingEnabled() ? await workspaceEntitlement(admin, data.workspace_id) : null
  if (billingEnabled() && (!entitlement || (write && entitlement.access === 'read_only'))) throw Error('No access')
  const plan = entitlement?.plan ?? findPlan('starter') ?? planConfig().plans[0]
  const limits: Limits = {
    name: plan.name,
    channels: plan.limits.channels,
    reelsPerMonth: plan.limits.reelsPerMonth,
    email: !!process.env.RESEND_API_KEY?.trim(),
  }
  return { admin, user, supabase, limits }
}
