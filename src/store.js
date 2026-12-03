// Durable state and snapshot storage under <DSH_HOME>/bi-dashboard.
//
// Everything is plain JSON on disk: dashboards and data-source definitions in
// `state.json`, one append-only NDJSON file per data source for the rows, and a
// `meta.json` beside it for the refresh bookkeeping. Writes are serialized and
// land through a temp file + rename, so a crash mid-write cannot truncate the
// live file.
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { newId } from './ids.js'

const STATE_VERSION = 1

function emptyState() {
  return { version: STATE_VERSION, dashboards: [], dataSources: {}, focus: null }
}

async function readJson(path) {
  try {
    return JSON.parse(await readFile(path, 'utf8'))
  } catch (error) {
    if (error && error.code === 'ENOENT') return undefined
    throw error
  }
}

async function writeFileAtomic(path, content) {
  await mkdir(dirname(path), { recursive: true })
  const tmp = `${path}.${process.pid}.${Date.now()}.tmp`
  await writeFile(tmp, content)
  await rename(tmp, path)
}

/**
 * @param {object} options
 * @param {string} options.dir   Plugin data directory.
 * @param {object} options.logger Cordis logger.
 * @param {{ maxRows: number, maxBytes: number }} options.limits
 */
export function createStore({ dir, logger, limits }) {
  const statePath = join(dir, 'state.json')
  const snapshotsDir = join(dir, 'snapshots')
  const scriptsDir = join(dir, 'scripts')

  let state = emptyState()
  let saveChain = Promise.resolve()
  const listeners = new Set()
  /** @type {Map<string, { revision: number, rows: object[], columns: object[], truncated: boolean }>} */
  const rowCache = new Map()
  // A removed data source must never come back to life: a refresh that was
  // already collecting would otherwise write its snapshot after the purge.
  const retired = new Set()
  let loaded = false

  function notify(reason) {
    for (const listener of listeners) {
      try {
        listener(reason)
      } catch (error) {
        logger?.warn?.(`bi-dashboard: listener failed (${String(error)})`)
      }
    }
  }

  async function load() {
    const stored = await readJson(statePath)
    if (stored && typeof stored === 'object' && stored.version === STATE_VERSION) {
      state = {
        version: STATE_VERSION,
        dashboards: Array.isArray(stored.dashboards) ? stored.dashboards : [],
        dataSources: stored.dataSources && typeof stored.dataSources === 'object' ? stored.dataSources : {},
        focus: stored.focus ?? null,
      }
    } else if (stored !== undefined) {
      logger?.warn?.('bi-dashboard: state.json has an unknown shape; starting from an empty state')
    }
    loaded = true
    return state
  }

  function save() {
    const payload = JSON.stringify(state, null, 2)
    saveChain = saveChain.then(() => writeFileAtomic(statePath, payload)).catch((error) => {
      logger?.error?.(`bi-dashboard: cannot write state.json (${String(error)})`)
    })
    return saveChain
  }

  /** Apply a mutation to the in-memory state and persist it. */
  async function mutate(fn) {
    if (!loaded) await load()
    const result = fn(state)
    await save()
    notify('state')
    return result
  }

  function dashboard(id) {
    return state.dashboards.find((d) => d.id === id)
  }

  function dataSource(id) {
    return state.dataSources[id]
  }

  function dashboardsOf(dataSourceId) {
    return state.dashboards.filter((d) => d.dataSourceId === dataSourceId)
  }

  function snapshotPaths(dataSourceId) {
    const base = join(snapshotsDir, dataSourceId)
    return {
      base,
      data: join(base, 'data.ndjson'),
      meta: join(base, 'meta.json'),
    }
  }

  function scriptDir(dataSourceId) {
    return join(scriptsDir, dataSourceId)
  }

  /** Read the refresh bookkeeping without touching the rows. */
  async function readMeta(dataSourceId) {
    return (await readJson(snapshotPaths(dataSourceId).meta)) ?? null
  }

  /**
   * Load rows for a data source, keeping the parsed array in memory until the
   * next write. Returns null when nothing has been collected yet.
   */
  async function readRows(dataSourceId) {
    const cached = rowCache.get(dataSourceId)
    if (cached !== undefined) return cached
    const paths = snapshotPaths(dataSourceId)
    let raw
    try {
      raw = await readFile(paths.data, 'utf8')
    } catch (error) {
      if (error && error.code === 'ENOENT') return null
      throw error
    }
    const rows = []
    let skipped = 0
    for (const line of raw.split('\n')) {
      if (line === '') continue
      try {
        const row = JSON.parse(line)
        if (row && typeof row === 'object' && !Array.isArray(row)) rows.push(row)
        else skipped += 1
      } catch {
        skipped += 1
      }
    }
    const meta = (await readMeta(dataSourceId)) ?? {}
    const entry = {
      revision: meta.revision ?? 0,
      rows,
      truncated: meta.truncated === true,
      skipped,
    }
    rowCache.set(dataSourceId, entry)
    return entry
  }

  /**
   * Persist one finished refresh.
   * @param {string} dataSourceId
   * @param {object[]} rows Rows produced by the adapter, already validated.
   * @param {{ retention: 'replace'|'append'|'window', windowDays?: number, truncated: boolean, now: number }} plan
   */
  async function writeSnapshot(dataSourceId, rows, plan) {
    if (retired.has(dataSourceId)) throw new Error('the data source was deleted; discarding this refresh')
    const paths = snapshotPaths(dataSourceId)
    const previous = (await readMeta(dataSourceId)) ?? { revision: 0 }
    const revision = (previous.revision ?? 0) + 1
    let written = rows
    let total = rows.length

    if (plan.retention === 'replace') {
      const body = rows.map((row) => JSON.stringify(row)).join('\n')
      await writeFileAtomic(paths.data, body === '' ? '' : `${body}\n`)
    } else {
      // Both append modes keep what is already on disk; `window` also drops the
      // rows that fell out of the retention period.
      const previousRows = (await readRows(dataSourceId))?.rows ?? []
      let kept = previousRows
      if (plan.retention === 'window') {
        const cutoff = plan.now - (plan.windowDays ?? 90) * 86400_000
        kept = previousRows.filter((row) => {
          const stamp = row.__fetchedAt
          return typeof stamp === 'number' && stamp >= cutoff
        })
      }
      let combined = [...kept, ...rows]
      if (combined.length > limits.maxRows) combined = combined.slice(combined.length - limits.maxRows)
      total = combined.length
      const body = combined.map((row) => JSON.stringify(row)).join('\n')
      await writeFileAtomic(paths.data, body === '' ? '' : `${body}\n`)
    }

    const meta = {
      revision,
      ranAt: plan.now,
      rows: total,
      lastBatchRows: rows.length,
      truncated: plan.truncated === true,
      retention: plan.retention,
    }
    await writeFileAtomic(paths.meta, JSON.stringify(meta, null, 2))
    rowCache.delete(dataSourceId)
    return meta
  }

  /** Drop cached rows and files for a removed data source. */
  async function dropSnapshot(dataSourceId) {
    rowCache.delete(dataSourceId)
    const paths = snapshotPaths(dataSourceId)
    await writeFileAtomic(paths.data, '')
    await writeFileAtomic(paths.meta, JSON.stringify({ revision: 0, rows: 0 }, null, 2))
  }

  /** Delete the snapshot directory of a removed data source (no orphan files left behind). */
  async function removeSnapshot(dataSourceId) {
    rowCache.delete(dataSourceId)
    await rm(snapshotPaths(dataSourceId).base, { recursive: true, force: true })
    await rm(scriptDir(dataSourceId), { recursive: true, force: true })
  }

  /**
   * Delete a data source's files for good and refuse later writes for its id.
   * Used when the source itself is removed; a refresh already in flight waits
   * for the tombstone instead of resurrecting the directory.
   */
  async function retireSource(dataSourceId) {
    retired.add(dataSourceId)
    rowCache.delete(dataSourceId)
    await rm(snapshotPaths(dataSourceId).base, { recursive: true, force: true })
    await rm(scriptDir(dataSourceId), { recursive: true, force: true })
  }

  /** Rows and on-disk bytes of one source's snapshot, for the deletion prompt. */
  async function snapshotInfo(dataSourceId) {
    const meta = await readMeta(dataSourceId)
    let bytes = 0
    try {
      bytes = (await stat(snapshotPaths(dataSourceId).data)).size
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error
    }
    return { rows: meta?.rows ?? 0, bytes, ranAt: meta?.ranAt ?? null }
  }

  function onChange(listener) {
    listeners.add(listener)
    return () => listeners.delete(listener)
  }

  return {
    get state() {
      return state
    },
    get dir() {
      return dir
    },
    load,
    save,
    mutate,
    dashboard,
    dataSource,
    dashboardsOf,
    snapshotPaths,
    scriptDir,
    readMeta,
    readRows,
    writeSnapshot,
    dropSnapshot,
    removeSnapshot,
    retireSource,
    snapshotInfo,
    onChange,
    notify,
    newId,
  }
}

export { stat }
