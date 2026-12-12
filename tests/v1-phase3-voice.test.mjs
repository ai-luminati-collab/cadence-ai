import './helpers/ts-hooks.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import ts from 'typescript'

const { BANNED_WORDS, BANNED_PHRASES, cleanBlancText, findVoiceViolations } = await import(
  '../src/lib/ideas/voice.ts'
)

const PHASE3_PATHS = [
  'src/lib/agents',
  'src/lib/competitors',
  'src/lib/server/routines.ts',
  'src/lib/ideas',
  'src/components/ideas',
  'src/app/api/cron/agents',
  'src/app/api/cron/run-routines',
]

function collectFiles(targetPath) {
  const full = path.resolve(targetPath)
  const stat = fs.statSync(full)
  if (stat.isFile()) return [full]
  const out = []
  for (const entry of fs.readdirSync(full, { withFileTypes: true })) {
    const child = path.join(full, entry.name)
    if (entry.isDirectory()) out.push(...collectFiles(child))
    else if (/\.(ts|tsx|css)$/.test(entry.name)) out.push(child)
  }
  return out
}

/**
 * Extracts user-facing string literals and JSX text from TypeScript/TSX AST,
 * skipping import specifiers, property access keys, object keys, regexes, and voice.ts's own blocklist constants.
 */
function extractUserFacingLiterals(filePath, sourceText) {
  const rel = path.relative(process.cwd(), filePath).replace(/\\/g, '/')
  if (rel === 'src/lib/ideas/voice.ts') return []

  const kind = filePath.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  const sf = ts.createSourceFile(filePath, sourceText, ts.ScriptTarget.Latest, true, kind)
  const strings = []

  function visit(node) {
    if (
      ts.isImportDeclaration(node) ||
      ts.isExportDeclaration(node) ||
      ts.isTypeNode(node) ||
      ts.isInterfaceDeclaration(node) ||
      ts.isTypeAliasDeclaration(node)
    ) {
      return
    }

    if (ts.isJsxText(node)) {
      const text = node.getText(sf).trim()
      if (text) {
        const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1
        strings.push({ text, line, isError: false })
      }
    } else if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      const parent = node.parent
      // Skip object property keys, CSS className attributes, HTML attribute tokens, and system prompts to LLMs
      const isPropertyName = ts.isPropertyAssignment(parent) && parent.name === node
      const isElementKey = ts.isElementAccessExpression(parent) && parent.argumentExpression === node
      const isJsxAttr =
        ts.isJsxAttribute(parent) &&
        ['className', 'id', 'type', 'target', 'rel', 'role', 'aria-live', 'aria-atomic'].includes(
          parent.name.getText(sf),
        )
      // System prompts sent exclusively to model APIs have property name `system`
      const isSystemPrompt =
        ts.isPropertyAssignment(parent) && parent.name.getText(sf) === 'system'

      if (!isPropertyName && !isElementKey && !isJsxAttr && !isSystemPrompt) {
        const text = node.text.trim()
        // Only check human-readable phrases (contains spaces and letters, not URLs or SQL/PostgREST selectors)
        const looksLikeUserProse =
          text.length >= 6 &&
          /\s/.test(text) &&
          /[A-Za-z]/.test(text) &&
          !/^https?:\/\//i.test(text) &&
          !/^[a-z_]+,\s*[a-z_]+/i.test(text) &&
          !text.includes('!inner')

        if (looksLikeUserProse) {
          const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1
          const isError =
            (ts.isPropertyAssignment(parent) && parent.name.getText(sf) === 'error') ||
            (ts.isNewExpression(parent) && parent.expression.getText(sf) === 'Error')
          strings.push({ text, line, isError })
        }
      }
    }
    ts.forEachChild(node, visit)
  }

  visit(sf)
  return strings
}

test('Phase 3 voice detector catches every banned word, phrase, emoji, and error exclamation mark', () => {
  for (const word of BANNED_WORDS) {
    const violations = findVoiceViolations(`Let us ${word} your weekly social posts.`)
    assert.ok(violations.length > 0, `Expected banned word "${word}" to trigger a violation`)
  }
  for (const phrase of BANNED_PHRASES) {
    const violations = findVoiceViolations(`Hello there, ${phrase} right away.`)
    assert.ok(violations.length > 0, `Expected banned phrase "${phrase}" to trigger a violation`)
  }
  assert.ok(findVoiceViolations('Your week is ready 🚀').length > 0, 'Emojis must fail voice check')
  assert.ok(
    findVoiceViolations('Something broke! Try again.', { isError: true }).length > 0,
    'Exclamation marks in errors must fail voice check',
  )
  assert.deepEqual(
    findVoiceViolations("I couldn't reach Instagram. Try again in a minute.", { isError: true }),
    [],
  )
  assert.equal(
    cleanBlancText('[Hypothesis - verify] Insight: Leverage seamless AI-powered reels 🚀'),
    'Use smooth automated reels',
  )
})

test('Phase 3 owned files contain zero banned words, phrases, emojis, or error exclamation marks', () => {
  const files = PHASE3_PATHS.flatMap(collectFiles).filter((f) => /\.(ts|tsx)$/.test(f))
  assert.ok(files.length >= 20, 'Should scan all Phase 3 owned TS/TSX files')

  const failures = []
  for (const file of files) {
    const rel = path.relative(process.cwd(), file).replace(/\\/g, '/')
    const src = fs.readFileSync(file, 'utf8')
    for (const { text, line, isError } of extractUserFacingLiterals(file, src)) {
      const issues = findVoiceViolations(text, { isError })
      if (issues.length > 0) {
        failures.push(`${rel}:${line} -> "${text}" (${issues.join('; ')})`)
      }
    }
  }

  assert.deepEqual(failures, [], `Voice violations found in Phase 3 files:\n${failures.join('\n')}`)
})

test('Phase 3 UI files (IdeasPanel and ideas.css) follow Contract Section 6: no black or dark mode', () => {
  const uiFiles = collectFiles('src/components/ideas')
  assert.ok(uiFiles.length >= 2)

  const forbidden = [
    /#000\b/i,
    /#000000\b/i,
    /rgb\(\s*0\s*,\s*0\s*,\s*0\s*\)/i,
    /rgba\(\s*0\s*,\s*0\s*,\s*0\s*,/i,
    /\bdark:/,
    /color-scheme:\s*dark/i,
    /\bbackground:\s*black\b/i,
    /\bcolor:\s*black\b/i,
    /cadence-theme/,
  ]

  for (const file of uiFiles) {
    const rel = path.relative(process.cwd(), file).replace(/\\/g, '/')
    const content = fs.readFileSync(file, 'utf8')
    for (const pattern of forbidden) {
      assert.doesNotMatch(content, pattern, `${rel} must not contain black or dark-mode token ${pattern}`)
    }
  }
})
