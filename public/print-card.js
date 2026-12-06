const WIDTH = 1125, HEIGHT = 675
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

function textBlock(ctx, {value, x, y, width, size, min, maxLines, weight, lineHeight}) {
  for (let px = size; px >= min; px--) {
    ctx.font = weight + ' ' + px + 'px system-ui, sans-serif'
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
    ctx.fillText('Scan to connect', qrX + 139.5, 516)
    ctx.textAlign = 'start'
  }
  const width = reverse ? 565 : 580
  return [
    textBlock(ctx, {value:data.name || 'Your name',x,y:logo ? 315 : 226,width,size:69,min:42,maxLines:2,weight:700,lineHeight:63}),
    textBlock(ctx, {value:data.description,x,y:logo ? 433 : 373,width,size:40,min:34,maxLines:2,weight:400,lineHeight:43}),
    textBlock(ctx, {value:data.phone,x,y:548,width,size:42,min:34,maxLines:1,weight:650,lineHeight:43}),
  ].every(Boolean)
}

/** Full bleed 270 × 162 pt, with a 252 × 144 pt trim box. RGB artwork at 300 ppi. */
export async function makePrintPdf(pixels) {
  const rgb = new Uint8Array(WIDTH * HEIGHT * 3)
  for (let i = 0, j = 0; i < pixels.length; i += 4) {
    rgb[j++] = pixels[i]; rgb[j++] = pixels[i + 1]; rgb[j++] = pixels[i + 2]
  }
  const compressed = new Uint8Array(await new Response(new Blob([rgb]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer())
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
  object(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>')
  object(3, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 270 162] /BleedBox [0 0 270 162] /TrimBox [9 9 261 153] /Resources << /XObject << /Art 4 0 R >> >> /Contents 5 0 R >>')
  object(4, '<< /Type /XObject /Subtype /Image /Width '+WIDTH+' /Height '+HEIGHT+' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /Length '+compressed.length+' >>\nstream\n', compressed, '\nendstream')
  const ops = 'q\n270 0 0 162 0 0 cm\n/Art Do\nQ\n'
  object(5, '<< /Length '+ops.length+' >>\nstream\n'+ops+'endstream')
  const xref = length
  add('xref\n0 6\n0000000000 65535 f \n')
  for (const n of offsets.slice(1)) add(String(n).padStart(10,'0')+' 00000 n \n')
  add('trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n')
  return new Blob(parts, {type:'application/pdf'})
}

async function loadImage(src) {
  const image = new Image()
  image.src = src
  await image.decode()
  return image
}

async function getQr(slug, domain, download = false) {
  const params = new URLSearchParams({slug, domain, size: '558', format: 'png', print_card: '1'})
  if (download) params.set('download', '1')
  const res = await fetch('/api/qr?' + params)
  if (!res.ok) throw new Error(await window.QrImage.responseError(res))
  const target = res.headers.get('X-Qr-Target')
  const url = URL.createObjectURL(await res.blob())
  try { return { image: await loadImage(url), target } } finally { URL.revokeObjectURL(url) }
}

export function mountPrintCard(root, userId) {
  const button = document.getElementById('print-card-open')
  const form = root.querySelector('form')
  const canvas = root.querySelector('canvas')
  const note = root.querySelector('[role=status]')
  const target = root.querySelector('[data-target]')
  const download = form.querySelector('button[type=submit]')
  let selection, domain, draft, logo, code, readId = 0, uploadId = 0, busy = false, uploading = false, fits = false, key
  const local = () => { try { localStorage.setItem(key, JSON.stringify(draft)) } catch {} }
  const available = link => Boolean(link?.contactCard && ['active', 'scheduled'].includes(link.status))
  function render() {
    if (!draft || root.hidden) return
    fits = paint(canvas, draft, code, logo)
    download.disabled = busy || uploading || !code || !draft.name || !fits
    form.elements.resetLogo.disabled = uploading || draft.logo === 'default'
    if (!fits) note.textContent = 'Shorten the text to fit inside the print margins.'
    else if (note.textContent.startsWith('Shorten the text')) note.textContent = ''
  }
  function loadDraft(link) {
    const c = link.contactCard
    key = 'ashrt-print-card:' + userId + ':' + link.slug
    let saved = {}
    try { saved = JSON.parse(localStorage.getItem(key)) || {} } catch {}
    draft = {
      name: clean(saved.name ?? c.name, 64), description: clean(saved.description ?? (c.title || c.design?.bio), 78),
      phone: clean(saved.phone ?? c.phone, 42), background: shade(saved.background),
      layout: saved.layout === 'qr-left' ? 'qr-left' : 'qr-right', caption: saved.caption !== false,
      logo: typeof saved.logo === 'string' && /^data:image\/(png|jpeg|webp);base64,/.test(saved.logo) && saved.logo.length <= 49152
        ? saved.logo : saved.logo === 'none' ? 'none' : 'default',
    }
    for (const name of ['name','description','phone','background','layout']) form.elements[name].value = draft[name]
    form.elements.caption.checked = draft.caption
    form.elements.hideLogo.checked = draft.logo === 'none'
    form.elements.logoFile.value = ''
  }
  async function loadLogo() {
    const id = ++uploadId
    const source = draft.logo === 'default' ? (selection.contactCard.hasLogo ? '/card/' + encodeURIComponent(selection.slug) + '/logo' : '') : draft.logo === 'none' ? '' : draft.logo
    logo = null
    uploading = Boolean(source)
    render()
    try {
      if (source) {
        const next = await loadImage(source)
        if (id === uploadId) logo = next
      }
    } catch {
      if (id === uploadId) note.textContent = 'Could not load the logo. Try uploading it again.'
    } finally {
      if (id === uploadId) { uploading = false; render() }
    }
  }
  async function loadQr() {
    const id = ++readId
    code = null
    target.textContent = ''
    note.textContent = 'Preparing the print QR code…'
    render()
    try {
      const next = await getQr(selection.slug, domain)
      if (readId !== id) return
      code = next.image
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
    uploading = false
  }
  button.onclick = () => {
    if (root.hidden && available(selection)) {
      root.hidden = false
      button.setAttribute('aria-expanded','true')
      loadDraft(selection)
      void loadLogo()
      void loadQr()
      root.querySelector('h2').focus()
    } else close()
  }
  form.oninput = event => {
    if (!draft || event.target === form.elements.logoFile) return
    for (const [name, limit] of [['name',64],['description',78],['phone',42]]) draft[name] = clean(form.elements[name].value, limit)
    draft.background = shade(form.elements.background.value)
    draft.layout = form.elements.layout.value
    draft.caption = form.elements.caption.checked
    if (event.target === form.elements.hideLogo) {
      draft.logo = form.elements.hideLogo.checked ? 'none' : 'default'
      void loadLogo()
    }
    local()
    render()
  }
  form.elements.resetLogo.onclick = () => {
    draft.logo = 'default'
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
    const snapshot = canvas.getContext('2d').getImageData(0, 0, WIDTH, HEIGHT).data
    busy = true
    render()
    note.textContent = 'Building the print PDF…'
    try {
      const pdf = await makePrintPdf(snapshot)
      await getQr(slug, pickedDomain, true)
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
