/**
 * Optional browser smoke check. Install playwright and jsqr without saving
 * them, then run with Playwright Chromium or set CHROMIUM_PATH.
 */
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { inflateSync } from 'node:zlib'
import { chromium } from 'playwright'
import jsQR from 'jsqr'
import pngjs from 'pngjs'

const { PNG } = pngjs
const data = await mkdtemp(join(tmpdir(), 'ashrt-browser-'))
const port = process.env.ASHRT_CHECK_PORT || 4827
const base = `http://127.0.0.1:${port}`
process.env.ASHRT_DATA_DIR = data
process.env.BASE_URL = base
process.env.SESSION_SECRET = 'ashrt-local-browser-smoke-test-value'
const { default: app } = await import('../server.js')
const server = await new Promise((resolve, reject) => {
  const instance = app.listen(port, '127.0.0.1', () => resolve(instance))
  instance.on('error', reject)
})
let browser
try {
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined })
  const logoPage = await browser.newPage()
  for (const asset of ['/ashrt-mark.svg', '/ashrt-mark-dark.svg']) {
    await logoPage.goto(base + asset)
    const logo = logoPage.locator('svg').first()
    await logo.evaluate((svg) => { svg.style.width = '192px'; svg.style.height = '192px' })
    const pixels = PNG.sync.read(await logo.screenshot())
    assert.equal(jsQR(new Uint8ClampedArray(pixels.data), pixels.width, pixels.height)?.data, 'https://ashrt.link', asset)
  }
  await logoPage.close()
  // Use a mocked widget and a controlled client clock on both sides of the launch cutoff.
  const widgetUrl = 'https://api.producthunt.com/widgets/embed-image/v1/follow.svg?product_id=1406634&theme=light'
  const badgeContext = await browser.newContext({ viewport: { width: 390, height: 850 } })
  try {
    const badgePage = await badgeContext.newPage()
    let widgetRequests = 0
    let widgetUnavailable = false
    await badgePage.route(widgetUrl, (route) => {
      widgetRequests++
      return widgetUnavailable
        ? route.fulfill({ status: 503 })
        : route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 250 54"><rect width="250" height="54" fill="#fff"/></svg>' })
    })
    await badgePage.clock.setFixedTime(new Date('2026-12-07T07:59:00Z'))
    await badgePage.goto(base, { waitUntil: 'load' })
    const badge = badgePage.locator('#product-hunt-badge')
    assert.equal(await badge.isVisible(), false)
    assert.equal(widgetRequests, 0)
    await badgePage.clock.setFixedTime(new Date('2026-12-07T08:01:00Z'))
    await badgePage.reload({ waitUntil: 'load' })
    await badge.locator('img').waitFor()
    assert.equal(widgetRequests, 1)
    assert.match(await badge.getAttribute('href'), /^https:\/\/www\.producthunt\.com\/products\/ashrt-link\?/)
    widgetUnavailable = true
    await badgePage.reload({ waitUntil: 'load' })
    await badge.getByText('Follow Ashrt on Product Hunt', { exact: true }).waitFor()
    assert.equal(await badge.locator('img').isVisible(), false)
    assert.equal(widgetRequests, 2)
  } finally {
    await badgeContext.close()
  }
  for (const width of [1280, 390]) {
    const context = await browser.newContext({ viewport: { width, height: 850 }, acceptDownloads: true })
    const page = await context.newPage()
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.goto(base, { waitUntil: 'domcontentloaded' })
    await page.locator('h1').filter({ hasText: 'Short links that count.' }).waitFor()
    const homeLogo = await page.locator('.logo .ashrt-mark').getAttribute('src')
    assert.equal(homeLogo, '/ashrt-mark.svg')
    assert.equal(await page.locator('link[rel="icon"]').getAttribute('href'), '/favicon.svg?v=3')
    await page.locator('.home-cover img').evaluate((img) => img.decode())
    assert.match(await page.locator('.home-cover img').getAttribute('alt'), /saguaro cactus/)
    const cardsLanding = page.getByRole('link', { name: 'Create a digital business card', exact: true })
    await cardsLanding.click()
    await page.getByRole('heading', { name: 'Digital business cards with QR codes' }).waitFor()
    await page.locator('.qr-market-photo img').evaluate((img) => img.decode())
    assert.equal(await page.locator('link[rel="canonical"]').getAttribute('href'), 'https://www.ashrt.link/digital-business-cards')
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width)
    await page.locator('header .logo').click()
    assert.equal(await page.locator('.home-report').getByText('Example data').count(), 1)
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width)
    if (process.env.ASHRT_CHECK_SCREENSHOT && width === 1280) {
      await page.locator('#home-plans .plan').first().waitFor()
      await page.locator('footer').scrollIntoViewIfNeeded()
      await page.evaluate(async () => {
        await Promise.all([...document.images].map((image) => image.decode()))
        window.scrollTo(0, 0)
      })
      await page.screenshot({ path: process.env.ASHRT_CHECK_SCREENSHOT, fullPage: true })
    }
    await page.getByRole('link', { name: 'Open the QR generator' }).click()
    await page.locator('.qr-market-photo img').evaluate((img) => img.decode())
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width)
    await page.locator('#url').fill('https://example.com/printed?utm_medium=print')
    await page.getByRole('button', { name: 'Make the QR code' }).click()
    await page.getByRole('dialog').waitFor()
    await page.locator('#qr-preview img').waitFor()
    const img = new PNG({ width: 90, height: 40 })
    for (let y = 0; y < 40; y++) {
      for (let x = 0; x < 90; x++) {
        img.data.set(x < 44 ? [8, 88, 60, 255] : [244, 190, 18, 255], (y * 90 + x) * 4)
      }
    }
    await page.locator('#qr-image-file').setInputFiles({
      name: 'sample.png', mimeType: 'image/png', buffer: PNG.sync.write(img),
    })
    await page.locator('#qr-placement:enabled').waitFor()
    const loaded = page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/qr')
    await page.locator('#qr-placement').selectOption('above')
    assert.equal((await loaded).status(), 200)
    const [download] = await Promise.all([
      page.waitForEvent('download'), page.getByRole('button', { name: 'PNG', exact: true }).click(),
    ])
    const png = PNG.sync.read(await readFile(await download.path()))
    const decoded = jsQR(new Uint8ClampedArray(png.data), png.width, png.height)
    assert.ok(decoded?.data.endsWith('?s=qr'), 'the exported PNG encodes the tracking marker')
    const scan = await page.request.get(decoded.data, {
      maxRedirects: 0, headers: { 'User-Agent': 'Mozilla/5.0 Chrome/120 Safari/537.36' },
    })
    assert.equal(scan.status(), 302)
    assert.equal(scan.headers().location, 'https://example.com/printed?utm_medium=print')
    const [svg] = await Promise.all([
      page.waitForEvent('download'), page.getByRole('button', { name: 'SVG', exact: true }).click(),
    ])
    assert.match(await readFile(await svg.path(), 'utf8'), /<image href="data:image\//)
    await page.getByRole('button', { name: 'Close', exact: true }).click()
    await page.getByRole('link', { name: 'See scans and clicks' }).click()
    const token = new URL(page.url()).searchParams.get('t')
    assert.ok(token)
    const guest = await page.request.get(base + '/api/guest/stats?t=' + encodeURIComponent(token))
    const stats = await guest.json()
    assert.equal(stats.channels.qr, 1)
    await page.locator('#qr').click()
    const guestQr = page.getByRole('dialog', { name: 'QR code' })
    await guestQr.locator('#qr-preview img').waitFor()
    const [guestDownload] = await Promise.all([
      page.waitForEvent('download'), guestQr.getByRole('button', { name: 'PNG', exact: true }).click(),
    ])
    const guestPng = PNG.sync.read(await readFile(await guestDownload.path()))
    assert.equal(jsQR(new Uint8ClampedArray(guestPng.data), guestPng.width, guestPng.height)?.data, decoded.data)
    await page.keyboard.press('Escape')
    assert.equal(await guestQr.isVisible(), false)

    const registered = await page.request.post(base + '/auth/register', {
      data: { email: 'qr-' + width + '@example.com', password: 'qr-browser-check-only' },
    })
    assert.equal(registered.status(), 200)
    const { user } = await registered.json()
    const { users } = await import('../store.js')
    const account = await users.getById(user.id)
    account.plan = width === 390 ? 'free' : 'pro'
    const domain = 'cards-' + width + '.example.com'
    account.domains = [
      { domain, status: 'active', isDefault: true },
      { domain: 'still-waiting.example.com', status: 'pending_ssl' },
      { domain: 'example.net', status: 'pending_dns' },
    ]
    await users.update(account)
    await users.claimDomain(domain, user.id)
    const existing = await page.request.post(base + '/api/links', {
      data: { url: 'https://example.com/existing', title: 'Saved example ' + width },
    })
    assert.equal(existing.status(), 200)
    const existingLink = await existing.json()
    await page.goto(base + '/qr', { waitUntil: 'domcontentloaded' })
    await page.locator('#qr-link:enabled').waitFor()
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width)
    await page.locator('#qr-link').selectOption(existingLink.slug)
    const existingTarget = 'https://' + domain + '/' + existingLink.slug + '?s=qr'
    await page.locator('#preview-url').filter({ hasText: existingTarget }).waitFor()
    assert.equal(await page.locator('#qr-domain option').count(), 2, 'pending HTTPS is not a print option')

    await page.getByRole('button', { name: 'Create a new link' }).click()
    await page.getByLabel('Destination URL').fill('https://example.com/new-card')
    await page.getByLabel('Link name (optional)').fill('New card')
    await page.locator('#qr-new-alias').fill('new-card-' + width)
    await page.getByRole('button', { name: 'Create and save link' }).click()
    const newQr = 'https://' + domain + '/new-card-' + width + '?s=qr'
    await page.locator('#preview-url').filter({ hasText: newQr }).waitFor()
    const [branded] = await Promise.all([
      page.waitForEvent('download'), page.locator('#selected-png').click(),
    ])
    const brandedPng = PNG.sync.read(await readFile(await branded.path()))
    assert.equal(jsQR(new Uint8ClampedArray(brandedPng.data), brandedPng.width, brandedPng.height)?.data, newQr)

    await page.locator('#qr-domain').selectOption('canonical')
    await page.locator('#preview-url').filter({ hasText: base + '/new-card-' + width + '?s=qr' }).waitFor()
    await page.reload({ waitUntil: 'domcontentloaded' })
    await page.locator('#qr-link:enabled').waitFor()
    assert.ok(await page.locator('#qr-link option[value="new-card-' + width + '"]').count(), 'link is still saved after reload')
    const { store } = await import('../store.js')
    await store.recordClick(existingLink.slug, {
      device: 'mobile', channel: 'qr', refHost: 'Direct', country: 'US', visitorId: 'theme-preview-mobile',
    })
    await store.recordClick(existingLink.slug, {
      device: 'desktop', channel: 'link', refHost: 'example.com', country: 'US', visitorId: 'theme-preview-desktop',
    })
    if (width === 1280) {
      const style = await page.request.patch(base + '/api/qr/style', {
        data: {
          logo: 'data:image/png;base64,' + PNG.sync.write(img).toString('base64'),
          dark: '#183f8b', caption: 'Scan for a quote',
        },
      })
      assert.equal(style.status(), 200)
    }
    await page.goto(base + '/link?slug=' + existingLink.slug, { waitUntil: 'domcontentloaded' })
    await page.locator('#title').filter({ hasText: existingLink.slug }).waitFor()
    await page.locator('#qr').click()
    const detailQr = page.getByRole('dialog', { name: 'QR code' })
    await detailQr.locator('#qr-preview img').waitFor()
    const [detailPng] = await Promise.all([
      page.waitForEvent('download'), detailQr.getByRole('button', { name: 'PNG', exact: true }).click(),
    ])
    const detailPixels = PNG.sync.read(await readFile(await detailPng.path()))
    assert.equal(jsQR(new Uint8ClampedArray(detailPixels.data), detailPixels.width, detailPixels.height)?.data, existingTarget)
    if (width === 1280) {
      assert.ok(detailPixels.data.some((red, index) => index % 4 === 0 && red === 24 &&
        detailPixels.data[index + 1] === 63 && detailPixels.data[index + 2] === 139), 'PNG must keep the saved QR colors')
      const [detailSvg] = await Promise.all([
        page.waitForEvent('download'), detailQr.getByRole('button', { name: 'SVG', exact: true }).click(),
      ])
      assert.match(await readFile(await detailSvg.path(), 'utf8'), /<image href="data:image\/png;base64,/)
    }
    await detailQr.getByRole('link', { name: 'QR editor' }).click()
    await page.locator('#preview-url').filter({ hasText: existingTarget }).waitFor()
    assert.equal(await page.locator('#qr-link').inputValue(), existingLink.slug)
    await page.goto(base + '/links', { waitUntil: 'domcontentloaded' })
    const rowQr = page.locator('[data-qr="' + existingLink.slug + '"]')
    await rowQr.click()
    await page.getByRole('dialog', { name: 'QR code' }).locator('#qr-preview img').waitFor()
    await page.getByRole('button', { name: 'Close', exact: true }).click()
    assert.equal(await rowQr.evaluate((el) => el === document.activeElement), true)

    await page.goto(base + '/dashboard', { waitUntil: 'domcontentloaded' })
    const choice = (theme) => page.getByRole('button', { name: theme, exact: true })
    await page.waitForFunction(() => document.querySelector('#m-clicks')?.textContent === '2')
    await choice('Light').waitFor()
    assert.equal(await choice('Light').getAttribute('aria-pressed'), 'true')
    const lightColor = await page.locator('body').evaluate((el) => getComputedStyle(el).backgroundColor)
    assert.equal(lightColor, 'rgb(248, 247, 241)')
    const previewDir = process.env.ASHRT_THEME_PREVIEW_DIR
    if (previewDir && width === 1280) {
      await page.screenshot({ path: join(previewDir, 'Ashrt-dashboard-light.png'), fullPage: true })
    }
    await choice('Dark').click()
    assert.equal(await choice('Dark').getAttribute('aria-pressed'), 'true')
    assert.equal(await page.locator('body').evaluate((el) => getComputedStyle(el).backgroundColor), 'rgb(23, 25, 29)')
    const workspaceLogo = page.locator('#sidebar .ashrt-mark')
    assert.equal(await workspaceLogo.getAttribute('src'), homeLogo)
    await workspaceLogo.evaluate((img) => img.decode())
    assert.match(await workspaceLogo.evaluate((img) => getComputedStyle(img).content), /ashrt-mark-dark\.svg/)
    const darkColor = async (locator) => locator.evaluate((el) => getComputedStyle(el).color)
    assert.equal(await darkColor(page.locator('#greeting')), 'rgb(237, 240, 244)')
    assert.equal(await darkColor(page.locator('#top-links .tl-slug').first()), 'rgb(184, 203, 228)')
    assert.equal(await page.locator('#m-clicks').textContent(), '2', 'theme changes leave analytics intact')
    if (previewDir && width === 1280) {
      await page.screenshot({ path: join(previewDir, 'Ashrt-dashboard-dark.png'), fullPage: true })
    }
    await page.reload({ waitUntil: 'domcontentloaded' })
    await choice('Dark').waitFor()
    assert.equal(await page.locator('html').getAttribute('data-app-theme'), 'dark')
    await page.getByRole('navigation', { name: 'Workspace' }).getByRole('link', { name: 'QR Codes' }).click()
    await page.locator('#qr-link:enabled').waitFor()
    assert.equal(await page.locator('html').getAttribute('data-app-theme'), 'dark')
    assert.equal(await choice('Dark').getAttribute('aria-pressed'), 'true')
    await choice('Light').click()
    assert.equal(await page.locator('html').getAttribute('data-app-theme'), 'light')
    for (const path of ['/analytics', '/campaigns', '/settings', '/developers', '/account']) {
      await page.goto(base + path, { waitUntil: 'domcontentloaded' })
      await page.waitForFunction(() => Boolean(window.ME?.email))
      assert.equal(await page.locator('html').getAttribute('data-app-theme'), 'light', path)
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width, path)
      if (path === '/settings' && width === 1280) {
        const rootWarning = page.locator('.dom-root-warning')
        await rootWarning.getByText('links.example.net', { exact: true }).waitFor()
        const rootSetup = page.locator('.dom-dns').filter({ has: rootWarning })
        assert.deepEqual(await rootSetup.getByRole('textbox', { name: 'Name / Host' }).evaluateAll((fields) => fields.map((field) => field.value)), ['_ashrt', '@'])
        const subdomain = page.locator('.dom-dns').filter({ hasText: 'Set up still-waiting.example.com' })
        assert.deepEqual(await subdomain.getByRole('textbox', { name: 'Name / Host' }).evaluateAll((fields) => fields.map((field) => field.value)), ['_ashrt.still-waiting', 'still-waiting'])
      }
    }
    await page.goto(base + '/qr', { waitUntil: 'domcontentloaded' })
    await page.locator('#qr-link:enabled').waitFor()
    await page.getByRole('button', { name: 'Digital business card' }).click()
    await page.getByLabel('Display name').fill('Desert Detail')
    await page.getByLabel('Phone (optional)').fill('+1 520 555 0100')
    await page.getByLabel('Email (optional)').fill('hello@example.com')
    await page.getByLabel('Website (optional)').fill('https://example.com/quote')
    await page.getByLabel('Show a Text button').check()
    await page.getByLabel('Short introduction').fill('Mobile car detailing in Tucson.')
    await page.getByLabel('Theme', { exact: true }).selectOption('dark')
    await page.getByLabel('Layout', { exact: true }).selectOption('right')
    await page.getByLabel('Accent color').fill('#fee440')
    const bgPicker = page.getByLabel('Background color', { exact: true })
    assert.equal(await bgPicker.inputValue(), '#22262d')
    await bgPicker.fill('#001e36')
    await page.getByRole('button', { name: 'Use theme background' }).click()
    assert.equal(await bgPicker.inputValue(), '#22262d')
    await bgPicker.fill('#001e36')
    const previewCard = page.locator('#contact-preview-card')
    await page.getByRole('button', { name: 'Arrange sections' }).click()
    await page.getByRole('button', { name: 'Move Name up', exact: true }).click()
    await page.getByLabel('Align Name', { exact: true }).selectOption('left')
    assert.equal(await previewCard.locator('[data-card-block=name]').getAttribute('data-card-align'), 'left')
    assert.deepEqual(await previewCard.locator(':scope > [data-card-block]').evaluateAll(el => el.slice(0,3).map(x=>x.dataset.cardBlock)), ['logo','name','label'])
    if (width === 1280) {
      const handle = page.getByRole('button', { name: 'Drag Name', exact: true })
      await handle.scrollIntoViewIfNeeded()
      const from = await handle.boundingBox()
      const to = await previewCard.locator('[data-card-block=logo]').boundingBox()
      await page.mouse.move(from.x + 14, from.y + from.height / 2)
      await page.mouse.down()
      await page.mouse.move(to.x + to.width - 15, to.y + 5, { steps: 8 })
      await page.mouse.up()
      assert.equal(await previewCard.locator(':scope > [data-card-block]').first().getAttribute('data-card-block'), 'name')
      assert.equal(await previewCard.locator('[data-card-block=name]').getAttribute('data-card-align'), 'right')
    }
    const previewOrder = await previewCard.locator(':scope > [data-card-block]:not([hidden])').evaluateAll(el=>el.map(x=>x.dataset.cardBlock))
    await page.getByRole('button', { name: 'Done arranging' }).click()
    assert.equal(await previewCard.evaluate(el=>getComputedStyle(el).backgroundColor), 'rgb(0, 30, 54)')
    await page.locator('#contact-logo-file').setInputFiles({
      name: 'contact-logo.png', mimeType: 'image/png', buffer: PNG.sync.write(img),
    })
    await page.locator('#contact-logo-preview').waitFor()
    await page.locator('#contact-logo-preview').evaluate((element) => element.decode())
    assert.equal(await page.locator('#contact-preview').getAttribute('data-card-theme'), 'dark')
    assert.equal(await page.locator('#contact-preview-card').getAttribute('data-card-layout'), 'right')
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width)
    const alias = 'desert-detail-' + width
    await page.locator('#contact-panel [name="alias"]').fill(alias)
    await page.getByRole('button', { name: 'Create business card' }).click()
    await page.locator('#preview-url').filter({ hasText: 'https://' + domain + '/' + alias + '?s=qr' }).waitFor()
    await page.locator('#qr-domain').selectOption('canonical')
    await page.locator('#preview-url').filter({ hasText: base + '/' + alias + '?s=qr' }).waitFor()
    const [contactQr] = await Promise.all([
      page.waitForEvent('download'), page.locator('#selected-png').click(),
    ])
    const contactPng = PNG.sync.read(await readFile(await contactQr.path()))
    const contactShort = jsQR(new Uint8ClampedArray(contactPng.data), contactPng.width, contactPng.height)?.data
    assert.equal(contactShort, base + '/' + alias + '?s=qr')
    const cardContext = await browser.newContext({
      viewport: { width, height: 850 },
      // The real scan comes from a phone or browser, not the Playwright
      // HeadlessChrome user agent (which Ashrt correctly filters as a bot).
      userAgent: width === 390
        ? 'Mozilla/5.0 (iPhone) AppleWebKit/605.1.15 Mobile Safari/604.1'
        : 'Mozilla/5.0 Chrome/120 Safari/537.36',
    })
    const cardPage = await cardContext.newPage()
    await cardPage.goto(contactShort, { waitUntil: 'domcontentloaded' })
    assert.equal(new URL(cardPage.url()).pathname, '/card/' + alias)
    await cardPage.getByRole('heading', { name: 'Desert Detail' }).waitFor()
    await cardPage.getByRole('img', { name: 'Desert Detail logo' }).evaluate((element) => element.decode())
    await cardPage.getByText('Mobile car detailing in Tucson.').waitFor()
    assert.equal(await cardPage.locator('body').getAttribute('data-card-theme'), 'dark')
    assert.equal(await cardPage.locator('main').getAttribute('data-card-layout'), 'right')
    assert.equal(await cardPage.locator('main').evaluate(el=>getComputedStyle(el).backgroundColor), 'rgb(0, 30, 54)')
    assert.equal(await cardPage.locator('main h1').evaluate(el=>getComputedStyle(el).color), 'rgb(255, 255, 255)')
    assert.deepEqual(await cardPage.locator('main > [data-card-block]').evaluateAll(el=>el.map(x=>x.dataset.cardBlock)), previewOrder)
    assert.equal(await cardPage.locator('[data-card-block=name]').getAttribute('data-card-align'), width === 1280 ? 'right' : 'left')
    assert.equal(await cardPage.locator('.business-card-save').evaluate((element) => getComputedStyle(element).color), 'rgb(0, 0, 0)')
    assert.equal(await cardPage.locator('.business-card-save').evaluate((element) => getComputedStyle(element).backgroundColor), 'rgb(254, 228, 64)')
    assert.equal(await cardPage.evaluate(() => document.documentElement.scrollWidth), width)
    assert.equal(await cardPage.getByRole('link', { name: 'Call', exact: true }).getAttribute('href'), 'tel:+15205550100')
    assert.equal(await cardPage.getByRole('link', { name: 'Text', exact: true }).getAttribute('href'), 'sms:+15205550100')
    const vcfUrl = new URL(await cardPage.getByRole('link', { name: 'Save Contact' }).getAttribute('href'), base)
    const vcf = await cardPage.request.get(String(vcfUrl))
    assert.match(vcf.headers()['content-type'], /^text\/vcard/)
    assert.match(await vcf.text(), /EMAIL;TYPE=WORK,INTERNET:hello@example.com/)
    await page.getByRole('button', { name: 'Edit contact details' }).click()
    const contactEmail = page.getByLabel('Email (optional)')
    assert.equal(await contactEmail.inputValue(), 'hello@example.com')
    await page.locator('#contact-logo-preview').evaluate((element) => element.decode())
    assert.equal(await page.getByLabel('Theme', { exact: true }).inputValue(), 'dark')
    await contactEmail.fill('quotes@example.com')
    await page.getByRole('button', { name: 'Save contact details' }).click()
    await page.getByRole('button', { name: 'Edit contact details' }).waitFor()
    await page.locator('#preview-url').filter({ hasText: contactShort }).waitFor()
    assert.match(await (await cardPage.request.get(String(vcfUrl))).text(), /quotes@example.com/)
    await page.getByRole('button', { name: 'Edit contact details' }).click()
    await page.getByRole('button', { name: 'Remove logo' }).click()
    assert.equal(await page.locator('#contact-preview-mark').textContent(), 'DD')
    await page.getByRole('button', { name: 'Save contact details' }).click()
    await page.getByRole('button', { name: 'Edit contact details' }).waitFor()
    await cardPage.reload({ waitUntil: 'domcontentloaded' })
    assert.equal(await cardPage.locator('.business-card-mark').textContent(), 'DD')
    const ownerStats = await page.request.get(base + '/api/links/' + alias + '/stats')
    assert.equal((await ownerStats.json()).channels.qr, 1)
    await cardContext.close()
    const cardNav = page.getByRole('navigation', { name: 'Workspace' }).getByRole('link', { name: 'Digital Business Cards', exact: true })
    await cardNav.click()
    await page.getByRole('heading', { name: 'Digital Business Cards', exact: true }).waitFor()
    assert.equal(await cardNav.getAttribute('aria-current'), 'page')
    const savedCards = page.getByLabel('Saved business card', { exact: true })
    await page.locator('#qr-link:enabled').waitFor()
    const liveCardPreview = page.locator('#contact-look')
    await liveCardPreview.waitFor()
    assert.equal(await liveCardPreview.locator('#contact-preview-name').textContent(), 'Desert Detail')
    await page.getByRole('button', { name: 'Design a printable business card' }).click()
    const printMaker = page.getByRole('region', { name: 'Printable business card maker' })
    const pdfButton = printMaker.getByRole('button', { name: 'Download print PDF' })
    await printMaker.getByLabel('Printed name or business').fill('Desert Detail Tucson')
    await printMaker.getByLabel('Short description (optional)').fill('Mobile car detailing')
    const frontPixel = (x,y) => printMaker.locator('#print-card-front').evaluate((canvas, point) =>
      Array.from(canvas.getContext('2d').getImageData(...point,1,1).data), [x,y])
    for (const [label,x,y,color] of [
      ['Classic',10,10,[255,253,246,255]], ['Minimal',103,397,[36,70,60,255]],
      ['Editorial',110,398,[119,80,48,255]], ['Midnight',108,85,[120,180,194,255]],
      ['Color band',20,520,[184,67,41,255]], ['Split panel',1100,10,[16,61,49,255]],
    ]) {
      const template = printMaker.getByRole('button',{name:label,exact:true})
      await template.click()
      assert.equal(await template.getAttribute('aria-pressed'),'true')
      assert.deepEqual(await frontPixel(x,y),color,label)
    }
    await printMaker.getByRole('button',{name:'Black and white',exact:true}).click()
    assert.deepEqual(await frontPixel(1100,10),[32,33,36,255])
    await printMaker.getByLabel('Secondary color').fill('#103d31')
    await printMaker.getByLabel('Website printed on the card (optional)').fill('https://example.com')
    await printMaker.getByLabel('Add a back').check()
    await printMaker.getByLabel('Back headline (optional)').fill('Print once. Update anytime.')
    await printMaker.getByLabel('Back description (optional)').fill('Mobile car detailing in Tucson. Scan to save our contact details.')
    await printMaker.getByRole('img', { name: 'Back of the printable business card' }).waitFor()
    await printMaker.getByLabel('Put the logo inside the QR code').check()
    await printMaker.getByText('Upload a logo or turn off the QR logo option before downloading.').waitFor()
    assert.equal(await pdfButton.isEnabled(), false)
    await printMaker.locator('input[type=file]').setInputFiles({
      name: 'print-logo.png', mimeType: 'image/png', buffer: PNG.sync.write(img),
    })
    await printMaker.locator('select[name=layout]').selectOption('qr-left')
    await page.locator('#qr-domain').selectOption('canonical')
    await printMaker.getByText('QR destination: ' + contactShort, { exact: true }).waitFor()
    await page.waitForFunction(() => !document.querySelector('#print-card-maker button[type=submit]').disabled)
    const [printPdf] = await Promise.all([page.waitForEvent('download'), pdfButton.click()])
    assert.equal(printPdf.suggestedFilename(), alias + '-business-card.pdf')
    const pdf = await readFile(await printPdf.path())
    assert.match(pdf.toString('latin1'), /\/TrimBox \[9 9 261 153\]/)
    const imageObject = /4 0 obj\n<<[^>]+\/Length (\d+) >>\nstream\n/.exec(pdf.toString('latin1'))
    assert.ok(imageObject)
    const pdfRgb = inflateSync(pdf.subarray(imageObject.index + imageObject[0].length, imageObject.index + imageObject[0].length + Number(imageObject[1])))
    assert.equal(pdfRgb.length, 1125 * 675 * 3)
    const rgba = new Uint8ClampedArray(1125 * 675 * 4)
    for (let i = 0, j = 0; i < pdfRgb.length; i += 3, j += 4) {
      rgba.set([pdfRgb[i], pdfRgb[i+1], pdfRgb[i+2], 255], j)
    }
    assert.equal(jsQR(rgba, 1125, 675)?.data, contactShort, 'the QR in the print PDF is scannable and carries the scan marker')
    assert.match(pdf.toString('latin1'), /\/Count 2 >>/, 'the optional back is a second page')
    assert.deepEqual([...pdfRgb.subarray(0,3)], [16,61,49], 'the QR panel uses the selected color')
    let logoPixels = 0
    for (let y=300; y<350; y++) for (let x=215; x<265; x++) {
      const j=(y*1125+x)*4
      if (rgba[j]>190 && rgba[j+1]>130 && rgba[j+2]<100) logoPixels++
    }
    assert.ok(logoPixels>60, 'the uploaded logo really is inside the exported QR')
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width)
    await page.getByRole('button', { name: 'Design a printable business card' }).click()
    await page.getByRole('button', { name: 'Design a printable business card' }).click()
    assert.equal(await printMaker.getByLabel('Printed name or business').inputValue(), 'Desert Detail Tucson')
    await page.getByRole('button', { name: 'Design a printable business card' }).click()
    assert.equal(await liveCardPreview.locator('#contact-preview').getAttribute('data-card-theme'), 'dark')
    assert.equal(await liveCardPreview.locator('#contact-preview-card').getAttribute('data-card-layout'), 'right')
    const editorBox = await page.locator('#contact-panel').boundingBox()
    const previewBox = await liveCardPreview.boundingBox()
    assert.ok(width === 1280 ? previewBox.x > editorBox.x + editorBox.width : previewBox.y < editorBox.y,
      'the preview sits beside the controls on desktop and above them on mobile')
    const cardTheme = page.getByLabel('Theme', { exact: true })
    await cardTheme.selectOption('light')
    await page.getByLabel('Short introduction').fill('Now booking weekend detailing.')
    assert.equal(await liveCardPreview.locator('#contact-preview').getAttribute('data-card-theme'), 'light')
    assert.equal(await liveCardPreview.locator('#contact-preview-bio').textContent(), 'Now booking weekend detailing.')
    const publicCardUrl = await page.getByRole('link', { name: 'Open contact page' }).getAttribute('href')
    assert.match(await (await page.request.get(publicCardUrl)).text(), /data-card-theme="dark"/, 'preview changes are not published before save')
    await page.getByRole('button', { name: 'Save contact details' }).click()
    await page.getByText('Business card updated', { exact: true }).waitFor()
    assert.match(await (await page.request.get(publicCardUrl)).text(), /Now booking weekend detailing\./)
    assert.equal(await liveCardPreview.locator('#contact-preview').getAttribute('data-card-theme'), 'light')
    assert.equal(await savedCards.inputValue(), alias)
    await page.locator('#card-stats').waitFor()
    assert.equal(await page.locator('#card-scans').textContent(), '1')
    assert.equal(await page.locator('#card-link-opens').textContent(), '0')
    assert.equal(await page.locator('#card-visits').textContent(), '1')
    assert.equal(await page.locator('#card-unique').textContent(), '1')
    assert.match(await page.locator('#card-stats-status').textContent(), /^Last visit/)
    assert.equal(await page.getByRole('link', { name: 'View full analytics' }).getAttribute('href'), '/link?slug=' + alias)
    const direct = await page.request.get(base + '/' + alias, {
      maxRedirects: 0, headers: { 'User-Agent': 'Mozilla/5.0 Chrome/120 Safari/537.36' },
    })
    assert.equal(direct.status(), 302)
    await page.getByRole('button', { name: 'Refresh stats' }).click()
    await page.locator('#card-stats').waitFor()
    assert.equal(await page.locator('#card-link-opens').textContent(), '1')
    assert.equal(await page.locator('#card-visits').textContent(), '2')
    assert.equal(await page.locator('#card-scans').textContent(), '1')
    assert.deepEqual(await savedCards.locator('option').evaluateAll((items) => items.map((item) => item.value)), ['', alias])
    assert.equal(await page.getByRole('button', { name: 'Create a new link' }).isVisible(), false)
    const searchCards = page.getByLabel('Find a business card', { exact: true })
    await searchCards.fill('no such card')
    await page.getByRole('button', { name: 'Search', exact: true }).click()
    await page.getByText('No business cards match that search.').waitFor()
    assert.equal(await page.locator('#card-details').isVisible(), false)
    assert.equal(await liveCardPreview.isVisible(), false)
    await searchCards.fill('Desert Detail')
    await page.getByRole('button', { name: 'Search', exact: true }).click()
    await savedCards.locator('option[value="' + alias + '"]').waitFor({ state: 'attached' })
    await savedCards.selectOption(alias)
    await liveCardPreview.waitFor()
    assert.equal(await cardTheme.inputValue(), 'light')
    assert.equal(await page.getByLabel('Email (optional)').inputValue(), 'quotes@example.com')
    await page.getByRole('button', { name: 'New business card' }).click()
    await page.getByLabel('Display name').fill('Foothills Coffee')
    await page.getByLabel('Email (optional)').fill('hello@foothills.example')
    assert.equal(await liveCardPreview.locator('#contact-preview-name').textContent(), 'Foothills Coffee')
    assert.equal(await page.getByRole('link', { name: 'Open contact page' }).isVisible(), false)
    await page.locator('#contact-panel [name="alias"]').fill('foothills-coffee-' + width)
    await page.getByRole('button', { name: 'Create business card' }).click()
    await page.locator('#contact-view[href$="/card/foothills-coffee-' + width + '"]').waitFor()
    assert.match(await page.getByRole('link', { name: 'Open contact page' }).getAttribute('href'), new RegExp('/card/foothills-coffee-' + width + '$'))
    await page.getByText('No visits recorded yet.').waitFor()
    assert.equal(await page.locator('#card-scans').textContent(), '0')
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width)
    await page.getByRole('link', { name: 'Open QR Codes' }).click()
    await page.locator('#qr-link:enabled').waitFor()
    await page.locator('#qr-link').selectOption(alias)
    await page.getByRole('button', { name: 'Design a printable business card' }).click()
    assert.equal(await printMaker.getByRole('button', {name:'Split panel',exact:true}).getAttribute('aria-pressed'), 'true')
    assert.equal(await printMaker.getByLabel('Put the logo inside the QR code').isChecked(), true)
    assert.equal(await printMaker.getByLabel('Back headline (optional)').inputValue(), 'Print once. Update anytime.')
    await page.getByRole('button', { name: 'Digital business card', exact: true }).click()
    await page.getByRole('link', { name: 'Manage your digital business cards', exact: true }).waitFor()
    await page.goto(base + '/business-cards?' + new URLSearchParams({ slug: alias, edit: 'contact' }), { waitUntil: 'domcontentloaded' })
    await page.getByRole('heading', { name: 'Edit digital business card' }).waitFor()
    assert.equal(await page.getByLabel('Display name').inputValue(), 'Desert Detail')
    await savedCards.selectOption('foothills-coffee-' + width)
    assert.equal(await liveCardPreview.locator('#contact-preview-name').textContent(), 'Foothills Coffee')
    await savedCards.selectOption(alias)
    assert.equal(await liveCardPreview.locator('#contact-preview-name').textContent(), 'Desert Detail')
    await page.goto(base, { waitUntil: 'domcontentloaded' })
    assert.equal(await page.locator('html').getAttribute('data-app-theme'), null, 'dashboard theme does not change the homepage')
    await page.goto(base + '/dashboard', { waitUntil: 'domcontentloaded' })
    await page.waitForFunction(() => Boolean(window.ME?.email))
    const signOut = page.getByRole('button', { name: 'Sign out', exact: true })
    await signOut.waitFor()
    await page.route('**/auth/logout', (route) => route.fulfill({ status: 503 }))
    await signOut.click()
    await page.getByText('Could not sign out. Please try again.').waitFor()
    assert.equal(await signOut.isEnabled(), true)
    assert.equal((await page.request.get(base + '/auth/me')).status(), 200)
    await page.unroute('**/auth/logout')
    await signOut.focus()
    await signOut.press('Enter')
    await page.waitForURL(base + '/')
    assert.equal((await page.request.get(base + '/auth/me')).status(), 401)
    assert.deepEqual(errors, [])
    await context.close()
    console.log(width + 'px: homepage, upload, exports, tracking, saved links, matching QR exports, workspace themes, editable contact cards and dedicated card workspace passed')
  }
} finally {
  await browser?.close()
  server.closeAllConnections()
  await new Promise((resolve) => server.close(resolve))
  await rm(data, { recursive: true, force: true })
}
