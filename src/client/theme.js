// Theme bridge: read the host's design tokens so charts and controls look native
// in both light and dark mode, and re-read them when the host switches.
//
// The palette follows the Ant Design / AntV chart convention (a calm, blue-led
// 8-colour rotation) but its first colour is the host's own business blue, so a
// single-series chart always matches the accent used by tabs and links.
const FALLBACK = {
  text: '#0f1115',
  muted: '#61666b',
  faint: '#81858c',
  divider: 'rgba(15, 17, 21, 0.06)',
  border: 'rgba(15, 17, 21, 0.12)',
  bg: '#ffffff',
  hover: 'rgba(38, 49, 72, 0.06)',
  accent: '#4176e6',
  fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei", sans-serif',
}

const PALETTE_LIGHT = ['#4176e6', '#5ad8a6', '#f6bd16', '#e8684a', '#9270ca', '#6dc8ec', '#269a99', '#ff99c3']
const PALETTE_DARK = ['#7aaaff', '#6fe3b8', '#f8ca45', '#f07a5e', '#a98bde', '#7fd6f2', '#3fb5b3', '#ffb0d2']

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

function fontFamilyOf() {
  try {
    const family = getComputedStyle(document.body).fontFamily
    if (typeof family !== 'string' || family.trim() === '') return FALLBACK.fontFamily
    // ECharts writes textStyle.fontFamily straight into an SVG attribute; a
    // quoted family ("Segoe UI") makes that attribute invalid XML and the
    // PNG export silently fails. Unquoted multi-word families are legal CSS.
    return family.replace(/["']/g, '')
  } catch {
    return FALLBACK.fontFamily
  }
}

export function readTheme() {
  const dark = isDark()
  const palette = dark ? PALETTE_DARK : PALETTE_LIGHT
  let styles
  try {
    styles = getComputedStyle(document.documentElement)
  } catch {
    return {
      ...FALLBACK,
      dark,
      up: dark ? '#4ed17e' : '#22c55e',
      down: dark ? '#f25a5a' : '#ec1313',
      warn: dark ? '#f59e0b' : '#d97706',
      danger: dark ? '#f25a5a' : '#ec1313',
      palette,
      fontFamily: FALLBACK.fontFamily,
      locale: 'en',
    }
  }
  const text = readVar(styles, '--dsw-alias-label-primary', FALLBACK.text)
  return {
    text,
    muted: readVar(styles, '--dsw-alias-label-secondary', FALLBACK.muted),
    faint: readVar(styles, '--dsw-alias-label-tertiary', FALLBACK.faint),
    // Row separators and table-head fills are a tint of the text colour: one
    // definition that stays correct when the host flips to dark.
    divider: readVar(styles, '--dsw-alias-border-l1', FALLBACK.divider),
    border: readVar(styles, '--dsw-alias-border-l2', FALLBACK.border),
    bg: readVar(styles, '--dsw-alias-bg-layer-1', FALLBACK.bg),
    hover: readVar(styles, '--dsw-alias-interactive-bg-hover', FALLBACK.hover),
    accent: readVar(styles, '--dsw-alias-state-business-primary', FALLBACK.accent),
    fill: readVar(styles, '--dsw-alias-fill-l1', FALLBACK.divider),
    dark,
    up: readVar(styles, '--dsw-alias-state-success-primary', dark ? '#4ed17e' : '#22c55e'),
    down: readVar(styles, '--dsw-alias-state-error-primary', dark ? '#f25a5a' : '#ec1313'),
    warn: readVar(styles, '--dsw-alias-state-warn-label', dark ? '#f59e0b' : '#d97706'),
    danger: readVar(styles, '--dsw-alias-state-error-primary', dark ? '#f25a5a' : '#ec1313'),
    palette,
    fontFamily: fontFamilyOf(),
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
