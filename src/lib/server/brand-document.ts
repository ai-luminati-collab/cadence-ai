import type { SupabaseClient } from '@supabase/supabase-js'
import type { BrandData } from '@/stores/brand'
import { getAdmin } from './admin'

export interface BrandDocumentSnapshot {
  data: BrandData
  version: number
}

/** Read the current brand document and version from Postgres. */
export async function readBrandDocument(
  brandId: string,
  client?: SupabaseClient | null,
): Promise<BrandDocumentSnapshot | null> {
  const db = client || getAdmin()
  if (!db) return null
  const { data: row } = await db.from('brand_documents').select('data, version').eq('brand_id', brandId).maybeSingle()
  if (!row) return null
  return { data: { ...(row.data as BrandData), id: brandId }, version: row.version as number }
}

/**
 * Change a brand from a background job with optimistic concurrency control.
 * Returns the saved snapshot on success.
 */
export async function updateBrandDocumentVersioned(
  brandId: string,
  change: (doc: BrandData) => BrandData | null,
  client?: SupabaseClient | null,
): Promise<{ ok: boolean; version?: number; data?: BrandData }> {
  const db = client || getAdmin()
  if (!db) return { ok: false }
  for (let attempt = 0; attempt < 5; attempt++) {
    const { data: row } = await db.from('brand_documents').select('data, version').eq('brand_id', brandId).maybeSingle()
    if (!row) return { ok: false }
    const currentData = { ...(row.data as BrandData), id: brandId }
    const rawNext = change(currentData)
    if (!rawNext) return { ok: true, version: row.version as number, data: currentData }
    // Phase 1, Item A: once a brand has migrated to per-row `posts`, nothing writes posts into `brand_documents` again.
    const migrated = Boolean(
      (currentData as BrandData & { postsMigratedAt?: string }).postsMigratedAt ||
      (rawNext as BrandData & { postsMigratedAt?: string }).postsMigratedAt,
    )
    const next = migrated && Array.isArray(rawNext.calendar) && rawNext.calendar.length > 0
      ? { ...rawNext, calendar: [] }
      : rawNext
    const nextVersion = (row.version as number) + 1
    const { data: saved } = await db
      .from('brand_documents')
      .update({ data: next, version: nextVersion, updated_at: new Date().toISOString() })
      .eq('brand_id', brandId)
      .eq('version', row.version)
      .select('version')
    if (saved?.length) return { ok: true, version: nextVersion, data: next }
  }
  return { ok: false }
}

/**
 * Change a brand from a background job. Reads, changes and saves only if nobody saved in between,
 * otherwise starts again from the newer copy. Return null from `change` to leave it alone.
 */
export async function updateBrandDocument(
  brandId: string,
  change: (doc: BrandData) => BrandData | null,
  client?: SupabaseClient | null,
): Promise<boolean> {
  const res = await updateBrandDocumentVersioned(brandId, change, client)
  return res.ok
}
