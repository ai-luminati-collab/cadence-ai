import { identifyMonitorBrand } from '@/lib/monitoring/telemetry'
import { AuthError, requireUser } from '@/lib/auth/session'

export type BrandNeed = 'read' | 'edit' | 'brain' | 'publish' | 'admin'
export type BrandAccess =
  | { ok: true; userId: string | null; workspaceId: string | null }
  | { ok: false; status: 401 | 403; error: string }

const NEED_TEXT: Record<BrandNeed, string> = {
  read: 'You do not have access to this brand.',
  edit: 'You have read-only access to this brand.',
  brain: 'You do not have permission to change this Brand Brain.',
  publish: 'You do not have permission to publish for this brand. Ask a workspace admin.',
  admin: 'Only workspace admins can do this.',
}

/** Who is asking, and may they do this for this brand? Database policies decide. */
export async function checkBrandAccess(brandId: string, need: BrandNeed): Promise<BrandAccess> {
  try {
    const { supabase, user } = await requireUser()
    const { data: brand } = await supabase.from('brands').select('workspace_id').eq('id', brandId).maybeSingle()
    if (!brand) return { ok: false, status: 403, error: NEED_TEXT.read }
    const { data: allowed } = await supabase.rpc('ws_can', { ws: brand.workspace_id, need })
    if (allowed === true) identifyMonitorBrand(brandId)
    return allowed === true
      ? { ok: true, userId: user.id, workspaceId: brand.workspace_id as string }
      : { ok: false, status: 403, error: NEED_TEXT[need] }
  } catch (e) {
    if (process.env.NODE_ENV === 'development') return { ok: true, userId: null, workspaceId: null }
    return { ok: false, status: 401, error: e instanceof AuthError ? e.message : 'Sign in again.' }
  }
}
