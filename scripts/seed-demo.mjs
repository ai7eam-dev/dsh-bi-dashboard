// Seed a demo dashboard through the real host modules, against the live DSH_HOME.
//
// This is a development helper: it exercises the same store/refresh/query path the
// agent tools use, so a freshly reloaded plugin serves a populated panel. Run
// `node scripts/seed-demo.mjs` then toggle the plugin off/on in DSH to pick it up.
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { apply } from '../src/index.js'

const here = dirname(fileURLToPath(import.meta.url))
const sample = join(here, '..', 'sample', 'dram-prices.csv')
const home = process.env.DSH_HOME ?? join(process.env.USERPROFILE ?? process.env.HOME ?? '.', '.dsh')

const tools = new Map()
const logger = { info: (m) => console.log('[info]', m), warn: (m) => console.log('[warn]', m), error: (m) => console.log('[error]', m), debug() {} }
const ctx = {
  logger,
  get(name) {
    if (name === 'dshHomePath') return (...parts) => join(home, ...parts)
    if (name === 'tools') return { register: (definition) => { tools.set(definition.name, definition); return () => tools.delete(definition.name) } }
    if (name === 'workingDirectory') return { get: () => join(here, '..') }
    return undefined
  },
  effect(fn) { const dispose = fn(); return typeof dispose === 'function' ? dispose : () => {} },
  inject(names, fn) { if (names.includes('webServer') || names.includes('skills')) return () => {}; return fn(ctx) },
}

await apply(ctx, { allowRoots: [join(here, '..')], allowScriptSources: true })

const list = await tools.get('dashboard_list').execute({})
if (list.dashboards.some((d) => d.title === '示例：内存现货价')) {
  console.log('demo already present; nothing to do')
  process.exit(0)
}

const created = await tools.get('dashboard_create').execute({
  title: '示例：内存现货价',
  description: 'DDR4 8GB 现货均价，按厂商分组；数据来自 sample/dram-prices.csv',
  dataSource: {
    kind: 'file',
    config: { path: sample },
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

console.log(JSON.stringify(created, null, 2))
if (created.ok) console.log(`\ncreated ${created.dashboardId} with ${created.cards.length} cards; state at ${join(home, 'bi-dashboard')}`)
process.exit(created.ok ? 0 : 1)
