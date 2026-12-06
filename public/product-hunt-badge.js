(() => {
  const badge = document.getElementById('product-hunt-badge')
  if (!badge) return
  const launchAt = Date.parse(badge.dataset.launchAt)
  if (!Number.isFinite(launchAt)) return
  const image = badge.querySelector('img')
  const fallback = badge.querySelector('span')

  function showWhenPublic() {
    const remaining = launchAt - Date.now()
    if (remaining > 0) {
      // setTimeout takes a signed 32-bit delay. Recheck if the launch is far out.
      setTimeout(showWhenPublic, Math.min(remaining, 2_147_483_647))
      return
    }
    badge.hidden = false
    image.addEventListener('load', () => {
      image.hidden = false
      fallback.hidden = true
    }, { once: true })
    image.src = image.dataset.src
  }

  showWhenPublic()
})()
