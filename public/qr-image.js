/* Resize and re-encode uploads before they reach the QR renderer. */
window.QrImage = (() => {
  const maxData = 48 * 1024
  const allowed = /^(image\/(png|jpeg|webp))$/

  async function prepare(file) {
    if (!file || !allowed.test(file.type)) throw new Error('Choose a PNG, JPEG or WebP image.')
    if (file.size > 12 * 1024 * 1024) throw new Error('Choose an image under 12 MB.')
    const url = URL.createObjectURL(file)
    try {
      const image = new Image()
      image.src = url
      await image.decode()
      const canvas = document.createElement('canvas')
      const ctx = canvas.getContext('2d')
      for (const side of [420, 320, 240, 180, 128, 96]) {
        const scale = Math.min(side / Math.max(image.naturalWidth, image.naturalHeight), 1)
        canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
        canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
        ctx.clearRect(0, 0, canvas.width, canvas.height)
        ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
        const data = canvas.toDataURL('image/webp', 0.82)
        if (data.length <= maxData && data.startsWith('data:image/')) return data
      }
      throw new Error('This image could not be resized. Try a smaller file.')
    } finally {
      URL.revokeObjectURL(url)
    }
  }

  async function pngFromSvg(svg) {
    const url = URL.createObjectURL(svg)
    try {
      const image = new Image()
      image.src = url
      await image.decode()
      const canvas = document.createElement('canvas')
      canvas.width = image.naturalWidth
      canvas.height = image.naturalHeight
      canvas.getContext('2d').drawImage(image, 0, 0)
      return await new Promise((resolve, reject) => {
        canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error('Could not build the PNG.')), 'image/png')
      })
    } finally {
      URL.revokeObjectURL(url)
    }
  }

  function download(blob, filename) {
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = filename
    document.body.append(link)
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  async function responseError(res) {
    if (res.headers.get('content-type')?.includes('application/json')) {
      const data = await res.json()
      if (data.error) return data.error
    }
    if (res.status === 404) return 'That link could not be found.'
    if (res.status === 429) return 'Too many requests. Try again in a minute.'
    return 'Could not generate this QR code. Try again.'
  }

  return { prepare, pngFromSvg, download, responseError }
})()
