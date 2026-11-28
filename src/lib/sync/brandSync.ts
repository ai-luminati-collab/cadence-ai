/**
 * Brand sync: server + local IndexedDB cache with zero-data-loss merging.
 *
 * - On load: fetch all server brands and preserve any local-only unsynced brands
 *   (uploading them to server, never silently discarding them if a network call fails).
 * - On change: debounce saves, plus expose flushBrandSync() for immediate persistence
 *   after critical milestones (brand creation, research approval, strategy approval).
 */

import { ensureWorkspace, listBrands, createBrandRecord, saveBrandState, archiveBrand } from '@/actions/workspace'
import { importLegacyRules } from '@/actions/beliefs'
import type { BrandData } from '@/stores/brand'

type BrandMap = Record<string, BrandData>
interface SyncedCopy { version: number; json: string; data: BrandData }

const synced = new Map<string, SyncedCopy>()
let enabled = false
let timer: ReturnType<typeof setTimeout> | null = null
let latest: BrandMap | null = null
let saving: Promise<void> | null = null
let applyRemote: ((id: string, data: BrandData) => void) | null = null

const SAVE_DELAY_MS = 1200
const stable = (v: unknown) => JSON.stringify(v ?? null)

/** The store registers how to apply a merged copy that came back from the server. */
export function onRemoteBrand(fn: (id: string, data: BrandData) => void) {
  applyRemote = fn
}

export function isServerSyncEnabled() {
  return enabled
}

/**
 * Load brands from the server, migrating local-only brands up without ever
 * discarding a newly created local brand on transient failure.
 */
export async function loadFromServer(localBrands: BrandMap): Promise<BrandMap | null> {
  try {
    const ws = await ensureWorkspace()
    if (!ws.ok || ws.data.length === 0) return null
    const listed = await listBrands()
    if (!listed.ok) return null

    const result: BrandMap = {}
    for (const b of listed.data) {
      const data = { ...(b.data as BrandData), id: b.id }
      result[b.id] = data
      synced.set(b.id, { version: b.version, json: stable(data), data })
    }

    // Migrate brands that only exist locally in this browser.
    // Never drop a local brand silently if createBrandRecord hits a transient error.
    for (const [id, brand] of Object.entries(localBrands || {})) {
      if (result[id] || !brand) continue
      const created = await createBrandRecord(id, brand, { imported: true })
      if (created.ok) {
        result[id] = brand
        synced.set(id, { version: created.data.version, json: stable(brand), data: brand })
        const info = brand.brandInfo
        if (info?.aiKnowledgeBase?.length || info?.knowledgeRules?.length) {
          await importLegacyRules(id, info.aiKnowledgeBase || [], info.knowledgeRules || []).catch(() => {})
        }
      } else {
        const isArchived = typeof created.error === 'string' && /archived/i.test(created.error)
        if (!isArchived) {
          result[id] = brand
        }
      }
    }

    enabled = true
    if (typeof window !== 'undefined') {
      window.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') void flush()
      })
    }
    return result
  } catch (e) {
    console.warn('Brand sync unavailable, keeping local copy:', e)
    return null
  }
}

/** Called on every store write. Debounced. */
export function scheduleSave(brands: BrandMap) {
  latest = brands
  if (!enabled) return
  if (timer) clearTimeout(timer)
  timer = setTimeout(() => void flush(), SAVE_DELAY_MS)
}

/** Force an immediate sync after key milestones (brand creation, approvals). */
export async function flushBrandSync(brands?: BrandMap): Promise<void> {
  if (brands) latest = brands
  if (!enabled) return
  await flush()
}

async function flush(): Promise<void> {
  if (timer) { clearTimeout(timer); timer = null }
  if (saving) { await saving; if (!latest) return }
  const brands = latest
  latest = null
  if (!brands || !enabled) return
  saving = pushChanges(brands).finally(() => { saving = null })
  await saving
}

async function pushChanges(brands: BrandMap) {
  for (const [id, brand] of Object.entries(brands)) {
    if (!brand) continue
    const json = stable(brand)
    const copy = synced.get(id)
    if (!copy) {
      const created = await createBrandRecord(id, brand)
      if (created.ok) synced.set(id, { version: created.data.version, json, data: brand })
      else console.warn(`Could not create brand ${id} on the server:`, created.error)
      continue
    }
    if (copy.json === json) continue
    await saveWithMerge(id, brand, copy)
  }

  for (const id of [...synced.keys()]) {
    if (brands[id]) continue
    const res = await archiveBrand(id)
    if (res.ok) synced.delete(id)
    else console.warn(`Could not archive brand ${id}:`, res.error)
  }
}

async function saveWithMerge(id: string, local: BrandData, base: SyncedCopy, attempt = 0): Promise<void> {
  const res = await saveBrandState(id, local, base.version)
  if (res.ok) {
    synced.set(id, { version: res.data.version, json: stable(local), data: local })
    return
  }
  if (!res.conflict || !res.server || attempt >= 2) {
    console.warn(`Saving brand ${id} failed:`, res.error)
    return
  }

  const server = { ...(res.server.data as BrandData), id }
  const merged: Record<string, unknown> = { ...server }
  const baseData = base.data as unknown as Record<string, unknown>
  const localData = local as unknown as Record<string, unknown>
  for (const key of Object.keys(localData)) {
    if (stable(localData[key]) !== stable(baseData[key])) merged[key] = localData[key]
  }
  const mergedBrand = merged as unknown as BrandData
  const serverCopy: SyncedCopy = { version: res.server.version, json: stable(server), data: server }
  synced.set(id, serverCopy)
  applyRemote?.(id, mergedBrand)
  await saveWithMerge(id, mergedBrand, serverCopy, attempt + 1)
}
