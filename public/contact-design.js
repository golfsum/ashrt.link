export const DEFAULT_CARD_ACCENT = '#185540'
export const CARD_THEME_BACKGROUNDS = { paper: '#fffdf6', light: '#ffffff', dark: '#22262d' }
export const CARD_BLOCKS = {
  logo: 'Logo or initials', label: 'Card label', name: 'Name', role: 'Title and company',
  bio: 'Introduction', save: 'Save Contact button', hint: 'Save instructions',
  actions: 'Contact buttons', footer: 'Footer',
}
const alignment = ['left', 'center', 'right']
const hex = value => typeof value === 'string' && /^#[a-f0-9]{6}$/i.test(value) ? value.toLowerCase() : null

export function normalizeCardDesign(value) {
  const design = value || {}
  const positions = []
  const seen = new Set()
  if (Array.isArray(design.positions)) {
    for (const entry of design.positions.slice(0, 30)) {
      if (!entry || typeof entry.id !== 'string' || !Object.hasOwn(CARD_BLOCKS, entry.id) || seen.has(entry.id)) continue
      seen.add(entry.id)
      if (alignment.includes(entry.align)) positions.push({ id: entry.id, align: entry.align })
      else positions.push({ id: entry.id })
    }
    if (positions.length) for (const id of Object.keys(CARD_BLOCKS)) if (!seen.has(id)) positions.push({ id })
  }
  const background = hex(design.background)
  return {
    theme: typeof design.theme === 'string' && Object.hasOwn(CARD_THEME_BACKGROUNDS, design.theme) ? design.theme : 'paper',
    layout: ['centered', 'left', 'right'].includes(design.layout) ? design.layout : 'centered',
    accent: hex(design.accent) || DEFAULT_CARD_ACCENT,
    ...(background ? { background } : {}),
    ...(positions.length ? { positions } : {}),
    bio: typeof design.bio === 'string' ? design.bio.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 240) : '',
  }
}

export function cardBlockOrder(design) {
  return design.positions || Object.keys(CARD_BLOCKS).map(id => ({ id }))
}

export function cardAccentInk(accent) {
  const linear = [1, 3, 5].map((index) => {
    const channel = parseInt(accent.slice(index, index + 2), 16) / 255
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  })
  const luminance = linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722
  return luminance > 0.179 ? '#000000' : '#ffffff'
}

export const cardInitials = (name) => name.trim().split(/\s+/u).slice(0, 2)
  .map((part) => Array.from(part)[0] || '').join('').toLocaleUpperCase()
