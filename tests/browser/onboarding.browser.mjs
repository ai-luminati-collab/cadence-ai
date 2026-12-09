/**
 * Browser checks for the 8-step onboarding flow at 375px and 1280px.
 * Real Next.js app, headless Chrome via CDP, local fakes + NEXT_PUBLIC_ONBOARDING_FAKES=1.
 * No real fal.ai, Apify, or web-search calls.
 *
 * Usage:
 *   1. NEXT_PUBLIC_ONBOARDING_FAKES=1 NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:3198 NEXT_PUBLIC_SUPABASE_ANON_KEY=local-test SCALEWAY_API_KEY=local-test SCALEWAY_BASE_URL=http://127.0.0.1:3199/v1 SCALEWAY_MODEL=qwen3-235b npx next dev --port 3107
 *   2. node tests/browser/onboarding.browser.mjs [outputDir]
 */
import '../helpers/ts-hooks.mjs'
import { spawn } from 'node:child_process'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'

const BASE = process.env.BASE_URL || 'http://localhost:3107'
const OUT = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'blanc-onboarding-browser-'))
const CHROME = process.env.CHROME_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const DEBUG_PORT = 9343
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
fs.mkdirSync(OUT, { recursive: true })

// Minimal local fake LLM server so any server action (like commitVerifiedResearch) never hits external APIs
const llm = http.createServer((req, res) => {
  let raw = ''
  req.on('data', (d) => (raw += d))
  req.on('end', () => {
    res.setHeader('content-type', 'application/json')
    if (req.method === 'GET') {
      return res.end(JSON.stringify({ object: 'list', data: [{ id: 'qwen3-235b', object: 'model' }] }))
    }
    res.end(
      JSON.stringify({
        id: 'fake',
        object: 'chat.completion',
        choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: '{}' } }],
      })
    )
  })
})
await new Promise((r) => llm.listen(3199, '127.0.0.1', r))

class Cdp {
  constructor(url) {
    this.ws = new WebSocket(url)
    this.id = 0
    this.pending = new Map()
    this.on = new Map()
    this.ready = new Promise((r, j) => {
      this.ws.onopen = r
      this.ws.onerror = j
    })
    this.ws.onmessage = (e) => {
      const m = JSON.parse(e.data)
      if (m.id) {
        const p = this.pending.get(m.id)
        this.pending.delete(m.id)
        if (p) {
          if (m.error) p.j(new Error(m.error.message))
          else p.r(m.result)
        }
      } else {
        this.on.get(m.method)?.(m.params)
      }
    }
  }
  send(method, params = {}) {
    const id = ++this.id
    return new Promise((r, j) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        j(new Error('Chrome did not answer ' + method))
      }, 15000)
      this.pending.set(id, {
        r: (v) => {
          clearTimeout(timer)
          r(v)
        },
        j: (err) => {
          clearTimeout(timer)
          j(err)
        },
      })
      this.ws.send(JSON.stringify({ id, method, params }))
    })
  }
  async eval(code) {
    const r = await this.send('Runtime.evaluate', {
      expression: `(async () => { ${code} })()`,
      awaitPromise: true,
      returnByValue: true,
    })
    if (r.exceptionDetails) {
      throw new Error(r.exceptionDetails.exception?.description || 'eval failed')
    }
    return r.result.value
  }
  async until(expr, label, ms = 25000) {
    const end = Date.now() + ms
    while (Date.now() < end) {
      if (await this.eval(`return Boolean(${expr})`).catch(() => false)) return
      await sleep(120)
    }
    const text = await this.eval('return document.body?.innerText?.slice(0, 1500) || ""').catch(() => '')
    throw new Error(`Timed out: ${label}\n--- page ---\n${text}`)
  }
}

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'blanc-ob-chrome-'))
const chrome = spawn(
  CHROME,
  [
    '--headless=new',
    `--remote-debugging-port=${DEBUG_PORT}`,
    `--user-data-dir=${profile}`,
    '--window-size=1280,960',
    '--no-first-run',
    '--disable-gpu',
    'about:blank',
  ],
  { stdio: 'ignore' }
)

let cdp
try {
  let wsUrl
  for (let i = 0; i < 60 && !wsUrl; i++) {
    wsUrl = await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`)
      .then((r) => r.json())
      .then((l) => l.find((t) => t.type === 'page')?.webSocketDebuggerUrl)
      .catch(() => null)
    if (!wsUrl) await sleep(200)
  }
  assert.ok(wsUrl, 'Chrome debugger URL not available')
  cdp = new Cdp(wsUrl)
  await cdp.ready
  for (const d of ['Page', 'Runtime']) await cdp.send(`${d}.enable`)

  // Intercept OAuth status + offers endpoints so local test has deterministic responses
  await cdp.send('Fetch.enable', {
    patterns: [{ urlPattern: `${BASE}/api/*`, requestStage: 'Request' }],
  })
  let fakeLinkedInConnected = false
  let fakeSavedOffers = []
  let offerConfirmCalls = []
  cdp.on.set('Fetch.requestPaused', async (p) => {
    const url = p.request.url
    const answer = (body, code = 200) =>
      cdp
        .send('Fetch.fulfillRequest', {
          requestId: p.requestId,
          responseCode: code,
          responseHeaders: [{ name: 'content-type', value: 'application/json' }],
          body: Buffer.from(JSON.stringify(body)).toString('base64'),
        })
        .catch(() => {})

    if (url.includes('/api/auth/meta/status')) {
      return answer({ configured: true, connected: false, options: [] })
    }
    if (url.includes('/api/auth/linkedin/status')) {
      return answer({ configured: true, connected: fakeLinkedInConnected, memberName: fakeLinkedInConnected ? 'Yash' : null })
    }
    if (url.includes('/api/offers?') && p.request.method === 'GET') {
      return answer({ offers: fakeSavedOffers, website: 'https://gistt.ink', shopifyEnabled: false })
    }
    if (url.endsWith('/api/offers') && p.request.method === 'POST') {
      const body = JSON.parse(p.request.postData || '{}')
      if (body.method === 'confirm' && Array.isArray(body.offers)) {
        offerConfirmCalls.push(body)
        const now = new Date().toISOString()
        const confirmed = body.offers.map((o) => ({ ...o, confirmedAt: o.confirmedAt || now }))
        const ids = new Set(confirmed.map((o) => o.id))
        fakeSavedOffers = [...fakeSavedOffers.filter((o) => !ids.has(o.id)), ...confirmed]
        return answer({ offers: confirmed, posts: [] })
      }
      return answer({ offers: [] })
    }
    if (url.includes('/api/media/upload')) {
      return answer({ ok: true, url: 'https://store.example/uploaded.png' })
    }
    if (url.includes('/api/brands/save')) {
      return answer({ ok: true, data: { version: 1 } })
    }
    await cdp.send('Fetch.continueRequest', { requestId: p.requestId }).catch(() => {})
  })

  const setViewport = async (width, height) => {
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: width <= 480,
    })
    await sleep(150)
  }

  const shot = async (name, fullPage = false) => {
    const res = await cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: fullPage })
    fs.writeFileSync(path.join(OUT, `${name}.png`), Buffer.from(res.data, 'base64'))
  }

  const typeInto = async (selectorExpr, value) => {
    await cdp.eval(`
      const el = ${selectorExpr};
      if (!el) throw new Error('Input not found');
      const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement : HTMLInputElement;
      Object.getOwnPropertyDescriptor(proto.prototype, 'value').set.call(el, ${JSON.stringify(value)});
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    `)
    await sleep(120)
  }

  const clickButton = async (label, scope = 'document') => {
    const clicked = await cdp.eval(`
      const root = ${scope};
      const btns = [...root.querySelectorAll('button')].filter((b) => !b.disabled);
      const exact = btns.find((b) => b.innerText.trim() === ${JSON.stringify(label)} || b.getAttribute('aria-label') === ${JSON.stringify(label)});
      const partial = btns.find((b) => b.innerText.includes(${JSON.stringify(label)}) || (b.getAttribute('aria-label') || '').includes(${JSON.stringify(label)}));
      const target = exact || partial;
      if (!target) return false;
      target.scrollIntoView({ block: 'center' });
      target.click();
      return true;
    `)
    assert.ok(clicked, `Button not found: ${label}`)
    await sleep(220)
  }

  const clearStorage = async () => {
    await cdp.send('Page.navigate', { url: `${BASE}/login` })
    await cdp.until(`document.readyState === 'complete'`, 'login loaded', 40000)
    await cdp.eval(`
      await new Promise((r) => { const q = indexedDB.deleteDatabase('keyval-store'); q.onsuccess = q.onerror = q.onblocked = () => r() });
      localStorage.clear();
    `)
  }

  const walkFlow = async (width, height, tag) => {
    console.log(`\n--- Running onboarding flow at ${width}x${height} (${tag}) ---`)
    fakeLinkedInConnected = false
    fakeSavedOffers = []
    offerConfirmCalls = []
    await setViewport(width, height)
    await clearStorage()

    // Open onboarding fresh
    await cdp.send('Page.navigate', { url: `${BASE}/onboarding/v2?new=1` })
    await cdp.until(`document.querySelector('[data-testid="step-welcome"]')`, `step 1 welcome (${tag})`, 40000)

    // Assert zero horizontal overflow at this width
    const overflow1 = await cdp.eval(`return document.documentElement.scrollWidth > window.innerWidth + 2`)
    assert.equal(overflow1, false, `Horizontal overflow on step 1 at ${width}px`)
    if (width <= 720) {
      const welcomeGeom = await cdp.eval(`
        const copy = document.querySelector('.ob-welcome-copy').getBoundingClientRect();
        const shapes = document.querySelector('.ob-welcome-shapes').getBoundingClientRect();
        return { copyBottom: copy.bottom, shapesTop: shapes.top };
      `)
      assert.ok(
        welcomeGeom.shapesTop >= welcomeGeom.copyBottom - 2,
        `On 375px welcome shapes must sit below text (${JSON.stringify(welcomeGeom)})`
      )
    }
    await shot(`step1_welcome_${tag}`)

    // Step 1 -> Step 2
    await clickButton('Start')
    await cdp.until(`document.querySelector('[data-testid="step-website"]')`, `step 2 website (${tag})`)
    await typeInto(`document.querySelector('input[placeholder="e.g. Northwind Coffee"]')`, 'Gist')
    await typeInto(`document.querySelector('input[placeholder="https://yourbrand.com"]')`, 'https://gistt.ink')
    await typeInto(`document.querySelector('input[placeholder*="Bring in steady"]')`, 'Build high-trust demand on LinkedIn and Instagram')
    await shot(`step2_website_${tag}`)

    // Step 2 -> Step 3
    await clickButton('Continue')
    await cdp.until(`document.querySelector('[data-testid="step-platforms"]')`, `step 3 platforms (${tag})`)

    // Tick Instagram and LinkedIn, verify pages filled in by findPages
    await cdp.eval(`
      for (const name of ['Instagram', 'LinkedIn']) {
        const lbl = [...document.querySelectorAll('label')].find((l) => l.innerText.trim() === name);
        if (!lbl) throw new Error('Missing platform checkbox ' + name);
        lbl.querySelector('input').click();
      }
    `)
    await cdp.until(
      `document.querySelector('input[aria-label="Instagram page link"]')?.value?.includes('instagram.com/gist') && document.querySelector('input[aria-label="LinkedIn page link"]')?.value?.includes('linkedin.com/company/gist')`,
      `brand pages filled in (${tag})`
    )

    // Verify LinkedIn full-link hint appears on bare handle and clears on full URL
    await typeInto(`document.querySelector('input[aria-label="LinkedIn page link"]')`, '@gist')
    await cdp.until(
      `document.querySelector('[data-testid="linkedin-link-hint"]')?.innerText?.includes('Paste the full LinkedIn page link')`,
      `LinkedIn hint shown (${tag})`
    )
    await typeInto(`document.querySelector('input[aria-label="LinkedIn page link"]')`, 'https://www.linkedin.com/company/gist/')
    await cdp.until(`!document.querySelector('[data-testid="linkedin-link-hint"]')`, `LinkedIn hint cleared (${tag})`)

    // Test Connect opens popup and NEVER leaves the BLANC tab
    const urlBeforeConnect = await cdp.eval('return window.location.href')
    await cdp.eval(`
      window.__openedPopups = [];
      window.open = (url, name) => {
        window.__openedPopups.push({ url, name });
        return { closed: true, close() {} };
      };
    `)
    fakeLinkedInConnected = true
    await clickButton('Connect LinkedIn')
    await cdp.eval(`window.postMessage({ type: 'blanc:oauth-done', provider: 'linkedin', ok: true, label: 'Yash' }, window.location.origin)`)
    await cdp.until(`document.querySelector('[data-testid="connected-linkedin"]')`, `linkedin connected badge (${tag})`)
    const popupCount = await cdp.eval('return window.__openedPopups.length')
    const urlAfterConnect = await cdp.eval('return window.location.href')
    assert.equal(popupCount, 1, 'Connect must open a popup')
    assert.equal(urlAfterConnect, urlBeforeConnect, 'Connect must never leave the BLANC tab')

    await shot(`step3_platforms_${tag}`)

    // Step 3 -> Step 4
    await clickButton('Continue')
    await cdp.until(`document.querySelector('[data-testid="step-competitors"]')`, `step 4 competitors (${tag})`)

    // Run competitor scan -> 6 candidates
    await clickButton('Scan for competitors')
    await cdp.until(`document.querySelectorAll('[data-candidate]').length === 6`, `6 candidates found (${tag})`)

    // Keep Hootsuite
    await clickButton('Keep', `document.querySelector('[data-candidate="Hootsuite"]')`)
    await cdp.until(`document.querySelector('[data-kept-competitor="Hootsuite"]')`, `Hootsuite kept (${tag})`)

    // Remove Buffer
    await clickButton('Remove Buffer', `document.querySelector('[data-candidate="Buffer"]')`)
    await cdp.until(`!document.querySelector('[data-candidate="Buffer"]')`, `Buffer removed (${tag})`)

    // Edit Sprout Social's link before keeping
    await clickButton('Edit Sprout Social', `document.querySelector('[data-candidate="Sprout Social"]')`)
    await typeInto(`document.querySelector('input[aria-label="Sprout Social LinkedIn link"]')`, 'https://www.linkedin.com/company/sprout-custom/')
    await clickButton('Keep', `document.querySelector('[data-candidate="Sprout Social"]')`)
    await cdp.until(`document.querySelector('[data-kept-competitor="Sprout Social"]')?.innerText.includes('sprout-custom')`, `edited link kept (${tag})`)

    // Add two by rows (name + website per row) and see their pages filled in
    await typeInto(`document.querySelector('input[aria-label="Competitor 1 name"]')`, 'Linear')
    await typeInto(`document.querySelector('input[aria-label="Competitor 2 name"]')`, 'Notion')
    await typeInto(`document.querySelector('input[aria-label="Competitor 2 website"]')`, 'notion.so')
    await clickButton('Add 2 competitors')
    await cdp.until(
      `document.querySelector('[data-kept-competitor="Linear"]')?.innerText.includes('instagram.com/linear') && document.querySelector('[data-kept-competitor="Notion"]')?.innerText.includes('notion.so')`,
      `row competitors added with pages (${tag})`
    )
    await clickButton('Remove Notion')
    await cdp.until(`!document.querySelector('[data-kept-competitor="Notion"]')`, `Notion removed (${tag})`)

    // Scan again and confirm removed Buffer does NOT come back
    await clickButton('Scan again')
    await cdp.until(`document.querySelectorAll('[data-candidate]').length >= 3`, `rescan candidates (${tag})`)
    const hasBuffer = await cdp.eval(`return Boolean(document.querySelector('[data-candidate="Buffer"]'))`)
    assert.equal(hasBuffer, false, 'Removed competitor must never come back on Scan again')

    // Confirm the list
    await clickButton('These are my competitors')
    await cdp.until(`document.querySelector('[data-testid="confirm-competitors-btn"]')?.innerText.includes('Competitors confirmed')`, `competitors confirmed (${tag})`)
    await shot(`step4_competitors_${tag}`, true)

    // Step 4 -> Step 5
    await clickButton('Continue')
    await cdp.until(`document.querySelector('[data-testid="step-brand-kit"]')`, `step 5 brand kit (${tag})`)
    // Brand kit is one question per screen: logo, colours, font, voice, rules
    const kitScreen = (id) => cdp.until(`document.querySelector('[data-testid="step-brand-kit"]')?.dataset.kitScreen === '${id}'`, `kit screen ${id} (${tag})`)
    await kitScreen('logo')
    await cdp.until(`document.querySelector('[data-testid="logo-preview-pair"]')`, `drafted logo shown (${tag})`)
    assert.equal(await cdp.eval(`return Boolean(document.querySelector('[data-testid="brand-kit-colours"]'))`), false, 'one question per screen')
    // Remove logo and verify it stays removed after reload
    await clickButton('Remove')
    await cdp.until(`!document.querySelector('[data-testid="logo-preview-pair"]')`, `logo removed (${tag})`)
    await clickButton('Next')

    // Colours: pick a ready palette shown on a sample post, then fine-tune
    await kitScreen('colours')
    await cdp.until(`document.querySelectorAll('[data-testid="palette-picks"] [data-palette]').length >= 3`, `palette choices shown (${tag})`)
    await cdp.eval(`document.querySelector('[data-palette="dark"]').click()`)
    await cdp.until(`document.querySelector('[data-palette="dark"]')?.getAttribute('aria-checked') === 'true'`, `dark palette picked (${tag})`)
    await cdp.until(`[...document.querySelectorAll('[data-testid="brand-kit-colours"] input[type="text"]')].some(i => i.value.toUpperCase() === '#111111')`, `palette applied to colours (${tag})`)
    // The hex editor sits under "Fine-tune colours"
    await cdp.eval(`document.querySelector('[data-testid="colour-fine-tune"] summary').click()`)
    await cdp.until(`document.querySelector('[data-testid="colour-fine-tune"]').open`, `fine-tune opened (${tag})`)
    const countBeforeAdd = await cdp.eval(`return document.querySelectorAll('[data-testid="brand-kit-colours"] input[type="color"]').length`)
    await clickButton('Add colour')
    await cdp.until(
      `document.querySelectorAll('[data-testid="brand-kit-colours"] input[type="color"]').length === ${countBeforeAdd + 1}`,
      `colour added (${tag})`
    )
    const firstHex = await cdp.eval(`return document.querySelector('[data-testid="brand-kit-colours"] input[type="text"]').value`)
    await clickButton(`Remove ${firstHex}`)
    await cdp.until(
      `document.querySelectorAll('[data-testid="brand-kit-colours"] input[type="color"]').length === ${countBeforeAdd}`,
      `colour removed (${tag})`
    )
    await shot(`step5_kit_colours_${tag}`, true)
    await clickButton('Next')

    // Font: pick a ready font, then search the full list
    await kitScreen('font')
    await cdp.until(`document.querySelectorAll('[data-testid="font-picks"] [data-font]').length >= 3`, `font choices shown (${tag})`)
    await cdp.eval(`document.querySelector('[data-font="Bricolage Grotesque"]').click()`)
    await cdp.until(`document.querySelector('button[aria-label="Choose brand font"]')?.innerText.includes('Bricolage Grotesque')`, `font pick applied (${tag})`)
    await clickButton('Choose brand font')
    await cdp.until(`document.querySelector('input[aria-label="Search fonts"]')`, `font dropdown open (${tag})`)
    const fontBoxCheck = await cdp.eval(`
      const input = document.querySelector('input[aria-label="Search fonts"]');
      const padLeft = parseFloat(getComputedStyle(input).paddingLeft || '0');
      return { padLeft };
    `)
    assert.ok(fontBoxCheck.padLeft >= 38, `Font search box must clear search icon (got paddingLeft=${fontBoxCheck.padLeft})`)
    await cdp.until(
      `[...document.querySelectorAll('link[rel="stylesheet"]')].some((l) => l.href.includes('fonts.googleapis.com/css2'))`,
      `visible Google Fonts stylesheet loaded (${tag})`
    )
    await typeInto(`document.querySelector('input[aria-label="Search fonts"]')`, 'Fraunces')
    await cdp.until(`[...document.querySelectorAll('[role="option"]')].some((o) => o.innerText.includes('Fraunces'))`, `Fraunces option visible (${tag})`)
    await cdp.eval(`[...document.querySelectorAll('[role="option"]')].find((o) => o.innerText.includes('Fraunces')).click()`)
    await cdp.until(`document.querySelector('button[aria-label="Choose brand font"]')?.innerText.includes('Fraunces')`, `Fraunces selected (${tag})`)
    await cdp.until(
      `[...document.querySelectorAll('link[rel="stylesheet"]')].some((l) => l.href.includes('Fraunces'))`,
      `chosen Fraunces font stylesheet loaded (${tag})`
    )
    await shot(`step5_kit_font_${tag}`, true)

    // Reload IN THE MIDDLE OF STEP 5 and verify the screen and everything entered AND removed survives
    await sleep(400)
    await cdp.eval('window.__beforeReload = true')
    await cdp.send('Page.reload', { ignoreCache: false })
    await cdp.until(
      `!window.__beforeReload && document.querySelector('[data-testid="step-brand-kit"]')?.dataset.kitScreen === 'font' && document.querySelector('button[aria-label="Choose brand font"]')`,
      `resumed at step 5 font screen after reload (${tag})`,
      40000
    )
    const fontAfterReload = await cdp.eval(`return document.querySelector('button[aria-label="Choose brand font"]')?.innerText || ''`)
    assert.match(fontAfterReload, /Fraunces/, 'Chosen font must survive reload')
    await clickButton('Back')
    await kitScreen('colours')
    await cdp.eval(`const d = document.querySelector('[data-testid="colour-fine-tune"]'); if (!d.open) d.querySelector('summary').click()`)
    const coloursAfterReload = await cdp.eval(`return [...document.querySelectorAll('[data-testid="brand-kit-colours"] input[type="text"]')].map(i => i.value.toUpperCase())`)
    assert.equal(await cdp.eval(`return document.querySelectorAll('[data-testid="brand-kit-colours"] input[type="color"]').length`), countBeforeAdd, 'Colour count must survive reload')
    assert.equal(coloursAfterReload.includes(firstHex.toUpperCase()), false, 'Removed colour must stay removed after reload')
    await clickButton('Back')
    await kitScreen('logo')
    assert.equal(await cdp.eval(`return Boolean(document.querySelector('[data-testid="logo-preview-pair"]'))`), false, 'Removed logo must stay removed after reload')
    await clickButton('Next')
    await clickButton('Next')
    await clickButton('Next')

    // Voice: pick the sample caption that sounds like you
    await kitScreen('voice')
    await cdp.until(`document.querySelectorAll('[data-testid="voice-picks"] [data-voice]').length >= 3`, `voice choices shown (${tag})`)
    await cdp.eval(`document.querySelector('[data-voice="warm"]').click()`)
    await cdp.until(`document.querySelector('[data-voice="warm"]')?.getAttribute('aria-checked') === 'true'`, `voice picked (${tag})`)
    await shot(`step5_kit_voice_${tag}`, true)
    await clickButton('Next')

    // Rules: tap suggested rules on and off
    await kitScreen('rules')
    await clickButton('Never use exclamation marks', `document.querySelector('[data-testid="rule-picks"]')`)
    await cdp.until(`document.querySelector('[data-testid="rule-picks"] button[aria-pressed="true"]')?.innerText.includes('exclamation')`, `rule picked (${tag})`)
    await shot(`step5_kit_rules_${tag}`, true)

    // Step 5 -> Step 6 (Taste swipe): one button approves the kit and moves on
    await clickButton('Approve and continue')
    await cdp.until(`document.querySelector('[data-testid="step-taste"]')`, `step 6 taste (${tag})`)
    // The approval is saved: back on step 5 the only button now just says Continue
    await clickButton('Back')
    await cdp.until(`document.querySelector('[data-testid="step-brand-kit"]')`, `back to step 5 (${tag})`)
    await cdp.until(`[...document.querySelectorAll('button')].some(b => b.innerText.trim() === 'Continue') && !document.body.innerText.includes('Approve and continue')`, `kit approval kept (${tag})`)
    await clickButton('Continue')
    await cdp.until(`document.querySelector('[data-testid="step-taste"]')`, `step 6 taste again (${tag})`)
    await cdp.until(`document.querySelector('[data-testid="taste-active-card"]')`, `first taste card ready (${tag})`)
    await shot(`step6_taste_${tag}`)

    // Answer cards 1-4 using real pointer swipes (Right = Like, Up = Love, Left = No, Down = Skip)
    const swipeCard = async (dx, dy) => {
      const box = await cdp.eval(`
        const r = document.querySelector('[data-testid="taste-active-card"]').getBoundingClientRect();
        return { cx: r.left + r.width / 2, cy: r.top + r.height / 2 };
      `)
      await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: box.cx, y: box.cy, button: 'left', clickCount: 1 })
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: box.cx + dx, y: box.cy + dy, button: 'left' })
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: box.cx + dx, y: box.cy + dy, button: 'left', clickCount: 1 })
      await sleep(140)
    }
    await swipeCard(120, 0)   // Card 1: Like
    await swipeCard(0, -110)  // Card 2: Love
    await swipeCard(-120, 0)  // Card 3: No
    await swipeCard(0, 110)   // Card 4: Skip

    // Answer remaining 16 cards using Arrow keys (Right/Up/Left/Down)
    const keys = ['ArrowRight', 'ArrowUp', 'ArrowRight', 'ArrowDown']
    for (let i = 4; i < 20; i++) {
      await cdp.until(`document.querySelector('[data-testid="taste-active-card"]')`, `card ${i + 1} ready (${tag})`, 15000)
      const key = keys[i % keys.length]
      await cdp.eval(`window.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(key)}, bubbles: true }))`)
      await sleep(90)
    }

    await cdp.until(`document.querySelector('[data-testid="taste-summary"]')`, `taste summary after 20 cards (${tag})`)
    // Exercise "Change" (flip Calm -> Bold) and confirm Step 8 playback uses the edited Bold look
    await clickButton('Change')
    await cdp.until(`document.querySelector('[data-testid="taste-trait-editor"]')`, `taste trait editor open (${tag})`)
    await clickButton('Bold', `document.querySelector('[data-testid="taste-trait-editor"]')`)
    await cdp.until(`document.querySelector('[data-testid="taste-summary"]')?.innerText?.includes('Bold,')`, `taste summary flipped to Bold (${tag})`)
    await shot(`step6_taste_summary_${tag}`)
    await clickButton('Save look')

    // Step 7: Research + Offers + Audit
    await cdp.until(`document.querySelector('[data-testid="step-research"]')`, `step 7 research (${tag})`)
    await cdp.until(
      `document.querySelector('[data-testid="audit-normal-account"]') && document.querySelector('[data-testid="audit-thin-account"]') && document.querySelector('[data-testid="audit-failed-account"]')`,
      `audit with normal, thin, and failed accounts (${tag})`
    )

    // Step 7 Offers: rename one, change its type, add a new one, open & close import panel, then reload and verify edits survive!
    await cdp.until(`document.querySelector('input[aria-label="Offer 1 name"]')`, `step 7 offers list rendered (${tag})`)
    await typeInto(`document.querySelector('input[aria-label="Offer 1 name"]')`, 'Gist Pro Plan')
    await cdp.eval(`
      const sel = document.querySelector('select[aria-label="Offer 1 type"]');
      sel.value = 'service';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    `)
    await typeInto(`document.querySelector('input[aria-label="Add an offer"]')`, 'Team Onboarding Workshop')
    await clickButton('Add', `document.querySelector('[data-testid="step7-offers-box"]')`)
    await cdp.until(
      `[...document.querySelectorAll('[data-testid="step7-offers-list"] input[type="text"]')].some((i) => i.value === 'Team Onboarding Workshop')`,
      `added workshop offer (${tag})`
    )

    // Open and close the inline import panel
    await clickButton('Have a shop or price list? Import it')
    await cdp.until(`document.querySelector('[data-testid="offer-import-panel"]')`, `import panel opened (${tag})`)
    await clickButton('Close import panel')
    await cdp.until(`!document.querySelector('[data-testid="offer-import-panel"]')`, `import panel closed (${tag})`)

    // Reload mid-Step 7 and confirm product edits survive reload
    await sleep(400)
    await cdp.eval('window.__beforeStep7Reload = true')
    await cdp.send('Page.reload', { ignoreCache: false })
    await cdp.until(
      `!window.__beforeStep7Reload && document.querySelector('[data-testid="step-research"]') && document.querySelector('input[aria-label="Offer 1 name"]')`,
      `resumed at step 7 after reload (${tag})`,
      40000
    )
    const step7AfterReload = await cdp.eval(`return {
      firstVal: document.querySelector('input[aria-label="Offer 1 name"]')?.value || '',
      firstType: document.querySelector('select[aria-label="Offer 1 type"]')?.value || '',
      hasWorkshop: [...document.querySelectorAll('[data-testid="step7-offers-list"] input[type="text"]')].some((i) => i.value === 'Team Onboarding Workshop'),
    }`)
    assert.equal(step7AfterReload.firstVal, 'Gist Pro Plan', 'Renamed Step 7 offer must survive reload')
    assert.equal(step7AfterReload.firstType, 'service', 'Changed Step 7 offer type must survive reload')
    assert.equal(step7AfterReload.hasWorkshop, true, 'Added Step 7 offer must survive reload')

    const step7Text = await cdp.eval('return document.body.innerText')
    assert.match(step7Text, /Prices and photos come later, only when a post needs them\./)
    assert.match(step7Text, /Only 6 posts with likes, not enough to call winners/)
    assert.match(step7Text, /Couldn't read Facebook/i)
    assert.match(step7Text, /Try /)
    assert.match(step7Text, /1 comment\b/)
    assert.equal(/\b1 comments\b/.test(step7Text), false, 'Audit card must say "1 comment", not "1 comments"')
    await shot(`step7_research_audit_${tag}`, true)

    // Step 7 -> Step 8 (Playback)
    await clickButton('Looks right')
    await cdp.until(`document.querySelector('[data-testid="step-playback"]')`, `step 8 playback (${tag})`)
    assert.ok(
      offerConfirmCalls.some((c) => c.method === 'confirm' && c.initial === false && c.offers.some((o) => o.name === 'Gist Pro Plan' && o.type === 'service')),
      'Looks right must save kept Step 7 offers via POST /api/offers with initial: false'
    )
    const sentence = await cdp.eval(`return document.querySelector('[data-testid="playback-sentence"]').innerText`)
    assert.match(sentence, /^Gist:/)
    assert.match(sentence, /\bbold,/i, 'Step 8 playback sentence must reflect owner edit to Bold')
    assert.match(sentence, /Instagram and LinkedIn/)
    assert.match(sentence, /watching Hootsuite/)
    assert.match(sentence, /Right\?$/)
    await shot(`step8_playback_${tag}`)

    // Say Yes -> lands on /studio (no forced /offers page)
    await clickButton('Yes')
    await cdp.until(`window.location.pathname === '/studio'`, `landed on /studio (${tag})`, 30000)

    // Also inspect restyled /offers page at this viewport width
    const activeBrandId = await cdp.eval(`return new URLSearchParams(window.location.search).get('brandId') || ''`)
    await cdp.send('Page.navigate', { url: `${BASE}/offers?brandId=${encodeURIComponent(activeBrandId)}` })
    await cdp.until(`document.querySelector('[data-testid="offers-page"]') && document.querySelector('[data-testid="offer-import-panel"]')`, `offers page loaded (${tag})`, 30000)
    await cdp.until(`document.querySelector('[data-testid="offers-catalog-list"]')?.innerText?.includes('Gist Pro Plan')`, `saved step 7 offers shown in /offers catalog (${tag})`)
    const offersOverflow = await cdp.eval(`return document.documentElement.scrollWidth > window.innerWidth + 2`)
    assert.equal(offersOverflow, false, `Horizontal overflow on /offers at ${width}px`)
    await shot(`offers_page_${tag}`, true)

    console.log(`PASS: full 8-step flow + /offers (${tag})`)
  }

  await walkFlow(1280, 960, '1280')
  await walkFlow(375, 812, '375')

  // Verify an existing brand that finished onboarding before this change opens the studio as before
  console.log('\n--- Checking legacy finished brand opens Studio directly ---')
  await setViewport(1280, 960)
  await clearStorage()
  const legacySeed = {
    state: {
      activeBrandId: 'brand_legacy',
      brands: {
        brand_legacy: {
          id: 'brand_legacy',
          hasOnboarded: true,
          researchVerified: true,
          strategyApproved: true,
          onboardingStage: 'live',
          calendarPhase: 'production',
          strategy: { oneLineStrategy: 'Plain proof', targetAudience: 'Founders', persona: 'Calm', coreNarratives: 'Clarity' },
          brandInfo: {
            name: 'Legacy Brand Co',
            industry: 'B2B SaaS',
            website: 'https://legacy.example',
            platforms: ['LinkedIn'],
            coreProducts: ['Legacy App'],
            primaryAudiences: [],
            primaryGoals: [],
            tone: ['Calm'],
            communicationStyle: 'Short',
            referenceUrls: [],
          },
          calendar: [
            {
              id: 'p1',
              date: new Date().toLocaleDateString('sv'),
              platform: 'LinkedIn',
              platforms: ['LinkedIn'],
              format: 'Static',
              pillar: 'Proof',
              topic: 'Legacy Existing Post',
              stage1Approved: true,
              stage2Ready: true,
              productionStatus: 'ready',
              outerCaption: 'Existing post still works.',
            },
          ],
          contentDrafts: {},
          draftHistory: {},
          generationEvents: [],
          editEvents: [],
          dismissedPatterns: [],
        },
      },
    },
    version: 0,
  }
  await cdp.eval(`localStorage.setItem('cadence-brand-storage', ${JSON.stringify(JSON.stringify(legacySeed))})`)
  await cdp.send('Page.navigate', { url: `${BASE}/studio?brandId=brand_legacy` })
  await cdp.until(`document.body?.innerText?.includes('Legacy Existing Post')`, 'legacy brand opened studio', 40000)
  // Also confirm visiting /onboarding/v2?brandId=brand_legacy redirects back to Studio
  await cdp.send('Page.navigate', { url: `${BASE}/onboarding/v2?brandId=brand_legacy` })
  await cdp.until(`window.location.pathname === '/studio'`, 'finished legacy brand redirected from onboarding to studio', 30000)
  console.log('PASS: existing finished brand opens studio and never re-enters onboarding')

  console.log(`\nALL ONBOARDING BROWSER CHECKS PASSED. Screenshots saved to: ${OUT}`)
} finally {
  try {
    cdp?.ws?.close()
  } catch {}
  try {
    chrome.kill('SIGKILL')
  } catch {}
  try {
    llm.close()
  } catch {}
  fs.rmSync(profile, { recursive: true, force: true })
}
