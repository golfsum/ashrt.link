// Shared app shell: sidebar nav, auth gating, user footer, logout, toasts.
// Each app page sets <body data-page="..."> and includes <aside id="sidebar">.

const NAV = [
  { id: 'dashboard', label: 'Dashboard', icon: '<rect x="3" y="4" width="14" height="12" rx="2"/><path d="M3 9h14M9 9v7"/>', href: '/dashboard' },
  { id: 'links', label: 'Links', icon: '<path d="m8 12 4-4m-4.5.5-2 2a3 3 0 0 0 4 4l2-2m1-1 2-2a3 3 0 0 0-4-4l-2 2"/>', href: '/links' },
  { id: 'analytics', label: 'Analytics', icon: '<path d="M4 4v12h12M7 13v-3m4 3V6m4 7V8"/>', href: '/analytics' },
  { id: 'qr', label: 'QR Codes', icon: '<path d="M3 3h5v5H3zM12 3h5v5h-5zM3 12h5v5H3zM12 12h2v2h3v3h-5z"/>', href: '/qr' },
  { id: 'business-cards', label: 'Digital Business Cards', icon: '<rect x="2.5" y="4" width="15" height="12" rx="2"/><circle cx="7" cy="9" r="1.5"/><path d="M4.7 13c.5-2 4-2 4.5 0M11 8.5h4m-4 3h3"/>', href: '/business-cards' },
  { id: 'campaigns', label: 'Campaigns', icon: '<circle cx="10" cy="10" r="6.5"/><circle cx="10" cy="10" r="3"/><path d="M10 10h.01"/>', href: '/campaigns' },
  { id: 'api', label: 'API', icon: '<path d="m7 5-5 5 5 5m6-10 5 5-5 5m-2-11-2 12"/>', href: '/developers' },
  { id: 'billing', label: 'Billing', icon: '<rect x="3" y="5" width="14" height="10" rx="2"/><path d="M3 8h14m-11 4h3"/>', href: '/account' },
  { id: 'settings', label: 'Settings', icon: '<path d="M4 5h12M4 10h12M4 15h12"/><circle cx="8" cy="5" r="1.5"/><circle cx="13" cy="10" r="1.5"/><circle cx="7" cy="15" r="1.5"/>', href: '/settings' },
]
const icon = (body) => `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`

const page = document.body.dataset.page || ''
const sidebar = document.getElementById('sidebar')

if (sidebar) {
  const navHtml = NAV.map((n) => {
    const active = n.id === page ? ' active' : ''
    const href = n.soon ? '#' : n.href
    const soon = n.soon ? ' data-soon' : ''
    const badge = n.soon ? ' <span class="soon-badge">Soon</span>' : ''
    return `<a href="${href}"${soon} class="${active.trim()}"${active ? ' aria-current="page"' : ''}><span class="ic">${icon(n.icon)}</span> ${n.label}${badge}</a>`
  }).join('')

  sidebar.innerHTML = `
    <a class="brand" href="/">
      <img class="ashrt-mark" src="/ashrt-mark.svg" width="38" height="38" alt="" />
      <span class="ashrt-wordmark">ashrt.link</span>
    </a>
    <nav class="side-nav" aria-label="Workspace">${navHtml}</nav>
    <div class="theme-control">
      <span class="theme-label" id="theme-label">Appearance</span>
      <div class="theme-options" role="group" aria-labelledby="theme-label">
        <button type="button" data-theme-choice="light" aria-pressed="false">${icon('<circle cx="10" cy="10" r="3.5"/><path d="M10 2v2m0 12v2M2 10h2m12 0h2M4 4l1.5 1.5m9 9L16 16M4 16l1.5-1.5m9-9L16 4"/>')}Light</button>
        <button type="button" data-theme-choice="dark" aria-pressed="false">${icon('<path d="M16.5 12.1A7 7 0 0 1 8 3.5a7 7 0 1 0 8.5 8.6Z"/>')}Dark</button>
      </div>
    </div>
    <div class="sidebar-foot">
      <div class="su"><div id="su-name" class="su-name">Not available</div><div id="su-plan" class="su-plan">Free</div></div>
      <button id="logout" type="button" class="su-logout">
        ${icon('<path d="M9 4H4v12h5m3-9 3 3-3 3m-5-3h8"/>')}<span>Sign out</span>
      </button>
    </div>`

  const themeButtons = sidebar.querySelectorAll('[data-theme-choice]')
  const syncTheme = () => themeButtons.forEach((button) =>
    button.setAttribute('aria-pressed', String(button.dataset.themeChoice === window.AshrtTheme?.get())))
  syncTheme()
  window.addEventListener('ashrt-theme-change', syncTheme)

  sidebar.addEventListener('click', async (e) => {
    const choice = e.target.closest('[data-theme-choice]')
    if (choice) {
      window.AshrtTheme?.set(choice.dataset.themeChoice)
      return
    }
    const soon = e.target.closest('[data-soon]')
    if (soon) {
      e.preventDefault()
      window.toast('That section is coming soon')
      return
    }
    const logout = e.target.closest('#logout')
    if (!logout || logout.disabled) return
    const label = logout.querySelector('span')
    logout.disabled = true
    label.textContent = 'Signing out…'
    try {
      const res = await fetch('/auth/logout', { method: 'POST' })
      if (!res.ok) throw new Error('Sign out failed')
      window.location.replace('/')
    } catch {
      logout.disabled = false
      label.textContent = 'Sign out'
      window.toast('Could not sign out. Please try again.')
    }
  })
}

window.toast = function (msg) {
  const t = document.createElement('div')
  t.className = 'toast'
  t.textContent = msg
  document.body.appendChild(t)
  setTimeout(() => t.classList.add('show'), 10)
  setTimeout(() => {
    t.classList.remove('show')
    setTimeout(() => t.remove(), 300)
  }, 1800)
}

function guestTokens() {
  try {
    const rows = JSON.parse(localStorage.getItem('ashrt_guest_links') || '[]')
    return Array.isArray(rows) ? rows.map((r) => r?.token).filter(Boolean).slice(0, 20) : []
  } catch {
    return []
  }
}

function clearGuestTokens() {
  try { localStorage.removeItem('ashrt_guest_links') } catch {}
}

async function claimGuestLinksIfVerified(user) {
  if (!user?.emailVerified) return
  const tokens = guestTokens()
  if (!tokens.length) return
  try {
    const res = await fetch('/api/guest/claim', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tokens }),
    })
    if (res.ok) clearGuestTokens()
  } catch {}
}

function showVerificationBanner(user) {
  if (!user?.verificationRequired || document.getElementById('verify-email-banner')) return
  const bar = document.createElement('div')
  bar.id = 'verify-email-banner'
  bar.className = 'verification-banner'
  bar.innerHTML = `<span>Verify ${String(user.email || '').replace(/[&<>\"]/g, '')} before creating permanent links or using account features.</span><button id="resend-verification" type="button">Resend email</button>`
  document.body.prepend(bar)
  const btn = document.getElementById('resend-verification')
  btn.onclick = async () => {
    btn.disabled = true
    btn.textContent = 'Sending...'
    try {
      const res = await fetch('/api/verification/resend', { method: 'POST' })
      const data = await res.json().catch(() => ({}))
      window.toast(res.ok ? 'Verification email sent' : data.error || 'Could not send verification email')
    } catch {
      window.toast('Could not send verification email')
    } finally {
      btn.disabled = false
      btn.textContent = 'Resend email'
    }
  }
}

// Resolves to the signed-in user, or redirects to /login. Pages await this.
window.shellReady = (async () => {
  let user = null
  try {
    const res = await fetch('/auth/me', { cache: 'no-store' })
    if (res.ok) user = (await res.json()).user
  } catch {}
  if (!user) {
    window.location.href = '/login'
    return null
  }
  window.ME = user
  const nm = document.getElementById('su-name')
  const pl = document.getElementById('su-plan')
  if (nm) nm.textContent = user.email
  if (pl) {
    pl.textContent = user.plan === 'business' ? 'Business' : user.plan === 'pro' ? 'Pro' : 'Free'
    if (user.plan === 'pro' || user.plan === 'business') pl.classList.add('pro')
  }
  showVerificationBanner(user)
  claimGuestLinksIfVerified(user)
  if (new URLSearchParams(location.search).get('verified') === '1') window.toast('Email verified')
  return user
})()
