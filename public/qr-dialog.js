/* Shared QR preview used by link and analytics pages. PNG comes from the
   same SVG as the preview so a saved logo or caption cannot disappear. */
window.QrDialog = (() => {
  const byId = (id) => document.getElementById(id)
  const backdrop = byId('qr-modal')
  const preview = byId('qr-preview')
  const target = byId('qr-target')
  const message = byId('qr-dialog-status')
  const closeButton = byId('qr-close')
  const studio = byId('qr-editor-link')
  const downloads = ['png', 'svg'].map((format) => [format, byId('qr-' + format)]).filter(([, button]) => button)
  let current = null
  let previousFocus = null
  let ready = false
  let busy = false

  function sync() {
    for (const [, button] of downloads) button.disabled = !ready || busy
  }

  function showMessage(text) {
    if (message) message.textContent = text
  }

  async function request(link, size, download = false) {
    const query = new URLSearchParams({ size: String(size) })
    if (link.slug) query.set('slug', link.slug)
    else query.set('data', link.shortUrl)
    if (download) query.set('download', '1')
    const res = await fetch('/api/qr?' + query.toString())
    if (!res.ok) throw new Error(await QrImage.responseError(res))
    return { blob: await res.blob(), scanUrl: res.headers.get('X-Qr-Target') }
  }

  async function open(link) {
    if (!link?.shortUrl) return
    if (!current) previousFocus = document.activeElement
    current = { slug: link.slug, shortUrl: link.shortUrl }
    const opened = current
    ready = false
    busy = false
    sync()
    preview.replaceChildren()
    preview.setAttribute('aria-busy', 'true')
    target.textContent = opened.shortUrl
    showMessage('Loading preview…')
    if (studio) {
      studio.hidden = !opened.slug
      if (opened.slug) studio.href = '/qr?slug=' + encodeURIComponent(opened.slug)
    }
    backdrop.classList.add('show')
    closeButton.focus()
    try {
      const { blob, scanUrl } = await request(opened, 320)
      if (current !== opened) return
      const url = URL.createObjectURL(blob)
      const img = new Image()
      img.alt = 'QR code for ' + opened.shortUrl
      img.src = url
      try { await img.decode() } finally { URL.revokeObjectURL(url) }
      if (current !== opened) return
      preview.replaceChildren(img)
      if (scanUrl) target.textContent = scanUrl
      ready = true
      showMessage('')
    } catch (err) {
      if (current === opened) showMessage(err.message || 'Could not load this QR code.')
    } finally {
      if (current === opened) {
        preview.removeAttribute('aria-busy')
        sync()
      }
    }
  }

  function close() {
    if (!current) return
    current = null
    ready = false
    busy = false
    sync()
    preview.removeAttribute('aria-busy')
    backdrop.classList.remove('show')
    if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus()
    previousFocus = null
  }

  for (const [format, button] of downloads) {
    button.addEventListener('click', async () => {
      if (!current || !ready || busy) return
      const exporting = current
      busy = true
      sync()
      showMessage('')
      try {
        const { blob } = await request(exporting, 1024, true)
        const file = format === 'png' ? await QrImage.pngFromSvg(blob) : blob
        QrImage.download(file, (exporting.slug || 'qr-code') + '.' + format)
      } catch (err) {
        if (current === exporting) showMessage(err.message || 'Could not download the QR code.')
      } finally {
        if (current === exporting) { busy = false; sync() }
      }
    })
  }

  closeButton?.addEventListener('click', close)
  backdrop?.addEventListener('click', (event) => { if (event.target === backdrop) close() })
  document.addEventListener('keydown', (event) => {
    if (!current) return
    if (event.key === 'Escape') {
      event.preventDefault()
      close()
      return
    }
    if (event.key !== 'Tab') return
    const items = [...backdrop.querySelectorAll('button:not(:disabled), a[href]:not([hidden])')]
    const first = items[0]
    const last = items[items.length - 1]
    if (!first) return
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault()
      first.focus()
    }
  })

  return { open, close }
})()
