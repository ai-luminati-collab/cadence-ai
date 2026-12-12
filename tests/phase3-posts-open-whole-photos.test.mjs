import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const { drawPostPicture } = await import('../src/lib/draw-post-picture.ts')
const { ARTBOARD_DIMENSIONS } = await import('../src/lib/code-visual-utils.ts')
const { postStage, postStageLabel, needsMissingPicture } = await import('../src/lib/post-stage.ts')
const { computePostTextFingerprint } = await import('../src/lib/verification-status.ts')

function makeRecordingCtx() {
  const draws = []
  const ctx = {
    font: '400 32px Arial',
    fillStyle: '#000',
    strokeStyle: '#000',
    globalAlpha: 1,
    lineWidth: 1,
    textBaseline: 'top',
    save() {},
    restore() {},
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    arc() {},
    arcTo() {},
    ellipse() {},
    rect() {},
    clip() {},
    fill() {},
    stroke() {},
    fillRect() {},
    fillText() {},
    measureText(text) { return { width: String(text || '').length * 16 } },
    createLinearGradient() { return { addColorStop() {} } },
    drawImage(image, x, y, width, height) {
      draws.push({ image, x, y, width, height })
    },
  }
  return { ctx, draws }
}

test('all photo layouts and aspects show portrait, square, and landscape photos whole with zero cropping (Astra §9.7)', () => {
  const photos = [
    { name: 'portrait', width: 600, height: 1000 },
    { name: 'square', width: 800, height: 800 },
    { name: 'landscape', width: 1200, height: 600 },
  ]
  const layouts = ['photo-hero', 'poster', 'split', 'framed-photo']
  const aspects = ['1:1', '4:5', '9:16', '16:9']

  for (const aspect of aspects) {
    const dims = ARTBOARD_DIMENSIONS[aspect]
    for (const layout of layouts) {
      for (const photo of photos) {
        const { ctx, draws } = makeRecordingCtx()
        drawPostPicture(ctx, {
          aspect,
          slides: [{ headline: 'Fresh sourdough every morning', body: 'Naturally fermented in small batches.' }],
          photo: 'https://example.com/photo.jpg',
          palette: { background: '#faf6f0', ink: '#1a1816', accent: '#b85c38' },
          font: 'Fraunces',
          brandName: 'Audit Bakery',
          keepPhotoIntact: true,
          plans: [{ layout }],
        }, 0, { photo, family: 'Fraunces, serif' })

        const photoDraw = draws.find(d => d.image === photo)
        assert.ok(photoDraw, `photo must be drawn for ${aspect} / ${layout} / ${photo.name}`)
        const expectedRatio = photo.width / photo.height
        const drawnRatio = photoDraw.width / photoDraw.height
        assert.ok(
          Math.abs(expectedRatio - drawnRatio) < 0.02,
          `aspect ratio distorted for ${aspect}/${layout}/${photo.name}: ${drawnRatio} vs ${expectedRatio}`,
        )
        assert.ok(photoDraw.x >= -0.01, `left edge cropped for ${aspect}/${layout}/${photo.name}: x=${photoDraw.x}`)
        assert.ok(photoDraw.y >= -0.01, `top edge cropped for ${aspect}/${layout}/${photo.name}: y=${photoDraw.y}`)
        assert.ok(photoDraw.x + photoDraw.width <= dims.width + 0.01, `right edge cropped for ${aspect}/${layout}/${photo.name}`)
        assert.ok(photoDraw.y + photoDraw.height <= dims.height + 0.01, `bottom edge cropped for ${aspect}/${layout}/${photo.name}`)
      }
    }
  }
})

test('zero crop() calls remain in draw-post-picture.ts or post-layouts.ts', async () => {
  const drawSrc = await readFile(new URL('../src/lib/draw-post-picture.ts', import.meta.url), 'utf8')
  const layoutSrc = await readFile(new URL('../src/lib/post-layouts.ts', import.meta.url), 'utf8')
  assert.ok(!/\bcrop\(/.test(drawSrc), 'draw-post-picture.ts must not call crop()')
  assert.ok(!/\bcrop\(/.test(layoutSrc), 'post-layouts.ts must not call crop()')
})

test('Ready for you is honest: a visual post missing its required picture is never marked ready', () => {
  const base = {
    id: 'p_vis',
    date: '2026-12-18',
    platform: 'Instagram',
    format: 'Static',
    pillar: 'Craft',
    topic: 'Sourdough loaf',
    stage1Approved: true,
    stage2Ready: true,
    productionStatus: 'ready',
    outerCaption: 'Fresh loaves out of the oven at 6 a.m.',
  }
  const passedReport = {
    status: 'passed',
    passed: true,
    factualPassed: true,
    guardrailPassed: true,
    formatPassed: true,
    checkedAt: '2026-12-10T10:00:00Z',
    modelUsed: 'qa',
    checkedTextHash: computePostTextFingerprint(base),
    issues: [],
  }

  // 1. Visual post needing a photo without generatedImageUrl/uploadedPhotoUrl -> NOT Ready for you!
  const missingPic = { ...base, verificationReport: passedReport, designPlan: [{ layout: 'photo-hero' }] }
  assert.equal(needsMissingPicture(missingPic, 'Bakery'), true)
  assert.equal(postStage(missingPic, new Set(), 'Bakery'), 'attention')
  assert.equal(postStageLabel(missingPic, new Set(), 'Bakery'), 'Needs a picture')

  // 2. Visual post whose picture is actively making -> Making (not Ready for you).
  const makingPic = { ...missingPic, pictureStatus: 'making' }
  assert.equal(postStage(makingPic, new Set(), 'Bakery'), 'making')
  assert.equal(postStageLabel(makingPic, new Set(), 'Bakery'), 'Making')

  // 3. Visual post WITH its picture -> Ready for you!
  const withPic = { ...base, generatedImageUrl: 'https://cdn.example/loaf.jpg', designPlan: [{ layout: 'photo-hero' }] }
  withPic.verificationReport = { ...passedReport, checkedTextHash: computePostTextFingerprint(withPic) }
  assert.equal(needsMissingPicture(withPic, 'Bakery'), false)
  assert.equal(postStage(withPic, new Set(), 'Bakery'), 'ready')
  assert.equal(postStageLabel(withPic, new Set(), 'Bakery'), 'Ready for you')

  // 4. Type-led visual post (planNeedsPhoto === false) -> Ready for you without needing a photo!
  const typeLed = { ...base, verificationReport: passedReport, designPlan: [{ layout: 'statement' }] }
  assert.equal(needsMissingPicture(typeLed, 'Bakery'), false)
  assert.equal(postStage(typeLed, new Set(), 'Bakery'), 'ready')
  assert.equal(postStageLabel(typeLed, new Set(), 'Bakery'), 'Ready for you')
})

test('opening a post never auto-starts a paid picture and slide 1 opens with an instant type preview', async () => {
  const modalSrc = await readFile(new URL('../src/components/studio/Stage2ProductionModal.tsx', import.meta.url), 'utf8')
  const studioSrc = await readFile(new URL('../src/app/(dashboard)/studio/page.tsx', import.meta.url), 'utf8')

  assert.ok(!modalSrc.includes('startOnce(`picture:'), 'Modal must never auto-start paid picture generation on open')
  assert.ok(modalSrc.includes('data-testid="slide-type-preview"'), 'Instant type preview must render while picture/canvas loads')
  assert.ok(modalSrc.includes('data-testid="picture-pending-badge"'), 'Pending picture badge must sit calmly over preview without hiding slide 1')
  assert.ok(!modalSrc.includes('!(activeSlideIdx === 0 && !finalPhoto'), 'Slide 1 display veto must be removed')
  assert.match(studioSrc, /const handleOpenStage2Post = \(postId: string\) => \{\s*setStage2PublishNotice\(null\)\s*setActiveStage2PostId\(postId\)\s*\}/, 'handleOpenStage2Post must only open the modal, never start paid production')
})
