import type { BrandData } from '@/stores/brand'
import { getAdmin } from './admin'

/**
 * Change a brand from a background job. Reads, changes and saves only if nobody saved in between,
 * otherwise starts again from the newer copy. Return null from `change` to leave it alone.
 */
export async function updateBrandDocument(brandId: string, change: (doc: BrandData) => BrandData | null): Promise<boolean> {
  const admin = getAdmin()
  if (!admin) return false
  for (let attempt = 0; attempt < 5; attempt++) {
    const { data: row } = await admin.from('brand_documents').select('data, version').eq('brand_id', brandId).maybeSingle()
    if (!row) return false
    const next = change(row.data as BrandData)
    if (!next) return true
    const { data: saved } = await admin
      .from('brand_documents')
      .update({ data: next, version: row.version + 1, updated_at: new Date().toISOString() })
      .eq('brand_id', brandId)
      .eq('version', row.version)
      .select('version')
    if (saved?.length) return true
  }
  return false
}
