const $ = (id) => document.getElementById(id)
let plan = 'free'

function escapeHtml(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
}

async function loadProfile() {
  const res = await fetch('/api/account')
  if (res.status === 401) return (window.location.href = '/login')
  const u = (await res.json()).user
  plan = u.plan || 'free'
  $('name').value = u.name || ''
  $('email').textContent = u.email
  $('plan').textContent = plan === 'free' ? 'Free' : plan.charAt(0).toUpperCase() + plan.slice(1)
  if (plan !== 'free') $('plan').classList.add('pro')

  await loadDomains()
}

const STATUS_TONE = {
  active: 'ok',
  pending_ssl: 'warn',
  pending_platform: 'warn',
  pending_dns: 'warn',
  dns_missing: 'warn',
  dns_incorrect: 'err',
  error: 'err',
}

async function loadDomains() {
  const data = await (await fetch('/api/domains')).json()
  const domains = data.domains || []

  // The server decides whether the feature is live for this deployment.
  if (!data.available) {
    $('dom-area').style.display = ''
    $('dom-locked').style.display = 'none'
    $('dom-input').disabled = true
    $('dom-add').disabled = true
    $('dom-list').innerHTML =
      `<div class="notice">
         <b>Switched off on this deployment.</b>
         Branded hosts are not being served right now, so adding one would not do anything.
       </div>` +
      (domains.length
        ? `<div class="dom-hint">Domains you added earlier are still saved: ` +
          domains.map((d) => `<span class="mono">${escapeHtml(d.domain)}</span>`).join(', ') +
          `</div>`
        : '')
    return
  }

  if (!data.entitled) {
    $('dom-locked').style.display = 'flex'
    return
  }

  $('dom-area').style.display = ''
  const atLimit = data.limit !== null && domains.length >= data.limit
  $('dom-input').disabled = atLimit
  $('dom-add').disabled = atLimit

  $('dom-list').innerHTML =
    (domains.length
      ? domains.map((d) => domainRow(d, domains.length)).join('')
      : '<div class="chart-empty">No domains yet. Add one and we will show you the exact records to publish.</div>') +
    (atLimit
      ? `<div class="dom-hint">Your plan covers ${data.limit} domain${data.limit === 1 ? '' : 's'}. <a href="/account">See plans</a></div>`
      : '')

  $('dom-list').querySelectorAll('[data-del]').forEach((b) => (b.onclick = () => delDomain(b.dataset.del, b.dataset.live === 'true')))
  $('dom-list').querySelectorAll('[data-copy-dns]').forEach((button) => {
    button.onclick = async () => {
      const input = button.closest('.dom-record-field').querySelector('input')
      try {
        await navigator.clipboard.writeText(input.value)
        $('dom-copy-status').textContent = input.getAttribute('aria-label') + ' copied.'
      } catch {
        input.focus()
        input.select()
        $('dom-copy-status').textContent = 'The text is selected. Use your device’s copy command.'
      }
    }
  })
  $('dom-list').querySelectorAll('[data-verify]').forEach((b) => (b.onclick = () => verifyDomain(b.dataset.verify, b)))
  $('dom-list').querySelectorAll('[data-default]').forEach((b) => (b.onclick = () => setDefault(b.dataset.default)))
  $('dom-list').querySelectorAll('[data-save-redirects]').forEach((b) => {
    b.onclick = () => saveRedirects(b.dataset.saveRedirects, b)
  })
}

/** One copyable field in the same order as a DNS provider's record form. */
const recordField = (label, value) => `<div class="dom-record-field">
    <span>${label}</span>
    <input readonly class="mono" aria-label="${label}" value="${escapeHtml(value)}" />
    <button class="btn btn-ghost btn-sm" type="button" data-copy-dns aria-label="Copy ${label}">Copy</button>
  </div>`

const recordRow = (r) => `<section class="dom-dns-row">
    <h4>${r.purpose === 'ownership' ? '1. Verify ownership with TXT' : '2. Connect your short-link address'}</h4>
    ${recordField('Type', r.type)}
    ${recordField('Name / Host', r.relativeName ?? r.name)}
    ${recordField('Value / Target', r.value)}
    ${r.fullName ? `<p>Full record name: <code>${escapeHtml(r.fullName)}</code></p>` : ''}
  </section>`

function dnsSetup(d) {
  const zone = d.dnsZone || d.domain
  return `<div class="dom-dns">
    <h3>Set up ${escapeHtml(d.domain)}</h3>
    ${d.isApex ? `<div class="dom-root-warning">
      <b>This is your main domain.</b> Changing its website A record can take your existing site offline.
      To keep it where it is, leave the <code>@</code> record alone and add a separate short-link domain such as
      <code>links.${escapeHtml(zone)}</code> instead. That setup gets its own TXT and CNAME records. If your plan only allows one domain, remove this pending entry first.
    </div>` : ''}
    <p>Open the DNS settings for <b>${escapeHtml(zone)}</b> at the provider that manages your domain and add each record below.
    Use the Name / Host shown if your provider appends the domain. If it asks for the full record name, use the one listed below each record.</p>
    ${(d.records || []).map(recordRow).join('')}
    <p class="dom-dns-note">Leave TTL on Auto or its default. If you use Cloudflare, set the routing record to <b>DNS only</b> while verifying.
    Save both records, then choose <b>Check domain</b> above. Wait for the status to say <b>Live</b> before sharing or printing.</p>
  </div>`
}

/** What has been checked, and what is still outstanding. */
const checkRow = (c) => `<div class="dom-check ${c.ok ? 'ok' : 'pending'}">
    <span class="dom-check-mark">${c.ok ? '✓' : '•'}</span>
    <span class="dom-check-name">${escapeHtml(c.name)}</span>
    <span class="dom-check-detail">${escapeHtml(c.detail || '')}</span>
  </div>`

/**
 * One domain.
 *
 * A live domain shows its settings; one that is not yet live shows the records
 * to publish and which check is failing, because "pending" on its own is the
 * least useful thing a status can say.
 */
function domainRow(d, total) {
  const tone = STATUS_TONE[d.status] || 'warn'
  return `<div class="dom-row">
      <span class="mono">${escapeHtml(d.domain)}${d.isDefault && total > 1 ? ' <span class="dom-default">default</span>' : ''}</span>
      <span class="dom-status ${tone}">${escapeHtml(d.statusLabel || d.status)}</span>
      <span class="dom-row-actions">
        ${d.live ? '' : `<button class="btn btn-sm" data-verify="${escapeHtml(d.domain)}">Check domain</button>`}
        ${d.live && !d.isDefault ? `<button class="btn btn-ghost btn-sm" data-default="${escapeHtml(d.domain)}">Make default</button>` : ''}
        <button class="icon-btn danger" data-del="${escapeHtml(d.domain)}" data-live="${d.live}" title="Remove domain" aria-label="Remove ${escapeHtml(d.domain)}">✕</button>
      </span>
    </div>
    ${d.message ? `<div class="dom-hint">${escapeHtml(d.message)}</div>` : ''}
    ${d.checks?.length ? `<div class="dom-checks">${d.checks.map(checkRow).join('')}</div>` : ''}
    ${
      d.live
        ? `<div class="dom-settings">
             <div class="dom-hint">Links already shared on the main domain keep working, always.</div>
             <label class="field-label">Where the bare domain goes</label>
             <input class="mono" data-root="${escapeHtml(d.domain)}" value="${escapeHtml(d.rootRedirect || '')}"
                    placeholder="https://yourbrand.com (optional)" />
             <label class="field-label">Where an unknown short code goes</label>
             <input class="mono" data-nf="${escapeHtml(d.domain)}" value="${escapeHtml(d.notFoundRedirect || '')}"
                    placeholder="https://yourbrand.com/links (optional)" />
             <button class="btn btn-sm" data-save-redirects="${escapeHtml(d.domain)}">Save</button>
           </div>`
        : dnsSetup(d)
    }`
}

async function verifyDomain(domain, btn) {
  btn.disabled = true
  btn.textContent = 'Checking...'
  try {
    const res = await fetch('/api/domains/' + encodeURIComponent(domain) + '/verify', { method: 'POST' })
    const data = await res.json()
    if (!res.ok) {
      $('dom-err').textContent = data.error || 'Could not check that domain'
      return
    }
    $('dom-err').textContent = ''
    await loadDomains()
    if (data.state === 'active') window.toast(domain + ' is live')
  } catch {
    $('dom-err').textContent = 'Network error. Try again.'
  } finally {
    btn.disabled = false
    btn.textContent = 'Check domain'
  }
}

async function patchDomain(domain, body) {
  const res = await fetch('/api/domains/' + encodeURIComponent(domain), {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const data = await res.json()
  if (!res.ok) throw new Error(data.error || 'Could not save')
  return data
}

async function setDefault(domain) {
  $('dom-err').textContent = ''
  try {
    await patchDomain(domain, { isDefault: true })
    await loadDomains()
    window.toast('New links will use ' + domain)
  } catch (err) {
    $('dom-err').textContent = err.message
  }
}

async function saveRedirects(domain, btn) {
  const root = document.querySelector(`[data-root="${CSS.escape(domain)}"]`)?.value.trim() || ''
  const nf = document.querySelector(`[data-nf="${CSS.escape(domain)}"]`)?.value.trim() || ''
  $('dom-err').textContent = ''
  btn.disabled = true
  try {
    await patchDomain(domain, { rootRedirect: root, notFoundRedirect: nf })
    await loadDomains()
    window.toast('Saved')
  } catch (err) {
    $('dom-err').textContent = err.message
  } finally {
    btn.disabled = false
  }
}

async function addDomain() {
  const domain = $('dom-input').value.trim()
  if (!domain) return
  $('dom-err').textContent = ''
  const res = await fetch('/api/domains', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ domain }),
  })
  const data = await res.json()
  if (!res.ok) {
    $('dom-err').textContent = data.error || 'Could not add domain'
    return
  }
  $('dom-input').value = ''
  await loadDomains()
}

async function delDomain(domain, live) {
  if (live && !window.confirm('Remove ' + domain + '? Links and QR codes already shared on this domain may stop working.')) return
  $('dom-err').textContent = ''
  try {
    const res = await fetch('/api/domains/' + encodeURIComponent(domain), { method: 'DELETE' })
    if (!res.ok) throw new Error('Could not remove this domain.')
    await loadDomains()
  } catch (err) {
    $('dom-err').textContent = err.message
  }
}

$('save-name').addEventListener('click', async () => {
  const name = $('name').value.trim()
  $('save-name').disabled = true
  $('save-name').textContent = 'Saving...'
  try {
    await fetch('/api/account', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name }),
    })
    window.toast('Saved')
  } finally {
    $('save-name').disabled = false
    $('save-name').textContent = 'Save'
  }
})

$('dom-add').addEventListener('click', addDomain)
$('dom-input').addEventListener('keydown', (e) => e.key === 'Enter' && addDomain())

;(async () => {
  const user = await window.shellReady
  if (!user) return
  await loadProfile()
})()
