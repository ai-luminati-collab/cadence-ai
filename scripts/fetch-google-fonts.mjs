#!/usr/bin/env node
/**
 * Fetches Google Fonts public metadata (no API key required) and writes
 * a compact catalog to src/lib/google-fonts.json with { family, category, weights }.
 *
 * Source URL: https://fonts.google.com/metadata/fonts
 * Run: node scripts/fetch-google-fonts.mjs
 */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const SOURCE_URL = 'https://fonts.google.com/metadata/fonts'
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const OUT_FILE = path.join(ROOT, 'src/lib/google-fonts.json')

const CATEGORY_MAP = {
  'Sans Serif': 'sans',
  Serif: 'serif',
  Display: 'display',
  Monospace: 'mono',
  Handwriting: 'display',
}

function normalizeWeights(fontsObj) {
  if (!fontsObj || typeof fontsObj !== 'object') return [400, 700]
  const weights = new Set()
  for (const key of Object.keys(fontsObj)) {
    const match = /^(\d{3})$/.exec(key)
    if (match) weights.add(Number(match[1]))
  }
  const list = [...weights].sort((a, b) => a - b)
  return list.length > 0 ? list : [400, 700]
}

async function main() {
  const res = await fetch(SOURCE_URL, {
    headers: { 'User-Agent': 'BLANC-Font-Catalog/1.0' },
  })
  if (!res.ok) {
    throw new Error(`Failed to fetch ${SOURCE_URL}: HTTP ${res.status}`)
  }
  const rawText = await res.text()
  const jsonText = rawText.replace(/^\)\]\}'\s*/, '')
  const parsed = JSON.parse(jsonText)
  const list = Array.isArray(parsed?.familyMetadataList) ? parsed.familyMetadataList : []
  if (list.length === 0) {
    throw new Error('Google Fonts metadata returned no families.')
  }

  const catalog = list
    .filter((item) => item && typeof item.family === 'string' && item.family.trim())
    .map((item) => ({
      family: item.family.trim(),
      category: CATEGORY_MAP[item.category] || 'sans',
      weights: normalizeWeights(item.fonts),
    }))
    .sort((a, b) => a.family.localeCompare(b.family))

  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true })
  fs.writeFileSync(OUT_FILE, JSON.stringify(catalog, null, 2) + '\n', 'utf8')
  console.log(`Wrote ${catalog.length} Google Fonts to ${OUT_FILE}`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
