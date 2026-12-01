// Column profiling and the aggregation engine behind every card.
//
// Rows are plain objects. A card names one or two dimensions and a handful of
// metrics; this module turns that into tidy rows the browser can hand straight
// to a chart preset. It is deliberately small: no SQL, no joins, no expression
// language. If a question needs more than grouping and aggregation, the data
// source should do it.

const NULL_TOKENS = new Set(['', '-', '—', 'n/a', 'na', 'null', 'none', 'nan'])

/** Parse a numeric cell, tolerating thousands separators, currency and percent signs. */
export function toNumber(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined
  if (typeof value !== 'string') return undefined
  const cleaned = value.trim().replace(/[,\s]/g, '').replace(/^[¥$€£]/, '')
  if (cleaned === '' || NULL_TOKENS.has(cleaned.toLowerCase())) return undefined
  const percent = cleaned.endsWith('%')
  const body = percent ? cleaned.slice(0, -1) : cleaned
  const n = Number(body)
  if (!Number.isFinite(n)) return undefined
  return percent ? n / 100 : n
}

/** Parse a date cell into epoch milliseconds. */
export function toTime(value) {
  if (value instanceof Date) return value.getTime()
  if (typeof value === 'number') {
    if (value > 1e12) return value
    if (value > 1e9) return value * 1000
    return undefined
  }
  if (typeof value !== 'string') return undefined
  const raw = value.trim()
  if (raw === '' || NULL_TOKENS.has(raw.toLowerCase())) return undefined
  // `Date.parse` accepts "1.5" as May 2001 and "12" as December 2001. Require a
  // recognisable date marker before trusting it, or numeric columns become time.
  const hasYear = /(?:^|[^\d])(19|20)\d{2}(?:[^\d]|$)/.test(raw)
  const hasMonthName = /(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/i.test(raw)
  const hasClock = /\d{1,2}:\d{2}/.test(raw)
  if (!hasYear && !hasMonthName && !hasClock) return undefined
  const normalized = raw.replace(/^(\d{4})[/.](\d{1,2})[/.](\d{1,2})/, '$1-$2-$3')
  const ms = Date.parse(normalized)
  return Number.isFinite(ms) ? ms : undefined
}

/** Is this string a day/month label rather than a numeric value? */
function looksLikeTime(name, samples) {
  if (/^(date|time|day|month|year|ts|timestamp|week|日期|时间|月份)/i.test(name)) return true
  let hits = 0
  for (const sample of samples) if (toTime(sample) !== undefined) hits += 1
  return samples.length > 0 && hits / samples.length >= 0.8
}

/**
 * Infer the type of one column from a sample.
 * @returns {'number'|'time'|'boolean'|'string'}
 */
export function inferType(name, samples) {
  const values = samples.filter((v) => v !== undefined && v !== null && !(typeof v === 'string' && NULL_TOKENS.has(v.trim().toLowerCase())))
  if (values.length === 0) return 'string'
  if (looksLikeTime(name, values)) {
    const parsed = values.filter((v) => toTime(v) !== undefined).length
    if (parsed / values.length >= 0.8) return 'time'
  }
  const numbers = values.filter((v) => typeof v !== 'number' && typeof v !== 'boolean' ? toNumber(v) !== undefined : true).length
  if (numbers / values.length >= 0.9) return 'number'
  const booleans = values.filter((v) => typeof v === 'boolean' || /^(true|false|yes|no)$/i.test(String(v))).length
  if (booleans / values.length >= 0.9) return 'boolean'
  return 'string'
}

/**
 * Profile every column of a row set.
 * @param {object[]} rows
 * @param {number} sampleSize
 */
export function profile(rows, sampleSize = 200) {
  const names = []
  const seen = new Set()
  for (const row of rows.slice(0, Math.max(sampleSize, 1000))) {
    for (const key of Object.keys(row)) {
      if (key.startsWith('__') || seen.has(key)) continue
      seen.add(key)
      names.push(key)
    }
  }
  const sample = rows.slice(0, sampleSize)
  return names.map((name) => {
    const values = sample.map((row) => row[name])
    const type = inferType(name, values)
    const nulls = values.filter((v) => v === undefined || v === null || (typeof v === 'string' && NULL_TOKENS.has(v.trim().toLowerCase()))).length
    const distinct = new Set(values.map((v) => (v === null || v === undefined ? '\u0000null' : String(v)))).size
    const column = {
      name,
      type,
      nullRate: values.length === 0 ? 0 : Math.round((nulls / values.length) * 1000) / 1000,
      cardinality: distinct,
    }
    if (type === 'number') {
      const numbers = values.map(toNumber).filter((v) => v !== undefined)
      if (numbers.length > 0) {
        column.min = Math.min(...numbers)
        column.max = Math.max(...numbers)
      }
    }
    if (type === 'time') {
      const times = values.map(toTime).filter((v) => v !== undefined)
      if (times.length > 0) {
        column.min = new Date(Math.min(...times)).toISOString()
        column.max = new Date(Math.max(...times)).toISOString()
      }
    }
    return column
  })
}

const BUCKET_KEYS = {
  hour: (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:00`,
  day: (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
  week: (d) => {
    const copy = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()))
    const day = copy.getUTCDay() || 7
    copy.setUTCDate(copy.getUTCDate() - day + 1)
    return `${copy.getUTCFullYear()}-${pad(copy.getUTCMonth() + 1)}-${pad(copy.getUTCDate())}`
  },
  month: (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`,
  year: (d) => `${d.getFullYear()}`,
}

function pad(n) {
  return String(n).padStart(2, '0')
}

/** Bucket a timestamp into a label; unknown bucket falls back to the day. */
export function bucketLabel(value, bucket = 'day') {
  const ms = toTime(value)
  if (ms === undefined) return String(value ?? '')
  const fn = BUCKET_KEYS[bucket] ?? BUCKET_KEYS.day
  return fn(new Date(ms))
}

function matches(row, filter) {
  const raw = row[filter.field]
  const value = raw === undefined || raw === null ? null : raw
  switch (filter.op) {
    case 'isNull': return value === null || (typeof value === 'string' && value.trim() === '')
    case 'notNull': return !(value === null || (typeof value === 'string' && value.trim() === ''))
    case 'eq': return String(value) === String(filter.value)
    case 'neq': return String(value) !== String(filter.value)
    case 'contains': return String(value ?? '').toLowerCase().includes(String(filter.value).toLowerCase())
    case 'notContains': return !String(value ?? '').toLowerCase().includes(String(filter.value).toLowerCase())
    case 'in': return Array.isArray(filter.value) && filter.value.map(String).includes(String(value))
    case 'gt': return (toNumber(value) ?? NaN) > (toNumber(filter.value) ?? NaN)
    case 'gte': return (toNumber(value) ?? NaN) >= (toNumber(filter.value) ?? NaN)
    case 'lt': return (toNumber(value) ?? NaN) < (toNumber(filter.value) ?? NaN)
    case 'lte': return (toNumber(value) ?? NaN) <= (toNumber(filter.value) ?? NaN)
    case 'between': {
      const n = toNumber(value)
      const [lo, hi] = Array.isArray(filter.value) ? filter.value : []
      return n !== undefined && n >= (toNumber(lo) ?? -Infinity) && n <= (toNumber(hi) ?? Infinity)
    }
    case 'before': return (toTime(value) ?? NaN) < (toTime(filter.value) ?? NaN)
    case 'after': return (toTime(value) ?? NaN) > (toTime(filter.value) ?? NaN)
    default: return true
  }
}

function metricName(metric) {
  const field = metric.field ?? '*'
  return metric.agg === 'count' ? 'count' : `${metric.agg}_${field}`
}

function reduce(rows, metric) {
  const field = metric.field
  if (metric.agg === 'count') return rows.length
  const numbers = field === undefined ? [] : rows.map((row) => toNumber(row[field])).filter((n) => n !== undefined)
  switch (metric.agg) {
    case 'sum': return numbers.reduce((a, b) => a + b, 0)
    case 'avg': return numbers.length === 0 ? null : numbers.reduce((a, b) => a + b, 0) / numbers.length
    case 'min': return numbers.length === 0 ? null : Math.min(...numbers)
    case 'max': return numbers.length === 0 ? null : Math.max(...numbers)
    case 'distinct': return field === undefined ? null : new Set(rows.map((row) => String(row[field]))).size
    default: return rows.length
  }
}

/**
 * Run one card query.
 * @param {object[]} rows
 * @param {object} query
 * @param {{ maxBuckets?: number }} [options]
 * @returns {{ dimensions: string[], metrics: string[], rows: object[], total: number, truncated: boolean }}
 */
export function runQuery(rows, query = {}, options = {}) {
  const maxBuckets = options.maxBuckets ?? 500
  const filters = Array.isArray(query.filter) ? query.filter : []
  const filtered = filters.length === 0 ? rows : rows.filter((row) => filters.every((f) => matches(row, f)))
  const dimensions = Array.isArray(query.dimensions) ? query.dimensions.slice(0, 2) : []
  const metrics = Array.isArray(query.metrics) && query.metrics.length > 0 ? query.metrics.slice(0, 6) : [{ agg: 'count' }]
  const bucket = query.timeBucket
  const metricKeys = metrics.map(metricName)

  const groupKey = (row) => dimensions.map((field) => (bucket ? bucketLabel(row[field], bucket) : String(row[field] ?? ''))).join('\u0001')

  const groups = new Map()
  for (const row of filtered) {
    const key = groupKey(row)
    const bucketRows = groups.get(key)
    if (bucketRows === undefined) groups.set(key, [row])
    else bucketRows.push(row)
  }

  let out = []
  for (const [key, bucketRows] of groups) {
    const cells = key.split('\u0001')
    const record = {}
    dimensions.forEach((field, index) => { record[field] = cells[index] })
    metrics.forEach((metric) => { record[metricName(metric)] = reduce(bucketRows, metric) })
    record.__count = bucketRows.length
    out.push(record)
  }

  if (dimensions.length === 0) {
    const record = {}
    metrics.forEach((metric) => { record[metricName(metric)] = reduce(filtered, metric) })
    record.__count = filtered.length
    out = [record]
  }

  const sortMetric = query.sort?.metric ?? metricKeys[0]
  const direction = query.sort?.direction === 'asc' ? 1 : -1
  // A time axis must stay chronological even when a second dimension splits the
  // series: sorting by the measure first would hand the chart a shuffled x axis.
  const isTimeDimension = dimensions.length >= 1 && (query.timeField === dimensions[0] || bucket !== undefined)
  if (isTimeDimension) out.sort((a, b) => String(a[dimensions[0]]).localeCompare(String(b[dimensions[0]])))
  else if (query.sort?.by === 'dimension') out.sort((a, b) => String(a[dimensions[0]] ?? '').localeCompare(String(b[dimensions[0]] ?? '')) * direction)
  else out.sort((a, b) => {
    const av = sortMetric ? (a[sortMetric] ?? 0) : (a.__count ?? 0)
    const bv = sortMetric ? (b[sortMetric] ?? 0) : (b.__count ?? 0)
    const delta = (Number(av) - Number(bv)) * direction
    if (delta !== 0) return delta
    return String(a[dimensions[0]] ?? '').localeCompare(String(b[dimensions[0]] ?? ''))
  })

  const limit = Math.min(Math.max(1, Number(query.limit) || 200), maxBuckets)
  const truncated = out.length > limit
  // A time series is read from the newest end: dropping the tail would hide the
  // latest days, which is the opposite of what a daily dashboard is for.
  if (truncated) out = isTimeDimension ? out.slice(out.length - limit) : out.slice(0, limit)

  for (const record of out) delete record.__count
  return { dimensions, metrics: metricKeys, rows: out, total: filtered.length, truncated }
}
