import test, { before, beforeEach, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { makeVCard } from '../lib/contact-card.js'

const dir = mkdtempSync(join(tmpdir(), 'ashrt-contact-'))
process.env.ASHRT_DATA_DIR = dir
process.env.SESSION_SECRET = 'contact-test-secret-0123456789'
process.env.BASE_URL = 'http://localhost:4999'
let app, request, store, users, resetRateLimits
before(async () => {
  request = (await import('supertest')).default
  app = (await import('../server.js')).default
  ;({ store, users } = await import('../store.js'))
  ;({ _resetMemory: resetRateLimits } = await import('../lib/ratelimit.js'))
})
after(() => rmSync(dir, { recursive: true, force: true }))
beforeEach(() => resetRateLimits())

async function account(email) {
  const res = await request(app).post('/auth/register').send({ email, password: 'local-contact-test-123' })
  assert.equal(res.status, 200)
  return { cookie: res.headers['set-cookie'], id: res.body.user.id }
}
const card = {
  name: 'Desert Detail',
  company: 'Desert Detail, LLC',
  title: 'Owner',
  phone: '+1 (520) 555-0100',
  text: true,
  email: 'hello+card@example.com',
  website: 'example.com/quotes',
}
const browser = 'Mozilla/5.0 Chrome/120 Safari/537.36'

test('only signed-in owners can publish and edit a business card', async () => {
  const guest = await request(app).post('/api/links').send({ contactCard: card })
  assert.equal(guest.status, 401)
  const owner = await account('owner@example.com')
  const other = await account('other@example.com')
  const created = await request(app).post('/api/links').set('Cookie', owner.cookie)
    .send({ alias: 'desertdetail', contactCard: card })
  assert.equal(created.status, 200)
  assert.equal(created.body.shortUrl, 'http://localhost:4999/desertdetail')
  assert.equal(created.body.contactCard.phone, card.phone)
  const update = (cookie, body) =>
    request(app).patch('/api/links/desertdetail').set('Cookie', cookie).send(body)
  assert.equal((await update(other.cookie, { contactCard: card })).status, 403)
  assert.equal((await update(owner.cookie, { url: 'https://example.com/different' })).status, 400)

  const scanned = await request(app).get('/desertdetail?s=qr').set('User-Agent', browser)
  assert.equal(scanned.status, 302)
  assert.equal(scanned.headers.location, 'http://localhost:4999/card/desertdetail')
  const publicPage = await request(app).get('/card/desertdetail')
  assert.match(publicPage.text, /Save Contact/)
  assert.match(publicPage.text, /href="tel:\+15205550100"/)
  assert.match(publicPage.text, /href="sms:\+15205550100"/)
  assert.match(publicPage.text, /href="mailto:hello%2Bcard@example.com"/)
  assert.match(publicPage.text, /href="https:\/\/example.com\/quotes"/)
  assert.match(publicPage.headers['cache-control'], /no-store/)
  const file = await request(app).get('/card/desertdetail/contact.vcf')
  assert.equal(file.status, 200)
  assert.match(file.headers['content-type'], /^text\/vcard/)
  assert.match(file.headers['content-disposition'], /desertdetail\.vcf/)
  assert.ok(file.text.includes('FN:Desert Detail\r\nN:Desert Detail;;;;\r\n'))
  assert.ok(file.text.includes('ORG:Desert Detail\\, LLC\r\n'))
  assert.ok(file.text.includes('TEL;TYPE=WORK,VOICE:+15205550100\r\n'))
  const stats = await store.linkSummary('desertdetail')
  assert.equal(stats.clicks, 1)
  assert.equal(stats.channels.qr, 1, 'opening the page and saving the card do not add clicks')

  const edited = await update(owner.cookie, { contactCard: { ...card, name: 'Desert Detail Studio', email: 'new@example.com', text: false } })
  assert.equal(edited.status, 200)
  assert.equal(edited.body.shortUrl, created.body.shortUrl)
  const newPage = await request(app).get('/card/desertdetail')
  assert.match(newPage.text, /Desert Detail Studio/)
  assert.doesNotMatch(newPage.text, /href="sms:/)
  assert.ok((await request(app).get('/card/desertdetail/contact.vcf')).text.includes('new@example.com'))
  assert.equal((await update(owner.cookie, { status: 'disabled' })).status, 200)
  assert.equal((await request(app).get('/card/desertdetail')).status, 404)
  assert.equal((await request(app).get('/card/desertdetail/contact.vcf')).status, 404)
  assert.equal((await request(app).get('/desertdetail?s=qr')).status, 410)
})

test('business cards support branded QR links and do not allow invalid contact actions', async () => {
  const owner = await account('branded@example.com')
  const user = await users.getById(owner.id)
  user.domains = [{ domain: 'cards.example.com', isDefault: true, status: 'active' }]
  await users.update(user)
  await users.claimDomain('cards.example.com', owner.id)
  const create = (contactCard) => request(app).post('/api/links').set('Cookie', owner.cookie).send({ contactCard })
  assert.equal((await create({ name: 'No contact details' })).status, 400)
  assert.equal((await create({ ...card, website: 'javascript:alert(1)' })).status, 400)
  assert.equal((await create({ ...card, phone: '+15205550100;#' })).status, 400)
  const added = await create({ ...card, name: '<script>alert(1)</script>' })
  assert.equal(added.status, 200)
  const { slug } = added.body
  const qr = await request(app).get('/api/qr').query({ slug, domain: 'cards.example.com' }).set('Cookie', owner.cookie)
  assert.equal(qr.headers['x-qr-target'], 'https://cards.example.com/' + slug + '?s=qr')
  const scan = await request(app).get('/' + slug + '?s=qr').set('Host', 'cards.example.com').set('User-Agent', browser)
  assert.equal(scan.status, 302)
  assert.equal(scan.headers.location, 'http://localhost:4999/card/' + slug)
  const page = await request(app).get('/card/' + slug)
  assert.doesNotMatch(page.text, /<script>/)
  assert.match(page.text, /&lt;script&gt;/)
})

test('vCard escapes values and folds UTF-8 without splitting characters', () => {
  const long = 'É'.repeat(47) + ',;\\contact'
  const content = makeVCard({ name: long, company: 'Café\nORG:Fake' })
  assert.ok(content.split('\r\n').every((line) => Buffer.byteLength(line) <= 75))
  const unfolded = content.replace(/\r\n /g, '')
  assert.ok(unfolded.includes('FN:' + 'É'.repeat(47) + '\\,\\;\\\\contact\r\n'))
  assert.ok(unfolded.includes('ORG:Café\\nORG:Fake\r\n'))
})

const logo = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

test('business card logo and design are public only on the card and survive ordinary edits', async () => {
  const owner = await account('custom-card@example.com')
  const post = (contactCard) => request(app).post('/api/links').set('Cookie', owner.cookie).send({ contactCard })
  assert.equal((await post({ ...card, logo: 'data:image/svg+xml;base64,PHN2Zz4=' })).status, 400)
  assert.equal((await post({ ...card, logo: 'data:image/png;base64,PHN2Zz4=' })).status, 400)
  assert.equal((await post({ ...card, logo: 'a'.repeat(48 * 1024 + 1) })).status, 413)
  const positions = ['name','bio','logo','label','role','save','hint','actions','footer']
    .map(id => id === 'name' ? { id, align: 'center' } : { id })
  const design = { theme: 'dark', layout: 'right', accent: '#fee440', background: '#123456', positions, bio: 'Hand wash & detail. <script>Bad</script>' }
  const added = await post({ ...card, logo, design })
  assert.equal(added.status, 200)
  assert.equal(added.body.contactCard.hasLogo, true)
  assert.deepEqual(added.body.contactCard.design, design)
  const { slug } = added.body
  const cardPath = '/card/' + slug
  const apiPath = '/api/links/' + slug
  const update = (contactCard) => request(app).patch(apiPath).set('Cookie', owner.cookie).send({ contactCard })
  const asset = await request(app).get(cardPath + '/logo')
  assert.equal(asset.status, 200)
  assert.match(asset.headers['content-type'], /^image\/png/)
  assert.equal(asset.headers['x-content-type-options'], 'nosniff')
  assert.equal(asset.headers['cache-control'], 'no-store')
  assert.deepEqual(asset.body, Buffer.from(logo.split(',')[1], 'base64'))
  const listed = await request(app).get('/api/links').set('Cookie', owner.cookie)
  assert.doesNotMatch(listed.text, /data:image/)
  assert.equal(listed.body.links.find((l) => l.slug === slug).contactCard.hasLogo, true)
  const page = await request(app).get(cardPath)
  assert.match(page.text, /data-card-theme="dark"/)
  assert.match(page.text, /data-card-layout="right"/)
  assert.match(page.text, /--card-custom-bg:#123456;--card-custom-ink:#ffffff/)
  assert.match(page.text, /data-card-block="name" data-card-align="center"/)
  assert.ok(page.text.indexOf('data-card-block="name"') < page.text.indexOf('data-card-block="logo"'))
  assert.match(page.text, /--card-accent:#fee440;--card-accent-ink:#000000/)
  assert.match(page.text, /Hand wash &amp; detail\. &lt;script&gt;/)
  assert.doesNotMatch(page.text, /<script>/)
  assert.doesNotMatch((await request(app).get(cardPath + '/contact.vcf')).text, /Hand wash|PHOTO|base64/)
  const edited = await update({ ...card, email: 'another@example.com' })
  assert.equal(edited.body.shortUrl, added.body.shortUrl)
  assert.equal(edited.body.contactCard.hasLogo, true)
  assert.deepEqual(edited.body.contactCard.design, design)
  const replacement = 'data:image/jpeg;base64,/9j/4AAQSkZJRgAB'
  assert.equal((await update({ ...card, logo: replacement })).body.contactCard.hasLogo, true)
  assert.match((await request(app).get(cardPath + '/logo')).headers['content-type'], /^image\/jpeg/)
  const unusableDesign = { theme: 'dark" bad="true', layout: 'left"', accent: ['#ffffff'], background: '#fff; color: red', positions: [{ id: 'constructor', align: 'left' }] }
  assert.equal((await update({ ...card, logo: null, design: unusableDesign })).body.contactCard.hasLogo, false)
  assert.equal((await request(app).get(cardPath + '/logo')).status, 404)
  const removed = await request(app).get(cardPath)
  assert.match(removed.text, /business-card-mark[^>]*>DD</)
  assert.match(removed.text, /data-card-theme="paper"/)
  assert.match(removed.text, /data-card-layout="centered"/)
  assert.match(removed.text, /--card-accent:#185540/)
  assert.doesNotMatch(removed.text, /data-custom-card-background|data-card-align|data-card-block="constructor"/)
  await update({ ...card, logo })
  await request(app).patch(apiPath).set('Cookie', owner.cookie).send({ status: 'disabled' })
  assert.equal((await request(app).get(cardPath + '/logo')).status, 404)
  assert.equal((await request(app).get(cardPath + '/logo').set('Cookie', owner.cookie)).status, 200)
})

test('the dedicated workspace is private and filters business cards before pagination', async () => {
  const workspace = await request(app).get('/business-cards')
  assert.equal(workspace.status, 200)
  assert.match(workspace.headers['x-robots-tag'], /noindex/)
  assert.match(workspace.text, /<body data-page="business-cards">/)
  assert.match(workspace.text, /<title>Digital Business Cards/)
  assert.equal((await request(app).get('/api/links?type=business-card')).status, 401)
  const owner = await account('card-workspace@example.com')
  const other = await account('other-workspace@example.com')
  const create = (body, cookie = owner.cookie) => request(app).post('/api/links').set('Cookie', cookie).send(body)
  assert.equal((await create({ url: 'https://example.com', alias: 'business-cards' })).status, 409)
  assert.equal((await create({ contactCard: { ...card, company: 'Workspace Detail Studio' } })).status, 200)
  assert.equal((await create({ contactCard: { ...card, name: 'Another card' } })).status, 200)
  assert.equal((await create({ contactCard: card }, other.cookie)).status, 200)
  assert.equal((await create({ url: 'https://example.com', title: 'ordinary link' })).status, 200)
  const list = (query, cookie = owner.cookie) => request(app).get('/api/links').query(query).set('Cookie', cookie)
  const first = await list({ type: 'business-card', limit: 1 })
  assert.equal(first.body.total, 2)
  assert.equal(first.body.nextCursor, 1)
  assert.ok(first.body.links[0].contactCard)
  const next = await list({ type: 'business-card', limit: 1, cursor: 1 })
  assert.notEqual(next.body.links[0].slug, first.body.links[0].slug)
  assert.equal(next.body.nextCursor, null)
  const search = await list({ type: 'business-card', q: 'Workspace Detail' })
  assert.equal(search.body.total, 1)
  assert.equal(search.body.links[0].contactCard.company, 'Workspace Detail Studio')
  assert.equal((await list({ q: 'ordinary link' })).body.total, 1, 'the QR picker still sees regular links')
  assert.equal((await list({ type: 'business-card', slug: first.body.links[0].slug }, other.cookie)).body.total, 0)
})

test('homepage displays a sample card with its own logo and downloadable contact', async () => {
  const homepage = await request(app).get('/')
  assert.equal(homepage.status, 200)
  const hero = homepage.text.split('aria-labelledby="home-headline">')[1]?.split('</section>')[0]
  assert.match(hero, /id="create-form"/)
  assert.match(hero, /id="url"/)
  assert.match(homepage.text, /href="\/examples\/card">See a sample card/)
  assert.match(homepage.text, /src="\/images\/desert-detail-demo-qr.svg"/)
  assert.match(homepage.text, /id="product-hunt-badge"/)

  const demo = await request(app).get('/examples/card')
  assert.equal(demo.status, 200)
  assert.match(demo.text, /SAMPLE DIGITAL BUSINESS CARD/)
  assert.match(demo.text, /src="\/images\/desert-detail-mark.svg"/)
  assert.match(demo.text, /href="\/examples\/card\/contact.vcf"/)
  assert.doesNotMatch(demo.text, /href="(?:tel:|sms:|mailto:)/)

  const file = await request(app).get('/examples/card/contact.vcf')
  assert.equal(file.status, 200)
  assert.match(file.headers['content-type'], /^text\/vcard\b/)
  assert.match(file.text, /FN:Desert Detail/)
})
