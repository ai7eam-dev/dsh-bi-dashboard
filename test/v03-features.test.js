// v0.3 feature coverage: the new chart catalogue entries (funnel/gauge/treemap/
// radar/pivot), dashboard-level filter widgets, table totals/row numbers, KPI
// trends, action drill-through URLs and the new chart presets.
//
// The harness mirrors test/integration.test.js: the real store, refresh engine
// and tools run against stubbed host services. Everything is deterministic and
// offline (temporary CSV files only). table.jsx/pivot.jsx are React components,
// so they are exercised only through the data contract buildView hands them.
import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { apply } from '../src/index.js'
import { createStore } from '../src/store.js'
import { buildView } from '../src/view.js'
import { resolveFilterVariables } from '../src/query.js'
import { CHART_IDS, CHART_TYPES, HELP } from '../src/chart-types.js'
import { buildOption } from '../src/client/presets.js'

function logger() {
  return { info() {}, warn() {}, error() {}, debug() {} }
}

async function harness() {
  const root = await mkdtemp(join(tmpdir(), 'bid-v03-'))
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
  return { root, tools }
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

/** Create a one-source dashboard from an inline CSV. */
async function createBoard(root, tools, { title = 'board', csv = 'a\n1\n', cards = [], filters } = {}) {
  const file = await csvFile(root, `${title.replace(/[^a-z0-9]+/gi, '-') || 'board'}.csv`, csv)
  const args = {
    title,
    dataSource: { kind: 'file', config: { path: file }, refresh: { mode: 'manual' } },
    cards,
  }
  if (filters !== undefined) args.filters = filters
  return tools.get('dashboard_create').execute(args)
}

/** The cards exactly as they were persisted. */
async function storedCards(root) {
  const state = JSON.parse(await readFile(join(root, 'bi-dashboard', 'state.json'), 'utf8'))
  return state.dashboards[0].cards
}

function cardOf(view, title) {
  return view.dashboards[0].cards.find((card) => card.title === title)
}

function widgetOf(view, id) {
  const widgets = view.dashboards[0].filterWidgets ?? []
  return widgets.find((widget) => widget.id === id)
}

// ---------------------------------------------------------------------------
// Catalogue and help: the model reads these before it picks a chart type.
// ---------------------------------------------------------------------------

test('the v0.3 chart catalogue adds funnel, gauge, treemap, radar and pivot', () => {
  const byId = new Map(CHART_TYPES.map((entry) => [entry.id, entry]))
  for (const id of ['funnel', 'gauge', 'treemap', 'radar', 'pivot']) {
    assert.ok(CHART_IDS.includes(id), `${id} should be a selectable chart type`)
    const entry = byId.get(id)
    assert.ok(entry, `${id} should be in CHART_TYPES`)
    assert.equal(entry.example.viz, id, `${id}.example should use the type itself`)
    assert.equal(typeof entry.name, 'string')
    assert.equal(typeof entry.nameZh, 'string')
    assert.ok(entry.when.length > 0, `${id}.when explains when to use it`)
  }
  assert.deepEqual(byId.get('funnel').requires, { dimensions: [1], metrics: [1] })
  assert.deepEqual(byId.get('gauge').requires, { dimensions: [0], metrics: [1] })
  assert.deepEqual(byId.get('treemap').requires, { dimensions: [1], metrics: [1] })
  assert.deepEqual(byId.get('radar').requires, { dimensions: [1], metrics: [1, 3] })
  assert.deepEqual(byId.get('pivot').requires, { dimensions: [2], metrics: [1] })
  assert.match(byId.get('gauge').when, /min|max|threshold/)
  assert.match(byId.get('funnel').when, /阶段/)
})

test('dashboard_help documents the v0.3 query fields, openUrl actions and new charts', () => {
  const queryHelp = HELP.cards.query
  for (const key of ['totals', 'rowNumbers', 'valueFormat', 'trend', 'min', 'max', 'thresholds']) {
    assert.equal(typeof queryHelp[key], 'string', `cards.query.${key} should be documented`)
    assert.notEqual(queryHelp[key], '', `cards.query.${key} should not be empty`)
  }
  assert.match(queryHelp.totals, /table|pivot/i)
  assert.match(queryHelp.rowNumbers, /table/i)
  assert.match(queryHelp.trend, /kpi/i)
  assert.match(queryHelp.thresholds, /gauge/i)

  const openUrlAction = HELP.cards.actions.find((action) => typeof action.openUrl === 'string')
  assert.ok(openUrlAction, 'cards.actions must document an openUrl drill-through')
  assert.match(openUrlAction.openUrl, /^https:\/\//)
  assert.ok(HELP.cards.actions.some((action) => typeof action.set?.dashboardFilter === 'string'), 'cross-filter actions stay documented')

  for (const id of ['funnel', 'gauge', 'treemap', 'radar', 'pivot']) {
    assert.ok(HELP.chartTypes.some((entry) => entry.id === id), `chart type ${id} should be reachable from dashboard_help`)
  }
})

test('dashboard_help exposes the dashboard filter widgets and pivot contract', async () => {
  const { tools } = await harness()
  const help = await tools.get('dashboard_help').execute({})
  const dashboards = help.dashboards
  assert.ok(dashboards !== null && typeof dashboards === 'object', 'HELP.dashboards documents dashboard-level settings')
  assert.ok('filters' in dashboards, 'dashboards.filters must be documented so the agent can discover widgets')
  assert.ok('pivot' in dashboards, 'dashboards.pivot must document the cross-tab contract')
  assert.ok(Array.isArray(dashboards.filters), 'the filter contract is a list of field notes')
  assert.ok(dashboards.filters.length >= 2, 'the filter contract has both the entry shape and the read-back rule')

  const filterHelp = JSON.stringify(dashboards.filters)
  assert.match(filterHelp, /\$dashboardFilter/, 'the contract shows how cards read a widget value')
  assert.match(filterHelp, /select \| multi \| date \| date-range/, 'all four widget types are named')
  assert.match(JSON.stringify(dashboards.pivot), /dimensions/, 'pivot help names the two dimensions')
  assert.match(JSON.stringify(dashboards.pivot), /metrics/, 'pivot help names the single cell metric')
})

// ---------------------------------------------------------------------------
// tools.js: v0.3 query fields are normalised before they are persisted.
// ---------------------------------------------------------------------------

test('table totals, row numbers and valueFormat normalise to their documented shape', async () => {
  const { root, tools } = await harness()
  const created = await createBoard(root, tools, {
    title: 'table flags',
    csv: 'channel,price\nweb,1.5\napp,2.5\n',
    cards: [
      {
        title: 'flags',
        viz: 'table',
        query: {
          dimensions: ['channel'],
          metrics: [{ field: 'price', agg: 'sum' }],
          totals: true,
          rowNumbers: true,
          valueFormat: '+0.00%',
        },
      },
      {
        title: 'quiet',
        viz: 'table',
        query: {
          dimensions: ['channel'],
          metrics: [{ field: 'price', agg: 'sum' }],
          totals: false,
          rowNumbers: 1,
          valueFormat: 42,
        },
      },
    ],
  })
  assert.equal(created.ok, true, JSON.stringify(created.error ?? created.warnings))

  const stored = new Map((await storedCards(root)).map((card) => [card.title, card]))
  const flags = stored.get('flags').query
  assert.equal(flags.totals, true)
  assert.equal(flags.rowNumbers, true)
  assert.equal(flags.valueFormat, '+0.00%')

  const quiet = stored.get('quiet').query
  assert.ok(!('totals' in quiet), 'totals only persists when it is exactly true')
  assert.ok(!('rowNumbers' in quiet), 'rowNumbers only persists when it is exactly true')
  assert.ok(!('valueFormat' in quiet), 'valueFormat only persists as a string')
})

test('kpi trend accepts true or an options object and clamps its controls', async () => {
  const { root, tools } = await harness()
  const csv = 'date,users\n2026-11-28,10\n2026-11-29,20\n'
  const trendCard = (title, trend) => ({
    title,
    viz: 'kpi',
    query: { metrics: [{ field: 'users', agg: 'sum' }], trend },
  })
  const created = await createBoard(root, tools, {
    title: 'trend shapes',
    csv,
    cards: [
      trendCard('auto', true),
      trendCard('shaped', { field: 'date', bucket: 'week', points: 5 }),
      trendCard('badBucket', { field: 'date', bucket: 'nope' }),
      trendCard('lowPoints', { points: 1 }),
      trendCard('highPoints', { points: 9999 }),
      trendCard('badShape', 'yes'),
    ],
  })
  assert.equal(created.ok, true, JSON.stringify(created.error ?? created.warnings))

  const stored = new Map((await storedCards(root)).map((card) => [card.title, card.query]))
  assert.deepEqual(stored.get('auto').trend, {}, 'trend true becomes an empty options object')
  assert.deepEqual(stored.get('shaped').trend, { field: 'date', bucket: 'week', points: 5 })
  assert.deepEqual(stored.get('badBucket').trend, { field: 'date' }, 'an unknown bucket is dropped, the field is kept')
  assert.deepEqual(stored.get('lowPoints').trend, { points: 3 }, 'points is clamped up to a readable minimum')
  assert.deepEqual(stored.get('highPoints').trend, { points: 400 }, 'points is capped')
  assert.ok(!('trend' in stored.get('badShape')), 'a non-object trend is not persisted')
  assert.ok(created.warnings.some((warning) => /trend\.bucket/.test(warning)), created.warnings.join('\n'))
  assert.ok(created.warnings.some((warning) => /query\.trend must be true/.test(warning)), created.warnings.join('\n'))
})

test('gauge bounds and thresholds are normalised before they are stored', async () => {
  const { root, tools } = await harness()
  const created = await createBoard(root, tools, {
    title: 'gauge limits',
    csv: 'completion\n0.5\n0.7\n',
    cards: [
      {
        title: 'gaugeRange',
        viz: 'gauge',
        query: {
          metrics: [{ field: 'completion', agg: 'avg' }],
          // Numeric strings are accepted, and only the first 8 thresholds survive.
          min: '0',
          max: '120',
          thresholds: Array.from({ length: 10 }, (_, index) => ({ value: index * 10, ...(index === 0 ? { color: 'red' } : {}) })),
        },
      },
      {
        title: 'gaugeDirty',
        viz: 'gauge',
        query: {
          metrics: [{ field: 'completion', agg: 'avg' }],
          thresholds: [{ value: '60', color: 'red' }, { value: 'nope' }, null, { value: 30, color: 'warning' }],
        },
      },
    ],
  })
  assert.equal(created.ok, true, JSON.stringify(created.error ?? created.warnings))

  const stored = new Map((await storedCards(root)).map((card) => [card.title, card.query]))
  const range = stored.get('gaugeRange')
  assert.equal(range.min, 0, 'a numeric string becomes a number')
  assert.equal(range.max, 120)
  assert.equal(range.thresholds.length, 8, 'at most 8 thresholds are kept')
  assert.deepEqual(range.thresholds[0], { value: 0, color: 'red' })
  assert.deepEqual(range.thresholds[1], { value: 10 }, 'a threshold without a colour keeps just its value')
  assert.equal(range.thresholds.at(-1).value, 70)

  const dirty = stored.get('gaugeDirty')
  assert.deepEqual(dirty.thresholds, [
    { value: 60, color: 'red' },
    { value: 30, color: 'warning' },
  ], 'thresholds without a numeric value are dropped')
})

test('actions keep http, mailto and root-relative drill-through URLs and drop the rest', async () => {
  const { root, tools } = await harness()
  const created = await createBoard(root, tools, {
    title: 'drill through',
    csv: 'name,price\nacme,3.1\nother,2.4\n',
    cards: [{
      title: 'links',
      viz: 'table',
      query: { dimensions: ['name'], metrics: [{ field: 'price', agg: 'sum' }] },
      actions: [
        { on: 'rowClick', field: 'name', openUrl: 'https://example.com/stock/{{name}}' },
        { on: 'rowClick', field: 'name', openUrl: 'http://example.com/{{name}}' },
        { on: 'rowClick', field: 'name', openUrl: 'mailto:ops@example.com' },
        { on: 'rowClick', field: 'name', openUrl: '/stock/{{name}}' },
        { on: 'rowClick', field: 'name', openUrl: 'ftp://example.com/{{name}}' },
        { on: 'rowClick', field: 'name' },
      ],
    }],
  })
  assert.equal(created.ok, true, JSON.stringify(created.error ?? created.warnings))

  const [card] = await storedCards(root)
  assert.deepEqual(card.actions, [
    { on: 'rowClick', field: 'name', openUrl: 'https://example.com/stock/{{name}}' },
    { on: 'rowClick', field: 'name', openUrl: 'http://example.com/{{name}}' },
    { on: 'rowClick', field: 'name', openUrl: 'mailto:ops@example.com' },
    { on: 'rowClick', field: 'name', openUrl: '/stock/{{name}}' },
  ], 'unsupported schemes and actions with neither target are dropped')
  const warnings = created.cards[0].warnings.join('\n')
  assert.match(warnings, /must be http\(s\):\/\/, mailto: or a root-relative path/)
  assert.match(warnings, /needs set\.dashboardFilter or openUrl/)
})

test('openUrl drops protocol-relative URLs but keeps http(s), mailto and /local paths', async () => {
  const { root, tools } = await harness()
  const created = await createBoard(root, tools, {
    title: 'protocol relative',
    csv: 'name,price\nacme,3.1\nother,2.4\n',
    cards: [{
      title: 'links',
      viz: 'table',
      query: { dimensions: ['name'], metrics: [{ field: 'price', agg: 'sum' }] },
      actions: [
        // `//host/path` is protocol-relative, not root-relative: it must not be
        // mistaken for a "/local" link.
        { on: 'rowClick', field: 'name', openUrl: '//evil.example/phish' },
        { on: 'rowClick', field: 'name', openUrl: 'https://example.com/stock/{{name}}' },
        { on: 'rowClick', field: 'name', openUrl: 'mailto:ops@example.com' },
        { on: 'rowClick', field: 'name', openUrl: '/local/path/{{name}}' },
      ],
    }],
  })
  assert.equal(created.ok, true, JSON.stringify(created.error ?? created.warnings))

  const [card] = await storedCards(root)
  assert.deepEqual(card.actions, [
    { on: 'rowClick', field: 'name', openUrl: 'https://example.com/stock/{{name}}' },
    { on: 'rowClick', field: 'name', openUrl: 'mailto:ops@example.com' },
    { on: 'rowClick', field: 'name', openUrl: '/local/path/{{name}}' },
  ], 'protocol-relative URLs are dropped, the documented schemes are kept')
  assert.ok(!card.actions.some((action) => action.openUrl.startsWith('//')), '//evil.example can never reach the client')
  const warnings = created.cards[0].warnings.join('\n')
  assert.match(warnings, /openUrl must be http\(s\):\/\/, mailto: or a root-relative path/)
})

// ---------------------------------------------------------------------------
// tools.js: declarative dashboard filter widgets.
// ---------------------------------------------------------------------------

test('dashboard filters normalise defaults and warn about invalid, duplicate and unknown entries', async () => {
  const { root, tools } = await harness()
  const filters = [
    { id: 'channel', label: '渠道', field: 'channel', type: 'select', optionsFrom: 'distinct', op: 'eq', defaultValue: 'web', required: true },
    { id: 'sector', field: 'sector', type: 'multi', optionsFrom: 'distinct' },
    { id: 'range', field: 'date', type: 'date-range', optionsFrom: 'distinct' },
    { id: 'badType', field: 'channel', type: 'nope' },
    { id: 'badOp', field: 'channel', op: 'nope', optionsFrom: 'distinct' },
    { id: 'badFrom', field: 'channel', optionsFrom: 'nope' },
    { id: 'channel', field: 'channel', type: 'select', optionsFrom: 'distinct' },
    { id: 'ghost', field: 'missing_field', type: 'select', optionsFrom: 'distinct' },
  ]
  const created = await createBoard(root, tools, {
    title: 'filter widgets',
    csv: 'channel,sector,date,price\nweb,半导体,2026-11-28,1\napp,软件,2026-11-29,2\n',
    filters,
    cards: [],
  })
  assert.equal(created.ok, true, JSON.stringify(created.error ?? created.warnings))

  assert.deepEqual(created.filters, [
    { id: 'channel', field: 'channel', type: 'select', label: '渠道', optionsFrom: 'distinct', op: 'eq', defaultValue: 'web', required: true },
    { id: 'sector', field: 'sector', type: 'multi', optionsFrom: 'distinct', op: 'in' },
    { id: 'range', field: 'date', type: 'date-range', optionsFrom: 'distinct', op: 'between' },
    { id: 'badType', field: 'channel', type: 'select', op: 'eq' },
    { id: 'badOp', field: 'channel', type: 'select', optionsFrom: 'distinct', op: 'eq' },
    { id: 'badFrom', field: 'channel', type: 'select', op: 'eq' },
    { id: 'ghost', field: 'missing_field', type: 'select', optionsFrom: 'distinct', op: 'eq' },
  ], 'invalid types/ops/optionsFrom are repaired, the duplicate id is dropped')

  const warnings = created.warnings.join('\n')
  assert.match(warnings, /dashboard filter id "channel" is duplicated/)
  assert.match(warnings, /dashboard filter "badType"\.type "nope" is not supported/)
  assert.match(warnings, /dashboard filter "badOp"\.op "nope" is not supported/)
  assert.match(warnings, /dashboard filter "badFrom"\.optionsFrom only supports 'distinct'/)
  assert.match(warnings, /dashboard filter "ghost" field "missing_field" does not exist in the data source/)

  const list = await tools.get('dashboard_list').execute({})
  const entry = list.dashboards.find((dashboard) => dashboard.id === created.dashboardId)
  assert.deepEqual(entry.filters, created.filters, 'dashboard_list echoes the normalised filters')
})

test('dashboard_update replaces the filter list wholesale and [] clears it', async () => {
  const { root, tools } = await harness()
  const created = await createBoard(root, tools, {
    title: 'filter update',
    csv: 'channel,sector,price\nweb,半导体,1\napp,软件,2\n',
    filters: [
      { id: 'channel', field: 'channel', type: 'select', optionsFrom: 'distinct' },
      { id: 'sector', field: 'sector', type: 'select', optionsFrom: 'distinct' },
    ],
    cards: [],
  })
  assert.equal(created.ok, true, JSON.stringify(created.error ?? created.warnings))

  const renamed = await tools.get('dashboard_update').execute({ dashboardId: created.dashboardId, title: 'filter update (renamed)' })
  assert.equal(renamed.ok, true)
  let list = await tools.get('dashboard_list').execute({})
  let entry = list.dashboards.find((dashboard) => dashboard.id === created.dashboardId)
  assert.deepEqual(entry.filters.map((filter) => filter.id), ['channel', 'sector'], 'updating the title leaves the filters alone')

  const replaced = await tools.get('dashboard_update').execute({
    dashboardId: created.dashboardId,
    filters: [{ id: 'sector', label: '板块', field: 'sector', type: 'multi', optionsFrom: 'distinct' }],
  })
  assert.equal(replaced.ok, true)
  assert.deepEqual(replaced.filters, [
    { id: 'sector', field: 'sector', type: 'multi', label: '板块', optionsFrom: 'distinct', op: 'in' },
  ])
  list = await tools.get('dashboard_list').execute({})
  entry = list.dashboards.find((dashboard) => dashboard.id === created.dashboardId)
  assert.deepEqual(entry.filters.map((filter) => filter.id), ['sector'], 'the previous widgets are gone, not merged')

  const invalid = await tools.get('dashboard_update').execute({
    dashboardId: created.dashboardId,
    filters: [
      { id: 'bad', field: 'sector', type: 'nope' },
      { id: 'bad', field: 'channel', type: 'select', optionsFrom: 'distinct' },
      { id: 'ghost', field: 'missing_field', type: 'select', optionsFrom: 'distinct' },
    ],
  })
  assert.equal(invalid.ok, true)
  assert.ok(invalid.filterWarnings.some((warning) => /type "nope" is not supported/.test(warning)), invalid.filterWarnings.join('\n'))
  assert.ok(invalid.filterWarnings.some((warning) => /duplicated/.test(warning)), invalid.filterWarnings.join('\n'))
  assert.ok(invalid.filterWarnings.some((warning) => /field "missing_field" does not exist in the data source/.test(warning)), invalid.filterWarnings.join('\n'))
  assert.deepEqual(invalid.filters.map((filter) => filter.id), ['bad', 'ghost'], 'the duplicate id is dropped on update too')

  const cleared = await tools.get('dashboard_update').execute({ dashboardId: created.dashboardId, filters: [] })
  assert.equal(cleared.ok, true)
  assert.equal(cleared.filters, undefined)
  list = await tools.get('dashboard_list').execute({})
  entry = list.dashboards.find((dashboard) => dashboard.id === created.dashboardId)
  assert.equal(entry.filters, undefined, 'an empty array clears the stored widgets')

  const store = await openStore(root)
  const view = await buildView(store)
  assert.equal(view.dashboards[0].filterWidgets, undefined, 'the panel stops rendering cleared widgets')
})

test('dashboard_update keeps existing filters when filters is not an array', async () => {
  const { root, tools } = await harness()
  const created = await createBoard(root, tools, {
    title: 'filters kept',
    csv: 'channel,sector,price\nweb,半导体,1\napp,软件,2\n',
    filters: [
      { id: 'channel', field: 'channel', type: 'select', optionsFrom: 'distinct' },
      { id: 'sector', field: 'sector', type: 'select', optionsFrom: 'distinct' },
    ],
    cards: [],
  })
  assert.equal(created.ok, true, JSON.stringify(created.error ?? created.warnings))

  const bad = await tools.get('dashboard_update').execute({
    dashboardId: created.dashboardId,
    filters: { id: 'x' },
  })
  assert.equal(bad.ok, true)
  assert.ok(bad.filterWarnings.some((warning) => /must be an array/.test(warning)), bad.filterWarnings.join('\n'))
  assert.ok(bad.filterWarnings.some((warning) => /existing filters kept/.test(warning)), bad.filterWarnings.join('\n'))
  assert.deepEqual(bad.filters.map((filter) => filter.id), ['channel', 'sector'], 'the response echoes the untouched widgets')

  let list = await tools.get('dashboard_list').execute({})
  let entry = list.dashboards.find((dashboard) => dashboard.id === created.dashboardId)
  assert.deepEqual(entry.filters.map((filter) => filter.id), ['channel', 'sector'], 'a non-array argument is non-destructive')

  const cleared = await tools.get('dashboard_update').execute({ dashboardId: created.dashboardId, filters: [] })
  assert.equal(cleared.ok, true)
  assert.equal(cleared.filters, undefined)
  list = await tools.get('dashboard_list').execute({})
  entry = list.dashboards.find((dashboard) => dashboard.id === created.dashboardId)
  assert.equal(entry.filters, undefined, '[] still clears the widgets')
})

// ---------------------------------------------------------------------------
// view.js: filter widgets and the new table/KPI/pivot data contracts.
// ---------------------------------------------------------------------------

test('declared filters need no card and expose sorted distinct options capped at 50', async () => {
  const { root, tools } = await harness()
  const lines = ['code,channel,date']
  const dates = ['2026-11-29', '2026-11-28', '2026-11-30']
  for (let index = 60; index >= 1; index -= 1) {
    lines.push(`${index},${index % 2 === 0 ? 'web' : 'app'},${dates[index % dates.length]}`)
  }
  const created = await createBoard(root, tools, {
    title: 'filter only',
    csv: lines.join('\n'),
    filters: [
      { id: 'codePick', field: 'code', type: 'select', optionsFrom: 'distinct' },
      { id: 'channelPick', label: '渠道', field: 'channel', type: 'multi', optionsFrom: 'distinct' },
      { id: 'dayPick', field: 'date', type: 'date-range', optionsFrom: 'distinct' },
    ],
    cards: [],
  })
  assert.equal(created.ok, true, JSON.stringify(created.error ?? created.warnings))

  const store = await openStore(root)
  const view = await buildView(store)
  const board = view.dashboards[0]
  assert.equal(board.cards.length, 0, 'filter widgets do not require any card')
  assert.equal(board.filterWidgets.length, 3)

  const codes = widgetOf(view, 'codePick')
  assert.equal(codes.options.length, 50, 'candidate values are capped at 50')
  assert.equal(codes.optionsTruncated, true)
  assert.deepEqual(codes.options, Array.from({ length: 50 }, (_, index) => String(index + 1)), 'a numeric column is sorted numerically')

  const channels = widgetOf(view, 'channelPick')
  assert.deepEqual(channels.options, ['app', 'web'])
  assert.equal(channels.optionsTruncated, false)
  assert.equal(channels.label, '渠道', 'the widget keeps its declared label')

  const days = widgetOf(view, 'dayPick')
  assert.deepEqual(days.options, ['2026-11-28', '2026-11-29', '2026-11-30'], 'a time column is sorted chronologically')
})

test('a table with query.totals gets data.totals while rowNumbers stays in the query', async () => {
  const { root, tools } = await harness()
  const created = await createBoard(root, tools, {
    title: 'table totals',
    csv: [
      'date,channel,stage,price',
      '2026-11-28,web,s1,1.5',
      '2026-11-28,app,s2,3.5',
      '2026-11-29,web,s3,2.5',
      '2026-11-29,app,s4,4.5',
    ].join('\n'),
    cards: [{
      title: 'totals',
      viz: 'table',
      query: {
        dimensions: ['channel'],
        metrics: [{ field: 'price', agg: 'sum' }, { field: 'stage', agg: 'first' }],
        totals: true,
        rowNumbers: true,
      },
    }],
  })
  assert.equal(created.ok, true, JSON.stringify(created.error ?? created.warnings))

  const store = await openStore(root)
  const view = await buildView(store)
  const card = cardOf(view, 'totals')
  assert.deepEqual(card.data.metrics, ['sum_price', 'first_stage'])
  assert.equal(card.data.rows.length, 2)
  assert.deepEqual(card.data.totals, { sum_price: 12, first_stage: null }, 'numeric metrics are summed; non-numeric metrics have no total')
  assert.equal(card.query.totals, true)
  assert.equal(card.query.rowNumbers, true, 'rowNumbers stays in the query for the table renderer')
  assert.equal(card.data.rowNumbers, undefined, 'rowNumbers is not copied into the payload')
})

test('table totals are aggregate-aware for every aggregation', async () => {
  const { root, tools } = await harness()
  const created = await createBoard(root, tools, {
    title: 'aggregate totals',
    csv: 'channel,value\nweb,1\nweb,3\napp,5\n',
    cards: [{
      title: 'totals',
      viz: 'table',
      query: {
        dimensions: ['channel'],
        metrics: [
          { field: 'value', agg: 'sum' },
          { field: 'value', agg: 'avg' },
          { field: 'value', agg: 'min' },
          { field: 'value', agg: 'max' },
          { field: 'value', agg: 'collect' },
        ],
        totals: true,
      },
    }],
  })
  assert.equal(created.ok, true, JSON.stringify(created.error ?? created.warnings))

  const store = await openStore(root)
  const view = await buildView(store)
  const card = cardOf(view, 'totals')
  assert.deepEqual(card.data.totals, {
    // per channel: app = 5, web = 1+3. A footer total must follow the metric's
    // aggregation, not blindly add the aggregated rows together.
    sum_value: 9, // 5 + 4
    avg_value: 3.5, // mean(5, 2)
    min_value: 1, // min(5, 1)
    max_value: 5, // max(5, 3)
    collect_value: null, // an array column has no scalar total
  })
  const web = card.data.rows.find((row) => row.channel === 'web')
  assert.deepEqual([web.sum_value, web.avg_value, web.min_value, web.max_value], [4, 2, 1, 3], 'the per-row aggregates are the basis of the footer')
})

test('a kpi trend samples the inferred time field and obeys dashboard filters', async () => {
  const { root, tools } = await harness()
  const csv = [
    'date,channel,users,price',
    '2026-11-28,web,10,1',
    '2026-11-28,app,20,2',
    '2026-11-29,web,30,3',
    '2026-11-29,app,40,4',
    '2026-11-30,web,50,5',
    '2026-11-30,app,60,6',
  ].join('\n')
  const created = await createBoard(root, tools, {
    title: 'kpi trends',
    csv,
    filters: [{ id: 'channel', label: '渠道', field: 'channel', type: 'select', optionsFrom: 'distinct' }],
    cards: [
      { title: 'auto', viz: 'kpi', query: { metrics: [{ field: 'users', agg: 'sum' }], trend: true } },
      { title: 'filtered', viz: 'kpi', query: { metrics: [{ field: 'price', agg: 'sum' }], trend: { bucket: 'day' }, filter: [{ field: 'channel', op: 'eq', value: '$dashboardFilter.channel' }] } },
      { title: 'monthly', viz: 'kpi', query: { metrics: [{ field: 'users', agg: 'sum' }], trend: { field: 'date', bucket: 'month' } } },
    ],
  })
  assert.equal(created.ok, true, JSON.stringify(created.error ?? created.warnings))

  const store = await openStore(root)
  const plain = await buildView(store)
  const auto = cardOf(plain, 'auto').data.trend
  assert.deepEqual(auto, {
    field: 'date',
    bucket: 'day',
    labels: ['2026-11-28', '2026-11-29', '2026-11-30'],
    series: [{ key: 'sum_users', field: 'users', values: [30, 70, 110] }],
  }, 'the trend field is inferred from the data-source time column')

  const monthly = cardOf(plain, 'monthly').data.trend
  assert.equal(monthly.field, 'date')
  assert.equal(monthly.bucket, 'month', 'an explicit trend bucket is honoured')
  assert.deepEqual(monthly.labels, ['2026-11'], 'monthly buckets collapse the days')
  assert.deepEqual(monthly.series[0].values, [210])

  const filteredPlain = cardOf(plain, 'filtered').data.trend
  assert.deepEqual(filteredPlain.series[0].values, [3, 7, 11], 'with no filter selected the whole source is sampled')

  const filteredView = await buildView(store, { filters: { [created.dashboardId]: { channel: 'web' } } })
  const narrowed = cardOf(filteredView, 'filtered').data.trend
  assert.deepEqual(narrowed.labels, ['2026-11-28', '2026-11-29', '2026-11-30'])
  assert.deepEqual(narrowed.series[0].values, [1, 3, 5], 'a dashboard filter narrows the trend series too')
  assert.deepEqual(cardOf(filteredView, 'filtered').data.rows, [{ sum_price: 9 }], 'the KPI itself sees the same filter')
})

test('a kpi trend without a time column is omitted from the view', async () => {
  const { root, tools } = await harness()
  const created = await createBoard(root, tools, {
    title: 'trend no time',
    csv: 'name,price\nacme,3.1\nother,2.4\n',
    cards: [{ title: 'kpi', viz: 'kpi', query: { metrics: [{ field: 'price', agg: 'sum' }], trend: true } }],
  })
  assert.equal(created.ok, true, JSON.stringify(created.error ?? created.warnings))

  const store = await openStore(root)
  const view = await buildView(store)
  const card = cardOf(view, 'kpi')
  assert.equal(card.data.trend, undefined, 'there is no time axis to sample')
  assert.equal(card.data.rows[0].sum_price, 5.5)
})

test('a pivot card data still comes from runQuery with two dimensions and one metric', async () => {
  const { root, tools } = await harness()
  const created = await createBoard(root, tools, {
    title: 'pivot data',
    csv: [
      'date,channel,price',
      '2026-11-28,web,1',
      '2026-11-28,app,2',
      '2026-11-29,web,3',
      '2026-11-29,app,4',
      '2026-11-30,web,5',
    ].join('\n'),
    cards: [{
      title: 'pivot',
      viz: 'pivot',
      query: { dimensions: ['channel', 'date'], metrics: [{ field: 'price', agg: 'sum' }], totals: true },
    }],
  })
  assert.equal(created.ok, true, JSON.stringify(created.error ?? created.warnings))

  const store = await openStore(root)
  const view = await buildView(store)
  const pivot = cardOf(view, 'pivot')
  assert.deepEqual(pivot.data.dimensions, ['channel', 'date'])
  assert.deepEqual(pivot.data.metrics, ['sum_price'])
  assert.equal(pivot.data.rows.length, 5)
  assert.equal(pivot.data.total, 5)
  for (const row of pivot.data.rows) {
    assert.equal(typeof row.channel, 'string')
    assert.equal(typeof row.date, 'string')
    assert.equal(typeof row.sum_price, 'number')
  }
  const web30 = pivot.data.rows.find((row) => row.channel === 'web' && row.date === '2026-11-30')
  assert.equal(web30.sum_price, 5)
})

// ---------------------------------------------------------------------------
// query.js: a scalar dashboard value expands to a between range (date widgets).
// ---------------------------------------------------------------------------

test('resolveFilterVariables expands a scalar dashboard value into a between range', () => {
  const query = {
    dimensions: ['date'],
    filter: [
      { field: 'date', op: 'between', value: '$dashboardFilter.day' },
      { field: 'amount', op: 'between', value: '$dashboardFilter.amount' },
      { field: 'window', op: 'between', value: '$dashboardFilter.window' },
      { field: 'plain', op: 'eq', value: 'fixed' },
    ],
  }
  const resolved = resolveFilterVariables(query, {
    day: '2026-11-29',
    amount: 42,
    window: { from: 10, to: 20 },
  })
  const byField = new Map(resolved.filter.map((filter) => [filter.field, filter]))
  assert.deepEqual(byField.get('date'), { field: 'date', op: 'between', value: ['2026-11-29', '2026-11-29'] }, 'a single date becomes a one-day range')
  assert.deepEqual(byField.get('amount').value, [42, 42], 'a single number becomes a zero-width range')
  assert.deepEqual(byField.get('window').value, [10, 20], 'a brush range keeps its two ends')
  assert.deepEqual(byField.get('plain'), { field: 'plain', op: 'eq', value: 'fixed' }, 'filters without variables are untouched')
  assert.deepEqual(resolved.dimensions, ['date'], 'the rest of the query is carried over')
  assert.deepEqual(
    resolveFilterVariables({ filter: [{ field: 'date', op: 'between', value: '$dashboardFilter.day' }] }, {}).filter,
    [],
    'a filter whose value has not been picked is dropped',
  )
})

test('a dashboard date filter drives a between card filter end to end', async () => {
  const { root, tools } = await harness()
  const created = await createBoard(root, tools, {
    title: 'date widget',
    csv: 'date,price\n2026-11-28,1\n2026-11-29,2\n2026-11-30,3\n',
    filters: [{ id: 'day', label: '日期', field: 'date', type: 'date', op: 'eq' }],
    cards: [{
      title: 'by day',
      viz: 'bar',
      query: {
        dimensions: ['date'],
        metrics: [{ field: 'price', agg: 'sum' }],
        filter: [{ field: 'date', op: 'between', value: '$dashboardFilter.day' }],
      },
    }],
  })
  assert.equal(created.ok, true, JSON.stringify(created.error ?? created.warnings))

  const store = await openStore(root)
  const plain = await buildView(store)
  assert.equal(cardOf(plain, 'by day').data.rows.length, 3, 'nothing selected: the filter is dropped')
  assert.deepEqual(plain.dashboards[0].filterWidgets.map((widget) => widget.id), ['day'], 'the declared date widget is exposed')

  const filtered = await buildView(store, { filters: { [created.dashboardId]: { day: '2026-11-29' } } })
  assert.deepEqual(cardOf(filtered, 'by day').data.rows, [{ date: '2026-11-29', sum_price: 2 }], 'the picked day becomes a one-day between range')
})

// ---------------------------------------------------------------------------
// presets.js: the new chart options and the valueFormat tooltip contract.
// ---------------------------------------------------------------------------

const theme = {
  text: '#0f172a',
  muted: '#64748b',
  faint: '#94a3b8',
  border: '#e2e8f0',
  bg: '#ffffff',
  hover: '#f1f5f9',
  accent: '#3b82f6',
  up: '#16a34a',
  down: '#dc2626',
  warn: '#d97706',
  danger: '#dc2626',
  palette: ['#3b82f6', '#22c55e', '#f59e0b', '#ef4444'],
  locale: 'zh-CN',
}

function chartCard(viz, dimensions, metrics, rows, query = {}) {
  return { viz, layout: { w: 6, h: 4 }, query, data: { dimensions, metrics, rows } }
}

test('the funnel preset sorts stages by their measure', () => {
  const rows = [
    { stage: '下单', sum_users: 10 },
    { stage: '曝光', sum_users: 100 },
    { stage: '点击', sum_users: 60 },
  ]
  const option = buildOption(chartCard('funnel', ['stage'], ['sum_users'], rows), theme)
  assert.equal(option.series.length, 1)
  assert.equal(option.series[0].type, 'funnel')
  assert.deepEqual(option.series[0].data.map(({ name, value }) => ({ name, value })), [
    { name: '曝光', value: 100 },
    { name: '点击', value: 60 },
    { name: '下单', value: 10 },
  ], 'stages are ordered from the widest to the narrowest')
  assert.ok(option.series[0].data.every((entry) => typeof entry.label?.color === 'string'), 'each band picks an ink or white label')
  assert.equal(option.series[0].sort, 'descending')
  assert.equal(option.grid, undefined, 'a funnel has no cartesian grid')
  assert.equal(option.tooltip.trigger, 'item')
  assert.equal(buildOption(chartCard('funnel', [], ['sum_users'], [{ sum_users: 1 }]), theme), null, 'a funnel needs a stage dimension')
})

test('the gauge preset honours min, max and threshold colours on its axis line', () => {
  const rows = [{ avg_completion: 75 }]
  const option = buildOption(chartCard('gauge', [], ['avg_completion'], rows, {
    min: 0,
    max: 120,
    thresholds: [
      { value: 90, color: 'warning' },
      { value: 60, color: 'red' },
      { value: 30, color: '#123456' },
    ],
  }), theme)
  const gauge = option.series[0]
  assert.equal(gauge.type, 'gauge')
  assert.equal(gauge.min, 0, 'query.min sets the scale floor')
  assert.equal(gauge.max, 120, 'query.max sets the scale ceiling')
  assert.deepEqual(gauge.data, [{ value: 75, name: 'completion' }])
  assert.deepEqual(gauge.axisLine.lineStyle.color, [
    [0.25, '#123456'],
    [0.5, theme.down],
    [0.75, theme.warn],
    [1, theme.accent],
  ], 'thresholds become sorted colour stops, then the accent closes the band')

  const bare = buildOption(chartCard('gauge', [], ['m'], [{ m: 75 }]), theme).series[0]
  assert.equal(bare.min, 0)
  assert.equal(bare.max, 90, 'without a max the gauge grows past the value')
  assert.deepEqual(bare.axisLine.lineStyle.color, [[1, theme.border]], 'without thresholds the ring is neutral')

  const formatted = buildOption(chartCard('gauge', [], ['rate'], [{ rate: 0.75 }], { valueFormat: '+0.0%' }), theme).series[0]
  assert.equal(formatted.detail.formatter(0.75), '+75.0%', 'the gauge value and labels follow query.valueFormat')
  assert.equal(formatted.axisLabel.formatter(0.5), '+50.0%')
})

test('the treemap preset keeps only positive tile values', () => {
  const rows = [
    { sector: 'a', sum_cap: 10 },
    { sector: 'b', sum_cap: 0 },
    { sector: 'c', sum_cap: -2 },
    { sector: 'd', sum_cap: '3' },
  ]
  const option = buildOption(chartCard('treemap', ['sector'], ['sum_cap'], rows), theme)
  assert.equal(option.series[0].type, 'treemap')
  assert.deepEqual(option.series[0].data.map(({ name, value }) => ({ name, value })), [
    { name: 'a', value: 10 },
    { name: 'd', value: 3 },
  ], 'zero and negative areas cannot be drawn, numeric strings are parsed')
  assert.ok(option.series[0].data.every((entry) => typeof entry.label?.color === 'string'), 'each tile picks an ink or white label')
  assert.equal(option.tooltip.trigger, 'item')
  assert.equal(option.grid, undefined)
})

test('the radar preset turns the dimension into axes and metrics into series', () => {
  const rows = [
    { sector: 'x', avg_rank: 10, avg_mom: 20 },
    { sector: 'y', avg_rank: 40, avg_mom: 30 },
  ]
  const option = buildOption(chartCard('radar', ['sector'], ['avg_rank', 'avg_mom'], rows), theme)
  assert.equal(option.radar.indicator.length, 2)
  assert.deepEqual(option.radar.indicator.map((indicator) => indicator.name), ['x', 'y'])
  assert.ok(option.radar.indicator.every((indicator) => indicator.min === 0 && indicator.max >= 20))
  assert.deepEqual(option.series.map((series) => series.type), ['radar', 'radar'])
  assert.deepEqual(option.series.map((series) => series.name), ['rank', 'mom'], 'each metric becomes one radar series')
  assert.deepEqual(option.series[0].data[0].value, [10, 40])
  assert.deepEqual(option.series[1].data[0].value, [20, 30])
})

test('the pivot card is rendered by the table renderer, not an ECharts option', () => {
  const rows = [{ channel: 'web', date: '2026-11-28', sum_price: 1 }]
  assert.equal(buildOption(chartCard('pivot', ['channel', 'date'], ['sum_price'], rows), theme), null)
  assert.equal(buildOption(chartCard('gauge', [], ['avg_x'], []), theme), null, 'every chart still returns null for empty data')
})

test('query.valueFormat rewires the ECharts tooltip value formatter', () => {
  const percent = buildOption(chartCard('line', ['date'], ['avg_price'], [{ date: '2026-11-28', avg_price: 0.125 }], { valueFormat: '+0.00%' }), theme)
  assert.equal(typeof percent.tooltip.valueFormatter, 'function')
  assert.equal(percent.tooltip.valueFormatter(0.125), '+12.50%')
  assert.equal(percent.tooltip.valueFormatter(-0.2), '-20.00%')

  const comma = buildOption(chartCard('bar', ['channel'], ['sum_price'], [{ channel: 'web', sum_price: 1234567 }], { valueFormat: 'comma' }), theme)
  assert.equal(comma.tooltip.valueFormatter(1234567), '1,234,567')

  const plain = buildOption(chartCard('line', ['date'], ['avg_price'], [{ date: '2026-11-28', avg_price: 0.125 }]), theme)
  assert.notEqual(plain.tooltip.valueFormatter(0.125), '+12.50%', 'without query.valueFormat the default formatter is used')

  const funnel = buildOption(chartCard('funnel', ['stage'], ['sum_users'], [{ stage: '曝光', sum_users: 0.5 }], { valueFormat: '+0.00%' }), theme)
  assert.equal(funnel.tooltip.formatter({ marker: '·', name: '曝光', value: 0.5 }), '·曝光  +50.00%', 'custom tooltips reuse the same formatter')
})
// ---------------------------------------------------------------------------
// v0.5: metric presentation (label / format / unit), gauge target, funnel
// conversion. The host carries presentation on data.columns, in metric order.
// ---------------------------------------------------------------------------

test('metric label/format/unit and a gauge target survive normalisation into the panel', async () => {
  const { root, tools } = await harness()
  const created = await createBoard(root, tools, {
    title: 'presentation',
    csv: 'channel,price,chg\nweb,1.5,0.12\napp,2.5,-0.03\n',
    cards: [
      {
        title: 'kpi mixed units',
        viz: 'kpi',
        query: {
          metrics: [
            { field: 'price', agg: 'avg', label: '均价', format: '0.00', unit: '元' },
            { field: 'chg', agg: 'avg', label: '涨跌', format: '+0.00%' },
          ],
        },
      },
      {
        title: '完成度',
        viz: 'gauge',
        query: {
          metrics: [{ field: 'price', agg: 'avg', label: '完成率', format: '0.0', unit: '%' }],
          min: 0,
          max: 100,
          target: 90,
        },
      },
    ],
  })
  assert.equal(created.ok, true, JSON.stringify(created.error ?? created.warnings))

  const stored = new Map((await storedCards(root)).map((card) => [card.title, card]))
  const kpiQuery = stored.get('kpi mixed units').query
  assert.deepEqual(kpiQuery.metrics.map((metric) => ({ label: metric.label, format: metric.format, unit: metric.unit })), [
    { label: '均价', format: '0.00', unit: '元' },
    { label: '涨跌', format: '+0.00%', unit: undefined },
  ], 'per-metric presentation is persisted, not dropped by the normalizer')
  assert.equal(stored.get('完成度').query.target, 90, 'query.target persists for the gauge')

  const store = await openStore(root)
  const view = await buildView(store)
  const kpi = cardOf(view, 'kpi mixed units')
  const metricColumns = kpi.data.columns.filter((column) => column.kind === 'metric')
  assert.deepEqual(metricColumns.map((column) => ({ label: column.label, format: column.format, unit: column.unit })), [
    { label: '均价', format: '0.00', unit: '元' },
    { label: '涨跌', format: '+0.00%', unit: undefined },
  ], 'the panel receives the presentation on data.columns')
  assert.equal(cardOf(view, '完成度').query.target, 90)
})

test('the gauge preset prints the target and the gap below the value', () => {
  const card = {
    viz: 'gauge',
    layout: { w: 4, h: 4 },
    query: { min: 0, max: 100, target: 90, valueFormat: '0.0' },
    data: {
      dimensions: [],
      metrics: ['avg_rate'],
      rows: [{ avg_rate: 75 }],
      columns: [{ name: 'avg_rate', kind: 'metric', label: '完成率', format: '0.0', unit: '%' }],
    },
  }
  const option = buildOption(card, theme)
  const gauge = option.series[0]
  assert.equal(gauge.detail.formatter(75), '75.0%', 'the metric format + unit beat the card valueFormat')
  assert.ok(Array.isArray(option.graphic), 'a target adds a graphic line')
  assert.equal(option.graphic[0].style.text, '目标 90.0% · 差距 15.0%')

  const noTarget = buildOption({ ...card, query: { min: 0, max: 100 } }, theme)
  assert.equal(noTarget.graphic, undefined, 'without a target the gauge stays a single number')
})

test('the funnel preset labels each stage with its value and step conversion', () => {
  const card = {
    viz: 'funnel',
    layout: { w: 6, h: 4 },
    query: {},
    data: {
      dimensions: ['stage'],
      metrics: ['sum_users'],
      rows: [
        { stage: '下单', sum_users: 10 },
        { stage: '曝光', sum_users: 100 },
        { stage: '点击', sum_users: 60 },
      ],
      columns: [{ name: 'sum_users', kind: 'metric', format: 'comma' }],
    },
  }
  const option = buildOption(card, theme)
  const stages = option.series[0].data
  assert.equal(stages[0].label.formatter(), '曝光  100\n转化 100.0%')
  assert.equal(stages[1].label.formatter(), '点击  60\n转化 60.0%')
  assert.equal(stages[2].label.formatter(), '下单  10\n转化 16.7%', 'conversion is measured against the previous stage')
  assert.equal(option.series[0].minSize, '16%', 'the smallest stage stays readable')
})
