const WIDTH = 1125, HEIGHT = 675
const TEMPLATES = Object.freeze({
  classic: { background: '#fffdf6', panel: '#103d31' },
  split: { background: '#fffdf6', panel: '#103d31' },
  minimal: { background: '#ffffff', panel: '#24463c' },
  editorial: { background: '#f5ebdb', panel: '#775030' },
  midnight: { background: '#172234', panel: '#78b4c2' },
  band: { background: '#fff5e6', panel: '#b84329' },
})
const PALETTES = Object.freeze({
  forest: { background: '#fffdf6', panel: '#103d31' },
  mono: { background: '#ffffff', panel: '#202124' },
  sand: { background: '#f5ebdb', panel: '#775030' },
  navy: { background: '#172234', panel: '#78b4c2' },
  terracotta: { background: '#fff5e6', panel: '#b84329' },
})
const chooseTemplate = value => typeof value === 'string' && Object.hasOwn(TEMPLATES, value) ? value : 'classic'

const clean = (value, length) => typeof value === 'string' ? [...value.trim()].slice(0, length).join('') : ''
const shade = value => typeof value === 'string' && /^#[a-f\d]{6}$/i.test(value) ? value : '#fffdf6'

function ink(color) {
  const c = [1, 3, 5].map(i => {
    const x = parseInt(color.slice(i, i + 2), 16) / 255
    return x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4
  })
  return c[0] * .2126 + c[1] * .7152 + c[2] * .0722 > .179 ? '#000000' : '#ffffff'
}

function textLines(ctx, value, width) {
  const lines = []
  let line = ''
  for (const word of value.split(/\s+/).filter(Boolean)) {
    if (line && ctx.measureText(line + ' ' + word).width > width) {
      lines.push(line)
      line = ''
    }
    if (ctx.measureText(word).width > width) {
      if (line) { lines.push(line); line = '' }
      for (const ch of word) {
        if (ctx.measureText(line + ch).width > width) { lines.push(line); line = '' }
        line += ch
      }
    } else line = line ? line + ' ' + word : word
  }
  if (line) lines.push(line)
  return lines
}

function textBlock(ctx, {value, x, y, width, size, min, maxLines, weight, lineHeight, family = 'system-ui, sans-serif'}) {
  for (let px = size; px >= min; px--) {
    ctx.font = weight + ' ' + px + 'px ' + family
    const lines = textLines(ctx, value, width)
    if (lines.length > maxLines) continue
    lines.forEach((line, i) => ctx.fillText(line, x, y + i * lineHeight))
    return true
  }
  return false
}

function paint(canvas, data, code, logo) {
  canvas.width = WIDTH
  canvas.height = HEIGHT
  const ctx = canvas.getContext('2d', { alpha: false })
  ctx.fillStyle = shade(data.background)
  ctx.fillRect(0, 0, WIDTH, HEIGHT)
  const reverse = data.layout === 'qr-left'
  const x = reverse ? 461 : 100
  const qrX = reverse ? 102 : 745
  const panel = shade(data.panelColor)
  const template = chooseTemplate(data.template)
  const isBand = template === 'band'
  const isEditorial = template === 'editorial'
  const isMinimal = template === 'minimal'
  const isMidnight = template === 'midnight'
  if (template === 'split') {
    ctx.fillStyle = panel
    if (reverse) ctx.fillRect(0, 0, 431, HEIGHT)
    else ctx.fillRect(685, 0, WIDTH - 685, HEIGHT)
  }
  if (isBand) {
    ctx.fillStyle = panel
    ctx.fillRect(0, 495, WIDTH, HEIGHT - 495)
  }
  if (isEditorial || isMinimal) {
    ctx.fillStyle = panel
    ctx.fillRect(x, 397, isEditorial ? 155 : 88, isEditorial ? 3 : 2)
  }
  if (isMidnight) {
    ctx.fillStyle = panel
    const edgeX = reverse ? 970 : 105
    ctx.fillRect(edgeX, 84, 50, 4)
  }
  if (logo) {
    const scale = Math.min(244 / logo.naturalWidth, 122 / logo.naturalHeight)
    const w = logo.naturalWidth * scale
    const h = logo.naturalHeight * scale
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(x, 106, w + 24, h + 24)
    ctx.drawImage(logo, x + 12, 118, w, h)
  }
  // Fixed box, high contrast and a quiet zone baked into the QR from the server.
  ctx.fillStyle = '#fff'
  ctx.fillRect(qrX, 185, 279, 279)
  if (code) {
    ctx.imageSmoothingEnabled = false
    ctx.drawImage(code, qrX, 185, 279, 279)
    ctx.imageSmoothingEnabled = true
  }
  ctx.fillStyle = ink(shade(data.background))
  if (data.caption) {
    ctx.font = '600 32px system-ui, sans-serif'
    ctx.textAlign = 'center'
    ctx.fillStyle = ink(template === 'split' || isBand ? panel : shade(data.background))
    ctx.fillText('Scan to connect', qrX + 139.5, isBand ? 545 : 516)
    ctx.textAlign = 'start'
  }
  ctx.fillStyle = ink(shade(data.background))
  const width = template === 'split' ? (reverse ? 563 : 545) : (reverse ? 565 : 580)
  const family = isEditorial ? 'Georgia, serif' : undefined
  const nameFits = textBlock(ctx, {value:data.name || 'Your name',x,y:logo ? 315 : 226,width,size:isMinimal ? 61 : isEditorial ? 76 : 69,min:42,maxLines:2,weight:isEditorial ? 500 : 700,lineHeight:63,family})
  const descriptionFits = textBlock(ctx, {value:data.description,x,y:logo || isEditorial || isMinimal ? 443 : 373,width,size:isBand ? 37 : 40,min:32,maxLines:2,weight:400,lineHeight:isBand ? 40 : 43})
  if (isBand) ctx.fillStyle = ink(panel)
  return [
    nameFits, descriptionFits,
    textBlock(ctx, {value:data.phone,x,y:data.website ? 535 : 548,width,size:40,min:31,maxLines:1,weight:650,lineHeight:43}),
    textBlock(ctx, {value:data.website,x,y:data.phone ? 581 : 548,width,size:39,min:29,maxLines:1,weight:650,lineHeight:43}),
  ].every(Boolean)
}

function paintBack(canvas, data) {
  canvas.width = WIDTH
  canvas.height = HEIGHT
  const ctx = canvas.getContext('2d', { alpha: false })
  ctx.fillStyle = shade(data.panelColor)
  ctx.fillRect(0, 0, WIDTH, HEIGHT)
  ctx.fillStyle = ink(shade(data.panelColor))
  const title = data.backTitle || data.name || 'Your name'
  const editorial = data.template === 'editorial'
  const head = textBlock(ctx, {value:title,x:100,y:170,width:920,size:63,min:45,maxLines:2,weight:editorial ? 500 : 700,lineHeight:65,family:editorial ? 'Georgia, serif' : undefined})
  if (data.backText) {
    ctx.globalAlpha = .55
    ctx.fillRect(100, 266, 920, 2)
    ctx.globalAlpha = 1
  }
  return textBlock(ctx, {value:data.backText,x:100,y:328,width:920,size:39,min:32,maxLines:6,weight:400,lineHeight:45}) && head
}

async function compressPrintPixels(pixels) {
  const rgb = new Uint8Array(WIDTH * HEIGHT * 3)
  for (let i = 0, j = 0; i < pixels.length; i += 4) {
    rgb[j++] = pixels[i]; rgb[j++] = pixels[i + 1]; rgb[j++] = pixels[i + 2]
  }
  return new Uint8Array(await new Response(new Blob([rgb]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer())
}

/** Full bleed 270 × 162 pt, with a 252 × 144 pt trim box. RGB artwork at 300 ppi. */
export async function makePrintPdf(pixels, backPixels) {
  const images = await Promise.all((backPixels ? [pixels, backPixels] : [pixels]).map(compressPrintPixels))
  const enc = new TextEncoder(), parts = []
  let length = 0
  const add = item => { const part = typeof item === 'string' ? enc.encode(item) : item; parts.push(part); length += part.length }
  add('%PDF-1.4\n')
  const offsets = [0]
  function object(n, ...chunks) {
    offsets[n] = length
    add(n+' 0 obj\n'); chunks.forEach(add); add('\nendobj\n')
  }
  object(1, '<< /Type /Catalog /Pages 2 0 R >>')
  object(2, '<< /Type /Pages /Kids ['+images.map((_, i) => (3+i*3)+' 0 R').join(' ')+'] /Count '+images.length+' >>')
  images.forEach((compressed, i) => {
    const page = 3 + i * 3, image = page + 1, stream = page + 2
    object(page, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 270 162] /BleedBox [0 0 270 162] /TrimBox [9 9 261 153] /Resources << /XObject << /Art '+image+' 0 R >> >> /Contents '+stream+' 0 R >>')
    object(image, '<< /Type /XObject /Subtype /Image /Width '+WIDTH+' /Height '+HEIGHT+' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /Length '+compressed.length+' >>\nstream\n', compressed, '\nendstream')
    const ops = 'q\n270 0 0 162 0 0 cm\n/Art Do\nQ\n'
    object(stream, '<< /Length '+ops.length+' >>\nstream\n'+ops+'endstream')
  })
  const xref = length
  add('xref\n0 '+offsets.length+'\n0000000000 65535 f \n')
  for (const n of offsets.slice(1)) add(String(n).padStart(10,'0')+' 00000 n \n')
  add('trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n')
  return new Blob(parts, {type:'application/pdf'})
}

async function loadImage(src) {
  const image = new Image()
  image.src = src
  await image.decode()
  return image
}

async function getQr(slug, domain, artwork, download = false) {
  const params = new URLSearchParams({slug, domain, size: '558', format: artwork ? 'svg' : 'png', print_card: '1'})
  if (download) params.set('download', '1')
  const request = artwork ? {
    method: 'POST', headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({ artwork, placement: 'center' }),
  } : undefined
  const res = await fetch('/api/qr?' + params, request)
  if (!res.ok) throw new Error(await window.QrImage.responseError(res))
  const target = res.headers.get('X-Qr-Target')
  const url = URL.createObjectURL(await res.blob())
  try { return { image: await loadImage(url), target } } finally { URL.revokeObjectURL(url) }
}

export function mountPrintCard(root, userId) {
  const button = document.getElementById('print-card-open')
  const form = root.querySelector('form')
  const canvas = root.querySelector('#print-card-front')
  const backCanvas = root.querySelector('#print-card-back')
  const backPreview = root.querySelector('#print-card-back-preview')
  const backFields = root.querySelector('#print-back-fields')
  const panelPicker = root.querySelector('#print-panel-color')
  const templateButtons = Array.from(root.querySelectorAll('[data-print-template]'))
  const paletteButtons = Array.from(root.querySelectorAll('[data-print-palette]'))
  const note = root.querySelector('[role=status]')
  const target = root.querySelector('[data-target]')
  const download = form.querySelector('button[type=submit]')
  let selection, domain, draft, logo, logoArtwork, code, codeArtwork, readId = 0, uploadId = 0, busy = false, uploading = false, fits = false, key
  const local = () => { try { localStorage.setItem(key, JSON.stringify(draft)) } catch {} }
  const available = link => Boolean(link?.contactCard && ['active', 'scheduled'].includes(link.status))
  function render() {
    if (!draft || root.hidden) return
    const frontFits = paint(canvas, draft, code, draft.hideLogo ? null : logo)
    const backFits = !draft.twoSided || paintBack(backCanvas, draft)
    fits = frontFits && backFits
    backPreview.hidden = backFields.hidden = !draft.twoSided
    panelPicker.hidden = draft.template === 'classic' && !draft.twoSided
    for (const card of templateButtons) card.setAttribute('aria-pressed', String(card.dataset.printTemplate === draft.template))
    for (const button of paletteButtons) {
      const palette = PALETTES[button.dataset.printPalette]
      button.setAttribute('aria-pressed', String(palette.background === draft.background && palette.panel === draft.panelColor))
    }
    download.disabled = busy || uploading || !code || !draft.name || !fits || (draft.qrLogo && (!logoArtwork || codeArtwork !== logoArtwork))
    form.elements.resetLogo.disabled = uploading || draft.logo === 'default'
    if (!fits) note.textContent = 'Shorten the text to fit inside the print margins.'
    else if (draft.qrLogo && !uploading && !logoArtwork && !note.textContent.startsWith('Could not')) note.textContent = 'Upload a logo or turn off the QR logo option before downloading.'
    else if (note.textContent.startsWith('Shorten the text') || note.textContent.startsWith('Upload a logo')) note.textContent = ''
  }
  function loadDraft(link) {
    const c = link.contactCard
    key = 'ashrt-print-card:' + userId + ':' + link.slug
    let saved = {}
    try { saved = JSON.parse(localStorage.getItem(key)) || {} } catch {}
    const template = chooseTemplate(saved.template)
    const preset = TEMPLATES[template]
    draft = {
      name: clean(saved.name ?? c.name, 64), description: clean(saved.description ?? (c.title || c.design?.bio), 78),
      phone: clean(saved.phone ?? c.phone, 42), website: clean(saved.website ?? c.website, 54), background: shade(saved.background || preset.background),
      template,
      panelColor: shade(saved.panelColor || preset.panel), twoSided: saved.twoSided === true,
      backTitle: clean(saved.backTitle, 60), backText: clean(saved.backText, 300),
      qrLogo: saved.qrLogo === true, hideLogo: saved.hideLogo === true || saved.logo === 'none',
      layout: saved.layout === 'qr-left' ? 'qr-left' : 'qr-right', caption: saved.caption !== false,
      logo: typeof saved.logo === 'string' && /^data:image\/(png|jpeg|webp);base64,/.test(saved.logo) && saved.logo.length <= 49152
        ? saved.logo : 'default',
    }
    for (const name of ['name','description','phone','website','background','layout','template','panelColor','backTitle','backText']) form.elements[name].value = draft[name]
    form.elements.caption.checked = draft.caption
    form.elements.hideLogo.checked = draft.hideLogo
    form.elements.qrLogo.checked = draft.qrLogo
    form.elements.twoSided.checked = draft.twoSided
    form.elements.logoFile.value = ''
  }
  async function loadLogo() {
    const id = ++uploadId
    const source = draft.logo === 'default' ? (selection.contactCard.hasLogo ? '/card/' + encodeURIComponent(selection.slug) + '/logo' : '') : draft.logo
    logo = logoArtwork = null
    uploading = Boolean(source)
    render()
    try {
      if (source) {
        const [image, artwork] = await Promise.all([
          loadImage(source),
          draft.logo !== 'default' ? source : (async () => {
            const res = await fetch(source, { cache: 'no-store' })
            if (!res.ok) throw new Error('Logo not found')
            return window.QrImage.prepare(await res.blob())
          })(),
        ])
        if (id === uploadId) { logo = image; logoArtwork = artwork }
      }
    } catch {
      if (id === uploadId) note.textContent = 'Could not load the logo. Try uploading it again.'
    } finally {
      if (id === uploadId) {
        uploading = false
        if (draft.qrLogo) void loadQr()
        render()
      }
    }
  }
  async function loadQr() {
    const id = ++readId
    const artwork = draft.qrLogo ? logoArtwork : null
    code = null
    codeArtwork = null
    target.textContent = ''
    note.textContent = 'Preparing the print QR code…'
    render()
    try {
      const next = await getQr(selection.slug, domain, artwork)
      if (readId !== id) return
      code = next.image
      codeArtwork = artwork
      target.textContent = next.target ? 'QR destination: ' + next.target : ''
      note.textContent = ''
    } catch (error) {
      if (readId === id) note.textContent = error.message || 'Could not load the QR code.'
    } finally {
      if (readId === id) render()
    }
  }
  function close() {
    root.hidden = true
    button.setAttribute('aria-expanded','false')
    readId++; uploadId++
    code = codeArtwork = null
    uploading = false
  }
  button.onclick = () => {
    if (root.hidden && available(selection)) {
      root.hidden = false
      button.setAttribute('aria-expanded','true')
      loadDraft(selection)
      void loadLogo()
      if (!draft.qrLogo) void loadQr()
      root.querySelector('h2').focus()
    } else close()
  }
  function applyTemplate(value) {
    const next = chooseTemplate(value)
    if (next === draft.template) return
    draft.template = next
    form.elements.template.value = next
    applyPalette(TEMPLATES[next])
  }
  function applyPalette(palette) {
    draft.background = form.elements.background.value = palette.background
    draft.panelColor = form.elements.panelColor.value = palette.panel
    local()
    render()
  }
  for (const button of templateButtons) {
    button.onclick = () => { if (draft) applyTemplate(button.dataset.printTemplate) }
  }
  for (const button of paletteButtons) {
    button.onclick = () => { if (draft) applyPalette(PALETTES[button.dataset.printPalette]) }
  }
  form.oninput = event => {
    if (!draft || event.target === form.elements.logoFile) return
    for (const [name, limit] of [['name',64],['description',78],['phone',42],['website',54],['backTitle',60],['backText',300]]) {
      draft[name] = clean(form.elements[name].value, limit)
    }
    draft.background = shade(form.elements.background.value)
    draft.panelColor = shade(form.elements.panelColor.value)
    draft.layout = form.elements.layout.value
    draft.caption = form.elements.caption.checked
    draft.hideLogo = form.elements.hideLogo.checked
    draft.twoSided = form.elements.twoSided.checked
    if (draft.qrLogo !== form.elements.qrLogo.checked) {
      draft.qrLogo = form.elements.qrLogo.checked
      void loadQr()
    }
    local()
    render()
  }
  form.elements.resetLogo.onclick = () => {
    draft.logo = 'default'
    draft.hideLogo = false
    form.elements.hideLogo.checked = false
    local()
    void loadLogo()
  }
  form.elements.logoFile.onchange = async () => {
    const file = form.elements.logoFile.files[0]
    if (!file) return
    const id = ++uploadId
    uploading = true
    note.textContent = ''
    render()
    try {
      const prepared = await window.QrImage.prepare(file)
      if (id !== uploadId) return
      draft.logo = prepared
      draft.hideLogo = false
      form.elements.hideLogo.checked = false
      local()
      void loadLogo()
    } catch (error) {
      if (id === uploadId) { uploading = false; note.textContent = error.message; render() }
    } finally {
      form.elements.logoFile.value = ''
    }
  }
  form.onsubmit = async event => {
    event.preventDefault()
    if (download.disabled || !available(selection)) return
    const slug = selection.slug
    const pickedDomain = domain
    const artwork = codeArtwork
    const backSnapshot = draft.twoSided ? backCanvas.getContext('2d').getImageData(0, 0, WIDTH, HEIGHT).data : null
    const snapshot = canvas.getContext('2d').getImageData(0, 0, WIDTH, HEIGHT).data
    busy = true
    render()
    note.textContent = 'Building the print PDF…'
    try {
      const pdf = await makePrintPdf(snapshot, backSnapshot)
      await getQr(slug, pickedDomain, artwork, true)
      window.QrImage.download(pdf, slug + '-business-card.pdf')
      note.textContent = 'PDF downloaded. Ask your printer for a proof before ordering.'
    } catch (error) {
      note.textContent = error.message || 'Could not export the print PDF.'
    } finally {
      busy = false
      render()
    }
  }

  return (link, nextDomain, show = true) => {
    const changed = selection?.slug !== link?.slug
    const domainChanged = domain !== nextDomain
    selection = link
    domain = nextDomain
    button.hidden = !show || !available(link)
    if (button.hidden || changed) close()
    else if (domainChanged && !root.hidden) void loadQr()
  }
}
