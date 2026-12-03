// End-to-end host test with a fake Cordis context: real store, real refresh
// engine, real tools, real adapters. Only the host services are stubbed.
import assert from 'node:assert/strict'
import test from 'node:test'
import { existsSync } from 'node:fs'
import { mkdtemp, writeFile, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { apply } from '../src/index.js'
import { buildView } from '../src/view.js'

async function harness(options = {}) {
  const root = options.root ?? await mkdtemp(join(tmpdir(), 'bid-'))
  const tools = new Map()
  const ctx = {
    logger: { info() {}, warn() {}, error() {}, debug() {} },
    get(name) {
      if (name === 'dshHomePath') return (...parts) => join(root, ...parts)
      if (name === 'tools') return { register: (definition) => { tools.set(definition.name, definition); return () => tools.delete(definition.name) } }
      if (name === 'workingDirectory') return { get: () => root }
      if (name === 'userQuestions') return options.userQuestions
      return undefined
    },
    effect(fn) { const dispose = fn(); return typeof dispose === 'function' ? dispose : () => {} },
    inject(names, fn) { if (names.includes('webServer') || names.includes('skills')) return () => {}; return fn(ctx) },
  }
  await apply(ctx, { allowRoots: [root], allowScriptSources: true })
  return { root, tools, dataDir: join(root, 'bi-dashboard') }
}

test('apply registers the agent tool surface', async () => {
  const { tools } = await harness()
  for (const name of ['dashboard_help', 'dashboard_list', 'dashboard_create', 'dashboard_update', 'datasource_preview', 'card_add', 'card_edit', 'datasource_refresh', 'dashboard_open', 'dashboard_delete']) {
    assert.ok(tools.has(name), `${name} should be registered`)
  }
})

test('dashboard_create goes from a CSV file to chart-ready rows', async () => {
  const { root, tools } = await harness()
  const csv = 'date,vendor,price\n2026-11-28,acme,3.1\n2026-11-28,other,2.0\n2026-11-29,acme,3.4\n2026-11-30,acme,3.9\n'
  const file = join(root, 'prices.csv')
  await writeFile(file, csv)

  const created = await tools.get('dashboard_create').execute({
    title: 'DRAM 现货价',
    description: '每日收盘价',
    dataSource: { kind: 'file', config: { path: file }, retention: { mode: 'replace' }, refresh: { mode: 'manual' } },
    cards: [
      { title: '价格走势', viz: 'line', query: { dimensions: ['date'], metrics: [{ field: 'price', agg: 'avg' }], timeBucket: 'day' } },
      { title: '各厂商均价', viz: 'bar', query: { dimensions: ['vendor'], metrics: [{ field: 'price', agg: 'avg' }] } },
      { title: '样本数', viz: 'kpi', query: { metrics: [{ agg: 'count' }] } },
    ],
  })

  assert.equal(created.ok, true, JSON.stringify(created.error ?? created.warnings))
  assert.equal(created.rows, 4)
  assert.equal(created.cards.length, 3)
  assert.deepEqual(created.columns.map((c) => c.name).sort(), ['date', 'price', 'vendor'])
  assert.equal(created.columns.find((c) => c.name === 'price').type, 'number')

  // the view the panel renders
  const { createStore } = await import('../src/store.js')
  const store = createStore({ dir: join(root, 'bi-dashboard'), logger: ctx_logger(), limits: { maxRows: 1000, maxBytes: 1e7 } })
  await store.load()
  const view = await buildView(store)
  assert.equal(view.dashboards.length, 1)
  const board = view.dashboards[0]
  assert.equal(board.cards.length, 3)
  const line = board.cards.find((c) => c.viz === 'line')
  assert.deepEqual(line.data.rows.map((r) => r.date), ['2026-11-28', '2026-11-29', '2026-11-30'])
  assert.equal(line.data.rows[2].avg_price, 3.9)
  const bar = board.cards.find((c) => c.viz === 'bar')
  assert.deepEqual(bar.data.rows.map((r) => r.vendor), ['acme', 'other'])
  const kpi = board.cards.find((c) => c.viz === 'kpi')
  assert.equal(kpi.data.rows[0].count, 4)
  assert.equal(board.status.rows, 4)
})

function ctx_logger() {
  return { info() {}, warn() {}, error() {}, debug() {} }
}

test('warnings name the offending field', async () => {
  const { root, tools } = await harness()
  const file = join(root, 'x.csv')
  await writeFile(file, 'date,value\n2026-11-01,1\n2026-11-02,2\n')
  const created = await tools.get('dashboard_create').execute({
    title: 'bad card',
    dataSource: { kind: 'file', config: { path: file } },
    cards: [{ title: 'x', viz: 'line', query: { dimensions: ['nope'], metrics: [{ field: 'value', agg: 'sum' }] } }],
  })
  assert.equal(created.ok, true)
  assert.ok(created.warnings.some((w) => w.includes('nope')), created.warnings.join('\n'))
})

test('retention append accumulates a time series', async () => {
  const { root, tools } = await harness()
  const file = join(root, 'point.csv')
  await writeFile(file, 'price\n3.1\n')

  const created = await tools.get('dashboard_create').execute({
    title: 'point in time',
    dataSource: { kind: 'file', config: { path: file }, retention: { mode: 'append' }, refresh: { mode: 'manual' } },
    cards: [],
  })
  assert.equal(created.ok, true)

  await writeFile(file, 'price\n4.2\n')
  const refreshed = await tools.get('datasource_refresh').execute({ dashboardId: created.dashboardId })
  assert.equal(refreshed.ok, true)
  assert.equal(refreshed.rows, 2, 'append keeps the first batch and adds the second')

  const { createStore } = await import('../src/store.js')
  const store = createStore({ dir: join(root, 'bi-dashboard'), logger: ctx_logger(), limits: { maxRows: 1000, maxBytes: 1e7 } })
  await store.load()
  const rows = await store.readRows(Object.keys(store.state.dataSources)[0])
  assert.equal(rows.rows.length, 2)
  assert.deepEqual(rows.rows.map((r) => r.price), ['3.1', '4.2'])
  assert.ok(typeof rows.rows[0].__fetchedAt === 'number')
})

test('a collector script becomes the data source', async () => {
  const { root, tools } = await harness()
  const script = join(root, 'collect.mjs')
  await writeFile(script, 'process.stdout.write("day,count\\n2026-11-30,7\\n")\n')

  const created = await tools.get('dashboard_create').execute({
    title: 'script source',
    dataSource: { kind: 'script', config: { scriptPath: script, format: 'csv' }, refresh: { mode: 'manual' } },
    cards: [{ title: 'count', viz: 'kpi', query: { metrics: [{ field: 'count', agg: 'sum' }] } }],
  })
  assert.equal(created.ok, true, JSON.stringify(created.error ?? created.warnings))
  assert.equal(created.rows, 1)
})

test('a failing collector reports the exit code instead of throwing', async () => {
  const { root, tools } = await harness()
  const script = join(root, 'boom.mjs')
  await writeFile(script, 'console.error("no data today"); process.exit(3)\n')
  const created = await tools.get('dashboard_create').execute({
    title: 'broken',
    dataSource: { kind: 'script', config: { scriptPath: script } },
  })
  assert.equal(created.ok, false)
  assert.match(created.error.message, /code 3/)
  assert.ok(created.dashboardId, 'the dashboard stays so the agent can repair the source')
})

test('paths outside the allowlist are refused', async () => {
  const { tools } = await harness()
  const outside = process.platform === 'win32' ? 'C:/Windows/System32/drivers/etc/hosts' : '/etc/hosts'
  const preview = await tools.get('datasource_preview').execute({
    dataSource: { kind: 'file', config: { path: outside } },
  })
  assert.equal(preview.ok, false)
  assert.match(preview.error.message, /allowed roots/)
})

test('state survives a reload', async () => {
  const { root, tools } = await harness()
  const file = join(root, 'y.csv')
  await writeFile(file, 'a,b\n1,2\n')
  const created = await tools.get('dashboard_create').execute({ title: 'persisted', dataSource: { kind: 'file', config: { path: file } } })
  assert.equal(created.ok, true)

  const raw = JSON.parse(await readFile(join(root, 'bi-dashboard', 'state.json'), 'utf8'))
  assert.equal(raw.dashboards.length, 1)
  assert.equal(raw.dashboards[0].title, 'persisted')
  assert.equal(Object.keys(raw.dataSources).length, 1)
})

test('card_add, card_edit and dashboard_open drive the same dashboard', async () => {
  const { root, tools } = await harness()
  const file = join(root, 'z.csv')
  await writeFile(file, 'day,amount\n2026-11-01,5\n2026-11-02,7\n')
  const created = await tools.get('dashboard_create').execute({
    title: 'editable',
    dataSource: { kind: 'file', config: { path: file } },
    cards: [{ title: 'first', viz: 'bar', query: { dimensions: ['day'], metrics: [{ field: 'amount', agg: 'sum' }] } }],
  })
  assert.equal(created.ok, true)

  const list = await tools.get('dashboard_list').execute({})
  const entry = list.dashboards.find((d) => d.id === created.dashboardId)
  assert.deepEqual([...entry.columns].sort(), ['amount', 'day'], 'the list carries field names for card_add')
  assert.deepEqual(entry.cards.map((c) => c.title), ['first'])
  assert.equal(entry.cardCount, 1)

  const added = await tools.get('card_add').execute({
    dashboardId: created.dashboardId,
    cards: [
      { title: 'second', viz: 'kpi', query: { metrics: [{ field: 'amount', agg: 'sum' }] } },
      { title: 'third', viz: 'line', query: { dimensions: ['day'], metrics: [{ field: 'amount', agg: 'sum' }], timeBucket: 'day' } },
    ],
  })
  assert.equal(added.ok, true)
  assert.equal(added.cards.length, 2)

  const firstId = created.cards[0].id
  const secondId = added.cards[0].id
  const edited = await tools.get('card_edit').execute({
    dashboardId: created.dashboardId,
    cards: [{ id: secondId, title: 'second (renamed)', viz: 'table' }],
    remove: [firstId],
  })
  assert.equal(edited.ok, true)
  assert.deepEqual(edited.cards.map((c) => c.title), ['second (renamed)', 'third'])
  assert.equal(edited.cards[0].viz, 'table')

  const opened = await tools.get('dashboard_open').execute({ dashboardId: created.dashboardId })
  assert.equal(opened.ok, true)

  const { createStore } = await import('../src/store.js')
  const store = createStore({ dir: join(root, 'bi-dashboard'), logger: ctx_logger(), limits: { maxRows: 1000, maxBytes: 1e7 } })
  await store.load()
  assert.equal(store.state.focus?.dashboardId, created.dashboardId, 'dashboard_open leaves a focus marker for the panel')
  assert.equal(store.state.dashboards[0].cards.length, 2)
})

test('deleting a dashboard asks what to do with the data source', async () => {
  const { root, tools } = await harness()
  const file = join(root, 'gone.csv')
  await writeFile(file, 'a\n1\n')
  const created = await tools.get('dashboard_create').execute({
    title: 'to delete',
    dataSource: { kind: 'file', config: { path: file } },
  })
  assert.equal(created.ok, true)
  const snapshotDir = join(root, 'bi-dashboard', 'snapshots', created.dataSource.id)
  assert.equal(existsSync(snapshotDir), true, 'the snapshot exists after creation')

  // No answerer in this harness: the tool must hand the prompt back instead of
  // deleting anything, because the user still has to decide about the rows.
  const asked = await tools.get('dashboard_delete').execute({ dashboardId: created.dashboardId })
  assert.equal(asked.ok, false)
  assert.equal(asked.needsDecision, true)
  assert.equal(asked.deleted, false)
  assert.equal(asked.canStopRefresh, false, 'a manual source has no schedule to stop')
  assert.equal(asked.canDeleteData, true)
  assert.match(asked.question, /历史数据/)
  assert.equal(asked.askUserQuestion.questions[0].id, 'deleteData')
  assert.equal(existsSync(snapshotDir), true, 'a prompt must not remove data')

  const deleted = await tools.get('dashboard_delete').execute({
    dashboardId: created.dashboardId,
    stopRefresh: true,
    deleteData: true,
  })
  assert.equal(deleted.ok, true)
  assert.equal(deleted.dataSourceRemoved, true)
  assert.equal(existsSync(snapshotDir), false, 'no orphan snapshot is left behind')

  const list = await tools.get('dashboard_list').execute({})
  assert.equal(list.dashboards.length, 0)
  assert.equal(list.detachedSources, undefined)
})

test('a board with no schedule and no rows deletes without a question', async () => {
  const { root, tools } = await harness()
  const file = join(root, 'empty.csv')
  await writeFile(file, 'a,b\n')
  const created = await tools.get('dashboard_create').execute({
    title: 'empty',
    dataSource: { kind: 'file', config: { path: file } },
  })
  assert.equal(created.ok, true)
  assert.equal(created.rows, 0)
  const deleted = await tools.get('dashboard_delete').execute({ dashboardId: created.dashboardId })
  assert.equal(deleted.ok, true, JSON.stringify(deleted))
  assert.equal(deleted.dataSourceRemoved, true)
})

test('stopping the refresh keeps a detached source that can still be purged', async () => {
  const { root, tools } = await harness()
  const file = join(root, 'keep.csv')
  await writeFile(file, 'a\n1\n2\n')
  const created = await tools.get('dashboard_create').execute({
    title: 'keep history',
    dataSource: { kind: 'file', config: { path: file }, refresh: { mode: 'daily', at: '08:00' } },
  })
  const snapshotDir = join(root, 'bi-dashboard', 'snapshots', created.dataSource.id)

  const deleted = await tools.get('dashboard_delete').execute({
    dashboardId: created.dashboardId,
    stopRefresh: true,
    deleteData: false,
  })
  assert.equal(deleted.ok, true)
  assert.equal(deleted.dataSourceRemoved, false)
  assert.equal(deleted.refreshStopped, true)
  assert.equal(deleted.dataRemoved, false)
  assert.equal(deleted.detached, true)
  assert.equal(existsSync(snapshotDir), true, 'the kept history stays on disk')

  const list = await tools.get('dashboard_list').execute({})
  assert.equal(list.dashboards.length, 0)
  assert.equal(list.detachedSources.length, 1)
  assert.equal(list.detachedSources[0].dataSourceId, created.dataSource.id)
  assert.equal(list.detachedSources[0].paused, true, 'the schedule is paused')
  assert.equal(list.detachedSources[0].refresh.mode, 'daily', 'the schedule definition is kept')
  assert.equal(list.detachedSources[0].rows, 2)

  const purged = await tools.get('dashboard_delete').execute({ dataSourceId: created.dataSource.id })
  assert.equal(purged.ok, true)
  assert.equal(purged.dataSourceRemoved, true)
  assert.equal(existsSync(snapshotDir), false)
  const after = await tools.get('dashboard_list').execute({})
  assert.equal(after.detachedSources, undefined)
})

test('keeping the schedule leaves a detached source that keeps refreshing', async () => {
  const { root, tools } = await harness()
  const file = join(root, 'ticking.csv')
  await writeFile(file, 'a\n1\n')
  const created = await tools.get('dashboard_create').execute({
    title: 'keep ticking',
    dataSource: { kind: 'file', config: { path: file }, refresh: { mode: 'interval', every: '15m' } },
  })

  const deleted = await tools.get('dashboard_delete').execute({
    dashboardId: created.dashboardId,
    stopRefresh: false,
    deleteData: false,
  })
  assert.equal(deleted.ok, true)
  assert.equal(deleted.refreshStopped, false)
  assert.equal(deleted.dataRemoved, false)

  const list = await tools.get('dashboard_list').execute({})
  assert.equal(list.detachedSources.length, 1)
  assert.equal(list.detachedSources[0].refresh.mode, 'interval')
  assert.equal(list.detachedSources[0].refresh.every, '15m')
  assert.equal(list.detachedSources[0].detachedAt > 0, true)
})

test('a data source shared with another dashboard is never stopped or purged', async () => {
  const first = await harness()
  const file = join(first.root, 'shared.csv')
  await writeFile(file, 'a\n1\n')
  const created = await first.tools.get('dashboard_create').execute({
    title: 'shared source',
    dataSource: { kind: 'file', config: { path: file }, refresh: { mode: 'daily', at: '08:00' } },
  })
  // Put a second board on the same source, the way a reused source would look.
  const { createStore } = await import('../src/store.js')
  const disk = createStore({ dir: join(first.root, 'bi-dashboard'), logger: ctx_logger(), limits: { maxRows: 1000, maxBytes: 1e7 } })
  await disk.load()
  const original = disk.dashboard(created.dashboardId)
  await disk.mutate((state) => {
    state.dashboards.push({ ...JSON.parse(JSON.stringify(original)), id: 'db_shared_copy', title: 'another board' })
  })

  const { tools } = await harness({ root: first.root })
  const refused = await tools.get('dashboard_delete').execute({
    dashboardId: created.dashboardId,
    stopRefresh: true,
    deleteData: true,
  })
  assert.equal(refused.ok, false)
  assert.match(refused.error.message, /共用/)

  const purgeAttached = await tools.get('dashboard_delete').execute({ dataSourceId: created.dataSource.id })
  assert.equal(purgeAttached.ok, false, 'a source with a board must not be purged by id')
  assert.match(purgeAttached.error.message, /still used/)

  const removed = await tools.get('dashboard_delete').execute({ dashboardId: created.dashboardId })
  assert.equal(removed.ok, true)
  assert.equal(removed.dataSourceRemoved, false)
  assert.equal(removed.dataSourceKept, true)
  assert.equal(removed.sharedWith.length, 1)
  const after = await tools.get('dashboard_list').execute({})
  assert.equal(after.dashboards.length, 1)
  assert.equal(after.detachedSources, undefined, 'the source still has a board')
})

test('the delete tool asks the user through the question seam', async () => {
  const calls = []
  const userQuestions = {
    async ask(request) {
      calls.push(request)
      return {
        answers: [
          { id: 'stopRefresh', selected: ['停掉自动更新（推荐）'] },
          { id: 'deleteData', selected: ['保留历史数据'] },
        ],
      }
    },
  }
  const { root, tools } = await harness({ userQuestions })
  const file = join(root, 'ask.csv')
  await writeFile(file, 'a\n1\n')
  const created = await tools.get('dashboard_create').execute({
    title: 'ask me',
    dataSource: { kind: 'file', config: { path: file }, refresh: { mode: 'daily', at: '08:00' } },
  })

  const result = await tools.get('dashboard_delete').execute(
    { dashboardId: created.dashboardId },
    { agent: { id: 'agent' }, signal: undefined },
  )
  assert.equal(result.ok, true)
  assert.equal(calls.length, 1)
  assert.deepEqual(calls[0].questions.map((question) => question.id), ['stopRefresh', 'deleteData'])
  assert.equal(result.refreshStopped, true)
  assert.equal(result.dataRemoved, false)
  const list = await tools.get('dashboard_list').execute({})
  assert.equal(list.detachedSources.length, 1)
})

test('a dismissed confirmation leaves the dashboard and its data untouched', async () => {
  const userQuestions = {
    async ask() {
      const error = new Error('cancelled by the user')
      error.code = 'ASK_CANCELLED'
      throw error
    },
  }
  const { root, tools } = await harness({ userQuestions })
  const file = join(root, 'cancel.csv')
  await writeFile(file, 'a\n1\n')
  const created = await tools.get('dashboard_create').execute({
    title: 'cancel me',
    dataSource: { kind: 'file', config: { path: file }, refresh: { mode: 'daily', at: '08:00' } },
  })

  const result = await tools.get('dashboard_delete').execute(
    { dashboardId: created.dashboardId },
    { agent: { id: 'agent' } },
  )
  assert.equal(result.ok, false)
  assert.match(result.error.message, /cancelled/)
  const list = await tools.get('dashboard_list').execute({})
  assert.equal(list.dashboards.length, 1)
  assert.equal(existsSync(join(root, 'bi-dashboard', 'snapshots', created.dataSource.id)), true)
})

test('one decision without the other is rejected instead of guessed', async () => {
  const { root, tools } = await harness()
  const file = join(root, 'half.csv')
  await writeFile(file, 'a\n1\n')
  const created = await tools.get('dashboard_create').execute({
    title: 'half decided',
    dataSource: { kind: 'file', config: { path: file }, refresh: { mode: 'daily', at: '08:00' } },
  })
  const result = await tools.get('dashboard_delete').execute({ dashboardId: created.dashboardId, stopRefresh: true })
  assert.equal(result.ok, false)
  assert.match(result.error.message, /together/)
  const list = await tools.get('dashboard_list').execute({})
  assert.equal(list.dashboards.length, 1)
})

test('a missing collector script is named, not reported as a bare ENOENT', async () => {
  const { root, tools } = await harness()
  const created = await tools.get('dashboard_create').execute({
    title: 'no script',
    dataSource: { kind: 'script', config: { scriptPath: join(root, 'does-not-exist.py') } },
  })
  assert.equal(created.ok, false)
  assert.match(created.error.message, /collector script not found/)
})

test('tool results are lossless JSON', async () => {
  const { root, tools } = await harness()
  const file = join(root, 'lossless.csv')
  await writeFile(file, 'a\n1\n')
  const created = await tools.get('dashboard_create').execute({
    title: 'lossless',
    dataSource: { kind: 'file', config: { path: file }, refresh: { mode: 'daily', at: '08:00' } },
    cards: [{ title: 'c', viz: 'kpi', query: { metrics: [{ agg: 'count' }] } }],
  })
  // deepStrictEqual treats {a: undefined} and {} as different, so this catches an
  // explicit undefined (an unused refresh.every) that the executor would reject.
  assert.deepEqual(JSON.parse(JSON.stringify(created)), created)
  const listed = await tools.get('dashboard_list').execute({})
  assert.deepEqual(JSON.parse(JSON.stringify(listed)), listed)
})

test('the embedded skill carries the source field the loader validates', async () => {
  const { registerSkill } = await import('../src/skill.js')
  let registered
  const ctx = {
    get: () => ({ register: (skill) => { registered = skill; return () => {} } }),
    logger: { debug() {}, warn() {} },
  }
  registerSkill({ ctx })
  assert.equal(typeof registered.source, 'string')
  assert.notEqual(registered.source, '')
  assert.equal(registered.name, 'dashboard')
  assert.equal(typeof registered.content, 'string')
})

test('the model-facing render carries the whole result, not a summary', async () => {
  const { root, tools } = await harness()
  const file = join(root, 'render.csv')
  await writeFile(file, 'day,amount\n2026-11-01,5\n')
  await tools.get('dashboard_create').execute({
    title: 'render check',
    dataSource: { kind: 'file', config: { path: file } },
    cards: [{ title: 'c', viz: 'kpi', query: { metrics: [{ agg: 'count' }] } }],
  })

  const help = await tools.get('dashboard_help').execute({})
  const helpText = tools.get('dashboard_help').output.render({}, help)[0].text
  assert.match(helpText, /"chartTypes"/, 'the agent must receive the chart catalogue')
  assert.ok(helpText.length > 2000, `help rendered ${helpText.length} chars; the contract is being summarised away`)

  const list = await tools.get('dashboard_list').execute({})
  const listText = tools.get('dashboard_list').output.render({}, list)[0].text
  assert.match(listText, /"columns"/, 'the agent must receive field names')
  assert.match(listText, /"cards"/, 'the agent must receive card ids')
})

test('a layout-less card is placed on the 12-column grid', async () => {
  const { root, tools } = await harness()
  const file = join(root, 'grid.csv')
  await writeFile(file, 'a\n1\n')
  const created = await tools.get('dashboard_create').execute({
    title: 'grid',
    dataSource: { kind: 'file', config: { path: file } },
    cards: [
      { title: 'a', viz: 'bar', query: { dimensions: ['a'], metrics: [{ agg: 'count' }] } },
      { title: 'b', viz: 'bar', query: { dimensions: ['a'], metrics: [{ agg: 'count' }] } },
      { title: 'c', viz: 'bar', query: { dimensions: ['a'], metrics: [{ agg: 'count' }] } },
    ],
  })
  assert.equal(created.ok, true)
  const { createStore } = await import('../src/store.js')
  const store = createStore({ dir: join(root, 'bi-dashboard'), logger: ctx_logger(), limits: { maxRows: 1000, maxBytes: 1e7 } })
  await store.load()
  const layouts = store.state.dashboards[0].cards.map((c) => c.layout)
  assert.deepEqual(layouts.map((l) => [l.x, l.y, l.w]), [[0, 0, 6], [6, 0, 6], [0, 4, 6]])
})
