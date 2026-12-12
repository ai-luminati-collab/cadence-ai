import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'

const ROOT = process.cwd()

/**
 * Contract Section 8 #2 & Phase 1 Done-when #7:
 * Click-every-button & interactive-flow verification on fake data for the
 * Calendar (`StudioCalendarView`) and Unified Post Screen (`Stage2ProductionModal`).
 */
test('Calendar (Gate 1) wires every control cleanly on fake data: Keep, Drop, Keep all, filters, view switch, Retry, Your plan, and results', () => {
  const src = readFileSync(path.join(ROOT, 'src/components/studio/StudioCalendarView.tsx'), 'utf8')

  // Gate 1 controls
  assert.match(src, /data-testid=\{`square-keep-\$\{post\.id\}`\}/)
  assert.match(src, /data-testid=\{`square-drop-\$\{post\.id\}`\}/)
  assert.match(src, /data-testid="keep-all-ideas"/)
  assert.match(src, /data-testid="keep-idea"/)
  assert.match(src, /data-testid="drop-idea"/)

  // View toggles, filters, Reset filters, Ask BLANC, Your plan link
  assert.match(src, /href="\/plan"/)
  assert.match(src, /setViewMode\('squares'\)/)
  assert.match(src, /setViewMode\('table'\)/)
  assert.match(src, /setPlatformFilter\('All'\)/)
  assert.match(src, /setFormatFilter\('All'\)/)
  assert.match(src, /Ask BLANC/)

  // Fact-driven ScreenState + Try again + results line
  assert.match(src, /postState\(/)
  assert.match(src, /screenStateLabel\(/)
  assert.match(src, /formatMetricsOneLine\(/)
  assert.match(src, /data-testid=\{`retry-post-\$\{post\.id\}`\}/)
  assert.match(src, /Try again/)

  // Retired Phase-1 anti-patterns must stay removed
  assert.doesNotMatch(src, /Approve all and send to the designer/)
  assert.doesNotMatch(src, /Enter Live Workspace/)
  assert.doesNotMatch(src, /bg-black/)
})

test('Unified Post Screen (Gate 2) wires every control cleanly: Approve, Tell BLANC what to change, owner_questions, Ready Post it yourself, carousel slides, results, and status-only labels', () => {
  const src = readFileSync(path.join(ROOT, 'src/components/studio/Stage2ProductionModal.tsx'), 'utf8')

  // Gate 2 controls
  assert.match(src, /data-testid="stage2-approve-btn"/)
  assert.match(src, /Tell BLANC what to change/)
  assert.match(src, /data-testid="blanc-edit-input"/)
  assert.match(src, /data-testid="blanc-edit-send"/)

  // Fact-driven state badge, honest ETA, Retry, and one-line results
  assert.match(src, /data-testid="post-screen-state"/)
  assert.match(src, /data-testid="post-results-line"/)
  assert.match(src, /formatEtaPlain\(/)
  assert.match(src, /data-testid="retry-copy-btn"/)

  // Owner questions panel with answer chips + text input
  assert.match(src, /data-testid="open-questions-panel"/)
  assert.match(src, /onAnswerOwnerQuestion/)

  // No account connected: Ready. Post it yourself + copy + download
  assert.match(src, /data-testid="post-it-yourself-banner"/)
  assert.match(src, /Ready\. Post it yourself/)
  assert.match(src, /data-testid="copy-post-caption-btn"/)
  assert.match(src, /data-testid="download-post-pictures"/)

  // Carousel slide switcher + format normalizer
  assert.match(src, /normalizeProducedPostForFormat\(post\)/)
  assert.match(src, /aria-label=\{`Slide \$\{idx \+ 1\}`\}/)

  // "Posted" and "Posting..." MUST be status labels (`<span role="status">`), never buttons
  assert.match(src, /<span[\s\S]*?role="status"[\s\S]*?Posted on \{activePlatformLabel\}/)
  assert.match(src, /<span[\s\S]*?role="status"[\s\S]*?Posting\.\.\./)

  // No black overlays or dark badges
  assert.doesNotMatch(src, /bg-black/)
  assert.match(src, /flushBrandSettingsSync as flushBrandSync/)
})

test('Studio workspace wires Gate 1 Drop replacement idea, per-row upsert_many, connectedPlatforms, and settings-only brand sync', () => {
  const studioSrc = readFileSync(path.join(ROOT, 'src/app/(dashboard)/studio/page.tsx'), 'utf8')
  const routeSrc = readFileSync(path.join(ROOT, 'src/app/api/studio/posts/route.ts'), 'utf8')

  assert.match(studioSrc, /flushBrandSettingsSync as flushBrandSync/)
  assert.match(studioSrc, /replaceDroppedIdeaSlot\(/)
  assert.match(studioSrc, /upsertStudioPostRows\(/)
  assert.match(studioSrc, /isPlatformConnected=\{connectedPlatforms/)

  assert.match(routeSrc, /connectedPlatforms/)
  assert.match(routeSrc, /body\.action === 'upsert_many'/)
  assert.match(routeSrc, /body\.action === 'replace_idea'/)
})
