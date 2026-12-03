// Refresh engine and schedule ticker.
//
// One ticker for every data source instead of one timer each: a tick every 30 s
// compares `nextRunAt`, so creating, editing or deleting a source needs no timer
// bookkeeping. Runs are single-flight per source and globally bounded; failures
// back off instead of hammering.
import { collect } from './datasource/index.js'
import { everyMs } from './view.js'

const BACKOFF = [60_000, 120_000, 300_000, 900_000, 1_800_000]
const TICK_MS = 30_000

/** Next occurrence of `HH:mm` local time, strictly after `from`. */
export function nextDaily(at, from = Date.now()) {
  const match = /^(\d{1,2}):(\d{2})$/.exec(String(at ?? ''))
  if (match === null) return null
  const hours = Number(match[1])
  const minutes = Number(match[2])
  const date = new Date(from)
  date.setHours(hours, minutes, 0, 0)
  if (date.getTime() <= from) date.setDate(date.getDate() + 1)
  return date.getTime()
}

/** When should this source run next, given the clock? */
export function computeNextRun(source, from = Date.now()) {
  const mode = source?.refresh?.mode
  if (mode === 'interval') {
    const period = everyMs(source.refresh.every)
    return period === null ? null : from + period
  }
  if (mode === 'daily') return nextDaily(source.refresh.at, from)
  return null
}

/**
 * @param {object} options
 * @param {object} options.store
 * @param {object} options.config Plugin config.
 * @param {object} options.logger
 * @param {() => string} options.workspace Current workspace root.
 */
export function createRefresher({ store, config, logger, workspace }) {
  const running = new Map()
  let timer = null
  let active = 0
  let stopped = false

  function log(level, message) {
    const fn = logger?.[level]
    if (typeof fn === 'function') fn.call(logger, message)
  }

  /** Run one refresh now. Concurrent calls for the same source share the first run. */
  function refresh(dataSourceId, reason = 'manual') {
    const existing = running.get(dataSourceId)
    if (existing !== undefined) return existing
    const source = store.dataSource(dataSourceId)
    if (source === undefined) return Promise.resolve({ ok: false, error: 'data source not found' })
    if (active >= (config.maxConcurrentRefreshes ?? 2)) {
      return Promise.resolve({ ok: false, error: 'too many refreshes in flight; retry in a moment' })
    }

    const task = (async () => {
      active += 1
      const startedAt = Date.now()
      try {
        const result = await collect(source, {
          workspace: workspace(),
          allowRoots: config.allowRoots ?? [],
          defaults: config,
          logger,
        })
        // The board (and with it the source) may have been deleted while the
        // collector ran; writing now would recreate the directory we just purged.
        if (store.dataSource(dataSourceId) === undefined) {
          log('info', `bi-dashboard: ${dataSourceId} was removed while collecting; discarding the result`)
          return { ok: false, error: 'the data source was removed before the refresh finished' }
        }
        const meta = await store.writeSnapshot(dataSourceId, result.rows, {
          retention: source.retention?.mode ?? 'replace',
          windowDays: source.retention?.days,
          truncated: result.truncated,
          now: startedAt,
        })
        await store.mutate((state) => {
          const target = state.dataSources[dataSourceId]
          if (target === undefined) return
          target.status = {
            lastRunAt: startedAt,
            lastOkAt: startedAt,
            lastError: null,
            rows: meta.rows,
            truncated: meta.truncated,
            revision: meta.revision,
            consecutiveFailures: 0,
            nextRunAt: computeNextRun(target, startedAt),
            durationMs: Date.now() - startedAt,
          }
          target.detail = result.detail
        })
        store.notify('refresh')
        log('info', `bi-dashboard: refreshed ${dataSourceId} (${meta.rows} rows, ${reason})`)
        return { ok: true, rows: meta.rows, revision: meta.revision, truncated: meta.truncated }
      } catch (error) {
        const message = String(error?.message ?? error)
        // A source removed while this run was in flight is not a failure worth
        // recording (and its state entry is gone anyway).
        if (store.dataSource(dataSourceId) === undefined) {
          log('info', `bi-dashboard: ${dataSourceId} was removed while refreshing; discarding the error`)
          return { ok: false, error: 'the data source was removed before the refresh finished' }
        }
        await store.mutate((state) => {
          const target = state.dataSources[dataSourceId]
          if (target === undefined) return
          const failures = (target.status?.consecutiveFailures ?? 0) + 1
          const delay = BACKOFF[Math.min(failures - 1, BACKOFF.length - 1)]
          target.status = {
            ...(target.status ?? {}),
            lastRunAt: startedAt,
            lastError: message.slice(0, 500),
            consecutiveFailures: failures,
            nextRunAt: computeNextRun(target, startedAt + delay),
            durationMs: Date.now() - startedAt,
          }
        })
        store.notify('refresh-error')
        log('warn', `bi-dashboard: refresh failed for ${dataSourceId}: ${message}`)
        return { ok: false, error: message }
      } finally {
        active -= 1
        running.delete(dataSourceId)
      }
    })()

    running.set(dataSourceId, task)
    return task
  }

  async function tick() {
    if (stopped) return
    const now = Date.now()
    for (const source of Object.values(store.state.dataSources)) {
      // `paused` is set when a dashboard deletion chose "stop updating": the
      // definition (and its schedule) is kept so it can be resumed later, but
      // nothing runs while it is detached.
      if (source.refresh?.mode === 'manual' || source.paused === true) continue
      const due = source.status?.nextRunAt
      const nextRunAt = typeof due === 'number' ? due : computeNextRun(source, now)
      if (typeof due !== 'number') {
        await store.mutate((state) => {
          const target = state.dataSources[source.id]
          if (target !== undefined) target.status = { ...(target.status ?? {}), nextRunAt }
        })
        continue
      }
      if (due <= now && !running.has(source.id)) void refresh(source.id, 'schedule')
    }
  }

  function start() {
    if (timer !== null) return
    void tick()
    timer = setInterval(() => { void tick() }, TICK_MS)
    timer.unref?.()
  }

  function stop() {
    stopped = true
    if (timer !== null) clearInterval(timer)
    timer = null
  }

  /** Resolve when the run for this source (if any) has settled. */
  function settled(dataSourceId) {
    const task = running.get(dataSourceId)
    if (task === undefined) return Promise.resolve()
    return task.then(() => undefined, () => undefined)
  }

  return { refresh, start, stop, settled, get running() { return [...running.keys()] } }
}
