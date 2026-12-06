import { cardAccentInk, cardBlockOrder, cardInitials, normalizeCardDesign } from '../public/contact-design.js'
import { validateUrl } from './urls.js'
import { MAX_LOGO_DATA_BYTES, readRasterImage } from './raster-image.js'

const clean = (value, max) => String(typeof value === 'string' ? value : '')
  .replace(/[\u0000-\u001F\u007F]+/g, ' ').trim().slice(0, max)

export function validateContactCard(input, options = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { error: 'Enter the details for your business card.' }
  }
  const name = clean(input.name, 100)
  const company = clean(input.company, 100)
  const title = clean(input.title, 80)
  const rawPhone = String(input.phone || '').trim()
  const phone = clean(rawPhone, 45)
  const rawEmail = String(input.email || '').trim()
  const email = clean(rawEmail, 254)
  const rawWebsite = String(input.website || '').trim()
  const websiteInput = clean(rawWebsite, 2048)
  if (!name) return { error: 'Enter a display name for the card.' }
  if (rawPhone !== phone || (phone && (!/^\+?[\d(). -]+$/.test(phone) || phone.replace(/\D/g, '').length < 5 || phone.replace(/\D/g, '').length > 15))) {
    return { error: 'Enter a valid phone number, including the country code if possible.' }
  }
  if (rawEmail !== email || (email && !/^[A-Za-z0-9.!#$%&'*+_=?^{}|~-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/.test(email))) {
    return { error: 'Enter a valid email address.' }
  }
  let website = ''
  if (rawWebsite) {
    if (rawWebsite !== websiteInput) return { error: 'Enter a valid website URL.' }
    const checked = validateUrl(websiteInput, options)
    if (!checked.ok) return { error: checked.error }
    website = checked.url
  }
  if (!(phone || email || website)) return { error: 'Add a phone number, email address, or website.' }
  const card = { name, company, title, phone, email, website, text: Boolean(phone && input.text === true) }
  if (Object.hasOwn(input, 'design')) card.design = normalizeCardDesign(input.design)
  if (Object.hasOwn(input, 'logo')) {
    if (typeof input.logo === 'string' && input.logo.length > MAX_LOGO_DATA_BYTES) {
      return { error: 'That logo is too large. Try a smaller image.', status: 413 }
    }
    if (input.logo !== null && !readRasterImage(input.logo)) {
      return { error: 'Upload a valid PNG, JPEG or WebP logo.' }
    }
    card.logo = input.logo
  }
  return { card }
}

export const phoneUri = (phone) => String(phone || '').replace(/[^\d+]/g, '')

const escapeVCard = (value) => String(value || '')
  .replace(/\\/g, '\\\\').replace(/\r\n|\r|\n/g, '\\n').replace(/[;,]/g, '\\$&')

// Fold at 75 UTF-8 bytes without splitting an encoded character.
function fold(line) {
  let out = ''
  let length = 0
  for (const char of line) {
    const bytes = Buffer.byteLength(char)
    if (length + bytes > 75) {
      out += '\r\n '
      length = 1
    }
    out += char
    length += bytes
  }
  return out
}

export function makeVCard(card) {
  const lines = [
    'BEGIN:VCARD',
    'VERSION:3.0',
    'FN:' + escapeVCard(card.name),
    'N:' + escapeVCard(card.name) + ';;;;',
  ]
  if (card.company) lines.push('ORG:' + escapeVCard(card.company))
  if (card.title) lines.push('TITLE:' + escapeVCard(card.title))
  if (card.phone) lines.push('TEL;TYPE=WORK,VOICE:' + phoneUri(card.phone))
  if (card.email) lines.push('EMAIL;TYPE=WORK,INTERNET:' + escapeVCard(card.email))
  if (card.website) lines.push('URL:' + card.website)
  lines.push('END:VCARD')
  return lines.map(fold).join('\r\n') + '\r\n'
}

const escapeHtml = (value) => String(value || '').replace(/[&<>"']/g, (char) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char])

export function renderContactCard(card, slug, { example = null } = {}) {
  const basePath = example ? escapeHtml(example.path) : `/card/${encodeURIComponent(slug)}`
  const logo = example ? escapeHtml(example.logo) : card.logo ? `${basePath}/logo` : null
  const esc = escapeHtml
  const initials = cardInitials(card.name)
  const design = normalizeCardDesign(card.design)
  const phone = phoneUri(card.phone)
  const mail = card.email ? card.email.split('@').map(encodeURIComponent).join('@') : ''
  const colorAttrs = design.background
    ? ` data-custom-card-background="${cardAccentInk(design.background) === '#ffffff' ? 'dark' : 'light'}" style="--card-custom-bg:${design.background};--card-custom-ink:${cardAccentInk(design.background)}"`
    : ''
  const parts = {
    logo: logo
      ? `<div class="business-card-logo"><img src="${logo}" alt="${esc(card.company || card.name)} logo" /></div>`
      : `<div class="business-card-mark" aria-hidden="true">${esc(initials)}</div>`,
    label: `<p class="business-card-label">${example ? 'SAMPLE ' : ''}DIGITAL BUSINESS CARD</p>`,
    name: `<h1>${esc(card.name)}</h1>`,
    role: card.title || card.company ? `<p class="business-card-role">${[card.title, card.company].filter(Boolean).map(esc).join(' · ')}</p>` : '',
    bio: design.bio ? `<p class="business-card-bio">${esc(design.bio)}</p>` : '',
    save: `<a class="business-card-save" href="${basePath}/contact.vcf">Save Contact</a>`,
    hint: '<p class="business-card-hint">Open the contact card, then choose to save it on your device.</p>',
    actions: phone || mail || card.website ? `<div class="business-card-actions" aria-label="Contact options">
      ${phone ? `<a href="tel:${esc(phone)}">Call</a>` : ''}
      ${phone && card.text ? `<a href="sms:${esc(phone)}">Text</a>` : ''}
      ${mail ? `<a href="mailto:${esc(mail)}">Email</a>` : ''}
      ${card.website ? `<a href="${esc(card.website)}" rel="nofollow noreferrer">Visit Website</a>` : ''}
    </div>` : '',
    footer: `<footer class="business-card-footer"><a class="card-brand" href="/"><img class="ashrt-mark" src="/ashrt-mark.svg" width="22" height="22" alt="" /><span class="ashrt-wordmark">ashrt.link</span></a>${example ? '<a href="/digital-business-cards">Make your own</a>' : `<a href="/report?link=${encodeURIComponent(slug)}">Report this card</a>`}</footer>`,
  }
  const content = cardBlockOrder(design).map(({ id, align }) => parts[id]
    ? `<div class="card-content-block" data-card-block="${id}"${align ? ` data-card-align="${align}"` : ''}>${parts[id]}</div>` : '').join('')
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><meta name="referrer" content="no-referrer">
<title>${esc(card.name)} · Contact card</title><link rel="icon" href="/favicon.svg?v=3" type="image/svg+xml"><link rel="stylesheet" href="/styles.css?v=4"></head>
<body class="business-card-page" data-card-theme="${design.theme}"${colorAttrs}><main class="business-card-public" data-card-layout="${design.layout}" style="--card-accent:${design.accent};--card-accent-ink:${cardAccentInk(design.accent)}">
  ${content}
</main></body></html>`
}
