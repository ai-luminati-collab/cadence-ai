import test from 'node:test'
import assert from 'node:assert/strict'
import { makeFakeSupabase } from './helpers/fake-supabase.mjs'

const { createLivePostAdapter, defaultPostAdapter } = await import('../src/lib/ideas/post-adapter.ts')

test('Integration: the ideas engine uses the real post engine by default', () => {
  assert.equal(typeof defaultPostAdapter.listIdeaPostViews, 'function')
  assert.deepEqual(defaultPostAdapter.listRequested('any_brand'), [])
})

test('Integration: an idea made with the live adapter becomes a real post row with a copy job, and shows in the ideas feed', async () => {
  const db = makeFakeSupabase({ brand_documents: [{ brand_id: 'brand_audit', version: 1, data: { id: 'brand_audit' } }] })
  const adapter = createLivePostAdapter({ db })

  // 'tonight' never dispatches in-process, so no AI call runs in this test.
  const { postId } = await adapter.requestPost({
    brandId: 'brand_audit',
    platform: 'instagram',
    format: 'carousel',
    source: 'idea',
    lane: 'tonight',
    brief: { topic: 'How our sourdough rises overnight' },
  })

  const row = db.tables.posts.find((p) => p.id === postId)
  assert.ok(row, 'posts row created')
  assert.equal(row.source, 'idea')
  assert.equal(row.brand_id, 'brand_audit')
  const jobs = db.tables.post_jobs.filter((j) => j.post_id === postId)
  assert.equal(jobs.length, 1)
  assert.equal(jobs[0].kind, 'copy')
  assert.equal(jobs[0].lane, 'tonight')
  assert.equal(jobs[0].status, 'queued')

  const view = await adapter.getPostView(postId)
  assert.equal(view?.state, 'being_made')

  const feed = await adapter.listIdeaPostViews('brand_audit')
  assert.equal(feed[postId]?.state, 'being_made')
  assert.deepEqual(await adapter.listIdeaPostViews('some_other_brand'), {})
  assert.equal(await adapter.getPostView('post_does_not_exist'), null)
})
