// Run with playwright-core available, Chrome installed and NEXT_PUBLIC_ONBOARDING_FAKES=1 on a local dev server.
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
const base = process.env.BASE_URL || 'http://localhost:3137'
assert.match(base, /^http:\/\/(localhost|127\.0\.0\.1):\d+$/)
const browser = await chromium.launch({ channel: 'chrome', headless: true })
try {
  for (const [width, site] of [
    [375, 'split.example'],
    [1280, 'empty.example'],
    [390, '@coffee'],
  ]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } })
    page.setDefaultTimeout(9000)
    let clicks = 0
    const button = (name, scope = page) =>
      scope.getByRole('button', { name, exact: typeof name === 'string' })
    const click = async (name, scope) => {
      await button(name, scope).first().click()
      clicks++
    }
    const text = async (t) => page.getByText(t, { exact: true }).first().waitFor()
    const fit = async () =>
      assert.ok(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
        'Horizontal overflow',
      )
    try {
      await page.goto(base + '/onboarding/v2?new=1', { timeout: 60000 })
      await page.locator('#site').fill('bad')
      await click('Get started')
      await text('Paste a website link or an Instagram @handle.')
      await page.locator('#site').fill(site)
      await click('Get started')
      await page.getByText(/Getting to know Marlow/).waitFor()
      const id = new URL(page.url()).searchParams.get('brandId')
      assert.ok(id)
      await fit()
      if (site.startsWith('@')) await click('Connect Instagram')
      await click('Not right?')
      if (width === 390) {
        for (let i = 0; i < 4; i++) await click('Skip')
      } else {
        for (const label of [
          'More orders',
          'Launch something',
          'Look more premium',
          'Stay consistent',
          'More followers',
          'Next',
          'Morning roast',
          'Cold brew',
          'Next',
          'Talk discounts',
          'Show prices',
          'Use emojis',
          'Do memes',
          'Mention competitors',
          'Show staff faces',
        ])
          await click(label)
        await page.getByLabel('Add your own').fill('No jargon')
        await click('Next')
        await click(/Handmade for our/)
        const chooser = page.waitForEvent('filechooser')
        await click('Choose a WebM voice note')
        const picker = await chooser
        await picker.setFiles({ name: 'empty.webm', mimeType: 'audio/webm', buffer: Buffer.alloc(0) })
        await text('Choose a WebM recording up to 3 MB.')
        await page
          .getByLabel('Saved voice note')
          .setInputFiles({ name: 'note.webm', mimeType: 'audio/webm', buffer: Buffer.from('test') })
        await page.locator('textarea').filter({ hasText: 'We bake fresh bread every morning.' }).waitFor()
        await click('Record a voice note')
        await click('Next')
        if (width === 375) {
          await click('Discounts')
          await click('Craft')
          await click('Next')
        } else {
          await click('Local shops')
          await click('Online stores')
          await click('No one in particular')
          await page.getByLabel('Add your own').fill('@neighbour')
          await click('Next')
        }
      }
      await click('Show my posts')
      await page
        .getByText(/seconds left/)
        .first()
        .waitFor()
      for (const card of await page.locator('article').all()) {
        await click('I’d post this', card)
        await click('Change something', card)
        await click('Record a voice note', card)
        await click('Save edit request', card)
        for (const r of ['Too salesy', 'Too formal', 'Wrong product', 'Not our look']) {
          await click('Not me', card)
          await click(r, card)
        }
      }
      await click('Tune the captions')
      await fit()
      await click(width === 390 ? 'Skip' : width === 375 ? /^Warm/ : /^Witty/)
      await click(width === 390 ? 'Skip' : width === 375 ? /^Bold/ : /^Calm/)
      await click(width === 390 ? 'Skip' : width === 375 ? /^Short/ : /^Conversational/)
      await text('Here’s how I understand you.')
      assert.equal(await button('Right').count(), 6)
      const rows = () =>
        page.evaluate(() =>
          Object.values(sessionStorage).flatMap((s) => {
            try {
              const r = JSON.parse(s)
              return r.scope?.field ? [r] : []
            } catch {
              return []
            }
          }),
        )
      const before = await rows()
      for (const section of await page.locator('main section').all()) await click('Right', section)
      await click('Not quite')
      await click('Cancel')
      await click('Not quite')
      await click('Record a voice note')
      await page.getByLabel('Your words').fill('Teach people about coffee')
      await click('Save my words')
      const after = await rows()
      assert.equal(after.find((r) => r.scope.field === 'Goal').statement, 'Goal · Teach people about coffee')
      assert.equal(after.filter((r) => r.status === 'active').length, 6)
      console.log(
        site,
        'review',
        before.map((r) => r.status),
        after.map((r) => r.status),
      )
      await click('See my plan')
      await text('Your plan.')
      await page.getByLabel('Competitor', { exact: true }).fill('@roaster')
      await click('Add')
      await click('Remove @roaster')
      for (const label of ['Facebook', 'LinkedIn']) await page.getByRole('checkbox', { name: label }).check()
      assert.equal(await page.getByRole('checkbox', { name: 'X', exact: true }).isDisabled(), true)
      for (const label of ['Instagram', 'Facebook', 'LinkedIn']) await click('Connect ' + label)
      for (const network of ['instagram', 'facebook', 'linkedin']) {
        for (const format of ['posts', 'static', 'carousel', 'reel', 'text']) {
          const key = network + ' ' + format
          if (!(await button('More ' + key).count())) continue
          const less = button('Fewer ' + key)
          if (await less.isEnabled()) {
            await click('Fewer ' + key)
            await click('More ' + key)
          } else if (await button('More ' + key).isEnabled()) {
            await click('More ' + key)
            await click('Fewer ' + key)
          }
        }
      }
      await page.getByRole('checkbox', { name: 'Facebook' }).uncheck()
      await page.getByRole('checkbox', { name: 'X', exact: true }).check()
      await page.getByLabel('Topic 1').fill('Coffee tips')
      await page.getByLabel('Share 1').fill('0')
      assert.ok(await button('Make my first month').isDisabled())
      await page.getByLabel('Share 1').fill('50')
      for (const label of [
        'My clips',
        'Fewer clips',
        'More clips',
        'Photos',
        'A mix',
        'Show me every post',
        'Just post and tell me after',
        'Show me the week on Sunday',
      ])
        await click(label)
      await fit()
      await click('Make my first month')
      await text('Your first month.')
      await click('Open my calendar')
      await page.waitForURL(/studio.*tab=calendar/, { timeout: 60000, waitUntil: 'commit' })
      await page.goto(base + '/plan?brandId=' + id, { timeout: 60000 })
      await text('Your plan.')
      await click('More instagram posts')
      await click('Save for the coming weeks')
      await text('Saved for the coming weeks. Approved posts stay as they are.')
      await page.reload()
      await text('Your plan.')
      assert.equal(await page.getByLabel('Topic 1').inputValue(), 'Coffee tips')
      console.log(width, clicks, 'button clicks passed')
    } catch (e) {
      console.error((await page.locator('body').innerText()).slice(0, 1700))
      throw e
    } finally {
      await page.close()
    }
  }
} finally {
  await browser.close()
}
