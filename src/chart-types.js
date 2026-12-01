// The chart catalogue the agent reads before choosing a visualisation.
// One entry per renderer the client implements; `when` is the decision rule the
// skill repeats, and `requires` lets the tool reject impossible combinations
// before a card exists.

export const CHART_TYPES = [
  {
    id: 'line',
    name: 'Line',
    nameZh: '折线图',
    when: '随时间变化的趋势；时间在 x 轴，指标可以有 1–4 条',
    requires: { dimensions: [1], metrics: [1, 4], time: true },
    example: { viz: 'line', query: { dimensions: ['date'], metrics: [{ field: 'price', agg: 'avg' }], timeField: 'date', timeBucket: 'day' } },
  },
  {
    id: 'area',
    name: 'Area',
    nameZh: '面积图',
    when: '强调体量或累积量的趋势；类别不宜超过 3 条，否则叠在一起看不清',
    requires: { dimensions: [1], metrics: [1, 3], time: true },
    example: { viz: 'area', query: { dimensions: ['date'], metrics: [{ field: 'volume', agg: 'sum' }], timeField: 'date', timeBucket: 'day' } },
  },
  {
    id: 'bar',
    name: 'Bar',
    nameZh: '柱状图',
    when: '分类之间比大小；类别 ≤ 12 个',
    requires: { dimensions: [1], metrics: [1, 3] },
    example: { viz: 'bar', query: { dimensions: ['vendor'], metrics: [{ field: 'revenue', agg: 'sum' }], sort: { metric: 'sum_revenue', direction: 'desc' } } },
  },
  {
    id: 'hbar',
    name: 'Horizontal bar',
    nameZh: '横向条形图',
    when: '类别很多（> 12）或标签很长时，比柱状图更易读',
    requires: { dimensions: [1], metrics: [1] },
    example: { viz: 'hbar', query: { dimensions: ['product'], metrics: [{ field: 'units', agg: 'sum' }], limit: 20 } },
  },
  {
    id: 'pie',
    name: 'Pie',
    nameZh: '饼图',
    when: '占比，类别 ≤ 5；超过 5 类请改环形或直接换条形图',
    requires: { dimensions: [1], metrics: [1], exclusive: true },
    example: { viz: 'pie', query: { dimensions: ['channel'], metrics: [{ field: 'orders', agg: 'sum' }] } },
  },
  {
    id: 'donut',
    name: 'Donut',
    nameZh: '环形图',
    when: '占比，类别 4–8；中心可以放合计',
    requires: { dimensions: [1], metrics: [1], exclusive: true },
    example: { viz: 'donut', query: { dimensions: ['segment'], metrics: [{ field: 'users', agg: 'sum' }] } },
  },
  {
    id: 'scatter',
    name: 'Scatter',
    nameZh: '散点图',
    when: '两个数值字段的关系/分布；需要 2 个指标，第一个当 x',
    requires: { dimensions: [0], metrics: [2, 3] },
    example: { viz: 'scatter', query: { metrics: [{ field: 'x', agg: 'avg' }, { field: 'y', agg: 'avg' }], dimensions: ['group'] } },
  },
  {
    id: 'table',
    name: 'Table',
    nameZh: '表格',
    when: '明细展示，或者维度的基数太大（> 50）画不了图时',
    requires: { dimensions: [0, 2], metrics: [0, 6] },
    example: { viz: 'table', query: { dimensions: ['vendor', 'date'], metrics: [{ field: 'price', agg: 'avg' }], limit: 100 } },
  },
  {
    id: 'kpi',
    name: 'KPI card',
    nameZh: '指标卡',
    when: '单个关键数字（总量、均值、最新值）；不要放多行多列',
    requires: { dimensions: [0], metrics: [1, 3] },
    example: { viz: 'kpi', query: { metrics: [{ field: 'price', agg: 'avg' }] } },
  },
  {
    id: 'markdown',
    name: 'Note',
    nameZh: '说明文字',
    when: '给看板加一段解释、口径说明或结论；不绑定数据',
    requires: { dimensions: [0], metrics: [0], static: true },
    example: { viz: 'markdown', text: '口径：价格取每日收盘均价，单位 USD。' },
  },
]

export const CHART_IDS = CHART_TYPES.map((c) => c.id)

/** Aggregations the query engine implements. */
export const AGGREGATIONS = ['count', 'sum', 'avg', 'min', 'max', 'distinct']

/** Filter operators the query engine implements. */
export const FILTER_OPS = [
  'eq', 'neq', 'in', 'contains', 'notContains', 'gt', 'gte', 'lt', 'lte',
  'between', 'isNull', 'notNull', 'before', 'after',
]

export const TIME_BUCKETS = ['hour', 'day', 'week', 'month', 'year']

/** The machine-readable contract handed back by `dashboard_help`. */
export const HELP = {
  chartTypes: CHART_TYPES,
  aggregations: AGGREGATIONS,
  filterOps: FILTER_OPS,
  timeBuckets: TIME_BUCKETS,
  dataSourceKinds: [
    {
      kind: 'file',
      when: '数据已经是本地文件（CSV/TSV/JSON/NDJSON）',
      config: { path: '绝对路径，或相对 workspace 的路径', format: '可选，覆盖扩展名判断' },
    },
    {
      kind: 'sqlite',
      when: '数据在本地 SQLite 里，且查询可以写成一条只读 SELECT',
      config: { path: '数据库文件路径', sql: '只读 SELECT' },
      note: '运行时没有 node:sqlite 时会尝试 sqlite3 CLI；两者都没有就改用脚本输出 CSV。',
    },
    {
      kind: 'http',
      when: '有一个稳定的 JSON/CSV 接口，能直接 GET 到数据',
      config: { url: 'http(s) 地址', rowsPath: '从 JSON 里取数组的点路径，如 data.items', headers: '可选请求头', allowPrivate: '读本机/内网服务时设为 true' },
      note: '默认拒绝回环、内网与链路本地地址；确实要读本机服务时在 config 里加 allowPrivate: true。',
    },
    {
      kind: 'script',
      when: '要跑一段本地程序或命令才能拿到数据：爬页面、调 CLI、把接口结果加工成表',
      config: { scriptPath: '采集脚本路径（建议放在 workspace 或插件数据目录）', args: '可选参数数组', format: 'stdout 的格式：csv|json|ndjson' },
      note: '脚本的 stdout 就是数据。先自己用 bash 跑通再注册，宿主会每天按 schedule 重跑。',
    },
  ],
  retention: {
    replace: '每次刷新覆盖整份数据（适合全量事实表，如订单明细）',
    append: '每次刷新追加，形成时间序列（适合“今天一个数”的时点数据）',
    window: '追加但只保留最近 N 天（retention.days，默认 90）',
  },
  refresh: {
    manual: '只在手动刷新时取数',
    interval: "固定间隔，如 { mode: 'interval', every: '15m' }",
    daily: "每天定点，如 { mode: 'daily', at: '08:00' }",
  },
  limits: {
    maxRows: '默认 200,000 行/数据源，超出会截断并在卡片上标注',
    maxBytes: '默认 50 MB',
    scriptTimeout: '默认 60 s',
  },
  cards: {
    layout: '12 列栅格，w/h 建议 4–12 / 3–8；省略时自动排布',
    query: {
      dimensions: '最多 2 个字段。第 2 个字段会把图表拆成多条系列，例如 [\'date\',\'vendor\'] 画成每个厂商一条线',
      metrics: '{ field, agg } 数组，最多 6 个；agg 见 aggregations',
      filter: '{ field, op, value } 数组，op 见 filterOps',
      timeBucket: '维度是时间字段时按 hour/day/week/month/year 聚合',
      limit: '最多返回的桶数，默认 200，上限 400',
    },
  },
}
