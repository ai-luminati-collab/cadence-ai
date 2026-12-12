/**
 * Bulletproof brand sync: Supabase Postgres (source of truth) + local IndexedDB cache.
 *
 * Key guarantees:
 * 1. Never stays permanently disabled after an initial unauthenticated load.
 *    If a user signs in later, any sync/flush call automatically bootstraps the workspace.
 * 2. Exposes observable sync status (`idle | syncing | saved | error | offline`) so the UI
 *    always confirms when brand work is persisted.
 * 3. Recovers cleanly from duplicate-key conflicts (`23505`) by fetching the server version
 *    and merging/saving instead of silently dropping updates.
 * 4. Persists the last server-acknowledged base copy + dirty flags across reloads so
 *    reloading while saving NEVER wipes newly added ideas or edits (AG-05).
 */

import { ensureWorkspace, listBrands, createBrandRecord, archiveBrand, type saveBrandState } from '@/actions/workspace'
import { mergeBrandThreeWay } from '@/lib/brand-merge'
import { BUDGETS } from '@/lib/copy-jobs'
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

const DIRTY_STORAGE_KEY = 'blanc-dirty-brands-v1'
const BASE_IDB_PREFIX = 'blanc-sync-base::'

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

function readDirtyBrands(): Set<string> {
  if (typeof localStorage === 'undefined') return new Set()
  try {
    const raw = localStorage.getItem(DIRTY_STORAGE_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return new Set(Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [])
  } catch {
    return new Set()
  }
}

function writeDirtyBrands(set: Set<string>) {
  if (typeof localStorage === 'undefined') return
  try {
    if (set.size === 0) localStorage.removeItem(DIRTY_STORAGE_KEY)
    else localStorage.setItem(DIRTY_STORAGE_KEY, JSON.stringify(Array.from(set)))
  } catch {
    // Ignore storage quota errors
  }
}

export function markBrandDirty(brandId: string) {
  const dirty = readDirtyBrands()
  dirty.add(brandId)
  writeDirtyBrands(dirty)
}

function clearBrandDirty(brandId: string) {
  const dirty = readDirtyBrands()
  if (dirty.delete(brandId)) writeDirtyBrands(dirty)
}

async function readPersistedBase(brandId: string): Promise<BrandData | null> {
  if (typeof window === 'undefined') return null
  try {
    const { get } = await import('idb-keyval')
    const raw = await get(BASE_IDB_PREFIX + brandId)
    return typeof raw === 'string' ? (JSON.parse(raw) as BrandData) : null
  } catch {
    return null
  }
}

async function writePersistedBase(brandId: string, json: string): Promise<void> {
  if (typeof window === 'undefined') return
  try {
    const { set } = await import('idb-keyval')
    await set(BASE_IDB_PREFIX + brandId, json)
  } catch {
    // Ignore IDB write failures
  }
}

/**
 * Fallback merge when a brand had unsaved local edits at reload time and no persisted base existed yet.
 * Preserves newly added local calendar ideas/posts while keeping server-completed copy intact.
 */
export function mergeUnsavedLocalOnReload(local: BrandData, server: BrandData): BrandData {
  const serverCal = server.calendar || []
  const localCal = local.calendar || []
  const serverById = new Map(serverCal.map(p => [p.id, p]))
  const mergedCal = localCal.map(localPost => {
    const serverPost = serverById.get(localPost.id)
    if (!serverPost) return localPost // New local idea added before reload (e.g. Full Month)
    return mergeBrandThreeWay(serverPost, localPost, serverPost)
  })
  const localIds = new Set(localCal.map(p => p.id))
  for (const sPost of serverCal) {
    if (!localIds.has(sPost.id)) mergedCal.push(sPost)
  }
  return {
    ...server,
    ...local,
    calendar: mergedCal,
    calendarExpandedToMonth: Boolean(local.calendarExpandedToMonth || server.calendarExpandedToMonth),
  }
}

async function saveOverHttp(
  id: string,
  data: BrandData,
  baseVersion: number,
  options?: { keepalive?: boolean },
): ReturnType<typeof saveBrandState> {
  try {
    const body = JSON.stringify({ brandId: id, data, baseVersion })
    const useKeepalive = Boolean(options?.keepalive) && body.length <= 60_000
    const res = await fetch('/api/brands/save', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
      ...(useKeepalive ? { keepalive: true } : { signal: AbortSignal.timeout(BUDGETS.saveMs) }),
    })
    const json = await res.json().catch(() => null)
    return json && typeof json.ok === 'boolean'
      ? json
      : { ok: false, error: res.status === 413 ? 'This brand is too large to save. Remove some embedded images.' : `Saving failed (${res.status}).` }
  } catch (err) {
    const isTimeout = err instanceof DOMException && err.name === 'TimeoutError'
    return { ok: false, error: isTimeout ? 'Saving took too long. Try again.' : 'Saving failed. Check your connection.' }
  }
}

function flushPendingWithKeepalive() {
  if (!latest || !enabled) return
  for (const [id, brand] of Object.entries(latest)) {
    if (!brand) continue
    const copy = synced.get(id)
    if (!copy) continue
    const json = stable(brand)
    if (copy.json === json) continue
    const body = JSON.stringify({ brandId: id, data: brand, baseVersion: copy.version })
    if (body.length <= 60_000) {
      void fetch('/api/brands/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
        keepalive: true,
      }).catch(() => {})
    }
  }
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
  writeDirtyBrands(new Set())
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
 * Load brands from Supabase, migrating any local-only unsynced brands up and
 * merging any unsaved local changes from before a reload without ever wiping work.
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

      const dirtySet = readDirtyBrands()
      const result: BrandMap = {}
      let needsPushBack = false

      for (const b of listed.data) {
        const data = { ...(b.data as BrandData), id: b.id }
        const json = stable(data)
        const previous = synced.get(b.id)
        const local = localBrands?.[b.id]

        if (previous && local) {
          result[b.id] = mergeBrandThreeWay(previous.data, local, data)
        } else if (local && dirtySet.has(b.id)) {
          // Reload happened while a local save was still pending/in-flight (AG-05):
          // merge local IndexedDB changes against our persisted base instead of discarding them.
          const persistedBase = await readPersistedBase(b.id)
          const merged = persistedBase
            ? mergeBrandThreeWay(persistedBase, local, data)
            : mergeUnsavedLocalOnReload(local, data)
          result[b.id] = merged
          if (stable(merged) !== json) needsPushBack = true
          else clearBrandDirty(b.id)
        } else {
          result[b.id] = data
          clearBrandDirty(b.id)
        }

        const parsedServer = JSON.parse(json) as BrandData
        synced.set(b.id, { version: b.version, json, data: parsedServer })
        void writePersistedBase(b.id, json)
      }

      // Migrate brands that only exist locally in this browser up to Supabase.
      for (const [id, brand] of Object.entries(localBrands || {})) {
        if (result[id] || !brand) continue
        const created = await createBrandRecord(id, brand, { imported: true })
        if (created.ok) {
          const brandJson = stable(brand)
          result[id] = brand
          synced.set(id, { version: created.data.version, json: brandJson, data: brand })
          clearBrandDirty(id)
          void writePersistedBase(id, brandJson)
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
          if (document.visibilityState === 'hidden') {
            flushPendingWithKeepalive()
            void flush()
          }
        })
        window.addEventListener('pagehide', () => {
          flushPendingWithKeepalive()
        })
      }

      emitStatus({
        state: 'saved',
        lastSavedAt: new Date().toISOString(),
        lastError: null,
        workspaceName,
        brandCount: Object.keys(result).length,
      })

      // Push recovered unsaved local changes back to the server right away.
      if (needsPushBack) {
        scheduleSave(result)
      }

      return result
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Sync unavailable.'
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
  for (const [id, brand] of Object.entries(brands || {})) {
    if (!brand) continue
    const copy = synced.get(id)
    if (!copy || copy.json !== stable(brand)) {
      markBrandDirty(id)
    }
  }
  latest = brands
  if (timer) clearTimeout(timer)
  timer = setTimeout(() => void flush(), SAVE_DELAY_MS)
}

/** Force an immediate sync after key milestones (brand creation, Full Month, Keep, approvals, sign-in). */
export async function flushBrandSync(brands?: BrandMap): Promise<boolean> {
  if (brands) {
    for (const [id, brand] of Object.entries(brands)) {
      if (!brand) continue
      const copy = synced.get(id)
      if (!copy || copy.json !== stable(brand)) markBrandDirty(id)
    }
    latest = brands
  }
  await flush()
  if (brands) {
    for (const [id, brand] of Object.entries(brands)) {
      if (!brand) continue
      const copy = synced.get(id)
      if (!copy) return false
    }
  }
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
      clearBrandDirty(brandId)
      return true
    }
    return false
  } catch {
    return false
  }
}

async function flush(): Promise<void> {
  if (timer) { clearTimeout(timer); timer = null }
  while (saving) { await saving }

  // Drain every queued snapshot sequentially so fast mutations NEVER drop
  while (latest) {
    const brands = latest
    latest = null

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
        clearBrandDirty(id)
        void writePersistedBase(id, json)
        wroteAny = true
      } else if (created.conflict) {
        // Brand already exists on server: fetch latest version and save our changes onto it
        const listed = await listBrands()
        const existing = listed.ok ? listed.data.find((b) => b.id === id) : null
        if (existing) {
          const existingJson = stable(existing.data)
          const baseCopy: SyncedCopy = {
            version: existing.version,
            json: existingJson,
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

    if (copy.json === json) {
      clearBrandDirty(id)
      continue
    }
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
    if (!latest?.[id] || stable(latest[id]) === localJson) {
      clearBrandDirty(id)
    }
    void writePersistedBase(id, localJson)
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
