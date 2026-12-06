// Card data assembly: rows -> aggregated series, with a small cache keyed by
// (data-source revision, effective card query). The browser asks for whole
// dashboards; the host never sends raw rows, only the few points a chart needs.
//
// "Effective query" is the stored query plus two runtime inputs:
//  - card controls (tabs/toggles the user clicked in the panel),
//  - dashboard filters injected through `$dashboardFilter.<name>` placeholders.
// The stored card is never rewritten by either; only the compiled data changes.
import { profile, runQuery, resolveFilterVariables, downsampleResult, toNumber, toTime } from './query.js'
import { stableKey } from './ids.js'

const CARD_LIMIT = 2000
const cache = new Map()

function cardKey(dataSourceId, revision, card, panels) {
  return `${dataSourceId}:${revision}:${stableKey({
    v: card.viz,
    q: card.query,
    p: panels?.map((panel) => ({ v: panel.viz, q: panel.query })),
    w: card.layout?.w ?? 6,
  })}`
}

function emptyData() {
  return { dimensions: [], metrics: [], columns: [], rows: [], total: 0 }
}

function columnsOf(query, metricKeys) {
  const columns = []
  for (const field of query.dimensions ?? []) columns.push({ name: field, kind: 'dimension' })
  const metrics = query.metrics ?? []
  metricKeys.forEach((key, index) => {
    const metric = metrics[index] ?? {}
    columns.push({
      name: key,
      kind: 'metric',
      agg: metric.agg,
      ...(metric.field === undefined ? {} : { field: metric.field }),
      // Presentation travels with the column so renderers do not re-derive it.
      ...(metric.label === undefined ? {} : { label: metric.label }),
      ...(metric.format === undefined ? {} : { format: metric.format }),
      ...(metric.unit === undefined ? {} : { unit: metric.unit }),
    })
  })
  return columns
}

function downsampleTarget(card, query) {
  if (query.points !== undefined) return query.points
  // ~60 points per grid column is about one point per 8 CSS pixels; a wide card
  // keeps more detail, a narrow one sheds it without visible loss.
  return Math.min(1200, Math.max(80, Math.round((card.layout?.w ?? 6) * 60)))
}

/**
 * Aggregated data for one card.
 * @param {object[]} rows
 * @param {{ viz?: string, query?: object, layout?: object }} card
 * @param {{ downsample?: boolean }} [options]
 */
export function cardData(rows, card, options = {}) {
  try {
    const query = card.query ?? {}
    const result = runQuery(rows, query, { maxBuckets: CARD_LIMIT })
    const columns = columnsOf(query, result.metrics)
    let data = {
      dimensions: result.dimensions,
      metrics: result.metrics,
      columns,
      rows: result.rows,
      total: result.total,
      truncated: result.truncated,
    }
    if (query.totals === true) {
      data.totals = {}
      const definitions = Array.isArray(query.metrics) ? query.metrics : []
      result.metrics.forEach((key, index) => {
        const agg = definitions[index]?.agg ?? 'sum'
        const numbers = result.rows.map((row) => toNumber(row[key])).filter((n) => n !== undefined)
        if (numbers.length === 0) { data.totals[key] = null; return }
        // Totals are aggregate-aware: summing an average would be wrong.
        if (agg === 'avg') data.totals[key] = numbers.reduce((a, b) => a + b, 0) / numbers.length
        else if (agg === 'min') data.totals[key] = Math.min(...numbers)
        else if (agg === 'max') data.totals[key] = Math.max(...numbers)
        else if (agg === 'first' || agg === 'last' || agg === 'distinct' || agg === 'collect') data.totals[key] = null
        else data.totals[key] = numbers.reduce((a, b) => a + b, 0)
      })
    }
    const mode = query.downsample
    if (mode !== undefined && mode !== 'none') {
      // `auto` only thins trend charts; a table must show the rows it was asked
      // for and a heatmap is already a dense grid.
      const auto = mode === 'auto'
      const eligible = !auto || card.viz === 'line' || card.viz === 'area'
      if (eligible && result.rows.length > downsampleTarget(card, query)) {
        data = downsampleResult(data, {
          target: downsampleTarget(card, query),
          mode: mode === 'minmax' ? 'minmax' : 'lttb',
        })
      }
    }
    return data
  } catch (error) {
    return { ...emptyData(), error: String(error?.message ?? error) }
  }
}

/** Markdown templates bind `{{field}}`; the binding table is built server-side. */
function bindingsOf(query, data) {
  const bindings = {}
  const row = data.rows?.[0]
  if (row === undefined) return bindings
  for (const field of data.dimensions ?? []) bindings[field] = row[field]
  const metrics = Array.isArray(query.metrics) ? query.metrics : []
  for (const [index, key] of (data.metrics ?? []).entries()) {
    const metric = metrics[index] ?? {}
    bindings[key] = row[key]
    if (metric.field !== undefined) bindings[metric.field] = row[key]
  }
  return bindings
}

/** Distinct values for an `optionsFrom: 'distinct'` control. */
function distinctValues(rows, field, columns) {
  const column = columns.find((entry) => entry.name === field)
  const values = new Map()
  for (const row of rows) {
    const raw = row[field]
    if (raw === undefined || raw === null || raw === '') continue
    const key = String(raw)
    if (!values.has(key)) values.set(key, raw)
  }
  const list = [...values.keys()]
  if (column?.type === 'number') list.sort((a, b) => (toNumber(a) ?? 0) - (toNumber(b) ?? 0))
  else if (column?.type === 'time') list.sort((a, b) => (toTime(a) ?? 0) - (toTime(b) ?? 0))
  else list.sort((a, b) => a.localeCompare(b, 'zh-CN'))
  return { options: list.slice(0, 50), optionsTruncated: list.length > 50 }
}

function enrichControls(card, rows, columns) {
  if (!Array.isArray(card.controls)) return card.controls
  return card.controls.map((control) => {
    if (control.optionsFrom !== 'distinct' || control.values !== undefined) return control
    const distinct = distinctValues(rows, control.field, columns)
    return { ...control, ...distinct }
  })
}

/** Enrich declarative dashboard filter widgets with distinct candidate values. */
function enrichDashboardFilters(dashboard, rows, columns) {
  if (!Array.isArray(dashboard.filters)) return undefined
  return dashboard.filters.map((filter) => {
    if (filter === null || typeof filter !== 'object') return filter
    if (filter.optionsFrom !== 'distinct' || filter.options !== undefined) return filter
    const distinct = distinctValues(rows, filter.field, columns)
    return { ...filter, ...distinct }
  })
}

/**
 * Add the user's control selections to a card query (and every composite
 * panel's query).
 * @param {object} card
 * @param {Record<string, unknown>} values
 */
export function applyControlValues(card, values = {}) {
  if (!Array.isArray(card.controls) || card.controls.length === 0) return card
  const extra = []
  for (const control of card.controls) {
    if (control === null || typeof control !== 'object') continue
    const id = control.id ?? control.field
    const raw = values[id]
    if (raw === undefined || raw === null || raw === '') continue
    const list = (Array.isArray(raw) ? raw : [raw]).filter((value) => value !== undefined && value !== null && value !== '')
    if (list.length === 0) continue
    const op = control.op ?? (control.multiple === true || control.type === 'chips' || list.length > 1 ? 'in' : 'eq')
    if (op === 'in') extra.push({ field: control.field, op: 'in', value: list.map(String) })
    else if (op === 'contains') extra.push({ field: control.field, op: 'contains', value: String(list[0]) })
    else extra.push({ field: control.field, op: 'eq', value: String(list[0]) })
  }
  if (extra.length === 0) return card
  const merge = (query = {}) => ({ ...query, filter: [...(Array.isArray(query.filter) ? query.filter : []), ...extra] })
  return {
    ...card,
    query: merge(card.query),
    ...(Array.isArray(card.panels) ? { panels: card.panels.map((panel) => ({ ...panel, query: merge(panel.query) })) } : {}),
  }
}

/** Resolve `$dashboardFilter.*` in a card query and all of its panels. */
function resolveCardFilters(card, filters) {
  const query = resolveFilterVariables(card.query ?? {}, filters)
  if (!Array.isArray(card.panels)) return { ...card, query }
  return {
    ...card,
    query,
    panels: card.panels.map((panel) => ({ ...panel, query: resolveFilterVariables(panel.query ?? {}, filters) })),
  }
}

function mergeColorMaps(...maps) {
  const out = {}
  let any = false
  for (const map of maps) {
    if (map === undefined || map === null || typeof map !== 'object') continue
    for (const [key, value] of Object.entries(map)) {
      if (typeof value !== 'string') continue
      out[key] = value
      any = true
    }
  }
  return any ? out : undefined
}

/** KPI trend: sample the same metrics over a time bucket for a delta + sparkline. */
function trendData(rows, card, sourceColumns) {
  const query = card.query ?? {}
  if (card.viz !== 'kpi' || query.trend === undefined) return undefined
  const trend = query.trend !== null && typeof query.trend === 'object' ? query.trend : {}
  const field = trend.field ?? query.timeField ?? sourceColumns.find((column) => column.type === 'time')?.name
  if (field === undefined) return undefined
  const bucket = trend.bucket ?? query.timeBucket ?? 'day'
  const points = Math.min(400, Math.max(3, trend.points ?? 30))
  const trendQuery = {
    dimensions: [field],
    metrics: Array.isArray(query.metrics) && query.metrics.length > 0 ? query.metrics : [{ agg: 'count' }],
    // A KPI trend must react to the same dashboard filters as the KPI itself.
    ...(Array.isArray(query.filter) && query.filter.length > 0 ? { filter: query.filter } : {}),
    timeBucket: bucket,
    sort: { by: 'dimension', direction: 'asc' },
    limit: points,
  }
  const data = cardData(rows, { viz: 'line', query: trendQuery, layout: { w: 12 } })
  if (data.error !== undefined || data.rows.length === 0) return undefined
  const labels = data.rows.map((row) => String(row[field] ?? ''))
  const series = data.metrics.map((key, index) => ({
    key,
    field: trendQuery.metrics[index]?.field,
    values: data.rows.map((row) => {
      const value = row[key]
      return typeof value === 'number' ? value : undefined
    }),
  }))
  return { field, bucket, labels, series }
}

function assemble(rows, card, sourceColumns = []) {
  if (card.viz === 'composite') {
    const panels = (card.panels ?? []).map((panel) => ({
      ...panel,
      data: panel.viz === 'line' || panel.viz === 'area' || panel.viz === 'bar' || panel.viz === 'hbar'
        ? cardData(rows, { viz: panel.viz, query: panel.query, layout: card.layout })
        : emptyData(),
    }))
    return {
      data: panels[0]?.data ?? emptyData(),
      panels,
    }
  }
  const query = card.query ?? {}
  const isMarkdown = card.viz === 'markdown'
  if (isMarkdown && (query.metrics?.length ?? 0) === 0 && (query.dimensions?.length ?? 0) === 0) {
    return { data: emptyData() }
  }
  const data = cardData(rows, { viz: card.viz, query, layout: card.layout })
  if (isMarkdown) data.bindings = bindingsOf(query, data)
  if (data.columns === undefined) data.columns = columnsOf(query, data.metrics ?? [])
  const trend = trendData(rows, card, sourceColumns)
  if (trend !== undefined) data.trend = trend
  return { data }
}

function remember(key, value) {
  cache.set(key, value)
  if (cache.size > 600) {
    const oldest = cache.keys().next().value
    if (oldest !== undefined) cache.delete(oldest)
  }
  return value
}

/**
 * One dashboard as the browser needs it.
 * @param {object} store
 * @param {object} dashboard
 * @param {{ now?: number, staleAfterMissedRuns?: number, filters?: Record<string, Record<string, unknown>>, controls?: Record<string, Record<string, Record<string, unknown>>> }} options
 */
export async function buildDashboard(store, dashboard, options = {}) {
  const source = store.dataSource(dashboard.dataSourceId)
  const snapshot = await store.readRows(dashboard.dataSourceId)
  const rows = snapshot?.rows ?? []
  const revision = snapshot?.revision ?? 0
  const meta = await store.readMeta(dashboard.dataSourceId)
  const status = source?.status ?? {}
  const now = options.now ?? Date.now()
  const filters = options.filters?.[dashboard.id] ?? {}
  const controlValues = options.controls?.[dashboard.id] ?? {}
  // Profiling every row just to fill control options would be wasteful on a
  // 200k-row source; only do it when a card actually asks for distinct options.
  const needsColumns = (Array.isArray(dashboard.filters) && dashboard.filters.some((filter) => filter?.optionsFrom === 'distinct' && filter.options === undefined))
    || dashboard.cards.some((card) => (Array.isArray(card.controls)
      && card.controls.some((control) => control?.optionsFrom === 'distinct' && control.values === undefined))
      || (card?.viz === 'kpi' && card?.query?.trend !== undefined && card.query.trend?.field === undefined))
  const sourceColumns = needsColumns && snapshot !== null ? profile(rows) : []
  const filterWidgets = enrichDashboardFilters(dashboard, rows, sourceColumns)

  const cards = dashboard.cards.map((stored) => {
    const withControls = applyControlValues(stored, controlValues[stored.id])
    const effective = resolveCardFilters(withControls, filters)
    const panels = effective.panels
    const colorMap = mergeColorMaps(dashboard.colorMap, effective.query?.colorMap, effective.colorMap)
    const controls = enrichControls(withControls, rows, sourceColumns)
    const key = cardKey(dashboard.dataSourceId, revision, effective, panels)

    let assembled = cache.get(key)
    if (assembled === undefined) {
      assembled = snapshot === null ? { data: { ...emptyData(), empty: true } } : assemble(rows, effective, sourceColumns)
      remember(key, assembled)
    }
    return {
      ...stored,
      ...(controls === undefined ? {} : { controls }),
      ...(colorMap === undefined ? {} : { colorMap }),
      data: assembled.data,
      ...(assembled.panels === undefined ? {} : { panels: assembled.panels }),
    }
  })

  return {
    id: dashboard.id,
    title: dashboard.title,
    description: dashboard.description ?? '',
    order: dashboard.order ?? 0,
    ...(dashboard.colorMap === undefined ? {} : { colorMap: dashboard.colorMap }),
    ...(dashboard.groups === undefined ? {} : { groups: dashboard.groups }),
    ...(filterWidgets === undefined ? {} : { filterWidgets }),
    cards,
    filters: Object.keys(filters).length === 0 ? {} : filters,
    source: source === undefined ? null : {
      id: source.id,
      kind: source.kind,
      refresh: source.refresh,
      retention: source.retention,
      detail: source.detail ?? '',
    },
    status: {
      lastRunAt: status.lastRunAt ?? meta?.ranAt ?? null,
      lastOkAt: status.lastOkAt ?? null,
      lastError: status.lastError ?? null,
      rows: meta?.rows ?? 0,
      truncated: meta?.truncated === true,
      refreshMode: source?.refresh?.mode ?? 'manual',
      nextRunAt: status.nextRunAt ?? null,
      stale: isStale(status, source, now, options),
      age: status.lastOkAt ?? null,
    },
  }
}

function isStale(status, source, now, options) {
  const lastOk = status?.lastOkAt
  if (typeof lastOk !== 'number') return false
  const mode = source?.refresh?.mode
  const missed = options.staleAfterMissedRuns ?? 2
  let period = null
  if (mode === 'interval') period = everyMs(source.refresh.every)
  if (mode === 'daily') period = 86_400_000
  if (period === null) return false
  return now - lastOk > period * missed
}

/** '15m' | '1h' | '1d' -> milliseconds. */
export function everyMs(every) {
  const match = /^(\d+)([mhd])$/.exec(String(every ?? ''))
  if (match === null) return null
  const n = Number(match[1])
  return match[2] === 'm' ? n * 60_000 : match[2] === 'h' ? n * 3_600_000 : n * 86_400_000
}

/** Everything the panel renders, in one payload. */
export async function buildView(store, options = {}) {
  const dashboards = [...store.state.dashboards].sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.createdAt - b.createdAt)
  const view = []
  for (const dashboard of dashboards) view.push(await buildDashboard(store, dashboard, options))
  return {
    version: store.state.version,
    focus: store.state.focus ?? null,
    dashboards: view,
    generatedAt: Date.now(),
  }
}

/** Drop every cached card for a data source (called after a refresh). */
export function invalidate(dataSourceId) {
  for (const key of [...cache.keys()]) if (key.startsWith(`${dataSourceId}:`)) cache.delete(key)
}

export { profile }
