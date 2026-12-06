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

// --- v0.2 feature showcase -------------------------------------------------
// 这三块板子覆盖：表格条件格式/分组/sparkline、RRG、热力图、动态 banner、
// 复合图、卡片控件、看板级筛选、brush、降采样与固定配色。

const MOMENTUM_LAST = '2026-11-27'

await seed('示例：行业动量观察', {
  description: 'RRG 四象限 + 30 日 Rank 热力 + 行业温度表 + 仓位堆叠；点击行业可联动其它卡',
  dataSource: {
    kind: 'file',
    config: { path: join(root, 'sample', 'momentum-board.json') },
    retention: { mode: 'replace' },
    refresh: { mode: 'manual' },
  },
  colorMap: { 半导体: '#3b82f6', 软件服务: '#a855f7', 新能源: '#22c55e', 医药生物: '#ef4444', 消费电子: '#06b6d4', 银行: '#f59e0b', 有色金属: '#84cc16', 国防军工: '#ec4899' },
  groups: ['① 市场环境', '② 龙头与动量', '③ 仓位结构'],
  filters: [
    { id: '行业', label: '行业', field: 'sector', type: 'select', optionsFrom: 'distinct' },
    { id: '日期', label: '日期', field: 'date', type: 'date-range' },
  ],
  cards: [
    {
      title: '今日市场环境',
      viz: 'markdown',
      group: '① 市场环境',
      layout: { w: 8, h: 3 },
      query: { metrics: [{ field: 'regime', agg: 'first' }, { field: 'hs300', agg: 'last' }, { field: 'ma200', agg: 'last' }] },
      template: '**{{regime}}** · 沪深300 {{hs300}} vs MA200 {{ma200}}　|　{green:仓位纪律：核心仓 ≤ 34%，等 MA200 拐头再放宽}',
    },
    {
      title: '全市场 Rank 中位数',
      viz: 'kpi',
      group: '① 市场环境',
      layout: { w: 4, h: 3 },
      query: { metrics: [{ field: 'rank', agg: 'avg' }, { field: 'ret1d', agg: 'avg' }] },
    },
    {
      title: 'RRG 行业轮动（拖尾 8 周）',
      viz: 'scatter',
      group: '② 龙头与动量',
      layout: { w: 6, h: 7 },
      query: {
        dimensions: ['sector'],
        metrics: [
          { field: 'rs_ratio', agg: 'avg' },
          { field: 'rs_momentum', agg: 'avg' },
          { field: 'trail', agg: 'first' },
          { field: 'rank', agg: 'avg' },
        ],
        filter: [{ field: 'date', op: 'eq', value: MOMENTUM_LAST }],
        labelField: 'sector',
        trailField: 'trail',
        sizeField: 'rank',
        quadrants: { x: 100, y: 100, labels: { tr: '领涨', tl: '转弱', bl: '落后', br: '转强' } },
        xRange: [92, 136],
        yRange: [69, 128],
        colorMap: { 半导体: '#3b82f6', 软件服务: '#a855f7', 新能源: '#22c55e', 医药生物: '#ef4444', 消费电子: '#06b6d4', 银行: '#f59e0b', 有色金属: '#84cc16', 国防军工: '#ec4899' },
      },
      actions: [{ on: 'pointClick', field: 'sector', set: { dashboardFilter: '行业' } }],
    },
    {
      title: '行业温度（1D / Rank / 回撤 / 止损）',
      viz: 'table',
      group: '② 龙头与动量',
      layout: { w: 6, h: 7 },
      query: {
        dimensions: ['sector'],
        metrics: [
          { field: 'ret1d', agg: 'avg' },
          { field: 'rank', agg: 'avg' },
          { field: 'composite_rank', agg: 'avg' },
          { field: 'drawdown', agg: 'avg' },
          { field: 'stop_loss', agg: 'avg' },
          { field: 'distance', agg: 'avg' },
        ],
        filter: [
          { field: 'date', op: 'eq', value: MOMENTUM_LAST },
          { field: 'sector', op: 'eq', value: '$dashboardFilter.行业' },
        ],
        sort: { metric: 'avg_rank', direction: 'desc' },
        columns: [
          { field: 'sector', label: '行业', width: 90 },
          { field: 'ret1d', label: '1D%', type: 'number', format: '+0.00%', width: 74, align: 'right' },
          { field: 'rank', label: 'Rank', type: 'number', format: '0', width: 64, align: 'right' },
          { field: 'drawdown', label: '回撤', type: 'number', format: '0.0%', width: 72, align: 'right' },
          { field: 'stop_loss', label: '止损位', type: 'number', format: '0.00', width: 70, align: 'right' },
          { field: 'distance', label: '距止损', type: 'number', format: '+0.0%', width: 74, align: 'right' },
        ],
        cellStyle: {
          ret1d: { sign: { pos: 'green', neg: 'red' }, format: '+0.00%' },
          rank: { chip: { gte: 80, bg: 'warning', radius: 6 }, format: '0' },
          drawdown: { dot: { lte: -14, color: 'warning' }, format: '0.0%' },
          stop_loss: { format: '0.00', align: 'right' },
          distance: { sign: { pos: 'green', neg: 'red' }, format: '+0.0%' },
          sector: { bold: true },
        },
        rowStyle: { when: { field: 'composite_rank', gte: 88 }, bg: 'highlight' },
      },
      actions: [{ on: 'rowClick', field: 'sector', set: { dashboardFilter: '行业' } }],
    },
    {
      title: '30 日 Rank 热力（行业 × 日期）',
      viz: 'heatmap',
      group: '② 龙头与动量',
      layout: { w: 12, h: 4 },
      query: {
        dimensions: ['date', 'sector'],
        metrics: [{ field: 'rank', agg: 'avg' }],
        timeBucket: 'day',
        limit: 500,
        filter: [
          { field: 'sector', op: 'eq', value: '$dashboardFilter.行业' },
          { field: 'date', op: 'between', value: '$dashboardFilter.日期' },
        ],
        colorScale: ['#eff6ff', '#93c5fd', '#1d4ed8'],
        min: 40,
        max: 100,
      },
    },
    {
      title: '自定义 option：Rank 走势与分界（markArea / markLine 透传）',
      viz: 'echarts',
      group: '② 龙头与动量',
      layout: { w: 6, h: 4 },
      query: {
        dimensions: ['date'],
        metrics: [{ field: 'rank', agg: 'avg' }],
        timeBucket: 'day',
        limit: 30,
        sort: { by: 'dimension', direction: 'asc' },
      },
      option: {
        grid: { left: 8, right: 12, top: 18, bottom: 8, containLabel: true },
        xAxis: { type: 'category' },
        yAxis: { type: 'value', min: 40, max: 100 },
        tooltip: { trigger: 'axis' },
        series: [{
          type: 'line',
          name: 'Rank 均值',
          smooth: true,
          symbol: 'none',
          dataFrom: 'avg_rank',
          lineStyle: { width: 2, color: '#6366f1' },
          areaStyle: { opacity: 0.1, color: '#6366f1' },
          markArea: {
            silent: true,
            label: { show: true, position: 'insideTop', color: '#94a3b8', fontSize: 10 },
            data: [[
              { name: '深熊 · 从严入场', xAxis: '2026-10-19', itemStyle: { color: 'rgba(239,68,68,0.06)' } },
              { xAxis: '2026-11-12' },
            ]],
          },
          markLine: {
            silent: true,
            symbol: 'none',
            label: { show: true, formatter: 'Rank 80', color: '#94a3b8', fontSize: 10 },
            lineStyle: { color: '#f59e0b', type: 'dashed' },
            data: [{ yAxis: 80 }],
          },
        }],
      },
    },
    {
      title: '仓位结构（100% 堆叠）',
      viz: 'bar',
      group: '③ 仓位结构',
      layout: { w: 8, h: 4 },
      query: {
        dimensions: ['date'],
        metrics: [
          { field: 'w_core', agg: 'avg' },
          { field: 'w_sat', agg: 'avg' },
          { field: 'w_cash', agg: 'avg' },
        ],
        timeBucket: 'day',
        stack: 'percent',
        sort: { by: 'dimension', direction: 'asc' },
        filter: [{ field: 'date', op: 'between', value: '$dashboardFilter.日期' }],
      },
    },
    {
      title: '仓位口径',
      viz: 'markdown',
      group: '③ 仓位结构',
      layout: { w: 4, h: 4 },
      text: '核心仓 = 双动量共振；卫星仓 = 单信号；现金 = 防守。\n堆叠柱按每日权重归一化到 100%。',
    },
  ],
})

await seed('示例：领导股清单', {
  description: '按板块分组的领导股表格：条件格式、行内 sparkline、多行单元格、备注编辑',
  dataSource: {
    kind: 'file',
    config: { path: join(root, 'sample', 'leaders.json') },
    retention: { mode: 'replace' },
    refresh: { mode: 'manual' },
  },
  groups: ['① 领导股清单', '② 板块强度'],
  cards: [
    {
      title: '领导股清单（按板块分组）',
      viz: 'table',
      group: '① 领导股清单',
      layout: { w: 12, h: 9 },
      query: {
        dimensions: ['name', 'sector'],
        metrics: [
          { field: 'spark', agg: 'collect' },
          { field: 'ret1d', agg: 'avg' },
          { field: 'rank', agg: 'avg' },
          { field: 'drawdown', agg: 'avg' },
          { field: 'stop_loss', agg: 'first' },
          { field: 'distance', agg: 'first' },
        ],
        sort: { by: 'dimension', direction: 'asc' },
        rowGroupField: 'sector',
        columns: [
          { field: 'name', label: '名称', width: 104 },
          { field: 'sector', label: '板块', width: 84 },
          { field: 'spark', label: '20 日 Rank', type: 'sparkline', width: 92 },
          { field: 'ret1d', label: '1D%', type: 'number', format: '+0.00%', width: 74, align: 'right' },
          { field: 'rank', label: 'Rank', type: 'number', format: '0', width: 64, align: 'right' },
          { field: 'drawdown', label: '回撤', type: 'number', format: '0.0%', width: 72, align: 'right' },
          { field: 'stop_loss', label: '止损 / 距止损', template: '{{stop_loss}}\n距 {{distance}}', width: 96 },
          { field: '备注', label: '笔记', template: '', editable: true, width: 130 },
        ],
        cellStyle: {
          ret1d: { sign: { pos: 'green', neg: 'red' }, format: '+0.00%' },
          rank: { chip: { gte: 86, bg: 'warning', radius: 6 }, format: '0' },
          drawdown: { dot: { lte: -16, color: 'warning' }, format: '0.0%' },
          name: { bold: true },
          sector: { color: 'muted' },
        },
        rowStyle: { when: { field: 'rank', gte: 92 }, bg: 'highlight' },
        editableColumns: ['备注'],
      },
      actions: [{ on: 'rowClick', field: 'sector', set: { dashboardFilter: '板块' } }],
    },
    {
      title: '板块强度（点击上面的行联动）',
      viz: 'bar',
      group: '② 板块强度',
      layout: { w: 8, h: 4 },
      query: {
        dimensions: ['sector'],
        metrics: [{ field: 'rank', agg: 'avg' }],
        filter: [{ field: 'sector', op: 'eq', value: '$dashboardFilter.板块' }],
        sort: { metric: 'avg_rank', direction: 'desc' },
        colorMap: { 半导体: '#3b82f6', 软件服务: '#a855f7', 新能源: '#22c55e', 医药生物: '#ef4444', 消费电子: '#06b6d4', 有色金属: '#f59e0b' },
      },
      controls: [
        { id: 'sectorOnly', type: 'tabs', field: 'sector', optionsFrom: 'distinct', label: '只看板块', op: 'eq' },
      ],
      actions: [{ on: 'barClick', field: 'sector', set: { dashboardFilter: '板块' } }],
    },
    {
      title: '说明',
      viz: 'markdown',
      group: '② 板块强度',
      layout: { w: 4, h: 4 },
      text: '**操作**：点表格任意一行 → 看板级「板块」筛选生效，右侧柱状图只显示该板块；点右上角筛选 chip 可清除。\n「笔记」列可直接编辑，内容存在浏览器本地。',
    },
  ],
})

await seed('示例：ETF 双动量', {
  description: '675 个交易日：主图+回撤复合卡、控件切换基准、brush 区间联动、抽样的日线',
  dataSource: {
    kind: 'file',
    config: { path: join(root, 'sample', 'etf-dual.json') },
    retention: { mode: 'replace' },
    refresh: { mode: 'manual' },
  },
  colorMap: { 沪深300: '#3b82f6', 纳指100: '#a855f7' },
  groups: ['① 概览', '② 净值与回撤', '③ 区间联动', '④ 仓位'],
  cards: [
    {
      title: '最新净值 / 最大回撤（沪深300）',
      viz: 'kpi',
      group: '① 概览',
      layout: { w: 4, h: 3 },
      query: {
        metrics: [{ field: 'nav', agg: 'last' }, { field: 'drawdown', agg: 'min' }],
        filter: [{ field: 'etf', op: 'eq', value: '沪深300' }],
      },
    },
    {
      title: '两套动量的相对强弱（周度，颜色固定）',
      viz: 'line',
      group: '① 概览',
      layout: { w: 8, h: 3 },
      query: {
        dimensions: ['date', 'etf'],
        metrics: [{ field: 'nav', agg: 'avg' }],
        timeBucket: 'week',
        limit: 400,
      },
    },
    {
      title: '净值 + 回撤（同一张卡，共享 x 轴）',
      viz: 'composite',
      group: '② 净值与回撤',
      layout: { w: 8, h: 8 },
      controls: [
        { id: 'etf', type: 'toggle', field: 'etf', values: ['沪深300', '纳指100'], defaultValue: '沪深300', label: '基准' },
      ],
      panels: [
        { height: 0.7, viz: 'line', query: { dimensions: ['date'], metrics: [{ field: 'nav', agg: 'avg' }], timeBucket: 'day', limit: 675 } },
        { height: 0.3, viz: 'area', query: { dimensions: ['date'], metrics: [{ field: 'drawdown', agg: 'avg' }], timeBucket: 'day', limit: 675 } },
      ],
    },
    {
      title: '全量 675 个交易日（不抽样）',
      viz: 'line',
      group: '② 净值与回撤',
      layout: { w: 4, h: 8 },
      query: {
        dimensions: ['date'],
        metrics: [{ field: 'nav', agg: 'avg' }],
        timeBucket: 'day',
        limit: 675,
        filter: [{ field: 'etf', op: 'eq', value: '沪深300' }],
      },
    },
    {
      title: '日线自动抽样（675 → 约 240 点）',
      viz: 'line',
      group: '② 净值与回撤',
      layout: { w: 6, h: 5 },
      query: {
        dimensions: ['date'],
        metrics: [{ field: 'nav', agg: 'avg' }],
        timeBucket: 'day',
        limit: 675,
        downsample: 'auto',
        filter: [{ field: 'etf', op: 'eq', value: '沪深300' }],
      },
    },
    {
      title: '拖选区间 → 下面这张卡跟着过滤',
      viz: 'line',
      group: '③ 区间联动',
      layout: { w: 6, h: 5 },
      query: {
        dimensions: ['date'],
        metrics: [{ field: 'nav', agg: 'avg' }],
        timeBucket: 'day',
        limit: 675,
        filter: [{ field: 'etf', op: 'eq', value: '沪深300' }],
      },
      brush: { field: 'date', type: 'lineX', set: { dashboardFilter: '区间' } },
      actions: [{ on: 'brush', field: 'date', set: { dashboardFilter: '区间' } }],
    },
    {
      title: '区间超额（受 brush 筛选）',
      viz: 'area',
      group: '③ 区间联动',
      layout: { w: 6, h: 5 },
      query: {
        dimensions: ['date'],
        metrics: [{ field: 'excess', agg: 'avg' }],
        timeBucket: 'day',
        limit: 675,
        filter: [
          { field: 'etf', op: 'eq', value: '沪深300' },
          { field: 'date', op: 'between', value: '$dashboardFilter.区间' },
        ],
      },
    },
    {
      title: '仓位结构（月度 100% 堆叠）',
      viz: 'bar',
      group: '④ 仓位',
      layout: { w: 8, h: 4 },
      query: {
        dimensions: ['date'],
        metrics: [
          { field: 'w_core', agg: 'avg' },
          { field: 'w_sat', agg: 'avg' },
          { field: 'w_cash', agg: 'avg' },
        ],
        timeBucket: 'month',
        stack: 'percent',
        limit: 60,
        filter: [{ field: 'etf', op: 'eq', value: '沪深300' }],
      },
    },
  ],
})

const OPS_LAST = '2026-11-27'
const OPS_CHANNEL = { field: '渠道', op: 'eq', value: '$dashboardFilter.渠道' }
const OPS_RANGE = { field: '日期', op: 'between', value: '$dashboardFilter.日期' }
const OPS_LATEST = { field: '日期', op: 'eq', value: OPS_LAST }
const OPS_STAGE = { field: '阶段', op: 'in', value: '$dashboardFilter.阶段' }

await seed('示例：运营漏斗', {
  description: '渠道 × 阶段漏斗、透视表、仪表盘、矩形树图、雷达、KPI 环比与合计表；带看板级筛选控件',
  dataSource: {
    kind: 'file',
    config: { path: join(root, 'sample', 'ops-board.json') },
    retention: { mode: 'replace' },
    refresh: { mode: 'manual' },
  },
  groups: ['① 漏斗与目标', '② 结构', '③ 渠道评分', '④ 明细'],
  filters: [
    { id: '渠道', label: '渠道', field: '渠道', type: 'select', optionsFrom: 'distinct', defaultValue: '线上直营' },
    { id: '阶段', label: '阶段', field: '阶段', type: 'multi', optionsFrom: 'distinct' },
    { id: '日期', label: '日期', field: '日期', type: 'date-range' },
  ],
  cards: [
    {
      title: '运营漏斗',
      viz: 'funnel',
      group: '① 漏斗与目标',
      layout: { w: 5, h: 6 },
      query: {
        dimensions: ['阶段'],
        metrics: [{ field: '用户数', agg: 'sum', label: '用户数', format: 'comma' }],
        filter: [OPS_CHANNEL, OPS_STAGE, OPS_RANGE],
      },
    },
    {
      title: '目标完成度（最新交易日）',
      viz: 'gauge',
      group: '① 漏斗与目标',
      layout: { w: 3, h: 6 },
      query: {
        metrics: [{ field: '完成度', agg: 'avg', label: '完成度', format: '0.0', unit: '%' }],
        filter: [OPS_CHANNEL, OPS_LATEST],
        max: 120,
        target: 100,
        thresholds: [{ value: 60, color: 'red' }, { value: 90, color: 'warning' }, { value: 105, color: 'green' }],
      },
    },
    {
      title: '收入趋势与环比',
      viz: 'kpi',
      group: '① 漏斗与目标',
      layout: { w: 4, h: 6 },
      query: {
        metrics: [{ field: '收入', agg: 'sum', label: '收入', format: 'comma', unit: '元' }],
        trend: { field: '日期', bucket: 'day', points: 30 },
        filter: [OPS_CHANNEL, OPS_RANGE],
      },
    },
    {
      title: '渠道 × 阶段 透视（含合计）',
      viz: 'pivot',
      group: '② 结构',
      layout: { w: 6, h: 5 },
      query: {
        dimensions: ['渠道', '阶段'],
        metrics: [{ field: '用户数', agg: 'sum', label: '用户数', format: 'comma', unit: '人' }],
        filter: [OPS_CHANNEL, OPS_STAGE, OPS_RANGE],
        limit: 500,
      },
    },
    {
      title: '收入结构',
      viz: 'treemap',
      group: '② 结构',
      layout: { w: 6, h: 5 },
      query: {
        dimensions: ['渠道'],
        metrics: [{ field: '收入', agg: 'sum', label: '收入', format: 'comma', unit: '元' }],
        filter: [OPS_CHANNEL, OPS_RANGE],
      },
    },
    {
      title: '渠道评分对比（增长/质量/风险）',
      viz: 'radar',
      group: '③ 渠道评分',
      layout: { w: 6, h: 5 },
      query: {
        dimensions: ['渠道'],
        metrics: [
          { field: '增长评分', agg: 'avg' },
          { field: '质量评分', agg: 'avg' },
          { field: '风险评分', agg: 'avg' },
        ],
        filter: [OPS_CHANNEL, OPS_LATEST],
        valueFormat: '0.0',
      },
    },
    {
      title: '渠道说明',
      viz: 'markdown',
      group: '③ 渠道评分',
      layout: { w: 6, h: 5 },
      text: '**评分口径**：增长 = 环比获客；质量 = 复购与客单；风险 = 退款与投诉。\n筛选条里的「渠道 / 日期」是看板级控件，所有使用 `$dashboardFilter` 的卡片一起联动。',
    },
    {
      title: '明细（合计 + 行号）',
      viz: 'table',
      group: '④ 明细',
      layout: { w: 12, h: 7 },
      query: {
        dimensions: ['渠道', '阶段'],
        metrics: [
          { field: '用户数', agg: 'sum', label: '用户数', format: 'comma', unit: '人' },
          { field: '收入', agg: 'sum', label: '收入', format: 'comma', unit: '元' },
        ],
        filter: [OPS_CHANNEL, OPS_STAGE, OPS_RANGE],
        totals: true,
        rowNumbers: true,
        limit: 60,
        sort: { metric: 'sum_users', direction: 'desc' },
      },
    },
  ],
})

process.exit(process.exitCode ?? 0)
