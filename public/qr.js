import { mountPrintCard } from './print-card.js?v=6'
import { CARD_BLOCKS, CARD_THEME_BACKGROUNDS, DEFAULT_CARD_ACCENT, cardAccentInk, cardBlockOrder, cardInitials, normalizeCardDesign } from './contact-design.js?v=4'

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
let customBackground = false
let contactPositions = []
let arranging = false

function readContactDesign(form) {
  const fields = Object.fromEntries(['theme', 'layout', 'accent', 'bio'].map((key) => [key, form.elements[key].value]))
  return normalizeCardDesign({ ...fields, background: customBackground ? form.elements.background.value : null, positions: contactPositions })
}

function renderContactPreview() {
  const form = $('contact-panel')
  const value = (key) => form.elements[key].value.trim()
  const design = readContactDesign(form)
  const name = value('name') || 'Your name'
  const shownLogo = contactLogo === undefined && editingCard?.contactCard.hasLogo
    ? '/card/' + encodeURIComponent(editingCard.slug) + '/logo'
    : contactLogo
  const surface = $('contact-preview')
  surface.dataset.cardTheme = design.theme
  if (design.background) {
    const text = cardAccentInk(design.background)
    surface.dataset.customCardBackground = text === '#ffffff' ? 'dark' : 'light'
    surface.style.setProperty('--card-custom-bg', design.background)
    surface.style.setProperty('--card-custom-ink', text)
  } else {
    delete surface.dataset.customCardBackground
    surface.style.removeProperty('--card-custom-bg')
    surface.style.removeProperty('--card-custom-ink')
  }
  $('contact-background-reset').disabled = !customBackground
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
    $(id).parentElement.hidden = !text
  }
  const labels = [value('phone') && 'Call', value('phone') && form.elements.text.checked && 'Text',
    value('email') && 'Email', value('website') && 'Visit Website'].filter(Boolean)
  const actions = $('contact-preview-actions')
  actions.parentElement.hidden = !labels.length
  actions.replaceChildren(...labels.map((label) => {
    const item = document.createElement('span')
    item.textContent = label
    return item
  }))
  renderCardPositions(design)
}

function renderCardPositions(design) {
  const card = $('contact-preview-card')
  const nodes = new Map(Array.from(card.children, node => [node.dataset.cardBlock, node]))
  const ordered = cardBlockOrder(design)
  ordered.forEach(({ id, align }, index) => {
    const block = nodes.get(id)
    if (align) block.dataset.cardAlign = align
    else delete block.dataset.cardAlign
    if (card.children[index] !== block) card.insertBefore(block, card.children[index])
    const control = block.querySelector('select')
    if (control) control.value = align || ''
  })
  const visible = Array.from(card.children).filter(node => !node.hidden)
  visible.forEach((node, i) => {
    if (!node.querySelector('[data-move-up]')) return
    node.querySelector('[data-move-up]').disabled = i === 0
    node.querySelector('[data-move-down]').disabled = i === visible.length - 1
  })
  card.classList.toggle('arranging-card', arranging)
  $('card-arrange').setAttribute('aria-pressed', String(arranging))
  $('card-arrange').textContent = arranging ? 'Done arranging' : 'Arrange sections'
  $('card-arrange-help').hidden = !arranging
  $('card-arrange-reset').hidden = !design.positions
}

function moveCardBlock(block, reference, below, align) {
  const positions = cardBlockOrder(readContactDesign($('contact-panel'))).map(x => ({ ...x }))
  const index = positions.findIndex(p => p.id === block.dataset.cardBlock)
  const focus = document.activeElement
  const [item] = positions.splice(index, 1)
  if (align) item.align = align
  const target = reference ? positions.findIndex(p => p.id === reference.dataset.cardBlock) : -1
  positions.splice(target < 0 ? index : target + Number(below), 0, item)
  contactPositions = positions
  renderContactPreview()
  if (block.contains(focus)) {
    const nextFocus = focus.disabled ? block.querySelector('[data-drag-handle]') : focus
    nextFocus.focus({ preventScroll: true })
  }
}

function wireCardArrangement() {
  const card = $('contact-preview-card')
  for (const block of card.children) {
    const label = CARD_BLOCKS[block.dataset.cardBlock]
    const toolbar = document.createElement('div')
    toolbar.className = 'card-block-toolbar'
    toolbar.innerHTML = `<button type="button" data-drag-handle aria-label="Drag ${label}">Move ${label}</button>
      <button type="button" data-move-up aria-label="Move ${label} up">↑</button>
      <button type="button" data-move-down aria-label="Move ${label} down">↓</button>
      <select aria-label="Align ${label}"><option value="">Card layout</option><option value="left">Left</option><option value="center">Center</option><option value="right">Right</option></select>`
    block.prepend(toolbar)
    const handle = toolbar.querySelector('[data-drag-handle]')
    const aligner = toolbar.querySelector('select')
    aligner.onchange = () => {
      const positions = cardBlockOrder(readContactDesign($('contact-panel')))
      contactPositions = positions.map(p => p.id === block.dataset.cardBlock
        ? { id: p.id, ...(aligner.value ? { align: aligner.value } : {}) } : p)
      renderContactPreview()
    }
    for (const [selector, down] of [['[data-move-up]',false],['[data-move-down]',true]]) {
      toolbar.querySelector(selector).onclick = () => {
        const visible = Array.from(card.children).filter(node => !node.hidden)
        const target = visible[visible.indexOf(block) + (down ? 1 : -1)]
        if (target) moveCardBlock(block, target, down)
      }
    }
    let drag = null
    const clear = () => {
      drag?.target?.classList.remove('card-drop-before','card-drop-after')
      block.classList.remove('card-block-dragging')
      drag = null
    }
    handle.onpointerdown = e => {
      if (!arranging || !e.isPrimary || e.button !== 0) return
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY, target: null, moved: false }
      handle.setPointerCapture(e.pointerId)
    }
    handle.onpointermove = e => {
      if (!drag || e.pointerId !== drag.id) return
      if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 5) return
      drag.moved = true
      block.classList.add('card-block-dragging')
      drag.target?.classList.remove('card-drop-before','card-drop-after')
      const visible = Array.from(card.children).filter(node => node !== block && !node.hidden)
      const best = visible.reduce((pick, node) => {
        const rect = node.getBoundingClientRect(), distance = Math.abs(e.clientY - (rect.top + rect.height / 2))
        return !pick || distance < pick.distance ? { node, rect, distance } : pick
      }, null)
      const own = block.getBoundingClientRect()
      if (e.clientY > own.top && e.clientY < own.bottom) drag.target = null
      else drag.target = best?.node || null
      drag.below = best ? e.clientY > best.rect.top + best.rect.height / 2 : false
      drag.target?.classList.add(drag.below ? 'card-drop-after' : 'card-drop-before')
    }
    handle.onpointerup = e => {
      if (!drag || e.pointerId !== drag.id) return
      const { moved, target, below } = drag
      clear()
      if (!moved) return
      const { left, width } = card.getBoundingClientRect()
      const ratio = (e.clientX - left) / width
      moveCardBlock(block, target, below, ratio < 1 / 3 ? 'left' : ratio > 2 / 3 ? 'right' : 'center')
    }
    handle.onpointercancel = clear
    handle.onlostpointercapture = clear
  }
  $('card-arrange').onclick = () => { arranging = !arranging; renderContactPreview() }
  $('card-arrange-reset').onclick = () => { contactPositions = []; renderContactPreview(); $('card-arrange').focus() }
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
  const { theme, layout, accent, bio, background, positions } = normalizeCardDesign(editingCard?.contactCard.design)
  for (const [key, value] of Object.entries({ theme, layout, accent, bio })) form.elements[key].value = value
  customBackground = Boolean(background)
  form.elements.background.value = background || CARD_THEME_BACKGROUNDS[theme]
  contactPositions = positions || []
  arranging = false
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
  wireCardArrangement()
  $('contact-panel').addEventListener('input', event => {
    if (event.target.closest('.card-block-toolbar')) return
    const form = $('contact-panel')
    if (event.target === form.elements.background) customBackground = true
    if (!customBackground && event.target === form.elements.theme) form.elements.background.value = CARD_THEME_BACKGROUNDS[form.elements.theme.value]
    renderContactPreview()
  })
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
  $('contact-background-reset').onclick = () => {
    const form = $('contact-panel')
    customBackground = false
    form.elements.background.value = CARD_THEME_BACKGROUNDS[form.elements.theme.value]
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
