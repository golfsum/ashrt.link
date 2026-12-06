export const DEFAULT_CARD_ACCENT = '#185540'
const THEMES = ['paper', 'light', 'dark']
const LAYOUTS = ['centered', 'left']

export function normalizeCardDesign(value) {
  const design = value || {}
  return {
    theme: THEMES.includes(design.theme) ? design.theme : 'paper',
    layout: LAYOUTS.includes(design.layout) ? design.layout : 'centered',
    accent: typeof design.accent === 'string' && /^#[a-f0-9]{6}$/i.test(design.accent) ? design.accent.toLowerCase() : DEFAULT_CARD_ACCENT,
    bio: typeof design.bio === 'string' ? design.bio.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 240) : '',
  }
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
