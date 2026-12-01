// Small helpers shared by the host modules.
import { randomBytes } from 'node:crypto'

/** Short, URL-safe, sortable-enough id with a readable prefix. */
export function newId(prefix) {
  return `${prefix}_${Date.now().toString(36)}${randomBytes(3).toString('hex')}`
}

/** Clamp a number into an inclusive range, falling back when it is not finite. */
export function clamp(value, min, max, fallback) {
  const n = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, Math.trunc(n)))
}

/** Coerce to a string with a maximum length. */
export function text(value, max = 200) {
  return typeof value === 'string' ? value.slice(0, max) : ''
}

/** Stable stringify for cache keys: key order in the input does not matter. */
export function stableKey(value) {
  const seen = new WeakSet()
  const walk = (v) => {
    if (v === null || typeof v !== 'object') return v
    if (seen.has(v)) return '[circular]'
    seen.add(v)
    if (Array.isArray(v)) return v.map(walk)
    const out = {}
    for (const key of Object.keys(v).sort()) out[key] = walk(v[key])
    return out
  }
  return JSON.stringify(walk(value))
}
