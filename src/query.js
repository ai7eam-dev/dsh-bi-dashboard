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
  // Cardinality is a warning signal ("this axis will be mush"), so a 200-row
  // sample would under-count a long daily series badly. Count distinct over a
  // larger slice while keeping type/null inference cheap.
  const cardinalitySample = rows.length > 5000 ? rows.slice(0, 5000) : rows
  return names.map((name) => {
    const values = sample.map((row) => row[name])
    const type = inferType(name, values)
    const nulls = values.filter((v) => v === undefined || v === null || (typeof v === 'string' && NULL_TOKENS.has(v.trim().toLowerCase()))).length
    const distinct = new Set(cardinalitySample.map((row) => (row[name] === null || row[name] === undefined ? '\u0000null' : String(row[name])))).size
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
      const [lo, hi] = Array.isArray(filter.value) ? filter.value : []
      const n = toNumber(value)
      const nlo = toNumber(lo)
      const nhi = toNumber(hi)
      if (n !== undefined && nlo !== undefined && nhi !== undefined) return n >= nlo && n <= nhi
      // A brushed date range is a `between` over two date strings, not numbers.
      const t = toTime(value)
      const tlo = toTime(lo)
      const thi = toTime(hi)
      return t !== undefined && tlo !== undefined && thi !== undefined && t >= tlo && t <= thi
    }
    case 'before': return (toTime(value) ?? NaN) < (toTime(filter.value) ?? NaN)
    case 'after': return (toTime(value) ?? NaN) > (toTime(filter.value) ?? NaN)
    default: return true
  }
}

/** The output key for a metric definition: `avg_price`, or `count`. */
export function metricKey(metric) {
  if (metric?.agg === 'count') return 'count'
  return `${metric?.agg}_${metric?.field ?? '*'}`
}

function metricName(metric) {
  return metricKey(metric)
}

/** Parse a cell that should hold an array (real array or JSON text). */
function asArrayValue(value) {
  if (Array.isArray(value)) return value
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
      try {
        const parsed = JSON.parse(trimmed)
        if (Array.isArray(parsed)) return parsed
      } catch { /* not JSON: fall through to delimiter splitting */ }
    }
    if (trimmed !== '') return trimmed.split(/[,;\s]+/).filter((part) => part !== '')
  }
  return undefined
}

function reduce(rows, metric) {
  const field = metric.field
  if (metric.agg === 'count') return rows.length
  if (field === undefined) return metric.agg === 'distinct' ? null : rows.length
  if (metric.agg === 'first') return rows[0]?.[field] ?? null
  if (metric.agg === 'last') return rows[rows.length - 1]?.[field] ?? null
  // `collect` is what feeds a sparkline column: it keeps every value in the
  // group, in source order, as one array cell.
  if (metric.agg === 'collect') {
    const out = []
    for (const row of rows) {
      const cell = row[field]
      const values = asArrayValue(cell)
      if (values === undefined) {
        const n = toNumber(cell)
        if (n !== undefined) out.push(n)
        continue
      }
      for (const value of values) {
        const n = toNumber(value)
        out.push(n === undefined ? value : n)
      }
    }
    return out
  }
  const numbers = rows.map((row) => toNumber(row[field])).filter((n) => n !== undefined)
  switch (metric.agg) {
    case 'sum': return numbers.reduce((a, b) => a + b, 0)
    case 'avg': return numbers.length === 0 ? null : numbers.reduce((a, b) => a + b, 0) / numbers.length
    case 'min': return numbers.length === 0 ? null : Math.min(...numbers)
    case 'max': return numbers.length === 0 ? null : Math.max(...numbers)
    case 'distinct': return new Set(rows.map((row) => String(row[field]))).size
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
  const maxBuckets = options.maxBuckets ?? 2000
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

/**
 * Resolve `$dashboardFilter.<name>` placeholders inside a card's filters.
 *
 * The dashboard owns the filter state (a clicked industry, a brushed date
 * range); cards declare the dependency in their query. An unresolved variable
 * drops the filter instead of matching nothing, so a card is never "empty
 * because the user has not clicked anything yet".
 *
 * @param {object} query
 * @param {Record<string, unknown>} [values] Dashboard-level filter values.
 */
export function resolveFilterVariables(query, values = {}) {
  const filters = Array.isArray(query.filter) ? query.filter : []
  const out = []
  for (const filter of filters) {
    const result = resolveFilterValue(filter, values)
    if (result !== null) out.push(result)
  }
  return { ...query, filter: out }
}

function filterVariable(value) {
  if (typeof value !== 'string') return undefined
  const match = /^\$dashboardFilter\.(.+)$/.exec(value.trim())
  return match === null ? undefined : match[1]
}

function resolveFilterValue(filter, values) {
  const placeholder = filterVariable(filter.value)
  const listPlaceholders = Array.isArray(filter.value) ? filter.value.map(filterVariable) : undefined
  if (placeholder === undefined && (listPlaceholders === undefined || listPlaceholders.every((v) => v === undefined))) {
    return filter
  }
  let value
  if (placeholder !== undefined) {
    const key = placeholder
    if (!(key in values)) return null
    value = values[key]
    if (value === undefined || value === null || value === '') return null
  } else {
    const picked = []
    for (const key of listPlaceholders ?? []) {
      if (key !== undefined) {
        if (!(key in values)) return null
        picked.push(values[key])
      }
    }
    if (picked.some((v) => v === undefined || v === null || v === '')) return null
    value = picked
  }
  // A brush writes `{ from, to }`; expand it according to the operator.
  const range = value !== null && typeof value === 'object' && !Array.isArray(value) ? value : undefined
  if (range !== undefined) {
    if (filter.op === 'after' || filter.op === 'gte') return { ...filter, value: range.from }
    if (filter.op === 'before' || filter.op === 'lte') return { ...filter, value: range.to }
    if (filter.op === 'between') return { ...filter, value: [range.from, range.to] }
    if (filter.op === 'eq' || filter.op === undefined) return { ...filter, op: 'between', value: [range.from, range.to] }
    return { ...filter, value: range.from }
  }
  if (Array.isArray(value)) {
    if (filter.op === 'between') return { ...filter, value: value.slice(0, 2) }
    if (filter.op === 'eq' || filter.op === undefined) {
      return value.length === 1 ? { ...filter, op: 'eq', value: value[0] } : { ...filter, op: 'in', value }
    }
    return { ...filter, value }
  }
  if (Array.isArray(filter.value)) return { ...filter, value: [value] }
  // A single cleaned value against `between` means an exact day/instant.
  if (filter.op === 'between') return { ...filter, value: [value, value] }
  return { ...filter, value }
}

/** Largest-triangle-three-buckets indices. Nones are skipped, extremes kept. */
export function lttbIndices(values, threshold) {
  const n = values.length
  if (threshold >= n || threshold <= 0) return values.map((_, index) => index)
  if (threshold <= 2) return n <= 1 ? [0] : [0, n - 1]
  const sampled = [0]
  const every = (n - 2) / (threshold - 2)
  let anchor = 0
  for (let i = 0; i < threshold - 2; i += 1) {
    const avgStart = Math.floor((i + 1) * every) + 1
    const avgEnd = Math.min(Math.floor((i + 2) * every) + 1, n)
    let avgX = 0
    let avgY = 0
    let count = 0
    for (let j = avgStart; j < avgEnd; j += 1) {
      const v = values[j]
      if (typeof v !== 'number' || !Number.isFinite(v)) continue
      avgX += j
      avgY += v
      count += 1
    }
    if (count === 0) {
      avgX = avgEnd
      avgY = values[Math.min(avgEnd, n - 1)] ?? 0
    } else {
      avgX /= count
      avgY /= count
    }
    const rangeStart = Math.floor(i * every) + 1
    const rangeEnd = Math.min(Math.floor((i + 1) * every) + 1, n - 1)
    let maxArea = -1
    let maxIndex = rangeStart
    const anchorValue = values[anchor]
    for (let j = rangeStart; j <= rangeEnd && j < n - 1; j += 1) {
      const v = values[j]
      if (typeof v !== 'number' || !Number.isFinite(v)) continue
      const area = Math.abs((anchorValue - avgY) * (j - avgX) - (anchorValue - v) * (anchor - avgX))
      if (area > maxArea) {
        maxArea = area
        maxIndex = j
      }
    }
    sampled.push(maxIndex)
    anchor = maxIndex
  }
  sampled.push(n - 1)
  return [...new Set(sampled)].sort((a, b) => a - b)
}

/** Keep the local min and max of every bucket so spikes survive sampling. */
export function minmaxIndices(values, threshold) {
  const n = values.length
  if (threshold >= n || threshold <= 2) return n <= 1 ? [0] : [0, n - 1]
  const buckets = Math.max(1, Math.floor(threshold / 2))
  const out = new Set([0, n - 1])
  for (let b = 0; b < buckets; b += 1) {
    const start = Math.floor((b * n) / buckets)
    const end = Math.min(Math.floor(((b + 1) * n) / buckets), n)
    let minIndex = -1
    let maxIndex = -1
    for (let j = start; j < end; j += 1) {
      const v = values[j]
      if (typeof v !== 'number' || !Number.isFinite(v)) continue
      if (minIndex === -1 || v < values[minIndex]) minIndex = j
      if (maxIndex === -1 || v > values[maxIndex]) maxIndex = j
    }
    if (minIndex >= 0) out.add(minIndex)
    if (maxIndex >= 0) out.add(maxIndex)
  }
  return [...out].sort((a, b) => a - b)
}

/**
 * Downsample an aggregated result without shuffling its x axis.
 *
 * Every series is sampled independently and the kept x indices are unioned, so
 * a split series (one line per vendor) is thinned consistently: a bucket is
 * either present for all series or for none.
 *
 * @param {{ dimensions: string[], metrics: string[], rows: object[], [key: string]: unknown }} result
 * @param {{ target?: number, mode?: 'lttb'|'minmax' }} [options]
 */
export function downsampleResult(result, options = {}) {
  const rows = Array.isArray(result.rows) ? result.rows : []
  const dimensions = result.dimensions ?? []
  const metrics = result.metrics ?? []
  const target = Math.max(3, Math.floor(options.target ?? 400))
  const mode = options.mode === 'minmax' ? 'minmax' : 'lttb'
  const xDimension = dimensions[0]
  if (xDimension === undefined || rows.length <= target) return { ...result, downsampled: null }

  const xs = []
  const indexOfX = new Map()
  for (const row of rows) {
    const x = String(row[xDimension] ?? '')
    if (!indexOfX.has(x)) {
      indexOfX.set(x, xs.length)
      xs.push(x)
    }
  }
  if (xs.length <= target) return { ...result, downsampled: null }

  const series = new Map()
  const addSeries = (key, values) => {
    if (!series.has(key)) series.set(key, values)
  }
  if (dimensions.length >= 2) {
    const seriesDimension = dimensions[1]
    const metric = metrics[0]
    const buffers = new Map()
    for (const row of rows) {
      const name = String(row[seriesDimension] ?? '')
      if (!buffers.has(name)) buffers.set(name, new Array(xs.length).fill(null))
      const index = indexOfX.get(String(row[xDimension] ?? ''))
      if (index !== undefined) buffers.get(name)[index] = row[metric]
    }
    for (const [name, values] of buffers) addSeries(name, values)
  } else {
    for (const metric of metrics) {
      const values = new Array(xs.length).fill(null)
      for (const row of rows) {
        const index = indexOfX.get(String(row[xDimension] ?? ''))
        if (index !== undefined) values[index] = row[metric]
      }
      addSeries(metric, values)
    }
  }

  const pick = mode === 'minmax' ? minmaxIndices : lttbIndices
  const selected = new Set([0, xs.length - 1])
  for (const values of series.values()) {
    for (const index of pick(values, target)) selected.add(index)
  }
  if (selected.size >= xs.length) return { ...result, downsampled: null }

  const kept = rows.filter((row) => selected.has(indexOfX.get(String(row[xDimension] ?? ''))))
  return {
    ...result,
    rows: kept,
    downsampled: { from: rows.length, to: kept.length, buckets: xs.length, mode },
  }
}
