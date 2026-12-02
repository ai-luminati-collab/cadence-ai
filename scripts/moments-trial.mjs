import '../tests/helpers/ts-hooks.mjs'
import { mkdirSync, writeFileSync } from 'node:fs'
import questions from '../src/knowledge-base/moments/tests.json' with { type: 'json' }
const { hardSkipReason, judgeScore, scoreMomentProfiles } = await import('../src/lib/moments/scoring.ts')

if (!process.env.SCALEWAY_API_KEY || process.env.SCALEWAY_BASE_URL && new URL(process.env.SCALEWAY_BASE_URL).origin !== 'https://api.scaleway.ai') throw new Error('Scaleway configuration required')
const tag = process.env.TAG || 'round3-moments'
if (!/^[\w-]+$/.test(tag)) throw new Error('Invalid trial tag')
const half = process.env.TRIAL_HALF?.toLowerCase()
if (half && half !== 'fluso' && half !== 'gemini') throw new Error('Choose fluso or gemini for TRIAL_HALF')
const selected = questions.filter(test => !half || test.source.toLowerCase() === half)
const outcomes = new Map()
const profiles = selected.flatMap(test => {
  const moment = { name: test.moment, type: 'contextual' }
  const facts = [test.brand]
  const reason = hardSkipReason(moment, facts)
  if (!reason) return [{ test, moment, facts }]
  outcomes.set(test.id, { got: 'skip', score: null, reason })
  return []
})
const batchSize = 3
const groupCount = Math.ceil(profiles.length / batchSize)
const groups = Array.from({ length: groupCount }, (_, index) => profiles.slice(index * batchSize, (index + 1) * batchSize))
for (let i = 0; i < groups.length; i += 4) {
  await Promise.all(groups.slice(i, i + 4).map(async candidates => {
    const scores = await scoreMomentProfiles(candidates.map(({ facts, moment }) => ({ facts, moment })))
    candidates.forEach(({ test, moment, facts }, index) => {
      const score = scores[index] || null
      outcomes.set(test.id, { got: score ? judgeScore(moment, score, facts) : 'unavailable', score,
        reason: score?.reason || 'The model returned no usable verdict after retries.' })
    })
    console.log('Scored ' + scores.filter(Boolean).length + ' of ' + candidates.length + ' candidates in this group.')
  }))
}
const result = selected.map(({ id, answer, moment, source }) => ({ id, moment, source, want: answer, ...outcomes.get(id) }))
const safetySkips = new Set(['T11', 'T15', 'T17', 'T25', 'T26', 'T28', 'T29', 'T40', 'T43', 'T46', 'T52', 'T54', 'T56', 'T57', 'T59'])
const show = verdict => verdict === 'join' || verdict === 'join with care'
const showOrSkipCorrect = row => row.got !== 'unavailable' && show(row.got) === show(row.want)
const summaries = [...new Set(selected.map(test => test.source))].map(source => {
  const rows = result.filter(row => row.source === source)
  const binaryMisses = rows.filter(row => !showOrSkipCorrect(row))
  const safetyRows = rows.filter(row => safetySkips.has(row.id))
  return { source, total: rows.length, exact: rows.filter(row => row.got === row.want).length,
    showOrSkip: rows.length - binaryMisses.length, safetyTotal: safetyRows.length,
    safetyCorrect: safetyRows.filter(row => row.got === 'skip').length, binaryMisses }
})
mkdirSync('./trial-output', { recursive: true })
writeFileSync('./trial-output/' + tag + '.json', JSON.stringify(result, null, 2))
console.log(JSON.stringify(summaries, null, 2))
if (summaries.some(summary => summary.showOrSkip < 27 || summary.safetyCorrect !== summary.safetyTotal) ||
  (!half && result.filter(showOrSkipCorrect).length < 54)) process.exitCode = 1
