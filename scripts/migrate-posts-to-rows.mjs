#!/usr/bin/env node
/**
 * One-time migration script (Phase 1, Item A):
 * Moves existing posts out of `brand_documents.data.calendar` into per-row `public.posts`
 * (and open questions into `public.owner_questions`), then marks `postsMigratedAt` on the
 * brand document so nothing writes posts into `brand_documents` again.
 *
 * Usage:
 *   node --import ./tests/helpers/ts-hooks.mjs scripts/migrate-posts-to-rows.mjs --brand brand_1796906293273
 *   node --import ./tests/helpers/ts-hooks.mjs scripts/migrate-posts-to-rows.mjs --all --dry-run
 */
import { getAdmin } from '../src/lib/server/admin.ts'
import { migrateBrandPostsToTable } from '../src/lib/posts/store.ts'

const args = process.argv.slice(2)
const dryRun = args.includes('--dry-run')
const all = args.includes('--all')
const brandIdx = args.indexOf('--brand')
const brandId = brandIdx >= 0 ? args[brandIdx + 1] : null

if (!all && !brandId) {
  console.error('Pass --brand <brandId> or --all (optional: --dry-run).')
  process.exit(1)
}

const admin = getAdmin()
if (!admin) {
  console.error('Supabase admin credentials (NEXT_PUBLIC_SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY) are not set.')
  process.exit(1)
}

const brandIds = []
if (brandId) {
  brandIds.push(brandId)
} else {
  const { data, error } = await admin.from('brand_documents').select('brand_id')
  if (error) {
    console.error('Failed to list brand_documents:', error.message)
    process.exit(1)
  }
  for (const row of data || []) {
    if (row.brand_id) brandIds.push(row.brand_id)
  }
}

let totalPosts = 0
let totalQuestions = 0
let failures = 0

for (const id of brandIds) {
  const res = await migrateBrandPostsToTable(id, admin, { dryRun })
  if (!res.ok) {
    failures++
    console.error(`[FAIL] ${id}: ${res.error}`)
  } else if (res.alreadyMigrated) {
    console.log(`[SKIP] ${id}: already migrated`)
  } else {
    totalPosts += res.migratedPosts
    totalQuestions += res.migratedQuestions
    console.log(`[OK${dryRun ? ' dry-run' : ''}] ${id}: ${res.migratedPosts} posts, ${res.migratedQuestions} open questions`)
  }
}

console.log(`Done. Brands: ${brandIds.length}, posts: ${totalPosts}, questions: ${totalQuestions}, failures: ${failures}`)
process.exit(failures > 0 ? 1 : 0)
