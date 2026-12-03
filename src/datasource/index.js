// The data-source runner: validate a definition, run one collection, normalise
// the result into rows the store can persist, and turn every failure into a
// short, actionable message instead of a stack trace.
import { readFile } from 'node:fs/promises'
import { resolveAllowedPath } from '../paths.js'
import { readFileSource } from './file.js'
import { readHttpSource } from './http.js'
import { readScriptSource, runCommand } from './script.js'
import { readSqliteSource } from './sqlite.js'

export const KINDS = ['file', 'sqlite', 'http', 'script']
export const KIND_LABELS = { file: '文件', sqlite: 'SQLite', http: 'HTTP 接口', script: '脚本' }
export const RETENTIONS = ['replace', 'append', 'window']
export const REFRESH_MODES = ['manual', 'interval', 'daily']

const SCALAR_LIMIT = 400

/** Keep only scalar cells; anything structural becomes bounded JSON text. */
function normalizeRow(row) {
  const out = {}
  for (const [key, value] of Object.entries(row)) {
    if (key === '__proto__' || key === 'constructor') continue
    if (value === null || value === undefined) { out[key] = null; continue }
    const type = typeof value
    if (type === 'number' || type === 'boolean') { out[key] = value; continue }
    if (type === 'string') { out[key] = value.length > SCALAR_LIMIT ? value.slice(0, SCALAR_LIMIT) : value; continue }
    if (value instanceof Date) { out[key] = value.toISOString(); continue }
    if (type === 'bigint') { out[key] = Number(value); continue }
    try {
      const json = JSON.stringify(value)
      out[key] = json.length > SCALAR_LIMIT ? json.slice(0, SCALAR_LIMIT) : json
    } catch {
      out[key] = String(value)
    }
  }
  return out
}

/** Rough byte size of the serialised rows. */
function sizeOf(rows) {
  return rows.reduce((bytes, row) => bytes + JSON.stringify(row).length + 1, 0)
}

/**
 * Validate and narrow a data-source definition written by the model.
 * @param {object} input
 * @param {{ defaults: object }} options
 * @returns {{ ok: true, source: object } | { ok: false, reason: string }}
 */
export function normalizeDefinition(input, { defaults }) {
  const raw = input && typeof input === 'object' ? input : {}
  const kind = String(raw.kind ?? '').toLowerCase()
  if (!KINDS.includes(kind)) return { ok: false, reason: `kind must be one of ${KINDS.join(', ')}` }
  const config = raw.config && typeof raw.config === 'object' ? { ...raw.config } : {}

  if (kind === 'file' && typeof config.path !== 'string') return { ok: false, reason: 'config.path is required for a file data source' }
  if (kind === 'sqlite') {
    if (typeof config.path !== 'string') return { ok: false, reason: 'config.path is required for a sqlite data source' }
    if (typeof config.sql !== 'string' || config.sql.trim() === '') return { ok: false, reason: 'config.sql is required for a sqlite data source' }
  }
  if (kind === 'http' && (typeof config.url !== 'string' || !/^https?:\/\//i.test(config.url))) {
    return { ok: false, reason: 'config.url must be an http(s) URL' }
  }
  if (kind === 'script' && typeof config.command !== 'string' && typeof config.scriptPath !== 'string') {
    return { ok: false, reason: 'config.scriptPath (a file the agent writes) or config.command is required for a script data source' }
  }
  if (raw.limits !== undefined && (typeof raw.limits !== 'object' || raw.limits === null)) {
    return { ok: false, reason: 'limits must be an object' }
  }

  const retention = raw.retention?.mode ?? 'replace'
  if (!RETENTIONS.includes(retention)) return { ok: false, reason: `retention.mode must be one of ${RETENTIONS.join(', ')}` }

  const refresh = raw.refresh && typeof raw.refresh === 'object' ? raw.refresh : {}
  const mode = refresh.mode ?? 'manual'
  if (!REFRESH_MODES.includes(mode)) return { ok: false, reason: `refresh.mode must be one of ${REFRESH_MODES.join(', ')}` }
  if (mode === 'interval' && !/^\d+[mhd]$/.test(String(refresh.every ?? ''))) {
    return { ok: false, reason: "refresh.every must look like '15m', '1h' or '1d' when refresh.mode is interval" }
  }
  if (mode === 'daily' && !/^\d{1,2}:\d{2}$/.test(String(refresh.at ?? ''))) {
    return { ok: false, reason: "refresh.at must look like '08:00' when refresh.mode is daily" }
  }

  return {
    ok: true,
    source: {
      kind,
      config,
      retention: {
        mode: retention,
        days: retention === 'window' ? Math.min(3650, Math.max(1, Number(raw.retention?.days) || 90)) : undefined,
      },
      refresh: {
        mode,
        every: mode === 'interval' ? String(refresh.every) : undefined,
        at: mode === 'daily' ? String(refresh.at) : undefined,
        timezone: typeof refresh.timezone === 'string' ? refresh.timezone : 'Asia/Shanghai',
      },
      limits: {
        timeoutMs: Math.min(600_000, Math.max(1_000, Number(raw.limits?.timeoutMs) || defaults.refreshTimeoutMs)),
        maxRows: Math.min(2_000_000, Math.max(100, Number(raw.limits?.maxRows) || defaults.maxRows)),
      },
    },
  }
}

/**
 * Run one collection for a data source.
 * @param {object} source Stored data-source definition.
 * @param {object} env
 * @param {string} env.workspace Workspace root for relative paths.
 * @param {string[]} env.allowRoots Extra allowed roots.
 * @param {object} env.defaults Plugin config.
 * @param {object} env.logger
 * @returns {Promise<{ rows: object[], truncated: boolean, format: string, detail: string }>}
 */
export async function collect(source, env) {
  const { kind, config } = source
  const limits = source.limits ?? {}
  const maxRows = limits.maxRows ?? env.defaults.maxRows
  const timeoutMs = limits.timeoutMs ?? env.defaults.refreshTimeoutMs
  let raw
  let format = ''
  let detail = ''

  if (kind === 'file') {
    const resolved = resolveAllowedPath(config.path, { workspace: env.workspace, allowRoots: env.allowRoots })
    if (!resolved.ok) throw new Error(resolved.reason)
    const result = await readFileSource(source, { resolvedPath: resolved.path, readFile: (p) => readFile(p, 'utf8') })
    raw = result.rows
    format = result.format
    detail = resolved.path
  } else if (kind === 'http') {
    const result = await readHttpSource(source, {})
    raw = result.rows
    format = result.format
    detail = config.url
  } else if (kind === 'sqlite') {
    const resolved = resolveAllowedPath(config.path, { workspace: env.workspace, allowRoots: env.allowRoots })
    if (!resolved.ok) throw new Error(resolved.reason)
    const result = await readSqliteSource(source, { resolvedPath: resolved.path, timeoutMs, runCommand })
    raw = result.rows
    format = 'sql'
    detail = `${resolved.path} (${result.engine})`
  } else if (kind === 'script') {
    if (env.defaults.allowScriptSources !== true) {
      throw new Error('script data sources are disabled by the plugin config (allowScriptSources: false)')
    }
    const scriptPath = config.scriptPath
    if (typeof scriptPath !== 'string' || scriptPath === '') {
      throw new Error('config.scriptPath is required so the collector lives inside the plugin data directory')
    }
    const resolved = resolveAllowedPath(scriptPath, { workspace: env.workspace, allowRoots: env.allowRoots })
    if (!resolved.ok) throw new Error(resolved.reason)
    const result = await readScriptSource(source, {
      resolvedScript: resolved.path,
      workspace: env.workspace,
      timeoutMs,
      maxBytes: env.defaults.maxBytes,
      nodePath: process.execPath,
    })
    raw = result.rows
    format = result.format
    detail = resolved.path
  } else {
    throw new Error(`unsupported data source kind "${kind}"`)
  }

  const normalized = raw.map(normalizeRow)
  const now = Date.now()
  const stamped = normalized.map((row) => ({ ...row, __fetchedAt: now }))
  let rows = stamped
  let truncated = false

  if (rows.length > maxRows) {
    rows = rows.slice(0, maxRows)
    truncated = true
  }
  let bytes = sizeOf(rows)
  while (bytes > env.defaults.maxBytes && rows.length > 100) {
    rows = rows.slice(0, Math.floor(rows.length * 0.8))
    truncated = true
    bytes = sizeOf(rows)
  }

  return { rows, truncated, format, detail: `${detail}${truncated ? ' (truncated)' : ''}` }
}
