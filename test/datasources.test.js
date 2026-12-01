// The two adapters the other suites do not touch: HTTP and SQLite.
import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer } from 'node:http'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { collect } from '../src/datasource/index.js'
import { loadSqlite } from '../src/datasource/sqlite.js'

const defaults = { refreshTimeoutMs: 10_000, maxRows: 1000, maxBytes: 1_000_000, allowScriptSources: true }
const env = (root) => ({ workspace: root, allowRoots: [], defaults, logger: { info() {}, warn() {} } })

async function withServer(handler, run) {
  const server = createServer(handler)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  try {
    return await run(`http://127.0.0.1:${port}`)
  } finally {
    await new Promise((resolve) => server.close(resolve))
  }
}

test('http adapter reads rows out of a nested JSON body', async () => {
  const root = await mkdtemp(join(tmpdir(), 'bid-http-'))
  await withServer((request, response) => {
    response.writeHead(200, { 'content-type': 'application/json' })
    response.end(JSON.stringify({ data: { items: [{ vendor: 'a', price: 1 }, { vendor: 'b', price: 2 }] } }))
  }, async (base) => {
    const source = {
      id: 'http-1',
      kind: 'http',
      config: { url: `${base}/prices`, rowsPath: 'data.items', allowPrivate: true },
      limits: { maxRows: 1000, timeoutMs: 5000 },
    }
    const result = await collect(source, env(root))
    assert.equal(result.rows.length, 2)
    assert.equal(result.rows[0].vendor, 'a')
    assert.ok(typeof result.rows[0].__fetchedAt === 'number')
    assert.equal(result.truncated, false)
  })
})

test('http adapter reads a CSV endpoint and honours the row cap', async () => {
  const root = await mkdtemp(join(tmpdir(), 'bid-http-'))
  await withServer((request, response) => {
    response.writeHead(200, { 'content-type': 'text/csv' })
    response.end('a,b\n1,2\n3,4\n5,6\n')
  }, async (base) => {
    const source = {
      id: 'http-2',
      kind: 'http',
      config: { url: `${base}/table.csv`, allowPrivate: true },
      limits: { maxRows: 2, timeoutMs: 5000 },
    }
    const result = await collect(source, env(root))
    assert.equal(result.rows.length, 2)
    assert.equal(result.truncated, true)
    assert.equal(result.format, 'csv')
  })
})

test('http adapter refuses a loopback host unless the source opts in', async () => {
  const root = await mkdtemp(join(tmpdir(), 'bid-http-'))
  await withServer((request, response) => {
    response.writeHead(200, { 'content-type': 'application/json' })
    response.end('[]')
  }, async (base) => {
    const source = { id: 'http-3', kind: 'http', config: { url: `${base}/x` }, limits: {} }
    await assert.rejects(() => collect(source, env(root)), /loopback, link-local or private/)
  })
})

test('http adapter surfaces a non-2xx response as an error', async () => {
  const root = await mkdtemp(join(tmpdir(), 'bid-http-'))
  await withServer((request, response) => {
    response.writeHead(503)
    response.end('nope')
  }, async (base) => {
    const source = { id: 'http-4', kind: 'http', config: { url: `${base}/down`, allowPrivate: true }, limits: {} }
    await assert.rejects(() => collect(source, env(root)), /HTTP 503/)
  })
})

test('sqlite adapter runs a read-only select', async (t) => {
  const DatabaseSync = await loadSqlite()
  if (DatabaseSync === undefined) {
    t.skip('this runtime has no node:sqlite')
    return
  }
  const root = await mkdtemp(join(tmpdir(), 'bid-sqlite-'))
  const file = join(root, 'prices.db')
  const db = new DatabaseSync(file)
  db.exec('CREATE TABLE prices (day TEXT, vendor TEXT, price REAL)')
  const insert = db.prepare('INSERT INTO prices VALUES (?, ?, ?)')
  insert.run('2026-11-01', 'acme', 3.2)
  insert.run('2026-11-01', 'other', 2.8)
  insert.run('2026-11-02', 'acme', 3.5)
  db.close()

  const source = {
    id: 'sqlite-1',
    kind: 'sqlite',
    config: { path: file, sql: 'SELECT vendor, ROUND(AVG(price), 2) AS avg_price FROM prices GROUP BY vendor ORDER BY vendor' },
    limits: { maxRows: 100, timeoutMs: 5000 },
  }
  const result = await collect(source, env(root))
  assert.equal(result.rows.length, 2)
  assert.equal(result.rows[0].vendor, 'acme')
  assert.equal(result.rows[0].avg_price, 3.35)
})

test('sqlite adapter refuses a statement that is not a read-only select', async (t) => {
  const DatabaseSync = await loadSqlite()
  if (DatabaseSync === undefined) {
    t.skip('this runtime has no node:sqlite')
    return
  }
  const root = await mkdtemp(join(tmpdir(), 'bid-sqlite-'))
  const file = join(root, 'w.db')
  new DatabaseSync(file).close()
  const source = { id: 'sqlite-2', kind: 'sqlite', config: { path: file, sql: 'DELETE FROM prices' }, limits: {} }
  await assert.rejects(() => collect(source, env(root)), /read-only SELECT/)
})
