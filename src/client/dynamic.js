// Value formatting, field aliasing and threshold rules shared by the table
// renderer, tooltips and templates. Pure functions: no React, no DOM.
import { formatNumber } from './theme.js'

/** Colour tokens a card may name in cellStyle / rowStyle / colorMap. */
export function resolveColor(token, theme) {
  if (typeof token !== 'string' || token === '') return undefined
  const key = token.toLowerCase()
  const named = {
    green: theme.up,
    up: theme.up,
    red: theme.down,
    down: theme.down,
    warning: theme.warn,
    amber: theme.warn,
    danger: theme.danger,
    error: theme.danger,
    blue: theme.accent,
    accent: theme.accent,
    purple: '#a855f7',
    gray: theme.faint,
    grey: theme.faint,
    muted: theme.muted,
    highlight: withAlpha(theme.accent, 0.12),
    white: '#ffffff',
    black: '#000000',
  }
  if (named[key] !== undefined) return named[key]
  if (/^#(?:[0-9a-f]{3,8})$/i.test(token) || /^rgba?\(/i.test(token) || /^hsla?\(/i.test(token)) return token
  return undefined
}

/** White or ink text for a filled shape, chosen by the fill's luminance. */
export function readableOn(color, theme) {
  const rgb = toRgb(color)
  if (rgb === undefined) return '#ffffff'
  const fill = relativeLuminance(rgb)
  const inkColor = theme?.text ?? '#0f1115'
  const ink = relativeLuminance(toRgb(inkColor) ?? [15, 17, 21])
  // Compare both candidates instead of thresholding: a mid-tone fill like
  // #e8684a looks "dark enough for white" by threshold but black wins 6.5:1.
  const whiteContrast = 1.05 / (fill + 0.05)
  const inkContrast = (Math.max(fill, ink) + 0.05) / (Math.min(fill, ink) + 0.05)
  return inkContrast >= whiteContrast ? inkColor : '#ffffff'
}

function relativeLuminance(rgb) {
  const [r, g, b] = rgb.map((value) => {
    const channel = value / 255
    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function toRgb(color) {
  if (typeof color !== 'string') return undefined
  const value = color.trim()
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value)
  if (hex !== null) {
    let body = hex[1]
    if (body.length === 3) body = body.split('').map((char) => char + char).join('')
    return [parseInt(body.slice(0, 2), 16), parseInt(body.slice(2, 4), 16), parseInt(body.slice(4, 6), 16)]
  }
  const rgb = /^rgba?\(([^)]+)\)$/i.exec(value)
  if (rgb !== null) {
    const parts = rgb[1].split(',').map((part) => Number(part.trim()))
    if (parts.length >= 3 && parts.slice(0, 3).every((part) => Number.isFinite(part))) return parts.slice(0, 3)
  }
  return undefined
}

/** Turn a hex/rgb colour into rgba() with an alpha, for bands and chips. */
export function withAlpha(color, alpha) {
  if (typeof color !== 'string') return color
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(color.trim())
  if (hex !== null) {
    let body = hex[1]
    if (body.length === 3) body = body.split('').map((char) => char + char).join('')
    const r = parseInt(body.slice(0, 2), 16)
    const g = parseInt(body.slice(2, 4), 16)
    const b = parseInt(body.slice(4, 6), 16)
    const a = body.length === 8 ? parseInt(body.slice(6, 8), 16) / 255 : 1
    return `rgba(${r}, ${g}, ${b}, ${Math.round(alpha * a * 1000) / 1000})`
  }
  const rgb = /^rgba?\(([^)]+)\)$/i.exec(color.trim())
  if (rgb !== null) {
    const parts = rgb[1].split(',').map((part) => part.trim())
    if (parts.length >= 3) return `rgba(${parts[0]}, ${parts[1]}, ${parts[2]}, ${alpha})`
  }
  return color
}

/** Numeric coercion that treats null/empty/'-' as missing. */
export function asNumber(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined
  if (typeof value === 'boolean') return value ? 1 : 0
  if (typeof value !== 'string') return undefined
  const cleaned = value.trim().replace(/[,\s]/g, '')
  if (cleaned === '' || cleaned === '-' || cleaned === '—') return undefined
  const percent = cleaned.endsWith('%')
  const body = percent ? cleaned.slice(0, -1) : cleaned
  const n = Number(body)
  if (!Number.isFinite(n)) return undefined
  return percent ? n / 100 : n
}

/**
 * Format a cell following a tiny printf-like pattern: `+0.00%`, `0.0`, `1,234`,
 * `comma`. Percent multiplies by 100 (matching how "12.5%" parses to 0.125).
 */
export function formatCellValue(value, format, locale = 'en-US') {
  if (format === undefined || format === null || format === '') return formatNumber(value, locale)
  if (value === null || value === undefined || value === '') return '—'
  if (format === 'comma') {
    const n = asNumber(value)
    if (n === undefined) return String(value)
    return new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(n)
  }
  const n = asNumber(value)
  if (n === undefined) return String(value)
  const percent = format.includes('%')
  const grouped = format.includes(',')
  const decimals = (format.split('.')[1]?.match(/0/g) ?? []).length
  let text = (percent ? n * 100 : n).toFixed(decimals)
  if (grouped) {
    const [whole, fraction] = text.split('.')
    text = `${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}${fraction === undefined ? '' : `.${fraction}`}`
  }
  const signPrefix = format.trim().startsWith('+')
  if (signPrefix && n > 0) text = `+${text}`
  if (percent) text = `${text}%`
  return text
}

/** Does a numeric/string value satisfy a threshold rule? */
export function matchCondition(rule, value) {
  if (rule === null || typeof rule !== 'object') return false
  const n = asNumber(value)
  let matched = false
  let hasNumeric = false
  for (const op of ['gte', 'gt', 'lt', 'lte']) {
    const bound = rule[op]
    if (typeof bound !== 'number') continue
    hasNumeric = true
    if (n === undefined) continue
    if (op === 'gte' && n >= bound) matched = true
    if (op === 'gt' && n > bound) matched = true
    if (op === 'lt' && n < bound) matched = true
    if (op === 'lte' && n <= bound) matched = true
  }
  if (Array.isArray(rule.between) && rule.between.length === 2) {
    hasNumeric = true
    if (n !== undefined && n >= rule.between[0] && n <= rule.between[1]) matched = true
  }
  if (rule.eq !== undefined) {
    if (String(value) === String(rule.eq)) matched = true
    else if (n !== undefined && asNumber(rule.eq) === n) matched = true
  }
  if (rule.neq !== undefined && String(value) !== String(rule.neq)) matched = true
  return hasNumeric || rule.eq !== undefined || rule.neq !== undefined ? matched : false
}

/** Numeric sign, tolerating string cells; undefined when not a number. */
export function signOf(value) {
  const n = asNumber(value)
  if (n === undefined || n === 0) return 0
  return n > 0 ? 1 : -1
}

/**
 * Resolve a KPI value colour. `sign` (alias `auto`) colours a positive value
 * with the up colour and a negative one with the down colour (跌红涨绿 follows
 * the theme's up/down tokens); any other string is a colour token or literal
 * colour, and an unknown token leaves the value uncoloured.
 */
export function valueColorFor(rule, value, theme) {
  if (typeof rule !== 'string' || rule === '') return undefined
  if (rule === 'sign' || rule === 'auto') {
    const sign = signOf(value)
    if (sign === 0) return undefined
    return sign > 0 ? theme.up : theme.down
  }
  return resolveColor(rule, theme)
}

/**
 * Alias table for a card's data: output key -> itself; raw source field ->
 * first metric/dimension that uses it. This is what lets `cellStyle: { "1D%": … }`
 * address the aggregated `avg_1D%` column.
 */
export function aliasMap(data) {
  const map = new Map()
  for (const column of data.columns ?? []) {
    if (column?.name === undefined) continue
    map.set(column.name, column.name)
    if (column.field !== undefined && !map.has(column.field)) map.set(column.field, column.name)
  }
  for (const dimension of data.dimensions ?? []) if (!map.has(dimension)) map.set(dimension, dimension)
  for (const metric of data.metrics ?? []) if (!map.has(metric)) map.set(metric, metric)
  return map
}

/** Resolve a user-facing field name to the row key actually present. */
export function resolveName(name, aliases, row) {
  if (name === undefined || name === null) return undefined
  if (aliases?.has(name)) return aliases.get(name)
  if (row !== undefined && row[name] !== undefined) return name
  return name
}

/** Turn a template like `{{a}} / {{b}}` into text using one row. */
export function fillTemplate(template, row, aliases, format, locale) {
  if (typeof template !== 'string') return ''
  return template.replace(/\{\{\s*([A-Za-z0-9_\u4e00-\u9fa5.%-]+)\s*\}\}/g, (match, token) => {
    const key = resolveName(token, aliases, row)
    const value = row?.[key]
    if (value === undefined) return match
    return formatCellValue(value, format, locale)
  })
}

/** Normalise a sparkline cell: array, JSON text, or delimited numbers. */
export function parseArrayCell(value) {
  let list
  if (Array.isArray(value)) list = value
  else if (typeof value === 'string') {
    const trimmed = value.trim()
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed)
        list = Array.isArray(parsed) ? parsed : []
      } catch {
        list = trimmed.split(/[,;\s]+/)
      }
    } else {
      list = trimmed.split(/[,;\s]+/)
    }
  } else {
    return []
  }
  const numbers = []
  for (const entry of list) {
    const n = asNumber(entry)
    if (n !== undefined) numbers.push(n)
  }
  return numbers
}

/** SVG polyline points for one sparkline, normalised into width x height. */
export function sparklinePoints(values, width, height, padding = 1.5) {
  const numbers = parseArrayCell(values)
  if (numbers.length === 0) return null
  const min = Math.min(...numbers)
  const max = Math.max(...numbers)
  const span = max - min || 1
  const innerWidth = width - padding * 2
  const innerHeight = height - padding * 2
  const step = numbers.length > 1 ? innerWidth / (numbers.length - 1) : 0
  const points = numbers.map((value, index) => {
    const x = padding + index * step
    const y = padding + innerHeight - ((value - min) / span) * innerHeight
    return `${Math.round(x * 100) / 100},${Math.round(y * 100) / 100}`
  })
  return { points: points.join(' '), numbers, min, max }
}

/** Does a row match a rowStyle condition? */
export function matchRowStyle(rule, row, aliases) {
  if (rule === null || typeof rule !== 'object' || rule.when === null || typeof rule.when !== 'object') return false
  const when = rule.when
  const key = resolveName(String(when.field ?? ''), aliases, row)
  const value = row?.[key]
  if (value === undefined) return false
  if (when.op === 'eq' || when.eq !== undefined) {
    const target = when.eq ?? when.value
    return String(value) === String(target)
  }
  if (when.op === 'neq' || when.neq !== undefined) {
    const target = when.neq ?? when.value
    return String(value) !== String(target)
  }
  return matchCondition(when, value)
}
