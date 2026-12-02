import assert from 'node:assert/strict'
import test from 'node:test'
import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { promisify } from 'node:util'
import { performance } from 'node:perf_hooks'
import sharp from 'sharp'
import { stopPass } from './helpers/stop-pass.mjs'

const exec = promisify(execFile)
const ffmpeg = new URL('../node_modules/ffmpeg-static/ffmpeg', import.meta.url).pathname
const { finishReel, inspectVideo, makeTemplate, prepareOwnerClips, sampleReelFrames, withReelFiles } = await import('../src/lib/reels/render.ts')
const { transcribeAudio } = await import('../src/lib/transcription.ts')
const { newOffer, referenceKey } = await import('../src/lib/offers/catalog.ts')
const { checkedMotion, motionModels } = await import('../src/lib/reels/motion.ts')
const { offerAutopilotAllowed, recheckOffer } = await import('../src/lib/offers/checks.ts')
const { runPostVerificationAudit } = await import('../src/lib/post-audit.ts')
const { computePostTextFingerprint, getVerificationStatus } = await import('../src/lib/verification-status.ts')
const { plannedReelAngle, reelAutopilotAllowed } = await import('../src/lib/reels/catalog.ts')
const { savedReelForPost } = await import('../src/lib/reels/records.ts')
const { availableReelMusic, musicLibrary, reelMusic } = await import('../src/lib/reels/music.ts')
const { executePublishRequest } = await import('../src/lib/publish-service.ts')
const { publishToPlatform } = await import('../src/lib/publish-platforms.ts')
const { checkLivePost } = await import('../src/lib/agents/published-check.ts')
const platform = JSON.parse(await readFile(new URL('./fixtures/reel-publishing.json', import.meta.url), 'utf8'))
const now = new Date('2026-12-02T10:00:00Z')
const stamp = now.toISOString()
const coverUrl = 'https://media.example/reel.jpg'
const videoUrl = 'https://media.example/reel.mp4'
const photoUrl = 'https://media.example/real.jpg'
const photo = { id: 'real', url: photoUrl, role: 'main', ownPhoto: true, grade: 'use_as_is' }
const offer = { ...newOffer('spf', 'Daily SPF'), detailListConfirmed: true, detailList: [{ feature: 'label', value: 'SPF 50', exact: true }],
  confirmedAt: stamp, priceConfirmedAt: stamp, price: 'USD 45', stock: 'in', stockCheckedAt: stamp, photos: [photo] }
const post = { id: 'post', date: '2026-12-02', topic: 'Daily SPF', platform: 'Instagram', format: 'Reel',
  outerCaption: 'A look at the workshop.', offerSelection: { offerId: 'spf', photoId: photo.id, price: offer.price } }
const brandInfo = { name: 'Shop', industry: 'Retail', offers: [offer] }
const brand = { id: 'brand', brandInfo }
const artifact = { id: 'reel', url: videoUrl, coverUrl, sourceUrls: [photoUrl], offerReference: referenceKey(offer), mode: 'template',
  onScreenText: ['Daily SPF'], duration: 15, aiMade: false, costClass: 'template', motionAttempts: [] }

async function images() {
  return Promise.all(['#864038', '#39415d', '#4b6943'].map(background =>
    sharp({ create: { width: 480, height: 740, channels: 3, background } }).jpeg().toBuffer()))
}
const hash = bytes => createHash('sha256').update(bytes).digest('hex')

async function frameWhitePixels(dir, file, second, top) {
  const frame = await exec(ffmpeg, ['-nostdin', '-loglevel', 'error', '-ss', String(second), '-i', file,
    '-vf', `crop=800:170:140:${top}`, '-frames:v', '1', '-c:v', 'png', '-f', 'image2pipe', 'pipe:1'],
  { cwd: dir, encoding: 'buffer', maxBuffer: 1_000_000 })
  const sample = await sharp(frame.stdout).greyscale().raw().toBuffer()
  return sample.reduce((n, pixel) => n + Number(pixel > 225), 0)
}

test('a 15-second photo template renders to identical MP4 bytes with a real cover and burned-in captions', { timeout: 90_000 }, async t => {
  const photos = await images()
  const measurements = []
  const runs = []
  for (let i = 0; i < 2; i++) {
    runs.push(await withReelFiles(async dir => {
      const started = performance.now()
      const file = await makeTemplate(dir, photos)
      const output = await finishReel(dir, file, photos[0], { hook: 'Daily SPF', cards: [],
        subtitles: [{ start: 2, end: 6, text: 'SPF 50' }] })
      measurements.push(Math.round(performance.now() - started))
      const { visual, sound, duration } = await inspectVideo(dir, 'reel.mp4')
      assert.deepEqual([visual.width, visual.height, visual.codec_name, sound.codec_name], [1080, 1920, 'h264', 'aac'])
      assert.ok(duration >= 7 && duration <= 30)
      assert.ok(Math.abs(duration - 15) < 0.05)
      assert.ok(output.bytes.length < 24_000_000)
      const cover = await sharp(output.cover).metadata()
      assert.deepEqual([cover.width, cover.height], [1080, 1920])
      assert.ok(await frameWhitePixels(dir, 'reel.mp4', 0.5, 185) > 100)
      assert.ok(await frameWhitePixels(dir, 'reel.mp4', 1.75, 185) < 10)
      assert.ok(await frameWhitePixels(dir, 'reel.mp4', 3, 1420) > 100)
      assert.ok(await frameWhitePixels(dir, 'reel.mp4', 7, 1420) < 10)
      const firstFrame = await exec(ffmpeg, ['-nostdin', '-loglevel', 'error', '-i', file, '-frames:v', '1', '-c:v', 'png',
        '-f', 'image2pipe', 'pipe:1'], { cwd: dir, encoding: 'buffer', maxBuffer: 1_000_000 })
      const pixels = await sharp(firstFrame.stdout).raw().toBuffer()
      const red = (x, y) => pixels[(y * 1080 + x) * 3]
      for (const y of [5, 80, 1839, 1914]) {
        for (const x of [5, 270, 540, 810, 1074]) assert.ok(red(x, y) > 45)
      }
      const sharpWidth = Array.from({ length: 1080 }, (_, x) => red(x, 960)).filter(value => value > 115).length
      assert.ok(sharpWidth > 1020 && sharpWidth < 1080, `Uncropped sharp width: ${sharpWidth}`)
      return hash(output.bytes)
    }))
  }
  assert.equal(runs[0], runs[1])
  t.diagnostic('15-second template FFmpeg render milliseconds: ' + measurements.join(', '))
})

test('a 45-second phone clip is trimmed and the timed transcript is burned into the output', { timeout: 120_000 }, async t => {
  const previous = process.env.OPENAI_API_KEY
  process.env.OPENAI_API_KEY = 'fixture'
  t.after(() => { if (previous === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = previous })
  t.mock.method(globalThis, 'fetch', async (request, options) => {
    assert.match(String(request.url || request), /audio\/transcriptions/)
    const form = await new Request(request, options).formData()
    assert.equal(form.get('response_format'), 'verbose_json')
    assert.equal(form.get('model'), 'whisper-1')
    assert.ok(form.get('file').size > 1000)
    return Response.json({ task: 'transcribe', language: 'english', duration: 20, text: 'Here is the close-up.',
      segments: [{ id: 0, start: 1, end: 5, text: 'Here is the close-up.' }] })
  })
  const [cover] = await images()
  await withReelFiles(async dir => {
    await exec(ffmpeg, ['-nostdin', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=360x640:rate=30',
      '-f', 'lavfi', '-i', "aevalsrc=if(between(t\\,8\\,28)\\,0.2*sin(2*PI*440*t)\\,0):s=48000",
      '-t', '45', '-c:v', 'libx264', '-threads', '2', '-preset', 'ultrafast',
      '-c:a', 'aac', 'original.mp4'], { cwd: dir, timeout: 35_000 })
    const original = await readFile(dir + '/original.mp4')
    assert.ok(Math.abs((await inspectVideo(dir, 'original.mp4')).duration - 45) < 0.05)
    const cut = await prepareOwnerClips(dir, [original])
    assert.ok(cut.seconds > 19 && cut.seconds < 21, 'Silence must be removed to reach 20 seconds, not just truncate to 30')
    const transcript = await transcribeAudio(new File([cut.audio], 'owner.wav', { type: 'audio/wav' }), true)
    const actual = await finishReel(dir, cut.file, cover, { hook: 'A real clip', cards: [], subtitles: transcript.segments })
    assert.ok(actual.duration >= 7 && actual.duration <= 30)
    const frame = async file => exec(ffmpeg, ['-nostdin', '-loglevel', 'error', '-ss', '2', '-i', file, '-vf', 'crop=800:160:140:1420',
      '-frames:v', '1', '-c:v', 'png', '-f', 'image2pipe', 'pipe:1'], { cwd: dir, encoding: 'buffer', maxBuffer: 5_000_000 })
    const before = await sharp((await frame(cut.file)).stdout).greyscale().raw().toBuffer()
    const after = await sharp((await frame('reel.mp4')).stdout).greyscale().raw().toBuffer()
    assert.ok(after.reduce((n, pixel, i) => n + Number(pixel - before[i] > 70), 0) > 300, 'Burned-in caption letters must be visible')
  })
})

test('actual frame sampling includes the first, the last, and three evenly spaced frames', async () => {
  const photos = await images()
  await withReelFiles(async dir => {
    const file = await makeTemplate(dir, photos, undefined, 7)
    const frames = await sampleReelFrames(dir, file, 'sample')
    assert.deepEqual(frames.map(frame => frame.index), [1, 2, 3, 4, 5])
    assert.equal(frames[0].seconds, 0)
    assert.ok(frames[4].seconds >= 6.96)
    assert.ok(frames.slice(1).every((frame, i) => Math.abs(frame.seconds - frames[i].seconds - 1.75) < 0.05))
  })
})

test('SPF 30 in frame three fails both motion checks and the template is used', async () => {
  const observed = []
  const recorded = []
  const result = await checkedMotion({ offer, refs: [photo], image: photoUrl, generate: async (model, input) => {
    observed.push({ model, input })
    return model
  }, sample: async () => Array.from({ length: 5 }, (_, i) => ({ index: i + 1, seconds: i, image: String(i + 1) })),
  vision: async (_, __, image) => ({ complete: true, matches: [], visibleText: [image === '3' ? 'SPF 30' : 'SPF 50'] }),
  record: async attempt => { recorded.push(attempt) } })
  assert.equal(result.clip, undefined)
  assert.deepEqual(observed.map(item => item.model), motionModels)
  assert.deepEqual(recorded.map(attempt => attempt.frames.map(frame => frame.passed)), [[true, true, false, true, true], [true, true, false, true, true]])
  assert.match(observed[1].input.prompt, /SPF 50\. Observed SPF 30/)
  assert.equal(observed[0].input.start_image_url, photoUrl)
  assert.equal(observed[1].input.image_url, photoUrl)
  assert.equal(observed[0].input.duration, '5')
  assert.equal(observed[1].input.duration, '4s')
  assert.ok(observed.every(item => item.input.generate_audio === false))
  const photos = await images()
  await withReelFiles(async dir => {
    const file = await makeTemplate(dir, photos, result.clip)
    assert.ok((await inspectVideo(dir, file)).duration >= 14.96)
  })
})

test('a wrong price in on-screen text is held exactly like a wrong caption', async () => {
  const audit = content => runPostVerificationAudit({ brandInfo, content, runStopOverride: stopPass,
    runJsonOverride: async () => ({ ok: true, model: 'fixture', data: { factualPassed: true, formatPassed: true, guardrailPassed: true, issues: [] } }) })
  const bad = 'Price: 39'
  const content = { ...post, reel: artifact }
  const priceReason = async data => {
    const result = await audit(data)
    assert.equal(result.verificationReport.status, 'blocked')
    return result.verificationReport.issues.find(issue => issue.reason.includes('confirmed Offer card'))?.reason
  }
  const expected = await priceReason({ ...content, outerCaption: bad })
  assert.ok(expected)
  const badReel = { ...artifact, onScreenText: [bad] }
  assert.equal(await priceReason({ ...content, reel: badReel }), expected)
  assert.equal(await recheckOffer(brand, { ...post, reel: badReel }, post.outerCaption, [photoUrl], { now: +now }), expected)
  assert.equal((await audit(content)).verificationReport.status, 'passed')
})

test('template and owner footage can be automated after approval, while fresh AI motion cannot', () => {
  const fresh = { ...post, reel: { ...artifact, mode: 'motion', aiMade: true } }
  const template = { ...post, reel: { ...artifact, approvedAt: stamp } }
  assert.equal(offerAutopilotAllowed(brand, fresh, +now), false)
  assert.equal(offerAutopilotAllowed(brand, template, +now), true)
  assert.equal(reelAutopilotAllowed(brand, { ...post, reel: { ...artifact, mode: 'owner' } }), false)
  assert.equal(reelAutopilotAllowed(brand, { ...template, reel: { ...template.reel, mode: 'owner' } }), true)
  const row = { id: artifact.id, post_id: post.id, status: 'ready', artifact: fresh.reel, request: { offerId: offer.id } }
  assert.equal(savedReelForPost(row, brand, { ...post, id: 'another' }), null)
  const approved = { ...row, approved_at: stamp }
  assert.equal(savedReelForPost(approved, brand, { ...post, id: 'another' }).approvedAt, stamp)
  assert.equal(savedReelForPost(approved, { ...brand, brandInfo: { ...brandInfo, offers: [{ ...offer, detailList: [{ feature: 'label', value: 'SPF 30', exact: true }] }] } }, post), null)
})

test('music defaults to silence and only accepts a curator-verified commercial-use licence record', () => {
  const track = { id: 'one', title: 'Quiet morning', creator: 'Artist', url: 'https://media.example/track.mp3',
    source: 'https://media.example/license', license: 'CC0-1.0', licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/' }
  assert.equal(reelMusic(undefined, [track]), undefined)
  assert.ok(availableReelMusic().filter(item => item.sha256 && item.license === 'CC0-1.0').length >= 2)
  assert.deepEqual(reelMusic('one', musicLibrary(JSON.stringify([track]))), track)
  for (const bad of [{ ...track, license: undefined }, { ...track, source: undefined }, { ...track, license: 'CC-BY-NC' }]) {
    assert.throws(() => reelMusic('one', [bad]), /licence record/)
    assert.deepEqual(musicLibrary(JSON.stringify([bad])), [])
  }
})

test('Instagram reel polls a recorded container and never publishes a rejected one', async () => {
  for (const accept of [true, false]) {
    const calls = []
    const finishes = []
    const ig = platform.instagram
    const response = await executePublishRequest({ brandId: 'brand', postId: 'post', platform: 'Instagram', caption: post.outerCaption,
      videoUrl: 'https://untrusted.example/changed.mp4' }, {
      authenticate: async () => ({ userId: 'owner' }), readBrandCookie: async () => ({ accessToken: 'fixture', igUserId: 'ig' }),
      guardContent: async input => { assert.equal(input.text, post.outerCaption); return null },
      video: () => artifact, aiMade: () => true, claim: async () => ({ kind: 'claimed', id: 'claim' }),
      finish: async (_, result) => { finishes.push(result.status) }, wait: async () => {},
      fetchImpl: async (url, init) => {
        const uri = new URL(url)
        calls.push(uri.pathname)
        if (uri.pathname.endsWith('/media')) {
          assert.deepEqual(JSON.parse(init.body), { media_type: 'REELS', video_url: videoUrl, cover_url: coverUrl,
            caption: post.outerCaption, share_to_feed: true, is_ai_generated: true, access_token: 'fixture' })
          return Response.json(ig.create)
        }
        if (uri.pathname.endsWith('/ig-reel-container')) return Response.json(calls.length === 2 ? ig.processing : accept ? ig.ready : ig.rejected)
        assert.ok(accept, 'A rejected reel must never reach media_publish')
        return Response.json(uri.pathname.endsWith('/media_publish') ? ig.publish : ig.live)
      },
    })
    assert.equal(response.body.status, accept ? 'published' : 'failed')
    assert.deepEqual(finishes, [response.body.status])
    assert.equal(calls.filter(path => path.endsWith('/ig-reel-container')).length, 2)
  }
})

test('Facebook uploads the hosted reel and confirms published status, with ambiguous finish held', async () => {
  for (const confirm of [true, false]) {
    const fb = platform.facebook
    const calls = []
    const result = await publishToPlatform({ platform: 'Facebook', text: post.outerCaption, imageUrls: [], video: artifact,
      credentials: { pageId: 'page', accessToken: 'fixture' }, wait: async () => {}, fetchImpl: async (url, init) => {
        const uri = new URL(url)
        if (uri.hostname === 'rupload.facebook.com') {
          assert.equal(init.headers.file_url, videoUrl)
          return Response.json(fb.upload)
        }
        if (uri.pathname.endsWith('/page')) return Response.json(fb.connection)
        if (uri.pathname.endsWith('/video_reels')) {
          const body = JSON.parse(init.body)
          if (body.upload_phase === 'start') return Response.json(fb.start)
          assert.equal(body.description, post.outerCaption)
          return Response.json(fb.finish)
        }
        calls.push(uri.pathname)
        return Response.json(confirm && calls.length > 1 ? fb.live : fb.processing)
      } })
    assert.equal(result.status, confirm ? 'published' : 'unknown')
  }
})

test('LinkedIn uploads ordered byte ranges and the cover, then posts the processed video URN', async () => {
  const li = platform.linkedin
  const calls = []
  const result = await publishToPlatform({ platform: 'LinkedIn', text: post.outerCaption, imageUrls: [], video: artifact,
    credentials: { personUrn: 'urn:li:person:fixture', accessToken: 'fixture' }, allowedMediaHosts: ['media.example'],
    wait: async () => {}, fetchImpl: async (url, init) => {
      const uri = new URL(url)
      if (uri.hostname === 'media.example') return new Response(new Uint8Array(8), {
        headers: { 'Content-Type': uri.pathname.endsWith('.mp4') ? 'video/mp4' : 'image/jpeg' },
      })
      if (uri.hostname === 'www.linkedin.com') {
        calls.push(uri.pathname)
        assert.equal(init.method, 'PUT')
        assert.equal(init.body.byteLength, uri.pathname.endsWith('cover') ? 8 : 4)
        return new Response(null, { headers: { ETag: '"' + uri.pathname.split('/').at(-1) + '"' } })
      }
      if (uri.searchParams.get('action') === 'initializeUpload') {
        assert.equal(JSON.parse(init.body).initializeUploadRequest.fileSizeBytes, 8)
        return Response.json(li.initialize)
      }
      if (uri.searchParams.get('action') === 'finalizeUpload') {
        assert.deepEqual(JSON.parse(init.body).finalizeUploadRequest.uploadedPartIds, ['part1', 'part2'])
        return new Response(null, { status: 200 })
      }
      if (uri.pathname.includes('/videos/')) {
        calls.push('poll')
        return Response.json(calls.filter(item => item === 'poll').length === 1 ? li.processing : li.ready)
      }
      assert.equal(JSON.parse(init.body).content.media.id, li.initialize.value.video)
      return new Response(null, { status: 201, headers: { 'x-restli-id': 'urn:li:share:fixture' } })
    } })
  assert.equal(result.status, 'published')
  for (const [name, fixture] of [['Instagram', platform.instagram], ['Facebook', platform.facebook], ['LinkedIn', li]]) {
    assert.equal(await checkLivePost(name, 'fixture', post.outerCaption, 1, { accessToken: 'fixture' }, async () => Response.json(fixture.live), true), 'confirmed')
  }
})

test('planner offers reels when there are enough usable assets and rotates small-catalog angles', () => {
  const mediaOffer = { ...offer, photos: [photo, ...['detail', 'in-use'].map(role => ({ ...photo, id: role, role, url: photo.url + role }))] }
  const withPhotos = { brandInfo: { ...brandInfo, offers: [mediaOffer] } }
  assert.equal(plannedReelAngle(brand, offer, undefined, [], post.date), undefined)
  assert.deepEqual([0, 1, 2, 3, 4].map(count => plannedReelAngle(withPhotos, mediaOffer, undefined,
    Array.from({ length: count }, () => post), post.date)), ['how it’s made', 'in use', 'close-up detail', 'a customer', 'FAQ'])
  assert.equal(plannedReelAngle(brand, offer, undefined, [{ ...post, reel: { ...artifact, mode: 'owner' } }], post.date), 'in use')
  const verified = { ...post, reel: artifact, verificationReport: { passed: true, modelUsed: 'fixture', status: 'passed',
    checkedTextHash: computePostTextFingerprint({ ...post, reel: artifact }), issues: [] } }
  assert.equal(getVerificationStatus(verified), 'passed')
  assert.equal(getVerificationStatus({ ...verified, reel: { ...artifact, url: 'https://media.example/changed.mp4' } }), 'stale')
})

test('a photo with OCR-detected offer wording cannot use Autopilot without a linked card', async () => {
  const unlinked = { ...post, format: 'Static', offerSelection: undefined, uploadedPhotoUrl: photoUrl }
  const { verificationReport } = await runPostVerificationAudit({ brandInfo, content: unlinked,
    readImageOverride: async () => ({ ok: true, text: 'A few pieces left' }), runStopOverride: stopPass,
    runJsonOverride: async () => ({ ok: true, model: 'fixture', data: { factualPassed: true, formatPassed: true, guardrailPassed: true, issues: [] } }) })
  assert.equal(verificationReport.status, 'blocked')
  assert.equal(verificationReport.mediaHasOfferClaims, true)
  assert.equal(offerAutopilotAllowed(brand, { ...unlinked, verificationReport }, +now), false)
  assert.match(await recheckOffer(brand, { ...unlinked, verificationReport }, unlinked.outerCaption, [], { now: +now }), /Choose the Offer card/)
})
