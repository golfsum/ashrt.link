import { mountPrintCard } from './print-card.js'
import { DEFAULT_CARD_ACCENT, cardAccentInk, cardInitials, normalizeCardDesign } from './contact-design.js'

const $ = (id) => document.getElementById(id)
const cardsWorkspace = document.body.dataset.page === 'business-cards'
const linkType = cardsWorkspace ? { type: 'business-card' } : {}

let links = []
let selected = null
let selectedDomain = 'canonical'
let domains = []
let cursor = null
let currentSearch = ''
let entitled = false
let style = null
let logoBusy = false
let previewSequence = 0
let listSequence = 0
let ready = false
let exportBusy = false
const initialSlug = new URLSearchParams(window.location.search).get('slug')
let initialSelection = Boolean(initialSlug)

const codeUrl = (slug, extra = {}) =>
  '/api/qr?' + new URLSearchParams({ slug, domain: selectedDomain, ...extra }).toString()

const canPrint = (link) => link && ['active', 'scheduled'].includes(link.status)
const option = (label, value) => new Option(label, value)
const chooseCodeNote = cardsWorkspace ? 'Choose a business card to preview its code.' : 'Choose a link to preview its code.'

let workspaceMode = 'existing'
let syncPrintCard = () => {}

function setMode(mode) {
  workspaceMode = mode
  const showContact = mode === 'contact' || (cardsWorkspace && mode === 'existing' && Boolean(selected?.contactCard))
  if (cardsWorkspace) document.body.dataset.cardMode = mode
  $('contact-workspace').hidden = !showContact
  syncPrintCard(selected, selectedDomain, mode === 'existing' || Boolean(editingCard))
  for (const [name, panel] of [['existing', 'existing-panel'], ['new', 'new-panel'], ['contact', 'contact-panel']]) {
    const active = mode === name
    $(panel).hidden = name === 'contact' ? !showContact : !active
    $(name + '-mode').setAttribute('aria-pressed', String(active))
    $(name + '-mode').classList.toggle('btn-ghost', !active)
  }
}

let editingCard = null
let contactLogo
let contactLogoSequence = 0
let contactLogoBusy = false
let contactSaving = false

function readContactDesign(form) {
  return normalizeCardDesign(Object.fromEntries(['theme', 'layout', 'accent', 'bio'].map((key) => [key, form.elements[key].value])))
}

function renderContactPreview() {
  const form = $('contact-panel')
  const value = (key) => form.elements[key].value.trim()
  const design = readContactDesign(form)
  const name = value('name') || 'Your name'
  const shownLogo = contactLogo === undefined && editingCard?.contactCard.hasLogo
    ? '/card/' + encodeURIComponent(editingCard.slug) + '/logo'
    : contactLogo
  $('contact-preview').dataset.cardTheme = design.theme
  const card = $('contact-preview-card')
  card.dataset.cardLayout = design.layout
  card.style.setProperty('--card-accent', design.accent)
  card.style.setProperty('--card-accent-ink', cardAccentInk(design.accent))
  $('contact-preview-mark').textContent = cardInitials(name)
  $('contact-preview-mark').hidden = Boolean(shownLogo)
  $('contact-preview-logo').hidden = !shownLogo
  $('contact-logo-remove').hidden = !shownLogo
  const photo = $('contact-logo-preview')
  if (shownLogo && photo.getAttribute('src') !== shownLogo) photo.src = shownLogo
  if (!shownLogo) photo.removeAttribute('src')
  $('contact-preview-name').textContent = name
  for (const [id, text] of [['contact-preview-role', [value('title'), value('company')].filter(Boolean).join(' · ')],
    ['contact-preview-bio', design.bio]]) {
    $(id).textContent = text
    $(id).hidden = !text
  }
  const labels = [value('phone') && 'Call', value('phone') && form.elements.text.checked && 'Text',
    value('email') && 'Email', value('website') && 'Visit Website'].filter(Boolean)
  const actions = $('contact-preview-actions')
  actions.hidden = !labels.length
  actions.replaceChildren(...labels.map((label) => {
    const item = document.createElement('span')
    item.textContent = label
    return item
  }))
}

const contactLogoHelp = 'PNG, JPEG or WebP up to 12 MB. This logo appears on the scanned page. The QR artwork is separate.'

function updateContactSave() {
  $('contact-save').disabled = contactLogoBusy || contactSaving
  $('contact-logo-file').disabled = contactSaving
  $('contact-logo-remove').disabled = contactSaving
}

async function uploadContactLogo(event) {
  const file = event.target.files[0]
  if (!file || contactSaving) return
  const request = ++contactLogoSequence
  contactLogoBusy = true
  $('contact-logo-note').textContent = 'Preparing logo…'
  updateContactSave()
  try {
    const prepared = await window.QrImage.prepare(file)
    if (request !== contactLogoSequence) return
    contactLogo = prepared
    $('contact-logo-note').textContent = 'Logo ready. Save the card to publish it.'
    renderContactPreview()
  } catch (error) {
    if (request === contactLogoSequence) $('contact-logo-note').textContent = error.message || 'Could not open that image.'
  } finally {
    if (request === contactLogoSequence) {
      event.target.value = ''
      contactLogoBusy = false
      updateContactSave()
    }
  }
}
function openContactForm(link = null, { focus = true } = {}) {
  if (contactSaving) return
  contactLogoSequence++
  contactLogoBusy = false
  contactLogo = undefined
  editingCard = link?.contactCard ? link : null
  const form = $('contact-panel')
  form.reset()
  if (editingCard) {
    for (const key of ['name', 'company', 'title', 'phone', 'email', 'website']) {
      form.elements[key].value = editingCard.contactCard[key] || ''
    }
    form.elements.text.checked = editingCard.contactCard.text === true
  }
  for (const [key, value] of Object.entries(normalizeCardDesign(editingCard?.contactCard.design))) {
    form.elements[key].value = value
  }
  $('contact-logo-note').textContent = contactLogoHelp
  updateContactSave()
  renderContactPreview()
  $('contact-alias-field').hidden = Boolean(editingCard)
  $('contact-form-title').textContent = editingCard ? 'Edit digital business card' : 'Create a digital business card'
  $('contact-save').textContent = editingCard ? 'Save contact details' : 'Create business card'
  $('contact-status').textContent = ''
  setMode(cardsWorkspace && editingCard ? 'existing' : 'contact')
  if (focus) $('contact-name').focus()
}

function syncSavedCardEditor() {
  if (!cardsWorkspace || workspaceMode !== 'existing' || contactSaving) return
  if (!selected?.contactCard) {
    editingCard = null
    setMode('existing')
  } else if (editingCard?.slug !== selected.slug) {
    openContactForm(selected, { focus: false })
  }
}

async function saveContactCard(event) {
  event.preventDefault()
  const button = $('contact-save')
  if (button.disabled) return
  contactSaving = true
  updateContactSave()
  const status = $('contact-status')
  const target = editingCard
  const form = new FormData($('contact-panel'))
  const contactCard = Object.fromEntries(['name', 'company', 'title', 'phone', 'email', 'website']
    .map((key) => [key, String(form.get(key) || '').trim()]))
  contactCard.text = form.has('text')
  contactCard.design = readContactDesign($('contact-panel'))
  if (contactLogo !== undefined) contactCard.logo = contactLogo
  status.textContent = 'Saving business card…'
  try {
    const res = await fetch(target ? '/api/links/' + encodeURIComponent(target.slug) : '/api/links', {
      method: target ? 'PATCH' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ contactCard, ...(!target ? { alias: form.get('alias') } : {}) }),
    })
    const link = await res.json()
    if (!res.ok) throw new Error(link.error || 'Could not save this business card.')
    editingCard = null
    initialSelection = false
    selected = link
    links = [link, ...links.filter((item) => item.slug !== link.slug)]
    currentSearch = ''
    $('qr-search').value = ''
    setMode('existing')
    renderLinks()
    updatePreview()
    await fetchLinks()
    window.toast(target ? 'Business card updated' : 'Business card created')
  } catch (err) {
    status.textContent = err.message
  } finally {
    contactSaving = false
    updateContactSave()
    syncSavedCardEditor()
  }
}

function renderLinks() {
  const select = $('qr-link')
  select.replaceChildren(option(cardsWorkspace ? 'Choose a business card' : 'Choose a saved link', ''))
  for (const link of links) {
    const label = (link.contactCard && !cardsWorkspace ? 'Business card · ' : '') + (link.title ? link.title + ' · /' + link.slug : '/' + link.slug + ' · ' + link.url)
    select.append(option(canPrint(link) ? label : label + ' (' + link.status + ')', link.slug))
  }
  select.value = links.some((link) => link.slug === selected?.slug) ? selected.slug : ''
  select.disabled = !links.length
  $('qr-more').hidden = cursor === null
}

async function fetchLinks({ more = false } = {}) {
  const request = ++listSequence
  $('qr-more').disabled = true
  const params = new URLSearchParams({ ...linkType, limit: '30', q: currentSearch, cursor: String(more ? cursor : 0) })
  try {
    const res = await fetch('/api/links?' + params)
    if (!res.ok) throw new Error(cardsWorkspace ? 'Could not load your business cards. Try searching again.' : 'Could not load your links. Try searching again.')
    const page = await res.json()
    if (request !== listSequence) return
    const keepInitial = initialSelection && !more && !currentSearch && selected?.slug === initialSlug
    const entries = more ? links.concat(page.links) : keepInitial ? [selected, ...page.links] : page.links
    links = [...new Map(entries.map((link) => [link.slug, link])).values()]
    if (keepInitial) selected = links.find((link) => link.slug === initialSlug)
    cursor = page.nextCursor ?? null
    if (!more && !links.some((link) => link.slug === selected?.slug)) {
      selected = links.find(canPrint) || (cardsWorkspace ? links[0] : null) || null
      updatePreview()
    }
    const empty = cardsWorkspace ? 'No business cards yet. Choose New business card to get started.' : 'No saved links yet. Use Create a new link to get started.'
    $('qr-list-note').textContent = links.length ? '' : currentSearch ? (cardsWorkspace ? 'No business cards match that search.' : 'No links match that search.') : empty
    renderLinks()
  } catch (err) {
    if (request === listSequence) $('qr-list-note').textContent = err.message
  } finally {
    if (request === listSequence) $('qr-more').disabled = false
  }
}

function updateDomainNote() {
  const domain = domains.find((d) => d.domain === selectedDomain)
  if (domain?.live) {
    $('qr-domain-note').textContent = 'This QR will use ' + domain.domain + '. Keep that domain connected after printing.'
    return
  }
  const pending = domains.filter((d) => !d.live)
  $('qr-domain-note').textContent = pending.length
    ? pending.length + ' custom domain' + (pending.length === 1 ? ' is' : 's are') + ' not ready. Check Settings for DNS and HTTPS status.'
    : 'Use the Ashrt domain or connect a custom domain in Settings.'
}

async function fetchDomains() {
  const select = $('qr-domain')
  try {
    const res = await fetch('/api/domains')
    if (!res.ok) throw new Error()
    const data = await res.json()
    domains = data.domains || []
    const canonical = new URL(data.defaultBaseUrl).host
    const live = data.available ? domains.filter((d) => d.live) : []
    select.replaceChildren(option(canonical + ' (Ashrt)', 'canonical'))
    for (const d of live) select.append(option(d.domain + (d.isDefault ? ' (default)' : ''), d.domain))
    selectedDomain = (live.find((d) => d.isDefault) || live[0])?.domain || 'canonical'
    select.value = selectedDomain
    select.disabled = false
    updateDomainNote()
  } catch {
    select.replaceChildren(option('Ashrt default', 'canonical'))
    $('qr-domain-note').textContent = 'Could not load custom domains. The Ashrt domain is still available.'
  }
}

function updateActions() {
  for (const id of ['selected-png', 'selected-svg', 'selected-print']) {
    $(id).disabled = !ready || !canPrint(selected) || exportBusy || logoBusy
  }
}

async function makeQrRequest(size, download = false) {
  const next = entitled && style ? readControls() : null
  const params = { size: String(size), name: selected.slug }
  if (download) params.download = '1'
  if (next) Object.assign(params, {
    color: next.dark.replace('#', ''),
    bg: next.light === 'transparent' ? 'transparent' : next.light.replace('#', ''),
    style: next.style, eyes: next.eyeStyle, caption: next.caption, frame: next.frame ? '1' : '0',
  })
  const init = next ? {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ artwork: next.logo, placement: 'center' }),
  } : {}
  const res = await fetch(codeUrl(selected.slug, params), init)
  if (!res.ok) throw new Error(await QrImage.responseError(res))
  return { blob: await res.blob(), target: res.headers.get('X-Qr-Target') }
}

let statsSlug = null
let statsRequest = 0
const metricNumber = new Intl.NumberFormat()
const visitDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

async function updateCardDetails({ refresh = false } = {}) {
  const link = selected?.contactCard ? selected : null
  $('card-details').hidden = !link
  if (!link) {
    statsSlug = null
    statsRequest++
    return
  }
  const { slug, status, contactCard: card } = link
  $('card-details-name').textContent = card.name
  $('card-details-info').textContent = [
    card.company && card.company !== card.name ? card.company : '',
    card.title,
    '/' + slug,
    status[0].toUpperCase() + status.slice(1),
  ].filter(Boolean).join(' · ')
  $('card-full-analytics').href = '/link?' + new URLSearchParams({ slug })
  if (!refresh && statsSlug === slug) return
  statsSlug = slug
  const request = ++statsRequest
  $('card-stats-refresh').disabled = true
  $('card-stats').hidden = true
  $('card-stats-status').textContent = 'Loading card activity…'
  try {
    const res = await fetch('/api/links/' + encodeURIComponent(slug) + '/stats', { cache: 'no-store' })
    if (!res.ok) throw new Error('Could not load card activity. Try Refresh stats.')
    const summary = await res.json()
    if (request !== statsRequest) return
    const scans = summary.channels?.qr || 0
    const visits = summary.clicks || 0
    $('card-scans').textContent = metricNumber.format(scans)
    $('card-link-opens').textContent = metricNumber.format(Math.max(0, visits - scans))
    $('card-visits').textContent = metricNumber.format(visits)
    $('card-unique').textContent = metricNumber.format(summary.visitors || 0)
    $('card-stats-status').textContent = summary.lastClickAt
      ? 'Last visit ' + visitDate.format(new Date(summary.lastClickAt))
      : 'No visits recorded yet.'
    $('card-stats').hidden = false
  } catch {
    if (request === statsRequest) $('card-stats-status').textContent = 'Could not load card activity. Try Refresh stats.'
  } finally {
    if (request === statsRequest) $('card-stats-refresh').disabled = false
  }
}

async function updatePreview() {
  syncSavedCardEditor()
  void updateCardDetails()
  syncPrintCard(selected, selectedDomain, workspaceMode === 'existing' || Boolean(editingCard))
  const seq = ++previewSequence
  ready = false
  updateActions()
  $('preview-url').hidden = true
  $('qr-contact-actions').hidden = !selected?.contactCard
  if (selected?.contactCard) {
    $('contact-view').href = selected.url
    $('contact-view').hidden = selected.status !== 'active'
  } else {
    $('contact-view').hidden = true
  }
  $('preview').replaceChildren()
  if (!canPrint(selected)) {
    $('preview-note').textContent = selected
      ? 'This link is ' + selected.status + '. Choose an active or scheduled link.'
      : chooseCodeNote
    return
  }
  $('preview-note').textContent = 'Building preview…'
  try {
    const { blob, target } = await makeQrRequest(320)
    if (seq !== previewSequence) return
    const url = URL.createObjectURL(blob)
    const img = new Image()
    img.alt = 'QR code for /' + selected.slug
    img.src = url
    try { await img.decode() } finally { URL.revokeObjectURL(url) }
    if (seq !== previewSequence) return
    $('preview').replaceChildren(img)
    if (target) {
      $('preview-url').href = target
      $('preview-url').textContent = target
      $('preview-url').hidden = false
    }
    const scans = Number(selected.scans || 0)
    $('preview-note').textContent = selected.status === 'scheduled'
      ? 'Scheduled link. It will not redirect before its start time.'
      : scans ? scans.toLocaleString() + (scans === 1 ? ' scan recorded' : ' scans recorded') : 'No scans yet.'
    ready = true
  } catch (err) {
    if (seq === previewSequence) $('preview-note').textContent = err.message || 'Could not build the preview.'
  } finally {
    if (seq === previewSequence) updateActions()
  }
}

async function exportCode(format) {
  if (!ready || exportBusy) return
  const name = selected.slug
  const printWindow = format === 'print' ? window.open('', '_blank', 'width=460,height=620') : null
  if (format === 'print' && !printWindow) return window.toast('Allow pop-ups to print this QR code.')
  exportBusy = true
  updateActions()
  try {
    const { blob, target } = await makeQrRequest(1024, format !== 'print')
    if (printWindow) {
      const url = URL.createObjectURL(blob)
      const doc = printWindow.document
      doc.title = 'QR code'
      doc.body.style.cssText = 'margin:2rem;text-align:center;font:14px system-ui'
      const img = new printWindow.Image()
      img.alt = name
      img.style.cssText = 'display:block;margin:auto;max-width:100%;width:280px'
      img.src = url
      const caption = doc.createElement('p')
      caption.textContent = target || name
      doc.body.replaceChildren(img, caption)
      try { await img.decode(); printWindow.print() } finally { URL.revokeObjectURL(url) }
    } else {
      QrImage.download(format === 'png' ? await QrImage.pngFromSvg(blob) : blob, name + '.' + format)
    }
  } catch (err) {
    printWindow?.close()
    window.toast(err.message || 'Could not export the QR code.')
  } finally {
    exportBusy = false
    updateActions()
  }
}

async function createLink(event) {
  event.preventDefault()
  const button = $('qr-create')
  if (button.disabled) return
  button.disabled = true
  const status = $('qr-create-status')
  status.textContent = 'Saving link…'
  try {
    const res = await fetch('/api/links', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        url: $('qr-new-url').value.trim(), title: $('qr-new-title').value.trim(), alias: $('qr-new-alias').value.trim(),
      }),
    })
    const link = await res.json()
    if (!res.ok) throw new Error(link.error || 'Could not save this link.')
    $('new-panel').reset()
    status.textContent = ''
    initialSelection = false
    selected = link
    links = [link, ...links.filter((l) => l.slug !== link.slug)]
    currentSearch = ''
    $('qr-search').value = ''
    setMode('existing')
    renderLinks()
    updatePreview()
    await fetchLinks()
    window.toast('Link saved')
  } catch (err) {
    status.textContent = err.message
  } finally {
    button.disabled = false
  }
}

function fillControls() {
  $('fg').value = style.dark || '#0A0A0A'
  $('transparent').checked = style.light === 'transparent'
  $('bg').value = style.light === 'transparent' ? '#FFFFFF' : style.light || '#FFFFFF'
  $('bg').disabled = $('transparent').checked
  $('style').value = style.style || 'square'
  $('eyeStyle').value = style.eyeStyle || 'square'
  $('caption').value = style.caption || ''
  $('frame').checked = Boolean(style.frame)
  $('logo-clear').hidden = !style.logo
}

function readControls() {
  return {
    dark: $('fg').value,
    light: $('transparent').checked ? 'transparent' : $('bg').value,
    style: $('style').value,
    eyeStyle: $('eyeStyle').value,
    caption: $('caption').value.trim(),
    frame: $('frame').checked,
    logo: style.logo || null,
  }
}

let previewTimer
function schedulePreview() {
  ready = false
  updateActions()
  previewSequence++
  clearTimeout(previewTimer)
  previewTimer = setTimeout(updatePreview, 120)
}

async function save() {
  if (logoBusy) return
  const body = readControls()
  $('qr-err').textContent = ''
  $('save').disabled = true
  try {
    const res = await fetch('/api/qr/style', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...body, dark: body.dark.replace('#', ''), light: body.light === 'transparent' ? 'transparent' : body.light.replace('#', '') }),
    })
    const data = await res.json()
    if (!res.ok) {
      $('qr-err').textContent = data.error || 'Could not save'
      return
    }
    style = data.style
    fillControls()
    await updatePreview()
    window.toast('Style saved')
  } catch {
    $('qr-err').textContent = 'Network error. Try again.'
  } finally {
    $('save').disabled = logoBusy
  }
}

function wireEditor() {
  for (const id of ['fg', 'bg', 'style', 'eyeStyle', 'caption', 'frame', 'transparent']) {
    $(id).addEventListener('input', () => {
      $('bg').disabled = $('transparent').checked
      schedulePreview()
    })
  }
  $('save').addEventListener('click', save)
  $('logo-pick').addEventListener('click', () => $('logo-file').click())
  $('logo-clear').addEventListener('click', () => {
    style.logo = null
    $('logo-clear').hidden = true
    schedulePreview()
  })
  $('logo-file').addEventListener('change', async (e) => {
    const file = e.target.files?.[0]
    if (!file) return
    $('qr-err').textContent = ''
    logoBusy = true
    $('logo-pick').disabled = $('logo-clear').disabled = $('save').disabled = true
    updateActions()
    try {
      style.logo = await QrImage.prepare(file)
      $('logo-clear').hidden = false
      schedulePreview()
    } catch (err) {
      $('qr-err').textContent = err.message || 'Could not read that image.'
    } finally {
      e.target.value = ''
      logoBusy = false
      $('logo-pick').disabled = $('logo-clear').disabled = $('save').disabled = false
      updateActions()
    }
  })
}


;(async () => {
  const user = await window.shellReady
  if (!user) return
  syncPrintCard = mountPrintCard($('print-card-maker'), user.id)
  if (cardsWorkspace) {
    $('qr-search').placeholder = 'Name, company, or short code'
    $('qr-more').textContent = 'Load more business cards'
    $('preview-note').textContent = chooseCodeNote
    $('contact-preview-slot').append($('contact-look'))
    $('contact-preview-links').append($('contact-view'))
  }
  $('existing-mode').onclick = () => {
    if (contactSaving) return
    setMode('existing')
    syncSavedCardEditor()
  }
  $('new-mode').onclick = () => { setMode('new'); $('qr-new-url').focus() }
  $('new-panel').addEventListener('submit', createLink)
  $('contact-mode').onclick = () => openContactForm()
  $('contact-edit').onclick = () => {
    if (cardsWorkspace && editingCard?.slug === selected?.slug && workspaceMode === 'existing') {
      $('contact-name').focus()
    } else {
      openContactForm(selected)
    }
  }
  $('card-stats-refresh').onclick = () => updateCardDetails({ refresh: true })
  $('contact-panel').addEventListener('submit', saveContactCard)
  $('contact-panel').addEventListener('input', renderContactPreview)
  $('contact-logo-file').addEventListener('change', uploadContactLogo)
  $('contact-logo-remove').onclick = () => {
    contactLogoSequence++
    contactLogoBusy = false
    contactLogo = null
    $('contact-logo-file').value = ''
    $('contact-logo-note').textContent = 'The card will show initials after you save.'
    updateContactSave()
    renderContactPreview()
  }
  $('contact-accent-reset').onclick = () => {
    $('contact-panel').elements.accent.value = DEFAULT_CARD_ACCENT
    renderContactPreview()
  }
  $('qr-search-form').addEventListener('submit', (event) => {
    event.preventDefault()
    initialSelection = false
    currentSearch = $('qr-search').value.trim()
    fetchLinks()
  })
  $('qr-more').onclick = () => fetchLinks({ more: true })
  $('qr-link').onchange = () => {
    initialSelection = false
    selected = links.find((link) => link.slug === $('qr-link').value) || null
    updatePreview()
  }
  $('qr-domain').onchange = () => {
    selectedDomain = $('qr-domain').value
    updateDomainNote()
    updatePreview()
  }
  for (const format of ['png', 'svg', 'print']) $('selected-' + format).onclick = () => exportCode(format)

  await Promise.all([fetchDomains(), (async () => {
    try {
      const res = await fetch('/api/qr/style')
      if (!res.ok) throw new Error()
      const data = await res.json()
      style = data.style
      entitled = data.entitled
      $('pro-banner').hidden = entitled
      $('editor').hidden = !entitled
      if (entitled) { fillControls(); wireEditor() }
    } catch {
      window.toast('Could not load your saved QR style.')
    }
  })()])
  if (initialSlug) {
    try {
      const res = await fetch('/api/links?' + new URLSearchParams({ ...linkType, slug: initialSlug, limit: '1' }))
      if (res.ok) selected = (await res.json()).links[0] || null
    } catch { /* regular picker can still load */ }
  }
  await fetchLinks()
  if (initialSelection && selected?.slug === initialSlug) {
    updatePreview()
    if (!cardsWorkspace && new URLSearchParams(window.location.search).get('edit') === 'contact' && selected.contactCard) openContactForm(selected)
  }
})()
