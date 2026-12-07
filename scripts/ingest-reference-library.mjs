#!/usr/bin/env node
/**
 * Ingest Yash's curated reference image zip files (or folders) into BLANC's reference library.
 *
 * - Reads every image once using Scaleway's vision model (same keys as src/lib/style-patterns.ts
 *   plus kind, industry, layout, layout_notes, scroll_stop, vibe_cluster).
 * - Deduplicates by SHA-256 of raw image bytes (resumable: skips already-tagged hashes).
 * - Writes clean, copyright-safe written craft patterns (ZERO image bytes, ZERO third-party URLs
 *   or brand handles exposed to prompts) to src/knowledge-base/reference-library/entries.json.
 * - When NEXT_PUBLIC_SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY are set in env, also uploads raw
 *   images to Supabase private storage bucket `reference-library` and upserts rows into
 *   `public.reference_library`.
 *
 * Usage:
 *   node --env-file=... scripts/ingest-reference-library.mjs <zip-or-dir> [more zips/dirs...]
 */
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import JSZip from 'jszip'
import OpenAI from 'openai'
import sharp from 'sharp'

const OUT_PATH = path.resolve(process.cwd(), 'src/knowledge-base/reference-library/entries.json')
const VISION_MODEL = process.env.SCALEWAY_VISION_MODEL?.trim() || 'mistral-small-3.2-24b-instruct-2506'
const CONCURRENCY = Number(process.env.INGEST_CONCURRENCY || 5)

const VALID_KINDS = new Set(['photo', 'graphic', 'carousel_cover', 'quote', 'product', 'editorial', 'reel_cover'])
const VALID_LAYOUTS = new Set(['top-left', 'bottom-band', 'split', 'big-number', 'quote'])
const VALID_CLUSTERS = [
  'editorial-minimal',
  'warm-film',
  'studio-product',
  'bold-graphic',
  'dark-moody',
  'tactile-craft',
  'documentary-real',
  'luxury-still-life',
  'bright-playful',
  'typographic-proof',
]

const TAGGER_PROMPT = `You are a senior brand art director studying a curated reference post to teach an AI design system visual taste (never to copy it).
Ignore brand names, logos, handles, and UI chrome. Focus purely on craft patterns.
Reply with valid JSON ONLY (no markdown fences, no commentary), using concise plain phrases (no em-dashes or en-dashes):
{
  "kind": "one of: photo | graphic | carousel_cover | quote | product | editorial | reel_cover",
  "industry": "broad sector/category this visual belongs to (e.g. Luxury Skincare, B2B SaaS, Fashion, Food & Drink, Automotive, Fintech, Productivity, Wellness, Architecture, Lifestyle)",
  "layout": "one of: top-left | bottom-band | split | big-number | quote",
  "layout_notes": "where the focal point and text sit, relative text scale, negative space",
  "background": "surface/backdrop treatment",
  "colours": "dominant, secondary, and accent tones",
  "energy": "still/calm vs kinetic/bold, pacing and visual tension",
  "setting": "physical environment or abstract backdrop",
  "light": "light source, direction, softness/contrast",
  "framing": "camera lens/distance, crop, angle, negative space",
  "people": "no people, hands only, candid partial figure, portrait, etc.",
  "avoid": "what would ruin this look",
  "mood": "emotional tone in 3-5 words",
  "scroll_stop": "one concrete sentence explaining WHY this image stops someone mid-scroll",
  "vibe_cluster": "one of: editorial-minimal | warm-film | studio-product | bold-graphic | dark-moody | tactile-craft | documentary-real | luxury-still-life | bright-playful | typographic-proof",
  "tags": ["3 to 6 short lowercase style/craft keywords"]
}`

function parseCsv(text) {
  const rows = []
  let row = []
  let field = ''
  let inQuotes = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i++ }
      else if (ch === '"') inQuotes = false
      else field += ch
    } else {
      if (ch === '"') inQuotes = true
      else if (ch === ',') { row.push(field); field = '' }
      else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && text[i + 1] === '\n') i++
        row.push(field); field = ''
        if (row.some(cell => cell.trim())) rows.push(row)
        row = []
      } else field += ch
    }
  }
  if (field || row.length) {
    row.push(field)
    if (row.some(cell => cell.trim())) rows.push(row)
  }
  if (!rows.length) return []
  const headers = rows[0].map(h => h.trim())
  return rows.slice(1).map(r => {
    const obj = {}
    headers.forEach((h, idx) => { obj[h] = (r[idx] || '').trim() })
    return obj
  })
}

const cleanText = (v, max = 180) =>
  typeof v === 'string'
    ? v.replace(/\s*[\u2014\u2013]\s*/g, ', ').replace(/\s+/g, ' ').trim().slice(0, max)
    : ''

function normalizeEntry(raw, meta, id, storagePath) {
  const kindRaw = String(raw.kind || '').toLowerCase().trim()
  const fallbackKind = meta.postType === 'carousel' ? 'carousel_cover' : meta.postType === 'reel-cover' ? 'reel_cover' : 'photo'
  const kind = VALID_KINDS.has(kindRaw) ? kindRaw : fallbackKind

  const layoutRaw = String(raw.layout || '').toLowerCase().trim()
  const layout = VALID_LAYOUTS.has(layoutRaw) ? layoutRaw : 'bottom-band'

  const clusterRaw = String(raw.vibe_cluster || '').toLowerCase().trim()
  const vibeCluster = VALID_CLUSTERS.includes(clusterRaw) ? clusterRaw : 'editorial-minimal'

  const tags = Array.isArray(raw.tags)
    ? [...new Set(raw.tags.map(t => cleanText(String(t).toLowerCase(), 32)).filter(Boolean))].slice(0, 6)
    : []

  const industry = cleanText(raw.industry || meta.sectorHint || 'General Brand', 80)

  return {
    id,
    source: meta.source,
    storagePath,
    kind,
    industry,
    layout,
    layoutNotes: cleanText(raw.layout_notes || meta.layoutHint, 200),
    background: cleanText(raw.background, 140),
    colours: cleanText(raw.colours || meta.coloursHint, 140),
    energy: cleanText(raw.energy, 120),
    setting: cleanText(raw.setting, 140),
    light: cleanText(raw.light || meta.lightHint, 140),
    framing: cleanText(raw.framing, 160),
    people: cleanText(raw.people, 100),
    avoid: cleanText(raw.avoid, 140),
    mood: cleanText(raw.mood, 100),
    scrollStop: cleanText(raw.scroll_stop || meta.whyHint, 220),
    vibeCluster,
    tags,
  }
}

async function collectInputs(paths) {
  const items = []
  const accountSector = new Map()

  for (const inputPath of paths) {
    const abs = path.resolve(inputPath)
    if (!fs.existsSync(abs)) {
      console.warn('Skipping missing path:', abs)
      continue
    }
    const stat = fs.statSync(abs)
    if (stat.isFile() && abs.toLowerCase().endsWith('.zip')) {
      const zip = await JSZip.loadAsync(fs.readFileSync(abs))
      const zipName = path.basename(abs, '.zip')
      const source = /pinterest/i.test(zipName) ? 'pinterest' : /reel/i.test(zipName) ? 'reel_cover' : 'ig_reference'

      // Load accounts_directory.csv if present
      for (const [name, file] of Object.entries(zip.files)) {
        if (name.endsWith('accounts_directory.csv') && !file.dir) {
          const rows = parseCsv(await file.async('string'))
          for (const r of rows) {
            if (r.handle && r.sector) accountSector.set(r.handle.toLowerCase(), r.sector)
          }
        }
      }

      // Load index.csv metadata keyed by relative file path
      const indexMeta = new Map()
      for (const [name, file] of Object.entries(zip.files)) {
        if (name.endsWith('index.csv') && !file.dir) {
          const rows = parseCsv(await file.async('string'))
          for (const r of rows) {
            if (r.file) indexMeta.set(r.file.replace(/^\.\//, ''), r)
          }
        }
      }

      for (const [name, file] of Object.entries(zip.files)) {
        if (file.dir || name.includes('__MACOSX')) continue
        const ext = path.extname(name).toLowerCase()
        if (!['.png', '.jpg', '.jpeg', '.webp'].includes(ext)) continue
        const bytes = await file.async('nodebuffer')
        const relInside = name.includes('/images/') ? name.slice(name.indexOf('/images/') + 1) : name
        const metaRow = indexMeta.get(relInside) || indexMeta.get(name) || {}
        const handle = (metaRow.account_handle || '').toLowerCase()
        const sectorHint = metaRow.sector || accountSector.get(handle) || ''
        items.push({
          bytes,
          ext,
          filename: path.basename(name),
          source,
          postType: metaRow.post_type || metaRow.format || (name.includes('/carousels/') ? 'carousel' : name.includes('/reels/') ? 'reel-cover' : 'single'),
          sectorHint,
          layoutHint: metaRow.layout || '',
          lightHint: metaRow.light || '',
          coloursHint: metaRow.colours || '',
          whyHint: metaRow.why_it_works || '',
        })
      }
    } else if (stat.isDirectory()) {
      const walk = (dir) => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
          const p = path.join(dir, entry.name)
          if (entry.isDirectory()) walk(p)
          else if (['.png', '.jpg', '.jpeg', '.webp'].includes(path.extname(entry.name).toLowerCase())) {
            items.push({
              bytes: fs.readFileSync(p),
              ext: path.extname(entry.name).toLowerCase(),
              filename: entry.name,
              source: 'curated_folder',
              postType: 'single',
              sectorHint: '',
              layoutHint: '',
              lightHint: '',
              coloursHint: '',
              whyHint: '',
            })
          }
        }
      }
      walk(abs)
    }
  }
  return items
}

async function tagImage(client, item, id, storagePath) {
  const jpeg = await sharp(item.bytes)
    .rotate()
    .resize(768, 768, { fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 82 })
    .toBuffer()
  const dataUrl = `data:image/jpeg;base64,${jpeg.toString('base64')}`

  const contextHints = [
    item.postType && `Format hint: ${item.postType}`,
    item.sectorHint && `Sector hint: ${item.sectorHint}`,
    item.whyHint && `Curator note: ${item.whyHint.slice(0, 220)}`,
  ].filter(Boolean).join('\n')

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await client.chat.completions.create({
        model: VISION_MODEL,
        max_tokens: 650,
        temperature: 0,
        messages: [{
          role: 'user',
          content: [
            { type: 'text', text: contextHints ? `${TAGGER_PROMPT}\n\n${contextHints}` : TAGGER_PROMPT },
            { type: 'image_url', image_url: { url: dataUrl } },
          ],
        }],
      })
      const rawText = (res.choices[0]?.message?.content || '').replace(/<think>[\s\S]*?<\/think>/gi, '').trim()
      const match = rawText.match(/\{[\s\S]*\}/)
      if (!match) throw new Error('No JSON in response')
      const parsed = JSON.parse(match[0])
      const entry = normalizeEntry(parsed, item, id, storagePath)
      if (!entry.scrollStop || !entry.mood) throw new Error('Incomplete entry')
      return entry
    } catch (err) {
      if (attempt === 2) throw err
      await new Promise(r => setTimeout(r, 1200 * (attempt + 1)))
    }
  }
  throw new Error('Unreachable')
}

async function syncToSupabase(entries, byIdBytes) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()
  if (!url || !key) {
    console.log('Supabase service key not in local env — skipping direct DB/Storage upload (entries.json updated).')
    return
  }
  const { createClient } = await import('@supabase/supabase-js')
  const admin = createClient(url, key, { auth: { persistSession: false } })
  await admin.storage.createBucket('reference-library', { public: false }).catch(() => {})

  let uploaded = 0
  for (const entry of entries) {
    const file = byIdBytes.get(entry.id)
    if (file && entry.storagePath) {
      const contentType = file.ext === '.png' ? 'image/png' : file.ext === '.webp' ? 'image/webp' : 'image/jpeg'
      const up = await admin.storage.from('reference-library').upload(entry.storagePath, file.bytes, { contentType, upsert: true })
      if (!up.error) uploaded++
    }
  }
  const rows = entries.map(e => ({
    id: e.id,
    source: e.source,
    storage_path: e.storagePath,
    kind: e.kind,
    industry: e.industry,
    layout: e.layout,
    layout_notes: e.layoutNotes,
    background: e.background,
    colours: e.colours,
    energy: e.energy,
    setting: e.setting,
    light: e.light,
    framing: e.framing,
    people: e.people,
    avoid: e.avoid,
    mood: e.mood,
    scroll_stop: e.scrollStop,
    vibe_cluster: e.vibeCluster,
    tags: e.tags,
  }))
  const { error } = await admin.from('reference_library').upsert(rows, { onConflict: 'id' })
  if (error) throw new Error('Supabase upsert failed: ' + error.message)
  console.log(`Synced ${rows.length} rows and ${uploaded} private images to Supabase reference_library.`)
}

async function main() {
  const args = process.argv.slice(2)
  if (!args.length) {
    console.error('Usage: node scripts/ingest-reference-library.mjs <zip-or-dir> [...]')
    process.exit(1)
  }

  const scwKey = process.env.SCALEWAY_API_KEY?.trim()
  if (!scwKey) {
    console.error('SCALEWAY_API_KEY is required to vision-tag reference images.')
    process.exit(1)
  }
  const client = new OpenAI({
    apiKey: scwKey,
    baseURL: (process.env.SCALEWAY_BASE_URL?.trim() || 'https://api.scaleway.ai/v1').replace(/\/+$/, ''),
    timeout: 45_000,
    maxRetries: 0,
  })

  fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true })
  const existing = fs.existsSync(OUT_PATH) ? JSON.parse(fs.readFileSync(OUT_PATH, 'utf8')) : []
  const byId = new Map(existing.map(e => [e.id, e]))

  const rawItems = await collectInputs(args)
  const uniqueItems = []
  const seen = new Set()
  const byIdBytes = new Map()
  for (const item of rawItems) {
    const id = createHash('sha256').update(item.bytes).digest('hex').slice(0, 16)
    if (seen.has(id)) continue
    seen.add(id)
    const storagePath = `curated/${item.source}/${id}${item.ext}`
    byIdBytes.set(id, { bytes: item.bytes, ext: item.ext })
    if (!byId.has(id)) uniqueItems.push({ item, id, storagePath })
  }

  console.log(`Found ${rawItems.length} files (${seen.size} unique images). Already tagged: ${byId.size}. To tag now: ${uniqueItems.length}.`)

  let done = 0
  let failed = 0
  const queue = [...uniqueItems]
  const flush = () => {
    const sorted = [...byId.values()].sort((a, b) => a.id.localeCompare(b.id))
    fs.writeFileSync(OUT_PATH, JSON.stringify(sorted, null, 2) + '\n')
  }

  async function worker() {
    while (queue.length) {
      const next = queue.shift()
      if (!next) break
      try {
        const entry = await tagImage(client, next.item, next.id, next.storagePath)
        byId.set(next.id, entry)
        done++
        if (done % 10 === 0 || queue.length === 0) {
          flush()
          console.log(`Tagged ${done}/${uniqueItems.length} (total saved: ${byId.size}, failed: ${failed})`)
        }
      } catch (err) {
        failed++
        console.warn(`Failed ${next.item.filename} (${next.id}):`, err instanceof Error ? err.message : String(err))
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, Math.max(1, uniqueItems.length)) }, () => worker()))
  flush()

  const finalEntries = [...byId.values()].sort((a, b) => a.id.localeCompare(b.id))
  console.log(`Finished tagging. Total entries in ${OUT_PATH}: ${finalEntries.length} (failed: ${failed})`)
  await syncToSupabase(finalEntries, byIdBytes)
}

main().catch(err => {
  console.error(err)
  process.exit(1)
})
