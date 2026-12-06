// Calendar math for the self-drawn date picker. Pure functions, no DOM and no
// locale, so the panel's date fields are testable in Node.

const pad2 = (value) => String(value).padStart(2, '0')

/** Local date -> "YYYY-MM-DD" (never UTC: a date filter is a calendar day). */
export function isoDate(date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`
}

/** "YYYY-MM-DD" -> local Date at midnight, or null when unparseable. */
export function parseIsoDate(value) {
  if (typeof value !== 'string') return null
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim())
  if (match === null) return null
  const year = Number(match[1])
  const month = Number(match[2]) - 1
  const day = Number(match[3])
  const date = new Date(year, month, day)
  if (date.getFullYear() !== year || date.getMonth() !== month || date.getDate() !== day) return null
  return date
}

export function startOfMonth(date) {
  return new Date(date.getFullYear(), date.getMonth(), 1)
}

/** Step a month, clamping the day so 1/31 -> 2/28 does not overflow. */
export function addMonths(date, delta) {
  const first = new Date(date.getFullYear(), date.getMonth() + delta, 1)
  const lastDay = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate()
  return new Date(first.getFullYear(), first.getMonth(), Math.min(date.getDate(), lastDay))
}

/** Monday-first index: Monday = 0 … Sunday = 6. */
export function weekdayIndex(date) {
  return (date.getDay() + 6) % 7
}

/**
 * Six weeks (42 days) of cells covering the month, Monday first.
 * @returns {{ iso: string, day: number, outside: boolean }[]}
 */
export function monthMatrix(year, month) {
  const first = new Date(year, month, 1)
  const start = new Date(year, month, 1 - weekdayIndex(first))
  const cells = []
  for (let index = 0; index < 42; index += 1) {
    const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + index)
    cells.push({ iso: isoDate(date), day: date.getDate(), outside: date.getMonth() !== first.getMonth() })
  }
  return cells
}

export function todayIso(now = new Date()) {
  return isoDate(now)
}
