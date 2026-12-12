import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'

const ROOT = process.cwd()

const AG_OWNED_DIRS = [
  'src/lib/posts',
  'src/app/(dashboard)/studio',
  'src/components/studio',
  'src/components/layout',
  'src/app/api/studio',
  'src/app/api/publish',
  'src/app/api/schedule',
  'src/app/api/cron/publish-due',
]

const AG_OWNED_FILES = [
  'src/components/ui/ThemeToggle.tsx',
  'src/lib/studio-production-client.ts',
  'src/actions/calendar.ts',
  'src/app/globals.css',
]

function walkFiles(relPath) {
  const full = path.join(ROOT, relPath)
  const stat = statSync(full)
  if (stat.isFile()) return [relPath]
  const out = []
  for (const entry of readdirSync(full)) {
    const child = path.join(relPath, entry)
    const cstat = statSync(path.join(ROOT, child))
    if (cstat.isDirectory()) out.push(...walkFiles(child))
    else if (/\.(ts|tsx|css)$/.test(entry)) out.push(child)
  }
  return out
}

const ALL_AG_FILES = [
  ...AG_OWNED_DIRS.flatMap((d) => walkFiles(d)),
  ...AG_OWNED_FILES,
]

// Contract section 5 banned phrases/words in user-facing text.
const BANNED_USER_FACING_PATTERNS = [
  /I'd be happy to help/i,
  /Great question/i,
  /\bCertainly\b/,
  /\bdelve\b/i,
  /\bseamless(?:ly)?\b/i,
  /\belevate\b/i,
  /\bunlock\b/i,
  /\bgame-changing\b/i,
  /\b(?:ultra|leverage|empower|robust|cutting-edge|AI-powered)\b/i,
  /\bInsight:/,
  /\bPro tip:/i,
  /\[Hypothesis - verify\]/i,
  /An unexpected error occurred/i,
  /BLANC Autonomous OS/i,
  /Enter Live Workspace/i,
  /Checking & Wiring/i,
  /Approve all and send to the designer/i,
  /Brief My Team & Build Presentation/i,
  /3D Brand Brain/i,
]

// Lines explicitly defining anti-slop ban lists or error-sanitizer guard regexes are allowed.
const EXEMPT_LINE = /sampleBadLine|bannedWords|\/an unexpected error occurred\/i/i

test('L: zero banned words or old jargon in user-facing text across AG-owned files', () => {
  const hits = []
  for (const rel of ALL_AG_FILES) {
    const lines = readFileSync(path.join(ROOT, rel), 'utf8').split('\n')
    lines.forEach((line, idx) => {
      if (EXEMPT_LINE.test(line)) return
      const trimmed = line.trim()
      if (trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('/*')) return
      for (const rx of BANNED_USER_FACING_PATTERNS) {
        if (rx.test(line)) {
          hits.push(`${rel}:${idx + 1} matched ${rx}: ${trimmed.slice(0, 120)}`)
        }
      }
    })
  }
  assert.deepEqual(hits, [], `Banned words found in AG-owned files:\n${hits.join('\n')}`)
})

test('K: zero dark mode, black theme switches, or black panels in AG-owned files', () => {
  const globals = readFileSync(path.join(ROOT, 'src/app/globals.css'), 'utf8')
  assert.doesNotMatch(globals, /:root\.dark\b/)
  assert.doesNotMatch(globals, /data-studio-theme=['"]black['"]/)
  assert.doesNotMatch(globals, /color-scheme:\s*dark/)

  const themeToggle = readFileSync(path.join(ROOT, 'src/components/ui/ThemeToggle.tsx'), 'utf8')
  assert.doesNotMatch(themeToggle, /cadence-theme/)
  assert.doesNotMatch(themeToggle, /classList\.add\(['"]dark['"]\)/)

  const sidebar = readFileSync(path.join(ROOT, 'src/components/layout/Sidebar.tsx'), 'utf8')
  assert.doesNotMatch(sidebar, /ThemeToggle/)

  const studioPage = readFileSync(path.join(ROOT, 'src/app/(dashboard)/studio/page.tsx'), 'utf8')
  assert.doesNotMatch(studioPage, /useStudioTheme/)
  assert.doesNotMatch(studioPage, /bg-black/)

  const deckCard = readFileSync(path.join(ROOT, 'src/components/studio/PresentationPreviewCard.tsx'), 'utf8')
  assert.doesNotMatch(deckCard, /setTheme/)
  assert.doesNotMatch(deckCard, /#050505/)
})

test('E: zero copy_poll loops or full brand_documents polling in Studio', () => {
  const client = readFileSync(path.join(ROOT, 'src/lib/studio-production-client.ts'), 'utf8')
  const prodRoute = readFileSync(path.join(ROOT, 'src/app/api/studio/production/route.ts'), 'utf8')
  const studioPage = readFileSync(path.join(ROOT, 'src/app/(dashboard)/studio/page.tsx'), 'utf8')

  assert.doesNotMatch(client, /copy_poll|pollCopyJob/)
  assert.doesNotMatch(prodRoute, /copy_poll|readBrandDocument/)
  assert.doesNotMatch(studioPage, /copy_poll|pollCopyJob/)
  assert.match(studioPage, /useBrandPostsRealtime/)

  const realtime = readFileSync(path.join(ROOT, 'src/lib/posts/realtime.ts'), 'utf8')
  assert.match(realtime, /table:\s*'posts'/)
  assert.match(realtime, /table:\s*'post_jobs'/)
  assert.match(realtime, /table:\s*'owner_questions'/)
})
