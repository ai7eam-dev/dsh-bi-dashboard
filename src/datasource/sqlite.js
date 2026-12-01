// SQLite adapter, with a feature check and a CLI fallback.
//
// `node:sqlite` exists in Node 22.5+, but the DSH desktop runtime is Electron:
// whether it is compiled in is not guaranteed, so the first failure is turned
// into an actionable message instead of a stack trace.

/** @returns {Promise<Function|undefined>} DatabaseSync when the runtime has node:sqlite. */
export async function loadSqlite() {
  try {
    const mod = await import('node:sqlite')
    return typeof mod?.DatabaseSync === 'function' ? mod.DatabaseSync : undefined
  } catch {
    return undefined
  }
}

/**
 * @param {object} source
 * @param {{ resolvedPath: string, timeoutMs: number, runCommand?: Function }} env
 */
export async function readSqliteSource(source, env) {
  const config = source.config ?? {}
  const sql = typeof config.sql === 'string' && config.sql.trim() !== '' ? config.sql : undefined
  if (sql === undefined) throw new Error('config.sql is required for a sqlite data source')
  if (/\b(attach|pragma\s+journal|vacuum|insert|update|delete|drop|alter|create)\b/i.test(sql)) {
    throw new Error('config.sql must be a read-only SELECT statement')
  }

  const DatabaseSync = await loadSqlite()
  if (DatabaseSync !== undefined) {
    const db = new DatabaseSync(env.resolvedPath, { readOnly: true })
    try {
      const statement = db.prepare(sql)
      const rows = statement.all()
      return { rows, format: 'sql', engine: 'node:sqlite' }
    } finally {
      try { db.close() } catch { /* already closed */ }
    }
  }

  if (typeof env.runCommand === 'function') {
    const { stdout } = await env.runCommand({
      command: 'sqlite3',
      args: ['-readonly', '-json', env.resolvedPath, sql],
      cwd: process.cwd(),
      env: {},
      timeoutMs: env.timeoutMs,
      maxBytes: 64 * 1024 * 1024,
    })
    const trimmed = stdout.trim()
    const rows = trimmed === '' ? [] : JSON.parse(trimmed)
    return { rows: Array.isArray(rows) ? rows : [rows], format: 'sql', engine: 'sqlite3-cli' }
  }

  throw new Error('this runtime has neither node:sqlite nor the sqlite3 CLI; export the table to CSV, or expose it through a collector script that prints rows')
}
