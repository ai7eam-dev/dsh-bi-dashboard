import assert from 'node:assert/strict'
import test from 'node:test'
import { inferType, profile, runQuery, toNumber, toTime, bucketLabel } from '../src/query.js'
import { parseDelimited, rowsFromMatrix, rowsFromText, detectFormat } from '../src/datasource/file.js'
import { nextDaily, computeNextRun } from '../src/refresh.js'
import { pickPath } from '../src/datasource/http.js'
import { normalizeDefinition } from '../src/datasource/index.js'
import { isPrivateHost } from '../src/datasource/http.js'
import { join } from 'node:path'
import { resolveAllowedPath } from '../src/paths.js'

test('csv parser handles quotes, separators and CRLF', () => {
  const text = 'name,price,note\r\n"ACME, Inc",1.5,"say ""hi"""\r\nB,2,\r\n'
  const matrix = parseDelimited(text)
  assert.equal(matrix.length, 3)
  assert.deepEqual(matrix[1], ['ACME, Inc', '1.5', 'say "hi"'])
  const rows = rowsFromMatrix(matrix)
  assert.equal(rows.length, 2)
  assert.equal(rows[0].name, 'ACME, Inc')
  assert.equal(rows[1].note, '')
})

test('csv parser keeps embedded newlines inside quotes', () => {
  const rows = rowsFromMatrix(parseDelimited('a,b\n"line1\nline2",2\n'))
  assert.equal(rows.length, 1)
  assert.equal(rows[0].a, 'line1\nline2')
})

test('format detection prefers explicit format, then extension, then sniffing', () => {
  assert.equal(detectFormat({ format: 'ndjson', path: 'x.csv' }), 'ndjson')
  assert.equal(detectFormat({ path: 'x.tsv' }), 'tsv')
  assert.equal(detectFormat({ path: 'noext', sample: '[{"a":1}]' }), 'json')
  assert.equal(detectFormat({ path: 'noext', sample: 'a,b\n1,2' }), 'csv')
})

test('json and ndjson row extraction', () => {
  assert.equal(rowsFromText('{"data":[{"a":1},{"a":2}]}', 'json').length, 2)
  assert.equal(rowsFromText('{"rows":[{"a":1}]}', 'json').length, 1)
  assert.equal(rowsFromText('{"a":1}', 'json').length, 1)
  assert.equal(rowsFromText('{"a":1}\n{"a":2}\n', 'ndjson').length, 2)
})

test('number and time parsing tolerate real-world cells', () => {
  assert.equal(toNumber('1,234.5'), 1234.5)
  assert.equal(toNumber('¥12'), 12)
  assert.equal(toNumber('12.5%'), 0.125)
  assert.equal(toNumber('n/a'), undefined)
  assert.equal(toTime('2026-11-30'), Date.parse('2026-11-30'))
  assert.equal(toTime('2026/11/30'), Date.parse('2026-11-30'))
  assert.equal(toTime(Number.NaN), undefined)
})

test('column inference', () => {
  assert.equal(inferType('price', ['1.5', '2', '3']), 'number')
  assert.equal(inferType('date', ['2026-01-01', '2026-01-02']), 'time')
  assert.equal(inferType('vendor', ['a', 'b', 'a']), 'string')
  const columns = profile([{ date: '2026-01-01', price: '1.5' }, { date: '2026-01-02', price: '' }])
  const price = columns.find((c) => c.name === 'price')
  assert.equal(price.type, 'number')
  assert.equal(price.nullRate, 0.5)
  assert.equal(price.max, 1.5)
})

test('aggregation: sum by dimension, sorted descending', () => {
  const rows = [
    { vendor: 'a', amount: 2 },
    { vendor: 'b', amount: 6 },
    { vendor: 'a', amount: 3 },
  ]
  const result = runQuery(rows, { dimensions: ['vendor'], metrics: [{ field: 'amount', agg: 'sum' }] })
  assert.deepEqual(result.rows.map((r) => r.vendor), ['b', 'a'])
  assert.equal(result.rows[0].sum_amount, 6)
  assert.equal(result.rows[1].sum_amount, 5)
  assert.equal(result.total, 3)
})

test('aggregation: count without a field, and a single-row total', () => {
  const rows = [{ a: 1 }, { a: 2 }, { a: 3 }]
  assert.equal(runQuery(rows, { metrics: [{ agg: 'count' }] }).rows[0].count, 3)
  assert.equal(runQuery(rows, { metrics: [{ field: 'a', agg: 'avg' }] }).rows[0].avg_a, 2)
})

test('aggregation: filters, time buckets and limits', () => {
  const rows = [
    { date: '2026-01-01', v: 1 },
    { date: '2026-01-01', v: 2 },
    { date: '2026-01-02', v: 3 },
    { date: '2026-02-01', v: 4 },
  ]
  const monthly = runQuery(rows, { dimensions: ['date'], metrics: [{ field: 'v', agg: 'sum' }], timeBucket: 'month' })
  assert.deepEqual(monthly.rows.map((r) => [r.date, r.sum_v]), [['2026-01', 6], ['2026-02', 4]])
  const filtered = runQuery(rows, { dimensions: ['date'], metrics: [{ field: 'v', agg: 'sum' }], filter: [{ field: 'date', op: 'after', value: '2026-01-01' }] })
  assert.equal(filtered.total, 2)
  const limited = runQuery(rows, { dimensions: ['date'], metrics: [{ field: 'v', agg: 'sum' }], limit: 1 })
  assert.equal(limited.rows.length, 1)
  assert.equal(limited.truncated, true)
})

test('a time series keeps the newest buckets when the limit truncates', () => {
  const rows = []
  for (let day = 1; day <= 30; day += 1) rows.push({ date: `2026-11-${String(day).padStart(2, '0')}`, v: day })
  const result = runQuery(rows, {
    dimensions: ['date'],
    metrics: [{ field: 'v', agg: 'sum' }],
    timeBucket: 'day',
    limit: 5,
  })
  assert.equal(result.rows.length, 5)
  assert.equal(result.truncated, true)
  assert.deepEqual(result.rows.map((r) => r.date), ['2026-11-26', '2026-11-27', '2026-11-28', '2026-11-29', '2026-11-30'])
})

test('bucket labels', () => {
  assert.equal(bucketLabel('2026-01-02T03:04:00', 'day'), '2026-01-02')
  assert.equal(bucketLabel('2026-01-02T03:04:00', 'hour'), '2026-01-02 03:00')
  assert.equal(bucketLabel('2026-01-02', 'month'), '2026-01')
})

test('a time axis stays chronological when a second dimension splits the series', () => {
  const rows = [
    { date: '2026-11-02', vendor: 'a', v: 9 },
    { date: '2026-11-01', vendor: 'a', v: 1 },
    { date: '2026-11-02', vendor: 'b', v: 3 },
    { date: '2026-11-01', vendor: 'b', v: 8 },
  ]
  const result = runQuery(rows, {
    dimensions: ['date', 'vendor'],
    metrics: [{ field: 'v', agg: 'sum' }],
    timeBucket: 'day',
  })
  assert.deepEqual(result.rows.map((r) => r.date), ['2026-11-01', '2026-11-01', '2026-11-02', '2026-11-02'])
})

test('daily schedule picks the next occurrence', () => {
  const from = new Date('2026-12-01T09:00:00').getTime()
  const next = nextDaily('08:00', from)
  assert.equal(new Date(next).getDate(), 2)
  const later = nextDaily('10:00', from)
  assert.equal(new Date(later).getDate(), 1)
  assert.equal(new Date(later).getHours(), 10)
})

test('computeNextRun honours the refresh mode', () => {
  assert.equal(computeNextRun({ refresh: { mode: 'manual' } }), null)
  const every = computeNextRun({ refresh: { mode: 'interval', every: '15m' } }, 1000)
  assert.equal(every, 1000 + 15 * 60_000)
})

test('http rowsPath', () => {
  assert.deepEqual(pickPath({ data: { items: [1] } }, 'data.items'), [1])
  assert.equal(pickPath({ a: [{ b: 2 }] }, 'a.0.b'), 2)
})

test('data-source definitions are normalised and rejected loudly', () => {
  const defaults = { refreshTimeoutMs: 60_000, maxRows: 200_000 }
  assert.equal(normalizeDefinition({ kind: 'nope' }, { defaults }).ok, false)
  assert.equal(normalizeDefinition({ kind: 'file', config: {} }, { defaults }).ok, false)
  assert.equal(normalizeDefinition({ kind: 'file', config: { path: 'x' }, refresh: { mode: 'interval', every: 'soon' } }, { defaults }).ok, false)
  const ok = normalizeDefinition({ kind: 'file', config: { path: 'x' }, refresh: { mode: 'daily', at: '08:00' }, retention: { mode: 'window', days: 30 } }, { defaults })
  assert.equal(ok.ok, true)
  assert.equal(ok.source.retention.days, 30)
  assert.equal(ok.source.limits.maxRows, 200_000)
})

test('an empty allowRoots allows any local path; a list makes it a hard boundary', () => {
  // Absolute paths must be absolute on the platform running the test: the repo
  // CI runs on Linux while developers run Windows.
  const workspace = process.platform === 'win32' ? 'C:/work' : '/work'
  const outside = process.platform === 'win32' ? 'D:/data/prices.csv' : '/data/prices.csv'
  const open = resolveAllowedPath(outside, { workspace, allowRoots: [] })
  assert.equal(open.ok, true, 'the default must not block the user own files')
  assert.match(open.path, /prices\.csv$/)

  const relative = resolveAllowedPath(join('data', 'x.csv'), { workspace, allowRoots: [] })
  assert.equal(relative.ok, true)
  assert.match(relative.path.replace(/\\/g, '/'), /work/)

  const restricted = resolveAllowedPath(outside, { workspace, allowRoots: [workspace] })
  assert.equal(restricted.ok, false)
  assert.match(restricted.reason, /allowRoots/)

  const inside = resolveAllowedPath(join(workspace, 'data', 'x.csv'), { workspace, allowRoots: [workspace] })
  assert.equal(inside.ok, true)
})

test('private and loopback hosts are recognised for the http guard', () => {
  for (const host of ['localhost', '127.0.0.1', '10.1.2.3', '192.168.1.5', '172.20.0.1', '169.254.1.1', '::1', 'fd00::1', 'fe80::1']) {
    assert.equal(isPrivateHost(host), true, host)
  }
  for (const host of ['example.com', '8.8.8.8', 'api.deepseek.com', '172.32.0.1']) {
    assert.equal(isPrivateHost(host), false, host)
  }
})
