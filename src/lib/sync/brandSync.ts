/**
 * Bulletproof brand sync: Supabase Postgres (source of truth) + local IndexedDB cache.
 *
 * Key guarantees:
 * 1. Never stays permanently disabled after an initial unauthenticated load.
 *    If a user signs in later, any sync/flush call automatically bootstraps the workspace.
 * 2. Exposes observable sync status (`idle | syncing | saved | error | offline`) so the UI
 *    always confirms when brand work is persisted to the cloud database.
 * 3. Recovers cleanly from duplicate-key conflicts (`23505`) by fetching the server version
 *    and merging/saving instead of silently dropping updates.
 */

import { ensureWorkspace, listBrands, createBrandRecord, archiveBrand, type saveBrandState } from '@/actions/workspace'
import { mergeBrandThreeWay } from '@/lib/brand-merge'
import { importLegacyRules } from '@/actions/beliefs'
import type { BrandData } from '@/stores/brand'

type BrandMap = Record<string, BrandData>
interface SyncedCopy { version: number; json: string; data: BrandData }

export type CloudSyncState = 'idle' | 'syncing' | 'saved' | 'offline' | 'error'

export interface SyncStatusSnapshot {
  state: CloudSyncState
  lastSavedAt: string | null
  lastError: string | null
  workspaceName: string | null
  brandCount: number
}

const synced = new Map<string, SyncedCopy>()
let enabled = false
let bootstrapping: Promise<BrandMap | null> | null = null
let timer: ReturnType<typeof setTimeout> | null = null
let latest: BrandMap | null = null
let saving: Promise<void> | null = null
let applyRemote: ((id: string, data: BrandData, snapshot: BrandData) => void) | null = null
let visibilityListenerAttached = false

let statusSnapshot: SyncStatusSnapshot = {
  state: 'idle',
  lastSavedAt: null,
  lastError: null,
  workspaceName: null,
  brandCount: 0,
}

const statusListeners = new Set<(snap: SyncStatusSnapshot) => void>()

async function saveOverHttp(id: string, data: BrandData, baseVersion: number): ReturnType<typeof saveBrandState> {
  const res = await fetch('/api/brands/save', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ brandId: id, data, baseVersion }),
  })
  const json = await res.json().catch(() => null)
  return json && typeof json.ok === 'boolean'
    ? json
    : { ok: false, error: res.status === 413 ? 'This brand is too large to save. Remove some embedded images.' : `Saving failed (${res.status}).` }
}

const SAVE_DELAY_MS = 900
const stable = (v: unknown) => JSON.stringify(v ?? null)

function emitStatus(patch: Partial<SyncStatusSnapshot>) {
  statusSnapshot = { ...statusSnapshot, ...patch }
  for (const listener of statusListeners) {
    try {
      listener(statusSnapshot)
    } catch {
      // Ignore subscriber errors
    }
  }
}

export function getSyncStatus(): SyncStatusSnapshot {
  return statusSnapshot
}

export function subscribeSyncStatus(listener: (snap: SyncStatusSnapshot) => void): () => void {
  statusListeners.add(listener)
  listener(statusSnapshot)
  return () => {
    statusListeners.delete(listener)
  }
}

/** The store registers how to apply a merged copy that came back from the server. */
export function onRemoteBrand(fn: (id: string, data: BrandData, snapshot: BrandData) => void) {
  applyRemote = fn
}

/** Last copy of a brand the server confirmed. Proof of what is saved, unlike the global status. */
export function getLastSavedBrand(brandId: string): BrandData | null {
  return synced.get(brandId)?.data || null
}

export function isServerSyncEnabled() {
  return enabled
}

/** Reset sync cache on sign-out so a different account starts clean. */
export function resetBrandSyncSession() {
  synced.clear()
  enabled = false
  latest = null
  if (timer) {
    clearTimeout(timer)
    timer = null
  }
  emitStatus({
    state: 'idle',
    lastSavedAt: null,
    lastError: null,
    workspaceName: null,
    brandCount: 0,
  })
}

/**
 * Load brands from Supabase, migrating any local-only unsynced brands up without
 * ever discarding work on transient failure.
 */
export async function loadFromServer(localBrands: BrandMap): Promise<BrandMap | null> {
  if (bootstrapping) return bootstrapping

  bootstrapping = (async () => {
    emitStatus({ state: 'syncing', lastError: null })
    try {
      const ws = await ensureWorkspace()
      if (!ws.ok || ws.data.length === 0) {
        const msg = ws.ok ? 'No workspace found.' : ws.error
        const isAuthErr = /session|sign in|expired|auth/i.test(msg)
        emitStatus({
          state: isAuthErr ? 'offline' : 'error',
          lastError: isAuthErr ? null : msg,
        })
        return null
      }

      const workspaceName = ws.data[0]?.name || 'BLANC Workspace'
      const listed = await listBrands()
      if (!listed.ok) {
        emitStatus({ state: 'error', lastError: listed.error, workspaceName })
        return null
      }

      const result: BrandMap = {}
      for (const b of listed.data) {
        const data = { ...(b.data as BrandData), id: b.id }
        const json = stable(data)
        // Already loaded once here: keep this browser's unsaved work AND what changed elsewhere
        const previous = synced.get(b.id)
        const local = localBrands?.[b.id]
        result[b.id] = previous && local ? mergeBrandThreeWay(previous.data, local, data) : data
        synced.set(b.id, { version: b.version, json, data: JSON.parse(json) as BrandData })
      }

      // Migrate brands that only exist locally in this browser up to Supabase.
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
      if (typeof window !== 'undefined' && !visibilityListenerAttached) {
        visibilityListenerAttached = true
        window.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'hidden') void flush()
        })
      }

      emitStatus({
        state: 'saved',
        lastSavedAt: new Date().toISOString(),
        lastError: null,
        workspaceName,
        brandCount: Object.keys(result).length,
      })
      return result
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Cloud sync unavailable.'
      console.warn('Brand sync unavailable, keeping local copy:', e)
      emitStatus({ state: 'error', lastError: msg })
      return null
    } finally {
      bootstrapping = null
    }
  })()

  return bootstrapping
}

/** Called on every store write. Debounced, and auto-bootstraps if auth finished after first load. */
export function scheduleSave(brands: BrandMap) {
  latest = brands
  if (timer) clearTimeout(timer)
  timer = setTimeout(() => void flush(), SAVE_DELAY_MS)
}

/** Force an immediate cloud sync after key milestones (brand creation, approvals, sign-in). */
export async function flushBrandSync(brands?: BrandMap): Promise<boolean> {
  if (brands) latest = brands
  await flush()
  return statusSnapshot.state === 'saved'
}

/**
 * Explicit user-initiated brand deletion ONLY.
 * Never called automatically from background sync snapshots.
 */
export async function archiveBrandOnServer(brandId: string): Promise<boolean> {
  if (!brandId) return false
  try {
    const res = await archiveBrand(brandId)
    if (res.ok) {
      synced.delete(brandId)
      return true
    }
    return false
  } catch {
    return false
  }
}

async function flush(): Promise<void> {
  if (timer) { clearTimeout(timer); timer = null }
  if (saving) { await saving }

  // Drain every queued snapshot sequentially so fast mutations (e.g. Chat calendar rebuild + thread save) NEVER drop
  while (latest) {
    const brands = latest
    latest = null

    // Self-heal: if initial load happened before login, bootstrap server sync right now!
    if (!enabled) {
      const hydrated = await loadFromServer(brands)
      if (!hydrated || !enabled) return
    }

    saving = pushChanges(brands).finally(() => { saving = null })
    await saving
  }
}

async function pushChanges(brands: BrandMap) {
  let hadError: string | null = null
  let wroteAny = false

  emitStatus({ state: 'syncing', lastError: null })

  for (const [id, brand] of Object.entries(brands)) {
    if (!brand) continue
    const json = stable(brand)
    const copy = synced.get(id)

    if (!copy) {
      const created = await createBrandRecord(id, brand)
      if (created.ok) {
        synced.set(id, { version: created.data.version, json, data: JSON.parse(json) as BrandData })
        wroteAny = true
      } else if (created.conflict) {
        // Brand already exists on server: fetch latest version and save our changes onto it
        const listed = await listBrands()
        const existing = listed.ok ? listed.data.find((b) => b.id === id) : null
        if (existing) {
          const baseCopy: SyncedCopy = {
            version: existing.version,
            json: stable(existing.data),
            data: { ...(existing.data as BrandData), id },
          }
          synced.set(id, baseCopy)
          const err = await saveWithMerge(id, brand, baseCopy)
          if (err) hadError = err
          else wroteAny = true
        } else {
          hadError = created.error
        }
      } else {
        console.warn(`Could not create brand ${id} on the server:`, created.error)
        hadError = created.error
      }
      continue
    }

    if (copy.json === json) continue
    const err = await saveWithMerge(id, brand, copy)
    if (err) hadError = err
    else wroteAny = true
  }

  // SAFETY INVARIANT (NEW-P0-1): NEVER implicitly archive/delete brands inside pushChanges
  // just because a local snapshot (e.g. fresh /onboarding/v2 load) does not contain them yet.
  // Brands are ONLY archived via explicit user-confirmed `archiveBrandOnServer(id)`.

  if (hadError) {
    emitStatus({
      state: 'error',
      lastError: hadError,
      brandCount: Object.keys(brands).length,
    })
  } else {
    emitStatus({
      state: 'saved',
      lastSavedAt: wroteAny ? new Date().toISOString() : statusSnapshot.lastSavedAt || new Date().toISOString(),
      lastError: null,
      brandCount: Object.keys(brands).length,
    })
  }
}

async function saveWithMerge(id: string, local: BrandData, base: SyncedCopy, attempt = 0): Promise<string | null> {
  const localJson = stable(local)
  const res = await saveOverHttp(id, local, base.version)
  if (res.ok) {
    synced.set(id, { version: res.data.version, json: localJson, data: JSON.parse(localJson) as BrandData })
    return null
  }
  if (!res.conflict || !res.server || attempt >= 2) {
    console.warn(`Saving brand ${id} failed:`, res.error)
    return res.error
  }

  const server = { ...(res.server.data as BrandData), id }
  const serverJson = stable(server)
  const mergedBrand = mergeBrandThreeWay(base.data, local, server)
  const serverCopy: SyncedCopy = { version: res.server.version, json: serverJson, data: JSON.parse(serverJson) as BrandData }
  synced.set(id, serverCopy)
  applyRemote?.(id, mergedBrand, local)
  return await saveWithMerge(id, mergedBrand, serverCopy, attempt + 1)
}
