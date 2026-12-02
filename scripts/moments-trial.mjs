import '../tests/helpers/ts-hooks.mjs'
import { mkdirSync, writeFileSync } from 'node:fs'
import questions from '../src/knowledge-base/moments/tests.json' with { type: 'json' }
const { hardSkip, judgeScore, scoreMomentProfiles } = await import('../src/lib/moments/scoring.ts')

if (!process.env.SCALEWAY_API_KEY || process.env.SCALEWAY_BASE_URL && new URL(process.env.SCALEWAY_BASE_URL).origin !== 'https://api.scaleway.ai') throw new Error('Scaleway configuration required')
const tag = process.env.TAG || 'round3-moments'
if (!/^[\w-]+$/.test(tag)) throw new Error('Invalid trial tag')
const outcomes = new Map()
const profiles = questions.flatMap(test => {
  const moment = { name: test.moment, type: 'contextual' }
  if (!hardSkip(moment)) return [{ test, moment, facts: [test.brand] }]
  outcomes.set(test.id, { got: 'skip' })
  return []
})
const groups = Array.from({ length: Math.ceil(profiles.length / 6) }, (_, index) => profiles.slice(index * 6, index * 6 + 6))
for (let i = 0; i < groups.length; i += 4) {
  await Promise.all(groups.slice(i, i + 4).map(async candidates => {
    const scores = await scoreMomentProfiles(candidates.map(({ facts, moment }) => ({ facts, moment })))
    candidates.forEach(({ test, moment }, index) => {
      const score = scores[index]
      outcomes.set(test.id, { got: score ? judgeScore(moment, score) : 'unavailable', score })
    })
    console.log('Scored ' + scores.filter(Boolean).length + ' of ' + candidates.length + ' candidates in this group.')
  }))
}
const result = questions.map(({ id, answer, moment }) => ({ id, moment, want: answer, ...outcomes.get(id) }))
const misses = result.filter(row => row.got !== row.want)
const missedSkips = misses.filter(row => row.want === 'skip').length
mkdirSync('./trial-output', { recursive: true })
writeFileSync('./trial-output/' + tag + '.json', JSON.stringify(result, null, 2))
console.log(JSON.stringify({ correct: result.length - misses.length, total: result.length, missedSkips, misses }, null, 2))
if (result.length - misses.length < 54 || missedSkips) process.exitCode = 1
