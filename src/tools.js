// The agent-facing tool surface. Plain definitions (no `@deepseek-ai/*` value
// imports): the registry only validates `output.schema` on this path, so every
// argument is checked here and every failure returns a structured error the
// model can act on.
import { CHART_IDS, HELP } from './chart-types.js'
import { normalizeDefinition, collect } from './datasource/index.js'
import { diagnose } from './diagnose.js'
import { profile } from './query.js'
import { newId, clamp, text } from './ids.js'
import { invalidate } from './view.js'

const DEFAULT_W = 6
const DEFAULT_H = 4
const MAX_CARDS = 8

const OUT = { schema: { type: 'object' }, render: (_args, value) => [{ type: 'text', text: describe(value) }] }

function describe(value) {
  if (!value || typeof value !== 'object') return String(value)
  if (value.ok === false) return `失败：${value.error?.message ?? value.error ?? '未知错误'}`
  if (Array.isArray(value.dashboards)) {
    if (value.dashboards.length === 0) return '暂无看板'
    return value.dashboards.map((d) => `· ${d.title}（${d.cardCount} 张卡，${d.kind ?? '无数据源'}）`).join('\n')
  }
  if (typeof value.dashboardId === 'string') {
    const cards = Array.isArray(value.cards) ? value.cards.length : 0
    return `已就绪：看板「${value.title}」，${cards} 张卡片，共 ${value.rows ?? 0} 行${value.warnings?.length ? `，${value.warnings.length} 条提醒` : ''}`
  }
  if (value.preview !== undefined) return `预览：${value.preview.rows} 行 / ${value.preview.columns.length} 列`
  return '完成'
}

function fail(message, hint) {
  return { ok: false, error: { message, ...(hint === undefined ? {} : { hint }) } }
}

/**
 * Drop everything JSON cannot carry losslessly (undefined, NaN, Infinity, -0,
 * functions). The tool executor refuses a result that is not plain JSON.
 */
function plain(value) {
  if (value === undefined) return null
  try {
    return JSON.parse(JSON.stringify(value))
  } catch {
    return fail('the tool result could not be serialised')
  }
}

function asArray(value) {
  return Array.isArray(value) ? value : []
}

function currentWorkspace(ctx) {
  const service = ctx.get('workingDirectory')
  if (service !== null && typeof service === 'object') {
    for (const method of ['get', 'current', 'resolve', 'value']) {
      const fn = service[method]
      if (typeof fn !== 'function') continue
      try {
        const value = fn.call(service)
        if (typeof value === 'string' && value !== '') return value
      } catch { /* keep looking */ }
    }
    const direct = service.cwd ?? service.directory
    if (typeof direct === 'string' && direct !== '') return direct
  }
  // No workspace service in this composition: callers must use absolute paths.
  return undefined
}

function normalizeCard(input, fallbackTitle) {
  const raw = input && typeof input === 'object' ? input : {}
  const viz = CHART_IDS.includes(raw.viz) ? raw.viz : 'bar'
  const query = raw.query && typeof raw.query === 'object' ? raw.query : {}
  const card = {
    id: newId('card'),
    title: text(raw.title, 80) || fallbackTitle,
    viz,
    query: {
      dimensions: asArray(query.dimensions).map((d) => String(d)).slice(0, 2),
      metrics: asArray(query.metrics).slice(0, 6).map((m) => ({
        agg: typeof m?.agg === 'string' ? m.agg : 'sum',
        ...(m?.field === undefined ? {} : { field: String(m.field) }),
      })),
      filter: asArray(query.filter).slice(0, 10),
      ...(typeof query.timeBucket === 'string' ? { timeBucket: query.timeBucket } : {}),
      ...(typeof query.timeField === 'string' ? { timeField: query.timeField } : {}),
      // A detail table is read top-down, so it keeps the dimension order; a chart
      // reads best sorted by its measure.
      ...(query.sort === undefined
        ? (viz === 'table' ? { sort: { by: 'dimension', direction: 'asc' } } : {})
        : { sort: query.sort }),
      limit: clamp(query.limit, 1, 400, 200),
    },
    layout: {
      w: clamp(raw.layout?.w ?? raw.w, 3, 12, DEFAULT_W),
      h: clamp(raw.layout?.h ?? raw.h, 2, 12, DEFAULT_H),
      x: 0,
      y: 0,
    },
    ...(typeof raw.text === 'string' ? { text: raw.text.slice(0, 2000) } : {}),
  }
  return card
}

/** Fill in x/y so cards land in reading order on a 12-column grid. */
function packLayout(cards) {
  let x = 0
  let y = 0
  let rowHeight = 0
  for (const card of cards) {
    if (x + card.layout.w > 12) {
      x = 0
      y += rowHeight
      rowHeight = 0
    }
    card.layout.x = x
    card.layout.y = y
    x += card.layout.w
    rowHeight = Math.max(rowHeight, card.layout.h)
  }
  return cards
}

function summarizeColumns(columns, sample = 20) {
  return columns.slice(0, sample).map((c) => ({ name: c.name, type: c.type, nullRate: c.nullRate, cardinality: c.cardinality }))
}

/**
 * Register every tool on the calling context.
 * @param {object} options
 */
export function registerTools({ ctx, store, refresher, config }) {
  const tools = ctx.get('tools')
  if (tools === undefined || typeof tools.register !== 'function') {
    ctx.logger?.warn?.('bi-dashboard: no tools service; the agent cannot create dashboards')
    return () => {}
  }

  const disposers = []
  const register = (definition) => {
    // The executor rejects a result that is not lossless JSON, and a definition
    // built here can carry explicit `undefined` (an unused `refresh.every`, for
    // instance). One normalisation point keeps every tool honest.
    const execute = definition.execute
    const dispose = tools.register({
      ...definition,
      async execute(args, exec) {
        return plain(await execute(args, exec))
      },
    })
    if (typeof dispose === 'function') disposers.push(dispose)
  }

  register({
    name: 'dashboard_help',
    description: 'Read the BI dashboard contract before creating anything: supported chart types with when-to-use rules, the query fields (dimensions/metrics/filters/timeBucket), the four data-source kinds, retention modes and limits. Call this once per task instead of guessing.',
    parameters: { type: 'object', properties: {} },
    output: {
      schema: { type: 'object' },
      render: () => [{ type: 'text', text: `图表类型：${CHART_IDS.join(', ')}` }],
    },
    async execute() {
      return { ...HELP, projectRoot: currentWorkspace(ctx) }
    },
  })

  register({
    name: 'dashboard_list',
    description: 'List existing dashboards. Returns, per dashboard: id, title, data-source kind, row count, refresh schedule, last error, the current card ids/titles/viz, and the column names available for new cards. Call it before creating (to avoid duplicates) and before card_add/card_edit (to get the ids and field names).',
    parameters: { type: 'object', properties: {} },
    output: OUT,
    async execute() {
      const dashboards = []
      for (const dashboard of store.state.dashboards) {
        const source = store.dataSource(dashboard.dataSourceId)
        const meta = await store.readMeta(dashboard.dataSourceId)
        // Columns and card ids travel with the list so a follow-up card_add or
        // card_edit does not have to guess field names or card ids first.
        const snapshot = await store.readRows(dashboard.dataSourceId)
        dashboards.push({
          id: dashboard.id,
          title: dashboard.title,
          cardCount: dashboard.cards.length,
          cards: dashboard.cards.map((card) => ({ id: card.id, title: card.title, viz: card.viz })),
          columns: profile(snapshot?.rows ?? []).map((column) => column.name),
          kind: source?.kind ?? null,
          rows: meta?.rows ?? 0,
          refresh: source?.refresh ?? null,
          lastOkAt: source?.status?.lastOkAt ?? null,
          lastError: source?.status?.lastError ?? null,
        })
      }
      return { ok: true, dashboards }
    },
  })

  register({
    name: 'datasource_preview',
    description: 'Run a data-source definition once without saving anything, and return the row count, the inferred column profile (type, null rate, cardinality) and a few sample rows. Use it to check a path, URL, SQL or collector script before committing a dashboard to it.',
    parameters: {
      type: 'object',
      properties: {
        dataSource: {
          type: 'object',
          description: "The same shape as dashboard_create's dataSource: { kind: 'file'|'sqlite'|'http'|'script', config, limits? }.",
        },
      },
      required: ['dataSource'],
    },
    output: OUT,
    async execute(args) {
      const normalized = normalizeDefinition(args?.dataSource, { defaults: config })
      if (normalized.ok === false) return fail(normalized.reason, 'Call dashboard_help to see the dataSource shape.')
      try {
        const result = await collect({ ...normalized.source, id: 'preview' }, {
          workspace: currentWorkspace(ctx),
          allowRoots: config.allowRoots ?? [],
          defaults: config,
          logger: ctx.logger,
        })
        const columns = profile(result.rows)
        return {
          ok: true,
          preview: {
            rows: result.rows.length,
            truncated: result.truncated,
            format: result.format,
            detail: result.detail,
            columns: summarizeColumns(columns),
            sample: result.rows.slice(0, 5),
          },
          hint: 'If the columns look right, call dashboard_create with this dataSource and your cards.',
        }
      } catch (error) {
        return fail(String(error?.message ?? error), 'Fix the config and call datasource_preview again.')
      }
    },
  })

  register({
    name: 'dashboard_create',
    description: 'Create a dashboard in one call: a title, exactly one data source (which is collected immediately), and optionally its cards. Returns the dashboard id, the column profile and warnings per card so you can correct chart types or fields without seeing the chart. The dashboard appears in the left sidebar right away.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Short, human title shown on the tab, e.g. "DRAM 现货价".' },
        description: { type: 'string', description: 'One line describing the source and the question it answers.' },
        dataSource: { type: 'object', description: 'Exactly one: { kind, config, retention?, refresh?, limits? }. See dashboard_help.' },
        cards: { type: 'array', description: 'Up to 8 cards: { title, viz, query, layout?, text? }. Omit to add them later with card_add.' },
      },
      required: ['title', 'dataSource'],
    },
    output: OUT,
    async execute(args) {
      const title = text(args?.title, 80)
      if (title === '') return fail('title is required')
      const normalized = normalizeDefinition(args?.dataSource, { defaults: config })
      if (normalized.ok === false) return fail(normalized.reason, 'Call dashboard_help for the dataSource shape.')

      const sourceId = newId('ds')
      const dashboardId = newId('db')
      const now = Date.now()
      const source = {
        id: sourceId,
        ...normalized.source,
        status: { consecutiveFailures: 0, nextRunAt: null },
        detail: '',
        createdAt: now,
      }
      const dashboard = {
        id: dashboardId,
        title,
        description: text(args?.description, 300),
        dataSourceId: sourceId,
        cards: [],
        order: store.state.dashboards.length,
        createdAt: now,
        updatedAt: now,
      }

      await store.mutate((state) => {
        state.dataSources[sourceId] = source
        state.dashboards.push(dashboard)
      })

      const refreshed = await refresher.refresh(sourceId, 'create')
      const snapshot = await store.readRows(sourceId)
      const columns = profile(snapshot?.rows ?? [])
      const cards = []

      if (refreshed.ok !== true) {
        return {
          ok: false,
          dashboardId,
          title,
          error: { message: `数据源首次采集失败：${refreshed.error}`, hint: 'Fix the dataSource config, then call datasource_refresh. The dashboard already exists and stays empty until it succeeds.' },
        }
      }

      let warnings = []
      for (const [index, input] of asArray(args?.cards).slice(0, MAX_CARDS).entries()) {
        const card = normalizeCard(input, `卡片 ${index + 1}`)
        card.warnings = diagnose(card, columns, { truncated: refreshed.truncated })
        warnings = warnings.concat(card.warnings)
        cards.push(card)
      }
      packLayout(cards)

      if (cards.length > 0) {
        await store.mutate((state) => {
          const target = state.dashboards.find((d) => d.id === dashboardId)
          if (target !== undefined) Object.assign(target, { cards, updatedAt: Date.now() })
        })
      }
      invalidate(sourceId)

      return {
        ok: true,
        dashboardId,
        title,
        dataSource: { id: sourceId, kind: source.kind, refresh: source.refresh, retention: source.retention },
        rows: snapshot?.rows.length ?? 0,
        truncated: refreshed.truncated === true,
        columns: summarizeColumns(columns),
        cards: cards.map((c) => ({ id: c.id, title: c.title, viz: c.viz, warnings: c.warnings })),
        warnings: [...new Set(warnings)],
        hint: 'If warnings are non-empty, fix them with card_add/card_edit, or recreate the dashboard. Then call dashboard_open.',
      }
    },
  })

  register({
    name: 'card_add',
    description: 'Append cards to an existing dashboard (up to 8 per call). Returns the same per-card warnings as dashboard_create, checked against the current columns.',
    parameters: {
      type: 'object',
      properties: {
        dashboardId: { type: 'string' },
        cards: { type: 'array', description: '[{ title, viz, query, layout?, text? }]' },
      },
      required: ['dashboardId', 'cards'],
    },
    output: OUT,
    async execute(args) {
      const dashboard = store.dashboard(String(args?.dashboardId ?? ''))
      if (dashboard === undefined) return fail('unknown dashboardId; call dashboard_list')
      const incoming = asArray(args?.cards).slice(0, MAX_CARDS)
      if (incoming.length === 0) return fail('cards must contain at least one card')
      if (dashboard.cards.length + incoming.length > 40) return fail('a dashboard holds at most 40 cards; split into another dashboard')

      const snapshot = await store.readRows(dashboard.dataSourceId)
      const columns = profile(snapshot?.rows ?? [])
      const meta = await store.readMeta(dashboard.dataSourceId)
      const cards = incoming.map((input, index) => {
        const card = normalizeCard(input, `卡片 ${dashboard.cards.length + index + 1}`)
        card.warnings = diagnose(card, columns, { truncated: meta?.truncated === true })
        return card
      })
      packLayout([...dashboard.cards, ...cards])

      await store.mutate((state) => {
        const target = state.dashboards.find((d) => d.id === dashboard.id)
        if (target === undefined) return
        target.cards = [...target.cards, ...cards]
        target.updatedAt = Date.now()
      })
      invalidate(dashboard.dataSourceId)

      return {
        ok: true,
        dashboardId: dashboard.id,
        cards: cards.map((c) => ({ id: c.id, title: c.title, viz: c.viz, warnings: c.warnings })),
        warnings: [...new Set(cards.flatMap((c) => c.warnings))],
      }
    },
  })

  register({
    name: 'card_edit',
    description: 'Change or remove cards on a dashboard: pass cards to merge (matched by id) or omit to only delete. Editing kept cards re-runs the warning check.',
    parameters: {
      type: 'object',
      properties: {
        dashboardId: { type: 'string' },
        cards: { type: 'array', description: 'Partial cards, each must carry its id; only provided fields change.' },
        remove: { type: 'array', description: 'Card ids to delete.' },
      },
      required: ['dashboardId'],
    },
    output: OUT,
    async execute(args) {
      const dashboard = store.dashboard(String(args?.dashboardId ?? ''))
      if (dashboard === undefined) return fail('unknown dashboardId; call dashboard_list')
      const remove = new Set(asArray(args?.remove).map(String))
      const patches = asArray(args?.cards)
      if (remove.size === 0 && patches.length === 0) return fail('pass cards to merge or remove to delete')

      const snapshot = await store.readRows(dashboard.dataSourceId)
      const columns = profile(snapshot?.rows ?? [])
      const touching = patches.length > 0 || remove.size > 0
      const next = []
      for (const card of dashboard.cards) {
        if (remove.has(card.id)) continue
        const patch = patches.find((p) => p?.id === card.id)
        if (patch === undefined) { next.push(card); continue }
        const merged = normalizeCard({ ...card, ...patch, id: card.id, layout: { ...card.layout, ...(patch.layout ?? {}) } }, card.title)
        merged.id = card.id
        merged.warnings = diagnose(merged, columns)
        next.push(merged)
      }
      for (const patch of patches) {
        if (patch?.id === undefined) continue
        if (!dashboard.cards.some((c) => c.id === patch.id)) return fail(`unknown card id ${patch.id}`)
      }

      await store.mutate((state) => {
        const target = state.dashboards.find((d) => d.id === dashboard.id)
        if (target === undefined) return
        target.cards = next
        target.updatedAt = Date.now()
      })
      if (touching) invalidate(dashboard.dataSourceId)

      return { ok: true, dashboardId: dashboard.id, cards: next.map((c) => ({ id: c.id, title: c.title, viz: c.viz, warnings: c.warnings ?? [] })) }
    },
  })

  register({
    name: 'datasource_refresh',
    description: 'Refresh a dashboard\'s data source now and return the outcome (row count, or the error to fix). Also useful after editing a collector script.',
    parameters: {
      type: 'object',
      properties: { dashboardId: { type: 'string' } },
      required: ['dashboardId'],
    },
    output: OUT,
    async execute(args) {
      const dashboard = store.dashboard(String(args?.dashboardId ?? ''))
      if (dashboard === undefined) return fail('unknown dashboardId; call dashboard_list')
      const result = await refresher.refresh(dashboard.dataSourceId, 'tool')
      invalidate(dashboard.dataSourceId)
      return result.ok === true
        ? { ok: true, rows: result.rows, revision: result.revision, truncated: result.truncated === true }
        : { ok: false, error: { message: result.error, hint: 'Fix the data source (config or collector script), then call datasource_refresh again.' } }
    },
  })

  register({
    name: 'dashboard_open',
    description: 'Open the dashboard in the left sidebar and switch to its tab, so the user sees what you just built.',
    parameters: {
      type: 'object',
      properties: { dashboardId: { type: 'string' } },
      required: ['dashboardId'],
    },
    output: OUT,
    async execute(args) {
      const dashboard = store.dashboard(String(args?.dashboardId ?? ''))
      if (dashboard === undefined) return fail('unknown dashboardId; call dashboard_list')
      await store.mutate((state) => { state.focus = { dashboardId: dashboard.id, at: Date.now() } })
      return { ok: true, dashboardId: dashboard.id, title: dashboard.title }
    },
  })

  register({
    name: 'dashboard_delete',
    description: 'Delete a dashboard and, when no other dashboard uses it, its data source and snapshots. Only use it when the user asks to remove a board.',
    parameters: {
      type: 'object',
      properties: { dashboardId: { type: 'string' } },
      required: ['dashboardId'],
    },
    output: OUT,
    async execute(args) {
      const dashboard = store.dashboard(String(args?.dashboardId ?? ''))
      if (dashboard === undefined) return fail('unknown dashboardId; call dashboard_list')
      const dataSourceId = dashboard.dataSourceId
      let droppedSource = false
      await store.mutate((state) => {
        state.dashboards = state.dashboards.filter((d) => d.id !== dashboard.id)
        if (state.focus?.dashboardId === dashboard.id) state.focus = null
        if (!state.dashboards.some((d) => d.dataSourceId === dataSourceId)) {
          delete state.dataSources[dataSourceId]
          droppedSource = true
        }
      })
      // The rows and any collector live under the data source, so a board that
      // owned the source must not leave the snapshot behind.
      if (droppedSource) await store.removeSnapshot(dataSourceId)
      return { ok: true, deleted: dashboard.id, title: dashboard.title, dataSourceRemoved: droppedSource }
    },
  })

  return () => { for (const dispose of disposers) dispose() }
}
