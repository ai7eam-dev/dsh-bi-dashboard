// Theme bridge: read the host's design tokens so charts and controls look native
// in both light and dark mode, and re-read them when the host switches.

const FALLBACK = {
  text: '#0f172a',
  muted: '#64748b',
  faint: '#94a3b8',
  border: 'rgba(15, 23, 42, 0.12)',
  bg: '#ffffff',
  hover: 'rgba(15, 23, 42, 0.05)',
  accent: '#3b82f6',
}

const PALETTE = ['#3b82f6', '#22c55e', '#f59e0b', '#ef4444', '#a855f7', '#06b6d4', '#ec4899', '#84cc16']

function readVar(styles, name, fallback) {
  const value = styles.getPropertyValue(name)
  return value === undefined || value.trim() === '' ? fallback : value.trim()
}

function isDark() {
  try {
    const root = document.documentElement
    const attr = `${root.dataset?.theme ?? ''} ${root.className ?? ''}`.toLowerCase()
    if (/\bdark\b/.test(attr)) return true
    if (/\blight\b/.test(attr)) return false
  } catch { /* no DOM (tests) */ }
  return typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)').matches === true : false
}

export function readTheme() {
  const dark = isDark()
  let styles
  try {
    styles = getComputedStyle(document.documentElement)
  } catch {
    return {
      ...FALLBACK,
      dark,
      up: dark ? '#4ade80' : '#16a34a',
      down: dark ? '#f87171' : '#dc2626',
      warn: dark ? '#fbbf24' : '#d97706',
      danger: dark ? '#f87171' : '#dc2626',
      palette: PALETTE,
      locale: 'en',
    }
  }
  return {
    text: readVar(styles, '--dsw-alias-label-primary', FALLBACK.text),
    muted: readVar(styles, '--dsw-alias-label-secondary', FALLBACK.muted),
    faint: readVar(styles, '--dsw-alias-label-tertiary', FALLBACK.faint),
    border: readVar(styles, '--dsw-alias-border-l3', FALLBACK.border),
    bg: readVar(styles, '--dsw-alias-bg-layer-1', FALLBACK.bg),
    hover: readVar(styles, '--dsw-alias-interactive-bg-hover', FALLBACK.hover),
    accent: readVar(styles, '--dsw-alias-state-business-primary', FALLBACK.accent),
    dark,
    up: dark ? '#4ade80' : '#16a34a',
    down: dark ? '#f87171' : '#dc2626',
    warn: dark ? '#fbbf24' : '#d97706',
    danger: dark ? '#f87171' : '#dc2626',
    palette: PALETTE,
    locale: typeof navigator !== 'undefined' && /^zh/i.test(navigator.language ?? '') ? 'zh-CN' : 'en-US',
  }
}

/** Call `listener` whenever the host theme attribute changes. */
export function watchTheme(listener) {
  const target = document.documentElement
  const observer = new MutationObserver(() => listener(readTheme()))
  observer.observe(target, { attributes: true, attributeFilter: ['class', 'data-theme', 'style'] })
  const media = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null
  const onChange = () => listener(readTheme())
  media?.addEventListener?.('change', onChange)
  return () => {
    observer.disconnect()
    media?.removeEventListener?.('change', onChange)
  }
}

const numberFormats = new Map()

/** Compact, locale-aware number text for axes, tooltips and KPI cards. */
export function formatNumber(value, locale = 'en-US') {
  if (value === null || value === undefined || Number.isNaN(value)) return '—'
  if (typeof value !== 'number') return String(value)
  let format = numberFormats.get(locale)
  if (format === undefined) {
    format = new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 })
    numberFormats.set(locale, format)
  }
  const abs = Math.abs(value)
  if (abs >= 1e4) return format.format(value)
  if (Number.isInteger(value)) return new Intl.NumberFormat(locale).format(value)
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(value)
}
