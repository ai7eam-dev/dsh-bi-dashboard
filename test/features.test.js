// v0.2 feature coverage: the new aggregation/filter/downsampling pieces of the
// query engine, the expanded card contract (table formatting, controls, actions,
// brush, composite, custom echarts) through the fake-Cordis harness, and the
// view assembly that applies dashboard filters and controls.
//
// The harness mirrors test/integration.test.js: the real store, refresh engine
// and tools run against stubbed host services. No network, no browser.
import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { apply } from '../src/index.js'
import { createStore } from '../src/store.js'
import { buildView } from '../src/view.js'
import { diagnose } from '../src/diagnose.js'
import {
  runQuery, profile, resolveFilterVariables, lttbIndices, minmaxIndices, downsampleResult,
} from '../src/query.js'
import { normalizeDefinition } from '../src/datasource/index.js'

function logger() {
  return { info() {}, warn() {}, error() {}, debug() {} }
}

async function harness() {
  const root = await mkdtemp(join(tmpdir(), 'bid-features-'))
  const tools = new Map()
  const ctx = {
    logger: logger(),
    get(name) {
      if (name === 'dshHomePath') return (...parts) => join(root, ...parts)
      if (name === 'tools') return { register: (definition) => { tools.set(definition.name, definition); return () => tools.delete(definition.name) } }
      if (name === 'workingDirectory') return { get: () => root }
      return undefined
    },
    effect(fn) { const dispose = fn(); return typeof dispose === 'function' ? dispose : () => {} },
    inject(names, fn) { if (names.includes('webServer') || names.includes('skills')) return () => {}; return fn(ctx) },
  }
  await apply(ctx, { allowRoots: [root], allowScriptSources: true })
  return { root, tools, dataDir: join(root, 'bi-dashboard') }
}

/** Load the state the tools just persisted, exactly like the panel does. */
async function openStore(root) {
  const store = createStore({ dir: join(root, 'bi-dashboard'), logger: logger(), limits: { maxRows: 1000, maxBytes: 1e7 } })
  await store.load()
  return store
}

async function csvFile(root, name, text) {
  const file = join(root, name)
  await writeFile(file, text)
  return file
}

/** A dashboard whose single data source is a throwaway CSV file. */
async function createFromCsv(root, tools, { title = 'board', csv, cards = [] } = {}) {
  const file = await csvFile(root, `${title.replace(/[^a-z0-9]+/gi, '-') || 'board'}.csv`, csv)
  const created = await tools.get('dashboard_create').execute({
    title,
    dataSource: { kind: 'file', config: { path: file }, refresh: { mode: 'manual' } },
    cards,
  })
  return created
}

// ---------------------------------------------------------------------------
// Query engine: first/last/collect, dashboard-filter variables, downsampling.
// ---------------------------------------------------------------------------

test('collect keeps every value of a group, parsing JSON arrays and delimited cells', () => {
  const rows = [
    { g: 'a', spark: '[1,2,3]', csv: '4, 5, 6' },
    { g: 'a', spark: [7, 8], csv: null },
    { g: 'a', spark: '9', csv: '10;11' },
    { g: 'b', spark: 'n/a', csv: 'not-a-number' },
  ]
  const result = runQuery(rows, {
    dimensions: ['g'],
    metrics: [
      { field: 'spark', agg: 'collect' },
      { field: 'csv', agg: 'collect' },
    ],
  })
  const a = result.rows.find((row) => row.g === 'a')
  const b = result.rows.find((row) => row.g === 'b')
  assert.deepEqual(a.collect_spark, [1, 2, 3, 7, 8, 9], 'JSON text, a real array and a bare number all flatten into one series')
  assert.deepEqual(a.collect_csv, [4, 5, 6, 10, 11], 'comma and semicolon delimited cells are split')
  assert.deepEqual(b.collect_spark, ['n/a'], 'non-numeric members are kept as text')
  assert.deepEqual(b.collect_csv, ['not-a-number'])
})

test('first and last aggregations keep the edge cell of each group', () => {
  const rows = [
    { g: 'a', label: 'first', v: 1 },
    { g: 'a', label: 'middle', v: 2 },
    { g: 'a', label: 'last', v: 3 },
    { g: 'b', label: 'only', v: 9 },
  ]
  const result = runQuery(rows, {
    dimensions: ['g'],
    metrics: [
      { field: 'label', agg: 'first' },
      { field: 'label', agg: 'last' },
      { field: 'v', agg: 'first' },
      { field: 'v', agg: 'last' },
    ],
  })
  const a = result.rows.find((row) => row.g === 'a')
  const b = result.rows.find((row) => row.g === 'b')
  assert.equal(a.first_label, 'first')
  assert.equal(a.last_label, 'last')
  assert.equal(a.first_v, 1)
  assert.equal(a.last_v, 3)
  assert.equal(b.first_label, 'only')
  assert.equal(b.last_label, 'only')
  assert.deepEqual(result.metrics, ['first_label', 'last_label', 'first_v', 'last_v'])
})

test('resolveFilterVariables substitutes $dashboardFilter placeholders for every operator shape', () => {
  const query = {
    filter: [
      { field: 'sector', op: 'eq', value: '$dashboardFilter.sector' },
      { field: 'vendor', op: 'in', value: ['$dashboardFilter.a', '$dashboardFilter.b'] },
      { field: 'start', op: 'after', value: '$dashboardFilter.range' },
      { field: 'end', op: 'before', value: '$dashboardFilter.range' },
      { field: 'gte', op: 'gte', value: '$dashboardFilter.range' },
      { field: 'lte', op: 'lte', value: '$dashboardFilter.range' },
      { field: 'between', op: 'between', value: '$dashboardFilter.range' },
      { field: 'rangeEq', op: 'eq', value: '$dashboardFilter.range' },
      { field: 'multiEq', op: 'eq', value: '$dashboardFilter.list' },
      { field: 'multiIn', op: 'in', value: '$dashboardFilter.list' },
      { field: 'betweenList', op: 'between', value: '$dashboardFilter.list' },
      { field: 'constant', op: 'eq', value: 'unchanged' },
    ],
  }
  const values = { sector: '半导体', a: 'A', b: 'B', range: { from: 10, to: 20 }, list: ['x', 'y', 'z'] }
  const resolved = resolveFilterVariables(query, values)
  const byField = new Map(resolved.filter.map((filter) => [filter.field, filter]))
  assert.deepEqual(byField.get('sector'), { field: 'sector', op: 'eq', value: '半导体' })
  assert.deepEqual(byField.get('vendor').value, ['A', 'B'])
  assert.equal(byField.get('start').value, 10, 'after reads the brush start')
  assert.equal(byField.get('end').value, 20, 'before reads the brush end')
  assert.equal(byField.get('gte').value, 10)
  assert.equal(byField.get('lte').value, 20)
  assert.deepEqual(byField.get('between').value, [10, 20])
  assert.deepEqual(byField.get('rangeEq'), { field: 'rangeEq', op: 'between', value: [10, 20] }, 'eq over a range becomes a between filter')
  assert.deepEqual(byField.get('multiEq'), { field: 'multiEq', op: 'in', value: ['x', 'y', 'z'] }, 'a multi-value filter becomes an in filter')
  assert.deepEqual(byField.get('multiIn').value, ['x', 'y', 'z'])
  assert.deepEqual(byField.get('betweenList').value, ['x', 'y'])
  assert.deepEqual(byField.get('constant'), { field: 'constant', op: 'eq', value: 'unchanged' }, 'a plain filter is passed through untouched')
  assert.equal(resolved.filter.length, query.filter.length)
  assert.equal(resolved.dimensions, undefined)
})

test('resolveFilterVariables drops a filter whose variable has no dashboard value', () => {
  const filters = [
    { field: 'a', op: 'eq', value: '$dashboardFilter.missing' },
    { field: 'b', op: 'eq', value: '$dashboardFilter.blank' },
    { field: 'c', op: 'eq', value: '$dashboardFilter.nullish' },
    { field: 'd', op: 'eq', value: '$dashboardFilter.present' },
    { field: 'e', op: 'in', value: ['$dashboardFilter.present', '$dashboardFilter.missing'] },
  ]
  const resolved = resolveFilterVariables({ dimensions: ['d'], filter: filters }, {
    blank: '', nullish: null, present: 'ok',
  })
  assert.deepEqual(resolved.filter.map((filter) => filter.field), ['d'], 'unresolved placeholders drop the filter instead of matching nothing')
  assert.equal(resolved.filter[0].value, 'ok')
  assert.deepEqual(resolveFilterVariables({ filter: filters }).filter, [], 'no values at all drops every placeholder filter')
})

test('lttbIndices keeps both ends of a long series and stays sorted', () => {
  const values = Array.from({ length: 500 }, (_, index) => Math.sin(index / 7) * 10 + index * 0.01)
  const indices = lttbIndices(values, 30)
  assert.equal(indices[0], 0)
  assert.equal(indices.at(-1), 499)
  assert.ok(indices.length <= 30, `kept ${indices.length} of 500 points`)
  assert.deepEqual([...indices].sort((a, b) => a - b), indices, 'the x axis order is preserved')
  assert.equal(new Set(indices).size, indices.length)
  assert.deepEqual(lttbIndices([1, 2, 3], 3), [0, 1, 2], 'a threshold above the length keeps every point')
  assert.deepEqual(lttbIndices([1, 2, 3, 4], 2), [0, 3])
})

test('minmaxIndices keeps spikes and both ends', () => {
  const values = new Array(200).fill(0)
  values[37] = 1000
  values[123] = -1000
  const indices = minmaxIndices(values, 20)
  assert.ok(indices.includes(0))
  assert.ok(indices.includes(199))
  assert.ok(indices.includes(37), 'the positive spike survives sampling')
  assert.ok(indices.includes(123), 'the negative spike survives sampling')
  assert.deepEqual([...indices].sort((a, b) => a - b), indices)
})

test('downsampleResult keeps the first and last bucket in x-axis order', () => {
  const rows = Array.from({ length: 600 }, (_, index) => ({
    day: `day-${String(index).padStart(3, '0')}`,
    sum_value: Math.sin(index / 10) * 100,
  }))
  const result = { dimensions: ['day'], metrics: ['sum_value'], rows, total: rows.length, truncated: false }
  const down = downsampleResult(result, { target: 100 })
  assert.ok(down.rows.length <= 100)
  assert.equal(down.rows[0].day, 'day-000')
  assert.equal(down.rows.at(-1).day, 'day-599')
  const days = down.rows.map((row) => row.day)
  assert.deepEqual([...days].sort(), days, 'kept rows stay in source order')
  assert.deepEqual(down.downsampled, { from: 600, to: down.rows.length, buckets: 600, mode: 'lttb' })
  assert.equal(down.total, 600, 'metadata other than rows is carried over')

  const spikes = Array.from({ length: 400 }, (_, index) => ({ i: `p-${String(index).padStart(3, '0')}`, v: 0 }))
  spikes[111].v = 999
  const spiky = downsampleResult({ dimensions: ['i'], metrics: ['v'], rows: spikes }, { target: 40, mode: 'minmax' })
  assert.equal(spiky.downsampled.mode, 'minmax')
  assert.ok(spiky.rows.some((row) => row.v === 999), 'minmax keeps the spike row')

  const short = downsampleResult({ dimensions: ['day'], metrics: ['sum_value'], rows: rows.slice(0, 5) }, { target: 100 })
  assert.equal(short.downsampled, null)
  assert.equal(short.rows.length, 5)
})

test('downsampleResult unions kept buckets across split series', () => {
  const rows = []
  for (let index = 0; index < 300; index += 1) {
    for (const vendor of ['a', 'b', 'c']) {
      rows.push({ day: `d-${String(index).padStart(3, '0')}`, vendor, sum_value: index + (vendor === 'a' ? 0 : 0.5) })
    }
  }
  const down = downsampleResult({ dimensions: ['day', 'vendor'], metrics: ['sum_value'], rows }, { target: 30 })
  assert.ok(down.rows.length < rows.length)
  const buckets = [...new Set(down.rows.map((row) => row.day))].sort()
  assert.ok(buckets.length <= 30)
  for (const vendor of ['a', 'b', 'c']) {
    const kept = [...new Set(down.rows.filter((row) => row.vendor === vendor).map((row) => row.day))].sort()
    assert.deepEqual(kept, buckets, `${vendor} keeps exactly the union of sampled buckets`)
  }
  const days = down.rows.map((row) => row.day)
  assert.deepEqual([...days].sort(), days, 'the union still walks the x axis forward')
})

test('runQuery keeps a 675-point series and caps buckets at 2000', () => {
  const rows = Array.from({ length: 675 }, (_, index) => ({
    id: `row-${String(index).padStart(4, '0')}`,
    v: index,
  }))
  const kept = runQuery(rows, { dimensions: ['id'], metrics: [{ field: 'v', agg: 'sum' }], limit: 675 })
  assert.equal(kept.rows.length, 675, 'the v0.2 bucket cap no longer cuts a 675-point series')
  assert.equal(kept.truncated, false)
  assert.equal(kept.total, 675)

  const many = Array.from({ length: 2100 }, (_, index) => ({
    id: `row-${String(index).padStart(4, '0')}`,
    v: index,
  }))
  const capped = runQuery(many, { dimensions: ['id'], metrics: [{ field: 'v', agg: 'sum' }], limit: 5000 })
  assert.equal(capped.rows.length, 2000, 'limit is clamped to the 2000-bucket cap')
  assert.equal(capped.truncated, true)
})

// ---------------------------------------------------------------------------
// Card normalisation and warnings: tools.js stores the expanded shape,
// diagnose.js names what an agent got wrong.
// ---------------------------------------------------------------------------

test('a full-featured table card persists with no warnings', async () => {
  const { root, tools } = await harness()
  const created = await createFromCsv(root, tools, {
    title: 'warn-free table',
    csv: [
      'date,sector,vendor,price,change,rank,spark',
      '2026-11-28,半导体,acme,3.1,0.02,95,"[1,2,3]"',
      '2026-11-29,半导体,acme,3.4,-0.01,88,"[2,3,4]"',
      '2026-11-30,软件,other,2.2,0.03,72,"[3,4,5]"',
    ].join('\n'),
    cards: [{
      title: '明细',
      viz: 'table',
      query: {
        dimensions: ['vendor'],
        metrics: [
          { field: 'price', agg: 'avg' },
          { field: 'change', agg: 'sum' },
          { field: 'rank', agg: 'avg' },
          { field: 'spark', agg: 'collect' },
        ],
        cellStyle: {
          change: { sign: { pos: 'green', neg: 'red' }, format: '+0.00%', chip: { gte: 90, bg: 'warning', radius: 6 } },
          rank: { dot: { lte: -15, color: 'warning' }, icon: { gte: 0, text: '▲', color: 'green' }, bar: { min: 0, max: 100, color: 'blue' }, align: 'right', bold: true, color: 'red' },
        },
        rowStyle: { when: { field: 'rank', gte: 90 }, bg: 'highlight' },
        rowGroupField: 'vendor',
        columns: [
          { field: 'change', type: 'number', width: 120, format: '+0.00%' },
          { field: 'spark', type: 'sparkline', width: '80px' },
          { field: 'label', template: '{{vendor}}/{{date}}', type: 'text' },
          { field: 'rank', type: 'progress', width: 90 },
        ],
        columnWidth: { change: 120, rank: '20%' },
        editableColumns: ['vendor'],
      },
    }],
  })

  assert.equal(created.ok, true, JSON.stringify(created.error ?? created.warnings))
  assert.deepEqual(created.warnings, [], 'a valid rule set produces no warnings')
  assert.deepEqual(created.cards[0].warnings, [])

  const state = JSON.parse(await readFile(join(root, 'bi-dashboard', 'state.json'), 'utf8'))
  const query = state.dashboards[0].cards[0].query
  assert.deepEqual(query.metrics.map((metric) => [metric.agg, metric.field]), [
    ['avg', 'price'], ['sum', 'change'], ['avg', 'rank'], ['collect', 'spark'],
  ])
  assert.deepEqual(query.cellStyle.change.sign, { pos: 'green', neg: 'red' })
  assert.equal(query.cellStyle.change.format, '+0.00%')
  assert.deepEqual(query.cellStyle.change.chip, { gte: 90, bg: 'warning', radius: 6 })
  assert.deepEqual(query.cellStyle.rank.icon, { gte: 0, color: 'green', text: '▲' })
  assert.deepEqual(query.cellStyle.rank.bar, { color: 'blue', min: 0, max: 100 })
  assert.equal(query.cellStyle.rank.bold, true)
  assert.deepEqual(query.rowStyle, { when: { field: 'rank', gte: 90 }, bg: 'highlight' })
  assert.equal(query.rowGroupField, 'vendor')
  assert.deepEqual(query.columns, [
    { field: 'change', type: 'number', width: '120px', format: '+0.00%' },
    { field: 'spark', type: 'sparkline', width: '80px' },
    { field: 'label', type: 'text', template: '{{vendor}}/{{date}}' },
    { field: 'rank', type: 'progress', width: '90px' },
  ], 'the sparkline column keeps its collect metric binding')
  assert.deepEqual(query.columnWidth, { change: '120px', rank: '20%' })
  assert.deepEqual(query.editableColumns, ['vendor'])
})

test('invalid card extras produce warnings that name the offending field', async () => {
  const { root, tools } = await harness()
  const created = await createFromCsv(root, tools, {
    title: 'warning board',
    csv: 'date,sector,vendor,price,rank\n2026-11-28,半导体,acme,3.1,95\n2026-11-29,半导体,acme,3.4,88\n',
    cards: [],
  })
  const added = await tools.get('card_add').execute({
    dashboardId: created.dashboardId,
    cards: [
      {
        title: 'bad cellStyle field',
        viz: 'table',
        query: { dimensions: ['vendor'], metrics: [{ field: 'price', agg: 'avg' }], cellStyle: { nope: { color: 'red' } } },
      },
      {
        title: 'bad chip threshold',
        viz: 'table',
        query: { dimensions: ['vendor'], metrics: [{ field: 'rank', agg: 'avg' }], cellStyle: { rank: { chip: { gte: 'high', bg: 'warning' } } } },
      },
      {
        title: 'unknown control field',
        viz: 'bar',
        query: { dimensions: ['vendor'], metrics: [{ field: 'price', agg: 'sum' }] },
        controls: [{ type: 'tabs', field: 'missing_field' }],
      },
      {
        title: 'unknown action field',
        viz: 'bar',
        query: { dimensions: ['vendor'], metrics: [{ field: 'price', agg: 'sum' }] },
        actions: [{ on: 'barClick', field: 'missing_field', set: { dashboardFilter: 'sector' } }],
      },
      {
        title: 'unknown markdown token',
        viz: 'markdown',
        query: { metrics: [{ field: 'price', agg: 'last' }] },
        template: '价格 {{nope}} 元',
      },
    ],
  })
  assert.equal(added.ok, true, JSON.stringify(added.error))
  const warningsOf = new Map(added.cards.map((card) => [card.title, card.warnings]))
  assert.ok(warningsOf.get('bad cellStyle field').some((warning) => warning.includes('"nope"')), warningsOf.get('bad cellStyle field').join('\n'))
  assert.ok(warningsOf.get('bad chip threshold').some((warning) => warning.includes('cellStyle["rank"].chip')), warningsOf.get('bad chip threshold').join('\n'))
  assert.ok(warningsOf.get('unknown control field').some((warning) => warning.includes('"missing_field"')), warningsOf.get('unknown control field').join('\n'))
  assert.ok(warningsOf.get('unknown action field').some((warning) => warning.includes('"missing_field"')), warningsOf.get('unknown action field').join('\n'))
  assert.ok(warningsOf.get('unknown markdown token').some((warning) => warning.includes('{{nope}}')), warningsOf.get('unknown markdown token').join('\n'))
  assert.ok(added.warnings.length >= 5)
})

test('diagnose warns about configs the normaliser silently strips', () => {
  // diagnose() is also a standalone contract: it must flag a raw spec on its
  // own, even though the tool path now returns normalisation notes as well
  // (covered by the next three tests).
  const columns = profile([{ sector: '半导体', vendor: 'acme', price: '3.1', rank: '95' }])
  const cases = [
    {
      name: 'unsupported cellStyle key',
      card: {
        viz: 'table',
        query: { dimensions: ['vendor'], metrics: [{ field: 'price', agg: 'avg' }], cellStyle: { price: { bogus: true } } },
      },
      pattern: /cellStyle\["price"\]\.bogus is not supported/,
    },
    {
      name: 'non-numeric chip threshold',
      card: {
        viz: 'table',
        query: { dimensions: ['vendor'], metrics: [{ field: 'rank', agg: 'avg' }], cellStyle: { rank: { chip: { gte: 'high' } } } },
      },
      pattern: /cellStyle\["rank"\]\.chip\.gte must be a number/,
    },
    {
      name: 'missing action.set.dashboardFilter',
      card: {
        viz: 'bar',
        query: { dimensions: ['vendor'], metrics: [{ field: 'price', agg: 'sum' }] },
        actions: [{ on: 'barClick', field: 'vendor', set: {} }],
      },
      pattern: /action\.set\.dashboardFilter is required/,
    },
    {
      name: 'composite panel with an unsupported viz',
      card: {
        viz: 'composite',
        panels: [
          { height: 0.5, viz: 'pie', query: { dimensions: ['vendor'], metrics: [{ field: 'price', agg: 'avg' }] } },
          { height: 0.5, viz: 'line', query: { dimensions: ['vendor'], metrics: [{ field: 'price', agg: 'avg' }] } },
        ],
      },
      pattern: /panels\[0\]\.viz "pie" is not supported in a composite/,
    },
    {
      name: 'brush without a dashboard filter',
      card: {
        viz: 'bar',
        query: { dimensions: ['vendor'], metrics: [{ field: 'price', agg: 'sum' }] },
        brush: { field: 'vendor' },
      },
      pattern: /brush\.set\.dashboardFilter is required/,
    },
  ]
  for (const entry of cases) {
    const warnings = diagnose(entry.card, columns)
    assert.ok(warnings.some((warning) => entry.pattern.test(warning)), `${entry.name}: ${warnings.join(' | ')}`)
  }
})

test('public tools return normalisation warnings for invalid card config', async () => {
  const { root, tools } = await harness()
  const created = await createFromCsv(root, tools, {
    title: 'invalid config',
    csv: 'date,vendor,price,rank\n2026-11-28,acme,3.1,95\n2026-11-29,other,2.4,72\n',
    cards: [
      {
        title: 'bogus cellStyle key',
        viz: 'table',
        query: { dimensions: ['vendor'], metrics: [{ field: 'price', agg: 'avg' }], cellStyle: { price: { bogus: true } } },
      },
      {
        title: 'action without filter',
        viz: 'bar',
        query: { dimensions: ['vendor'], metrics: [{ field: 'price', agg: 'sum' }] },
        actions: [{ on: 'barClick', field: 'vendor' }],
      },
      {
        title: 'composite pie panel',
        viz: 'composite',
        panels: [
          { height: 0.5, viz: 'pie', query: { dimensions: ['vendor'], metrics: [{ field: 'price', agg: 'avg' }] } },
          { height: 0.5, viz: 'line', query: { dimensions: ['date'], metrics: [{ field: 'price', agg: 'avg' }] } },
        ],
      },
      {
        title: 'option on line',
        viz: 'line',
        query: { dimensions: ['date'], metrics: [{ field: 'price', agg: 'avg' }] },
        option: { series: [{ type: 'line', dataFrom: 'avg_price' }] },
      },
    ],
  })
  assert.equal(created.ok, true, JSON.stringify(created.error))
  const warningsOf = new Map(created.cards.map((card) => [card.title, card.warnings]))
  const mention = (title, pattern) => assert.ok(
    warningsOf.get(title).some((warning) => pattern.test(warning)),
    `${title}: ${warningsOf.get(title).join(' | ')}`,
  )

  mention('bogus cellStyle key', /bogus/)
  mention('bogus cellStyle key', /no usable rule/)
  mention('action without filter', /dashboardFilter/)
  mention('composite pie panel', /panels\[0\]\.viz "pie"/)
  mention('option on line', /echarts/)
  assert.ok(created.warnings.length >= 5, 'the flat warning list repeats the per-card notes')

  // The cards were still stored in their repaired shape, so the warning is the
  // agent's only signal that part of the spec was dropped.
  const state = JSON.parse(await readFile(join(root, 'bi-dashboard', 'state.json'), 'utf8'))
  const stored = new Map(state.dashboards[0].cards.map((card) => [card.title, card]))
  assert.equal(stored.get('bogus cellStyle key').query.cellStyle, undefined)
  assert.equal(stored.get('action without filter').actions, undefined)
  assert.equal(stored.get('composite pie panel').panels[0].viz, 'line')
  assert.equal(stored.get('option on line').option, undefined)
})

test('tools warn when a card exceeds a documented cap', async () => {
  const { root, tools } = await harness()
  const created = await createFromCsv(root, tools, {
    title: 'cap board',
    csv: 'date,vendor,price,rank\n2026-11-28,acme,3.1,95\n2026-11-29,other,2.4,72\n',
    cards: [],
  })
  const added = await tools.get('card_add').execute({
    dashboardId: created.dashboardId,
    cards: [
      {
        title: 'too many metrics',
        viz: 'table',
        query: { dimensions: ['vendor'], metrics: Array.from({ length: 8 }, () => ({ field: 'price', agg: 'sum' })) },
      },
      {
        title: 'too many dimensions',
        viz: 'table',
        query: { dimensions: ['date', 'vendor', 'rank'], metrics: [{ field: 'price', agg: 'avg' }] },
      },
      {
        title: 'too many panels',
        viz: 'composite',
        panels: Array.from({ length: 5 }, () => ({
          height: 0.2,
          viz: 'line',
          query: { dimensions: ['date'], metrics: [{ field: 'price', agg: 'avg' }] },
        })),
      },
      {
        title: 'too many controls',
        viz: 'bar',
        query: { dimensions: ['vendor'], metrics: [{ field: 'price', agg: 'sum' }] },
        controls: Array.from({ length: 8 }, (_, index) => ({ id: `c${index}`, type: 'tabs', field: 'vendor' })),
      },
      {
        title: 'too many columns',
        viz: 'table',
        query: {
          dimensions: ['vendor'],
          metrics: [{ field: 'price', agg: 'avg' }],
          columns: Array.from({ length: 18 }, (_, index) => ({ field: 'price', label: `c${index}` })),
        },
      },
    ],
  })
  assert.equal(added.ok, true, JSON.stringify(added.error))
  const warningsOf = new Map(added.cards.map((card) => [card.title, card.warnings]))
  const caps = [
    ['too many metrics', /query\.metrics: only the first 6 are used \(got 8\)/],
    ['too many dimensions', /query\.dimensions: only the first 2 are used \(got 3\)/],
    ['too many panels', /panels: only the first 3 are used \(got 5\)/],
    ['too many controls', /controls: only the first 6 are used \(got 8\)/],
    ['too many columns', /query\.columns: only the first 16 are used \(got 18\)/],
  ]
  for (const [title, pattern] of caps) {
    assert.ok(warningsOf.get(title).some((warning) => pattern.test(warning)), `${title}: ${warningsOf.get(title).join(' | ')}`)
  }

  const state = JSON.parse(await readFile(join(root, 'bi-dashboard', 'state.json'), 'utf8'))
  const stored = new Map(state.dashboards[0].cards.map((card) => [card.title, card]))
  assert.equal(stored.get('too many metrics').query.metrics.length, 6)
  assert.deepEqual(stored.get('too many dimensions').query.dimensions, ['date', 'vendor'])
  assert.equal(stored.get('too many panels').panels.length, 3)
  assert.equal(stored.get('too many controls').controls.length, 6)
  assert.equal(stored.get('too many columns').query.columns.length, 16)
})

test('card_edit reports normalisation warnings for a patched card', async () => {
  const { root, tools } = await harness()
  const created = await createFromCsv(root, tools, {
    title: 'edit warnings',
    csv: 'date,vendor,price\n2026-11-28,acme,3.1\n2026-11-29,other,2.4\n',
    cards: [{ title: 'card', viz: 'bar', query: { dimensions: ['vendor'], metrics: [{ field: 'price', agg: 'sum' }] } }],
  })
  assert.equal(created.ok, true)
  const id = created.cards[0].id
  const edited = await tools.get('card_edit').execute({
    dashboardId: created.dashboardId,
    cards: [{
      id,
      query: { dimensions: ['vendor'], metrics: [{ field: 'price', agg: 'sum' }], cellStyle: { price: { bogus: true } } },
      actions: [{ on: 'barClick', field: 'vendor' }],
    }],
  })
  assert.equal(edited.ok, true, JSON.stringify(edited.error))
  const card = edited.cards.find((entry) => entry.id === id)
  assert.ok(card.warnings.some((warning) => warning.includes('bogus')), card.warnings.join(' | '))
  assert.ok(card.warnings.some((warning) => warning.includes('dashboardFilter')), card.warnings.join(' | '))
})

test('dashboard_update sets and clears colorMap and groups', async () => {
  const { root, tools } = await harness()
  const created = await createFromCsv(root, tools, {
    title: 'update board',
    csv: 'a,b\n1,2\n',
    cards: [],
  })
  assert.equal(created.ok, true)

  const set = await tools.get('dashboard_update').execute({
    dashboardId: created.dashboardId,
    colorMap: { acme: '#ff0000' },
    groups: ['① 市场环境', '② 趋势'],
  })
  assert.equal(set.ok, true)
  assert.deepEqual(set.colorMap, { acme: '#ff0000' })
  assert.deepEqual(set.groups, ['① 市场环境', '② 趋势'])

  let list = await tools.get('dashboard_list').execute({})
  let entry = list.dashboards.find((dashboard) => dashboard.id === created.dashboardId)
  assert.deepEqual(entry.colorMap, { acme: '#ff0000' }, 'dashboard_list exposes the fixed colours')
  assert.deepEqual(entry.groups, ['① 市场环境', '② 趋势'], 'dashboard_list exposes the group order')

  const clear = await tools.get('dashboard_update').execute({
    dashboardId: created.dashboardId,
    colorMap: {},
    groups: [],
  })
  assert.equal(clear.ok, true)
  assert.equal(clear.colorMap, undefined)
  assert.equal(clear.groups, undefined)
  list = await tools.get('dashboard_list').execute({})
  entry = list.dashboards.find((dashboard) => dashboard.id === created.dashboardId)
  assert.equal(entry.colorMap, undefined, 'an empty colorMap clears the stored map')
  assert.equal(entry.groups, undefined, 'an empty groups array clears the section order')
})

test('card configs and tool results survive a JSON round-trip', async () => {
  const { root, tools } = await harness()
  const created = await createFromCsv(root, tools, {
    title: 'lossless',
    csv: 'date,sector,vendor,price,rank\n2026-11-28,半导体,acme,3.1,95\n2026-11-29,软件,other,2.4,72\n',
    cards: [
      {
        title: 'table',
        viz: 'table',
        query: {
          dimensions: ['vendor'],
          metrics: [{ field: 'rank', agg: 'avg' }],
          cellStyle: { rank: { chip: { gte: 90, bg: 'warning', radius: 6 } } },
          rowStyle: { when: { field: 'rank', gte: 90 }, bg: 'highlight' },
          columns: [{ field: 'vendor', type: 'text', width: 80 }],
        },
      },
      {
        title: 'interactive',
        viz: 'bar',
        query: { dimensions: ['vendor'], metrics: [{ field: 'price', agg: 'sum' }] },
        controls: [{ id: 'vendorPick', type: 'chips', field: 'vendor', values: ['acme'], optionsFrom: 'distinct', op: 'in', multiple: true }],
        actions: [{ on: 'barClick', field: 'vendor', set: { dashboardFilter: 'vendor' }, valueFrom: 'name', clearOnReselect: false }],
        brush: { field: 'date', type: 'lineX', set: { dashboardFilter: 'dateRange' } },
      },
      {
        title: 'composite',
        viz: 'composite',
        panels: [
          { height: 0.7, viz: 'line', query: { dimensions: ['date'], metrics: [{ field: 'price', agg: 'avg' }], timeBucket: 'day' }, title: 'main' },
          { height: 0.3, viz: 'bar', query: { dimensions: ['sector'], metrics: [{ field: 'price', agg: 'sum' }] }, showXAxisLabel: false },
        ],
      },
      {
        title: 'custom',
        viz: 'echarts',
        query: { dimensions: ['vendor'], metrics: [{ field: 'price', agg: 'sum' }] },
        option: { visualMap: { show: true, min: 0, max: 5 }, series: [{ type: 'bar', dataFrom: ['sum_price'], markArea: { data: [] } }] },
      },
    ],
  })
  assert.equal(created.ok, true, JSON.stringify(created.error ?? created.warnings))
  assert.deepEqual(JSON.parse(JSON.stringify(created)), created, 'the create result carries no undefined/NaN')

  const state = JSON.parse(await readFile(join(root, 'bi-dashboard', 'state.json'), 'utf8'))
  const cards = state.dashboards[0].cards
  assert.equal(cards.length, 4)
  for (const card of cards) {
    assert.deepEqual(JSON.parse(JSON.stringify(card)), card, `${card.title}: the stored card is lossless JSON`)
  }
  assert.deepEqual(cards[0].query.cellStyle.rank.chip, { gte: 90, bg: 'warning', radius: 6 })
  assert.deepEqual(cards[1].controls[0], {
    id: 'vendorPick', type: 'chips', field: 'vendor', values: ['acme'], optionsFrom: 'distinct', op: 'in', multiple: true,
  })
  assert.deepEqual(cards[1].actions[0], {
    on: 'barClick', field: 'vendor', set: { dashboardFilter: 'vendor' }, valueFrom: 'name', clearOnReselect: false,
  })
  assert.deepEqual(cards[1].brush, { field: 'date', type: 'lineX', set: { dashboardFilter: 'dateRange' } })
  assert.deepEqual(cards[2].panels.map((panel) => [panel.viz, panel.height]), [['line', 0.7], ['bar', 0.3]])
  assert.equal(cards[2].panels[1].showXAxisLabel, false)
  assert.deepEqual(cards[3].option.visualMap, { show: true, min: 0, max: 5 })
  assert.deepEqual(cards[3].option.series[0].dataFrom, ['sum_price'])
  assert.deepEqual(cards[3].option.series[0].markArea, { data: [] })

  const added = await tools.get('card_add').execute({
    dashboardId: created.dashboardId,
    cards: [{
      title: 'second table',
      viz: 'table',
      query: {
        dimensions: ['sector'],
        metrics: [{ field: 'price', agg: 'avg' }],
        cellStyle: { price: { dot: { lte: 0, color: 'red' } } },
      },
    }],
  })
  assert.equal(added.ok, true)
  assert.deepEqual(JSON.parse(JSON.stringify(added)), added)
  const edited = await tools.get('card_edit').execute({
    dashboardId: created.dashboardId,
    cards: [{ id: added.cards[0].id, title: 'renamed table' }],
  })
  assert.equal(edited.ok, true)
  assert.deepEqual(JSON.parse(JSON.stringify(edited)), edited)
  assert.equal(edited.cards.at(-1).title, 'renamed table')
})

test('data-source limits clamp the timeout to 600 seconds', () => {
  const defaults = { refreshTimeoutMs: 60_000, maxRows: 200_000 }
  const capped = normalizeDefinition({ kind: 'file', config: { path: 'x.csv' }, limits: { timeoutMs: 900_000 } }, { defaults })
  assert.equal(capped.ok, true)
  assert.equal(capped.source.limits.timeoutMs, 600_000, 'a collector cannot run longer than 600 s')
  const floored = normalizeDefinition({ kind: 'file', config: { path: 'x.csv' }, limits: { timeoutMs: 10 } }, { defaults })
  assert.equal(floored.source.limits.timeoutMs, 1_000)
  const fallback = normalizeDefinition({ kind: 'file', config: { path: 'x.csv' } }, { defaults })
  assert.equal(fallback.source.limits.timeoutMs, 60_000)
})

// ---------------------------------------------------------------------------
// View assembly: runtime filters/controls, markdown bindings, composite panels,
// control options and column metadata.
// ---------------------------------------------------------------------------

async function viewBoard() {
  const { root, tools } = await harness()
  const created = await createFromCsv(root, tools, {
    title: 'view board',
    csv: [
      'date,sector,vendor,price,rank,label',
      '2026-11-28,半导体,acme,3.1,95,降温',
      '2026-11-28,软件,other,2.0,60,平稳',
      '2026-11-29,半导体,acme,3.4,88,降温',
      '2026-11-30,软件,other,2.4,72,平稳',
    ].join('\n'),
    cards: [
      {
        title: 'filtered',
        viz: 'bar',
        query: {
          dimensions: ['date'],
          metrics: [{ field: 'price', agg: 'sum' }],
          timeBucket: 'day',
          filter: [{ field: 'sector', op: 'eq', value: '$dashboardFilter.sector' }],
        },
      },
      {
        title: 'controlled',
        viz: 'bar',
        query: { dimensions: ['sector'], metrics: [{ field: 'price', agg: 'sum' }] },
        controls: [{ id: 'sectorPick', type: 'tabs', field: 'sector', values: ['半导体', '软件'] }],
      },
      {
        title: 'note',
        viz: 'markdown',
        template: '**{{label}}** · 价格 {{last_price}}',
        query: { metrics: [{ field: 'label', agg: 'first' }, { field: 'price', agg: 'last' }] },
      },
      {
        title: 'composite',
        viz: 'composite',
        panels: [
          { height: 0.6, viz: 'line', query: { dimensions: ['date'], metrics: [{ field: 'price', agg: 'avg' }], timeBucket: 'day' } },
          { height: 0.4, viz: 'bar', query: { dimensions: ['sector'], metrics: [{ field: 'price', agg: 'sum' }] } },
        ],
      },
      {
        title: 'heat',
        viz: 'heatmap',
        query: { dimensions: ['date', 'sector'], metrics: [{ field: 'rank', agg: 'avg' }], timeBucket: 'day' },
      },
      {
        title: 'table',
        viz: 'table',
        query: { dimensions: ['sector'], metrics: [{ field: 'price', agg: 'avg' }] },
      },
    ],
  })
  assert.equal(created.ok, true, JSON.stringify(created.error ?? created.warnings))
  const store = await openStore(root)
  return { root, tools, store, dashboardId: created.dashboardId, cards: created.cards }
}

test('buildView applies dashboard filters and card control values', async () => {
  const { store, dashboardId, cards } = await viewBoard()
  const filteredId = cards.find((card) => card.title === 'filtered').id
  const controlledId = cards.find((card) => card.title === 'controlled').id
  const cardOf = (view, id) => view.dashboards[0].cards.find((card) => card.id === id)

  const plain = await buildView(store)
  const plainFiltered = cardOf(plain, filteredId).data
  const plainControlled = cardOf(plain, controlledId).data
  assert.equal(plainFiltered.rows.length, 3, 'no dashboard filter selected: every day is shown')
  assert.equal(plainFiltered.total, 4)
  assert.deepEqual(plainControlled.rows.map((row) => row.sector).sort(), ['半导体', '软件'])

  const view = await buildView(store, {
    filters: { [dashboardId]: { sector: '半导体' } },
    controls: { [dashboardId]: { [controlledId]: { sectorPick: '软件' } } },
  })
  assert.deepEqual(view.dashboards[0].filters, { sector: '半导体' }, 'the applied filters are echoed to the panel')

  const filtered = cardOf(view, filteredId).data
  assert.equal(filtered.rows.length, 2, 'the dashboard filter removes the days outside 半导体')
  assert.equal(filtered.total, 2)
  assert.deepEqual(filtered.rows.map((row) => [row.date, row.sum_price]), [['2026-11-28', 3.1], ['2026-11-29', 3.4]])

  const controlled = cardOf(view, controlledId).data
  assert.equal(controlled.rows.length, 1, 'the control selection filters the card without rewriting its query')
  assert.deepEqual(controlled.rows[0], { sector: '软件', sum_price: 4.4 })
})

test('a markdown card gets bindings for metric keys and source field names', async () => {
  const { store, cards } = await viewBoard()
  const noteId = cards.find((card) => card.title === 'note').id
  const view = await buildView(store)
  const note = view.dashboards[0].cards.find((card) => card.id === noteId)
  assert.equal(note.data.bindings.first_label, '降温', 'first/last text metrics feed the template')
  assert.equal(note.data.bindings.last_price, '2.4', 'last keeps the source cell until a number is needed')
  assert.equal(note.data.bindings.label, '降温', 'the raw source field name is bound too')
  assert.equal(note.data.bindings.price, '2.4')
  assert.equal(note.template, '**{{label}}** · 价格 {{last_price}}')
})

test('controls with optionsFrom distinct get sorted and capped options', async () => {
  const { root, tools } = await harness()
  const lines = ['code,sector,value']
  for (let index = 60; index >= 1; index -= 1) {
    lines.push(`${index},${index % 2 === 0 ? '半导体' : '软件'},${index}`)
  }
  const created = await createFromCsv(root, tools, {
    title: 'options board',
    csv: lines.join('\n'),
    cards: [
      {
        title: 'codes',
        viz: 'table',
        query: { dimensions: ['code'], metrics: [{ field: 'value', agg: 'sum' }] },
        controls: [{ id: 'codePick', type: 'select', field: 'code', optionsFrom: 'distinct' }],
      },
      {
        title: 'sectors',
        viz: 'bar',
        query: { dimensions: ['sector'], metrics: [{ field: 'value', agg: 'sum' }] },
        controls: [{ id: 'sectorPick', type: 'chips', field: 'sector', optionsFrom: 'distinct' }],
      },
    ],
  })
  assert.equal(created.ok, true, JSON.stringify(created.error))
  const store = await openStore(root)
  const view = await buildView(store)
  const codes = view.dashboards[0].cards.find((card) => card.title === 'codes').controls[0]
  assert.equal(codes.options.length, 50, 'options are capped at 50 values')
  assert.equal(codes.optionsTruncated, true)
  assert.deepEqual(codes.options, Array.from({ length: 50 }, (_, index) => String(index + 1)), 'a numeric column is sorted numerically')
  const sectors = view.dashboards[0].cards.find((card) => card.title === 'sectors').controls[0]
  assert.deepEqual(sectors.options, ['半导体', '软件'])
  assert.equal(sectors.optionsTruncated, false)
})

test('a composite card exposes per-panel data and mirrors its first panel', async () => {
  const { store, cards } = await viewBoard()
  const compositeId = cards.find((card) => card.title === 'composite').id
  const view = await buildView(store)
  const composite = view.dashboards[0].cards.find((card) => card.id === compositeId)
  assert.equal(composite.panels.length, 2)
  assert.deepEqual(composite.data, composite.panels[0].data, 'card.data is the first panel data')
  assert.deepEqual(composite.panels[0].data.rows.map((row) => row.date), ['2026-11-28', '2026-11-29', '2026-11-30'])
  assert.deepEqual(composite.panels[1].data.rows.map((row) => row.sector).sort(), ['半导体', '软件'])
  assert.equal(composite.panels[1].data.metrics[0], 'sum_price')
})

test('heatmap and table cards keep column metadata in the view', async () => {
  const { store, cards } = await viewBoard()
  const heatId = cards.find((card) => card.title === 'heat').id
  const tableId = cards.find((card) => card.title === 'table').id
  const view = await buildView(store)
  const heat = view.dashboards[0].cards.find((card) => card.id === heatId)
  assert.deepEqual(heat.data.columns, [
    { name: 'date', kind: 'dimension' },
    { name: 'sector', kind: 'dimension' },
    { name: 'avg_rank', kind: 'metric', agg: 'avg', field: 'rank' },
  ])
  assert.equal(heat.data.rows.length, 4)

  const table = view.dashboards[0].cards.find((card) => card.id === tableId)
  assert.deepEqual(table.data.columns, [
    { name: 'sector', kind: 'dimension' },
    { name: 'avg_price', kind: 'metric', agg: 'avg', field: 'price' },
  ])
  assert.deepEqual(table.data.rows.map((row) => row.sector).sort(), ['半导体', '软件'])
})
