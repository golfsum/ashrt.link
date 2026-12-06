/* Run before the stylesheet on signed-in pages to avoid flashing another theme. */
(() => {
  const key = 'ashrt_dashboard_theme'
  const root = document.documentElement
  const normalize = (value) => value === 'dark' ? 'dark' : 'light'

  function apply(value) {
    root.dataset.appTheme = normalize(value)
  }

  try { apply(localStorage.getItem(key)) } catch { apply(null) }

  window.AshrtTheme = {
    set(value) {
      apply(value)
      try { localStorage.setItem(key, root.dataset.appTheme) } catch {}
      window.dispatchEvent(new Event('ashrt-theme-change'))
    },
    get() { return root.dataset.appTheme },
  }

  window.addEventListener('storage', (event) => {
    if (event.key !== key && event.key !== null) return
    apply(event.newValue)
    window.dispatchEvent(new Event('ashrt-theme-change'))
  })
})()
