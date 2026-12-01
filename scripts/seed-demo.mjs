// Seed two demo dashboards through the real host modules, against the live DSH_HOME.
//
// This is a development helper: it exercises the same store/refresh/query path the
// agent tools use, so a freshly reloaded plugin serves a populated panel. Run
// `node scripts/seed-demo.mjs` then toggle the plugin off/on in DSH to pick it up.
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { apply } from '../src/index.js'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..')
const home = process.env.DSH_HOME ?? join(process.env.USERPROFILE ?? process.env.HOME ?? '.', '.dsh')

const tools = new Map()
const logger = { info: (m) => console.log('[info]', m), warn: (m) => console.log('[warn]', m), error: (m) => console.log('[error]', m), debug() {} }
const ctx = {
  logger,
  get(name) {
    if (name === 'dshHomePath') return (...parts) => join(home, ...parts)
    if (name === 'tools') return { register: (definition) => { tools.set(definition.name, definition); return () => tools.delete(definition.name) } }
    if (name === 'workingDirectory') return { get: () => root }
    return undefined
  },
  effect(fn) { const dispose = fn(); return typeof dispose === 'function' ? dispose : () => {} },
  inject(names, fn) { if (names.includes('webServer') || names.includes('skills')) return () => {}; return fn(ctx) },
}

await apply(ctx, { allowRoots: [root], allowScriptSources: true })

const list = await tools.get('dashboard_list').execute({})
const existing = new Set(list.dashboards.map((d) => d.title))

async function seed(title, definition) {
  if (existing.has(title)) {
    console.log(`skip: ${title}`)
    return
  }
  const created = await tools.get('dashboard_create').execute({ title, ...definition })
  if (created.ok !== true) {
    console.error(`FAILED ${title}:`, JSON.stringify(created.error ?? created.warnings, null, 2))
    process.exitCode = 1
    return
  }
  const warnings = created.warnings ?? []
  console.log(`created ${title}: ${created.cards.length} cards, ${created.rows} rows${warnings.length ? `, warnings: ${warnings.join(' | ')}` : ''}`)
}

await seed('示例：内存现货价', {
  description: 'DDR4 8GB 现货均价，按厂商分组；数据来自 sample/dram-prices.csv',
  dataSource: {
    kind: 'file',
    config: { path: join(root, 'sample', 'dram-prices.csv') },
    retention: { mode: 'replace' },
    refresh: { mode: 'daily', at: '08:00' },
  },
  cards: [
    { title: '价格走势（按厂商）', viz: 'line', layout: { w: 8, h: 5 }, query: { dimensions: ['date', 'vendor'], metrics: [{ field: 'ddr4_8gb', agg: 'avg' }], timeBucket: 'day', timeField: 'date' } },
    { title: '样本总行数', viz: 'kpi', layout: { w: 4, h: 5 }, query: { metrics: [{ agg: 'count' }] } },
    { title: '各厂商均价对比', viz: 'bar', layout: { w: 6, h: 4 }, query: { dimensions: ['vendor'], metrics: [{ field: 'ddr4_8gb', agg: 'avg' }], sort: { metric: 'avg_ddr4_8gb', direction: 'desc' } } },
    { title: '明细', viz: 'table', layout: { w: 6, h: 4 }, query: { dimensions: ['date', 'vendor'], metrics: [{ field: 'ddr4_8gb', agg: 'avg' }], limit: 20 } },
  ],
})

await seed('示例：渠道结构', {
  description: '订单与收入按渠道拆分；数据来自 sample/channel-mix.csv',
  dataSource: {
    kind: 'file',
    config: { path: join(root, 'sample', 'channel-mix.csv') },
    retention: { mode: 'replace' },
    refresh: { mode: 'interval', every: '1h' },
  },
  cards: [
    { title: '收入占比', viz: 'donut', layout: { w: 4, h: 5 }, query: { dimensions: ['channel'], metrics: [{ field: 'revenue', agg: 'sum' }] } },
    { title: '订单量趋势', viz: 'area', layout: { w: 8, h: 5 }, query: { dimensions: ['month', 'channel'], metrics: [{ field: 'orders', agg: 'sum' }], timeBucket: 'month', timeField: 'month' } },
    { title: '渠道订单占比', viz: 'pie', layout: { w: 4, h: 4 }, query: { dimensions: ['channel'], metrics: [{ field: 'orders', agg: 'sum' }] } },
    { title: '各渠道客单价', viz: 'hbar', layout: { w: 4, h: 4 }, query: { dimensions: ['channel'], metrics: [{ field: 'aov', agg: 'avg' }] } },
    { title: '客单价 vs 订单量', viz: 'scatter', layout: { w: 4, h: 4 }, query: { metrics: [{ field: 'orders', agg: 'avg' }, { field: 'aov', agg: 'avg' }], dimensions: ['channel'] } },
    { title: '口径说明', viz: 'markdown', layout: { w: 12, h: 3 }, text: '口径：收入 = 订单量 × 客单价；海外渠道含港澳台。数据每月 1 日更新。' },
  ],
})

process.exit(process.exitCode ?? 0)
