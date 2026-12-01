// HTTP adapter: fetch a URL and read rows out of the JSON (or CSV/NDJSON) body.

/** Read a dotted path out of a value: `data.items`. */
export function pickPath(value, path) {
  if (typeof path !== 'string' || path === '') return value
  return path.split('.').reduce((current, key) => {
    if (current === null || current === undefined) return undefined
    if (Array.isArray(current) && /^\d+$/.test(key)) return current[Number(key)]
    return current[key]
  }, value)
}

/**
 * @param {object} source
 * @param {{ fetchImpl?: typeof fetch }} env
 */
export async function readHttpSource(source, env) {
  const config = source.config ?? {}
  const url = config.url
  if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) {
    throw new Error('config.url must be an http(s) URL')
  }
  const method = (config.method ?? 'GET').toUpperCase()
  const headers = { accept: 'application/json, text/csv;q=0.9, */*;q=0.5', ...(config.headers ?? {}) }
  if (config.apiKeyHeader && config.apiKey) headers[config.apiKeyHeader] = config.apiKey
  const init = { method, headers, signal: AbortSignal.timeout(source.limits?.timeoutMs ?? 30_000) }
  if (config.body !== undefined && method !== 'GET') {
    init.body = typeof config.body === 'string' ? config.body : JSON.stringify(config.body)
    if (typeof config.body !== 'string') headers['content-type'] = headers['content-type'] ?? 'application/json'
  }
  const response = await (env.fetchImpl ?? fetch)(url, init)
  if (!response.ok) throw new Error(`HTTP ${response.status} ${response.statusText} from ${url}`)
  const contentType = response.headers.get('content-type') ?? ''
  const text = await response.text()

  if (/csv|tab-separated/.test(contentType) || config.format === 'csv') {
    const { rowsFromText } = await import('./file.js')
    return { rows: rowsFromText(text, 'csv'), format: 'csv' }
  }
  if (config.format === 'ndjson') {
    const { rowsFromText } = await import('./file.js')
    return { rows: rowsFromText(text, 'ndjson'), format: 'ndjson' }
  }
  let parsed
  try {
    parsed = JSON.parse(text)
  } catch {
    const { rowsFromText } = await import('./file.js')
    return { rows: rowsFromText(text, 'csv'), format: 'csv' }
  }
  const selected = pickPath(parsed, config.rowsPath)
  const list = Array.isArray(selected) ? selected : (selected && typeof selected === 'object' ? [selected] : [])
  return { rows: list.filter((item) => item && typeof item === 'object' && !Array.isArray(item)), format: 'json' }
}
