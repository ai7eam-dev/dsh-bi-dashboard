// HTTP adapter: fetch a URL and read rows out of the JSON (or CSV/NDJSON) body.

const PRIVATE_HOST = [
  /^localhost$/i,
  /^0\./,
  /^127\./,
  /^10\./,
  /^169\.254\./,
  /^192\.168\./,
  /^172\.(1[6-9]|2\d|3[01])\./,
  /^\[?::1\]?$/i,
  /^\[?f[cd][0-9a-f]{2}:/i,
  /^\[?fe80:/i,
]

/** Is this host a loopback, link-local or RFC1918 address? */
export function isPrivateHost(hostname) {
  return PRIVATE_HOST.some((rule) => rule.test(hostname))
}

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
  let remote
  try {
    remote = new URL(url)
  } catch {
    throw new Error(`config.url is not a valid URL: ${url}`)
  }
  if (config.allowPrivate !== true && isPrivateHost(remote.hostname)) {
    throw new Error(
      `refusing to fetch ${remote.hostname}: it is a loopback, link-local or private address. ` +
      'Set config.allowPrivate: true if this data source is meant to read a local service.',
    )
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
