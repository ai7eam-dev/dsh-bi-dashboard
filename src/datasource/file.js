// RFC4180-ish CSV/TSV parsing plus the file adapter (CSV, TSV, JSON, NDJSON).

/** Split delimited text into a matrix, honouring quotes, escaped quotes and embedded newlines. */
export function parseDelimited(input, delimiter = ',') {
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input
  const rows = []
  let row = []
  let field = ''
  let quoted = false
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i += 1 } else quoted = false
      } else field += ch
      continue
    }
    if (ch === '"') { quoted = true; continue }
    if (ch === delimiter) { row.push(field); field = ''; continue }
    if (ch === '\r') continue
    if (ch === '\n') { row.push(field); rows.push(row); row = []; field = ''; continue }
    field += ch
  }
  if (field !== '' || row.length > 0) { row.push(field); rows.push(row) }
  return rows.filter((cells) => !(cells.length === 1 && cells[0].trim() === ''))
}

/** Turn a matrix into objects using the first row as the header. */
export function rowsFromMatrix(matrix) {
  if (matrix.length === 0) return []
  const header = matrix[0].map((name, index) => {
    const trimmed = String(name).trim().replace(/^\uFEFF/, '')
    return trimmed === '' ? `column_${index + 1}` : trimmed
  })
  const seen = new Map()
  const unique = header.map((name) => {
    const count = seen.get(name) ?? 0
    seen.set(name, count + 1)
    return count === 0 ? name : `${name}_${count + 1}`
  })
  return matrix.slice(1).map((cells) => {
    const row = {}
    unique.forEach((name, index) => { row[name] = cells[index] ?? '' })
    return row
  })
}

/** Serialise rows back to CSV (used by tests and future exports). */
export function toDelimited(rows, delimiter = ',') {
  if (rows.length === 0) return ''
  const header = Object.keys(rows[0])
  const escape = (value) => {
    const text = value === null || value === undefined ? '' : String(value)
    return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
  }
  return [header.join(delimiter), ...rows.map((row) => header.map((key) => escape(row[key])).join(delimiter))].join('\n')
}

/** Pick the serialisation from an explicit format, the file extension, or the first character. */
export function detectFormat({ format, path, sample }) {
  if (typeof format === 'string' && format !== '') return format.toLowerCase()
  const ext = typeof path === 'string' ? (path.match(/\.([a-z0-9]+)$/i)?.[1] ?? '').toLowerCase() : ''
  if (ext === 'csv') return 'csv'
  if (ext === 'tsv' || ext === 'tab') return 'tsv'
  if (ext === 'json') return 'json'
  if (ext === 'ndjson' || ext === 'jsonl') return 'ndjson'
  if (ext === 'txt') return 'csv'
  const head = String(sample ?? '').trimStart()
  if (head.startsWith('[') || head.startsWith('{')) return 'json'
  return 'csv'
}

/** Parse text into plain row objects. */
export function rowsFromText(text, format) {
  switch (format) {
    case 'json': {
      const parsed = JSON.parse(text)
      const list = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.rows) ? parsed.rows
          : Array.isArray(parsed?.data) ? parsed.data
            : Array.isArray(parsed?.items) ? parsed.items
              : [parsed]
      return list.filter((item) => item && typeof item === 'object' && !Array.isArray(item))
    }
    case 'ndjson':
      return text.split('\n').filter((line) => line.trim() !== '').map((line) => JSON.parse(line))
        .filter((item) => item && typeof item === 'object' && !Array.isArray(item))
    case 'tsv':
      return rowsFromMatrix(parseDelimited(text, '\t'))
    case 'csv':
    default:
      return rowsFromMatrix(parseDelimited(text, ','))
  }
}

/**
 * Read a local file into rows.
 * @param {object} source The data-source definition.
 * @param {{ resolvedPath: string, readFile: Function }} env
 */
export async function readFileSource(source, env) {
  const text = await env.readFile(env.resolvedPath)
  const format = detectFormat({ format: source.config?.format, path: env.resolvedPath, sample: text.slice(0, 64) })
  const rows = rowsFromText(text, format)
  return { rows, format }
}
