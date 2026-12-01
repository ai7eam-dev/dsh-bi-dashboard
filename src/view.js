// Card data assembly: rows -> aggregated series, with a small cache keyed by
// (data-source revision, card query). The browser asks for whole dashboards;
// the host never sends raw rows, only the few points a chart needs.
import { profile, runQuery } from './query.js'
import { stableKey } from './ids.js'

const CARD_LIMIT = 400
const cache = new Map()

function cardKey(dataSourceId, revision, card) {
  return `${dataSourceId}:${revision}:${stableKey({ v: card.viz, q: card.query })}`
}

/** Aggregated series for one card, or a stable error string. */
export function cardData(rows, card) {
  try {
    const result = runQuery(rows, card.query ?? {}, { maxBuckets: CARD_LIMIT })
    return {
      dimensions: result.dimensions,
      metrics: result.metrics,
      rows: result.rows,
      total: result.total,
      truncated: result.truncated,
    }
  } catch (error) {
    return { error: String(error?.message ?? error) }
  }
}

/** Cache entries are keyed by content, so a bounded map with FIFO eviction is enough. */
function remember(key, value) {
  cache.set(key, value)
  if (cache.size > 400) {
    const oldest = cache.keys().next().value
    if (oldest !== undefined) cache.delete(oldest)
  }
  return value
}

/**
 * One dashboard as the browser needs it.
 * @param {object} store
 * @param {object} dashboard
 * @param {{ now?: number, staleAfterMissedRuns?: number }} options
 */
export async function buildDashboard(store, dashboard, options = {}) {
  const source = store.dataSource(dashboard.dataSourceId)
  const snapshot = await store.readRows(dashboard.dataSourceId)
  const rows = snapshot?.rows ?? []
  const revision = snapshot?.revision ?? 0
  const meta = await store.readMeta(dashboard.dataSourceId)
  const status = source?.status ?? {}
  const now = options.now ?? Date.now()

  const cards = dashboard.cards.map((card) => {
    const key = cardKey(dashboard.dataSourceId, revision, card)
    const cached = cache.get(key)
    if (cached !== undefined) return { ...card, data: cached }
    return { ...card, data: remember(key, snapshot === null ? { dimensions: [], metrics: [], rows: [], total: 0, empty: true } : cardData(rows, card)) }
  })

  return {
    id: dashboard.id,
    title: dashboard.title,
    description: dashboard.description ?? '',
    order: dashboard.order ?? 0,
    cards,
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
