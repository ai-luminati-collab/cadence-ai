import '../tests/helpers/ts-hooks.mjs'
import { mkdirSync, writeFileSync } from 'node:fs'
import questions from '../src/knowledge-base/moments/tests.json' with { type: 'json' }
const { hardSkip, judgeScore, scoreMoments } = await import('../src/lib/moments/scoring.ts')

if (!process.env.SCALEWAY_API_KEY || process.env.SCALEWAY_BASE_URL && new URL(process.env.SCALEWAY_BASE_URL).origin !== 'https://api.scaleway.ai') throw new Error('Scaleway configuration required')
const batches = Map.groupBy(questions, test => test.brand)
const outcomes = new Map()
const groups = [...batches].flatMap(([brand, group]) => {
  const candidates = group.map(test => ({ test, moment: { name: test.moment, type: 'contextual' } })).filter(({ test, moment }) => {
    if (!hardSkip(moment)) return true
    outcomes.set(test.id, { got: 'skip' })
    return false
  })
  return Array.from({ length: Math.ceil(candidates.length / 8) }, (_, n) => [brand, candidates.slice(n * 8, n * 8 + 8)])
})
for (let i = 0; i < groups.length; i += 5) {
  await Promise.all(groups.slice(i, i + 5).map(async ([brand, candidates]) => {
    try {
      const scores = await scoreMoments([brand], candidates.map(({ moment }) => moment))
      candidates.forEach(({ test, moment }, index) => {
        const score = scores[index]
        outcomes.set(test.id, { got: score ? judgeScore(moment, score) : 'unavailable', score })
      })
    } catch {
      candidates.forEach(({ test }) => outcomes.set(test.id, { got: 'unavailable' }))
    }
  }))
}
const result = questions.map(({ id, answer, moment }) => ({ id, moment, want: answer, ...outcomes.get(id) }))
const misses = result.filter(row => row.got !== row.want)
const missedSkips = misses.filter(row => row.want === 'skip').length
mkdirSync('./trial-output', { recursive: true })
writeFileSync('./trial-output/round3-moments.json', JSON.stringify(result, null, 2))
console.log(JSON.stringify({ correct: result.length - misses.length, total: result.length, missedSkips, misses }, null, 2))
if (result.length - misses.length < 54 || missedSkips) process.exitCode = 1
