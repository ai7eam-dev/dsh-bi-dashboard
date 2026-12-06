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
    when: '分类之间比大小；类别 ≤ 12 个。query.stack=true 堆叠，query.stack="percent" 归一化为 100%（适合仓位/构成的历史变化）',
    requires: { dimensions: [1], metrics: [1, 3] },
    example: { viz: 'bar', query: { dimensions: ['vendor'], metrics: [{ field: 'revenue', agg: 'sum' }], sort: { metric: 'sum_revenue', direction: 'desc' } } },
    stackedExample: { viz: 'bar', query: { dimensions: ['week', 'bucket'], metrics: [{ field: 'weight', agg: 'sum' }], stack: true } },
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
    id: 'funnel',
    name: 'Funnel',
    nameZh: '漏斗图',
    when: '流程阶段的转化（曝光→点击→下单）；第一个维度是阶段，指标是人数/金额，按值自动排序并标注逐级转化率',
    requires: { dimensions: [1], metrics: [1] },
    example: { viz: 'funnel', query: { dimensions: ['stage'], metrics: [{ field: 'users', agg: 'sum' }] } },
  },
  {
    id: 'gauge',
    name: 'Gauge',
    nameZh: '仪表盘',
    when: '单指标对标目标/区间（完成率、健康度）；无维度。可用 query.min/max/target/thresholds 定制刻度、目标与分段颜色',
    requires: { dimensions: [0], metrics: [1] },
    example: { viz: 'gauge', query: { metrics: [{ field: 'completion', agg: 'avg', format: '0.0', unit: '%' }], max: 100, target: 90, thresholds: [{ value: 60, color: 'red' }, { value: 85, color: 'warning' }] } },
  },
  {
    id: 'treemap',
    name: 'Treemap',
    nameZh: '矩形树图',
    when: '占比/层级（板块→个股、渠道→商品）；第一个维度是方块，指标决定面积',
    requires: { dimensions: [1], metrics: [1] },
    example: { viz: 'treemap', query: { dimensions: ['sector'], metrics: [{ field: 'market_cap', agg: 'sum' }] } },
  },
  {
    id: 'radar',
    name: 'Radar',
    nameZh: '雷达图',
    when: '多个指标在多个类别上的对比（能力/评分卡）；第一个维度是类别，1–3 个指标是轴线',
    requires: { dimensions: [1], metrics: [1, 3] },
    example: { viz: 'radar', query: { dimensions: ['sector'], metrics: [{ field: 'rank', agg: 'avg' }, { field: 'momentum', agg: 'avg' }] } },
  },
  {
    id: 'scatter',
    name: 'Scatter',
    nameZh: '散点图 / RRG',
    when: '两个数值字段的关系/分布；需要 2 个指标，第一个当 x。RRG 四象限图：再给 labelField、trailField、quadrants、xRange、yRange',
    requires: { dimensions: [0, 2], metrics: [2, 3] },
    example: { viz: 'scatter', query: { metrics: [{ field: 'x', agg: 'avg' }, { field: 'y', agg: 'avg' }], dimensions: ['group'] } },
    rrgExample: {
      viz: 'scatter',
      query: {
        dimensions: ['行业'],
        metrics: [{ field: 'RS-Ratio', agg: 'avg' }, { field: 'RS-Momentum', agg: 'avg' }],
        labelField: '行业',
        trailField: 'trail',
        quadrants: { x: 100, y: 100, labels: { tr: '领涨', tl: '转弱', bl: '落后', br: '转强' } },
        xRange: [92, 136],
        yRange: [69, 128],
      },
    },
  },
  {
    id: 'heatmap',
    name: 'Heatmap',
    nameZh: '热力图',
    when: '两个分类维度 + 一个数值的密度（如「日期 × 行业 × Rank」的热力条）；dimensions 的第一个当 x 轴、第二个当 y 轴',
    requires: { dimensions: [2], metrics: [1] },
    example: { viz: 'heatmap', query: { dimensions: ['date', 'industry'], metrics: [{ field: 'rank', agg: 'avg' }], timeBucket: 'day' } },
    colorScaleExample: { viz: 'heatmap', query: { dimensions: ['date', 'industry'], metrics: [{ field: 'rank', agg: 'avg' }], colorScale: ['#eff6ff', '#1d4ed8'] } },
  },
  {
    id: 'pivot',
    name: 'Pivot table',
    nameZh: '透视表',
    when: '交叉表：行维度 × 列维度 × 一个指标，自动带行/列合计（Excel 透视表的轻量版）',
    requires: { dimensions: [2], metrics: [1] },
    example: { viz: 'pivot', query: { dimensions: ['sector', 'month'], metrics: [{ field: 'revenue', agg: 'sum' }], limit: 500 } },
  },
  {
    id: 'table',
    name: 'Table',
    nameZh: '表格',
    when: '明细展示，或者维度的基数太大（> 50）画不了图时。支持条件格式（cellStyle）、行分组（rowGroupField）、列配置与行内 sparkline（columns）',
    requires: { dimensions: [0, 2], metrics: [0, 6] },
    example: { viz: 'table', query: { dimensions: ['vendor', 'date'], metrics: [{ field: 'price', agg: 'avg' }], limit: 100 } },
    cellStyleExample: {
      viz: 'table',
      query: {
        dimensions: ['名称', '板块'],
        metrics: [{ field: '1D%', agg: 'avg' }, { field: 'Rank', agg: 'avg' }],
        cellStyle: {
          '1D%': { sign: { pos: 'green', neg: 'red' }, format: '+0.00%' },
          Rank: { chip: { gte: 90, bg: 'warning', radius: 6 } },
          '回撤%': { dot: { lte: -15, color: 'warning' } },
        },
        rowStyle: { when: { field: '综合Rank', gte: 90 }, bg: 'highlight' },
        rowGroupField: '板块',
      },
    },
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
    nameZh: '说明文字 / 动态 banner',
    when: '给看板加一段解释、口径说明或结论。带 query + template 时文案随数据更新（如「深熊·从严入场」banner）',
    requires: { dimensions: [0], metrics: [0, 6] },
    example: { viz: 'markdown', text: '口径：价格取每日收盘均价，单位 USD。' },
    templateExample: {
      viz: 'markdown',
      query: { metrics: [{ field: '市场环境', agg: 'first' }, { field: '沪深300', agg: 'last' }, { field: 'MA200', agg: 'last' }] },
      template: '**{{市场环境}}** · 沪深300 {{沪深300}} vs MA200 {{MA200}}',
    },
  },
  {
    id: 'composite',
    name: 'Composite (main + sub)',
    nameZh: '复合图（主图 + 副图）',
    when: '主图与副图需要上下对齐共享 x 轴时，如净值 + 回撤；每张卡最多 3 个面板，高度按比例分',
    requires: { panels: [1, 3] },
    example: {
      viz: 'composite',
      panels: [
        { height: 0.7, viz: 'line', query: { dimensions: ['date'], metrics: [{ field: 'nav', agg: 'last' }], timeBucket: 'day' } },
        { height: 0.3, viz: 'area', query: { dimensions: ['date'], metrics: [{ field: 'drawdown', agg: 'min' }], timeBucket: 'day' } },
      ],
    },
  },
  {
    id: 'echarts',
    name: 'Custom ECharts option',
    nameZh: '自定义 ECharts',
    when: '内建图型覆盖不了的表达（markArea 背景、visualMap、特殊 series）。只透传白名单字段，数据用 dataFrom 绑定 query 结果',
    requires: { dimensions: [0, 2], metrics: [0, 6], option: true },
    example: {
      viz: 'echarts',
      query: { dimensions: ['industry'], metrics: [{ field: 'x', agg: 'avg' }, { field: 'y', agg: 'avg' }] },
      option: {
        xAxis: { type: 'value', min: 92, max: 136 },
        yAxis: { type: 'value', min: 69, max: 128 },
        series: [{ type: 'scatter', symbolSize: 12, dataFrom: ['avg_x', 'avg_y'], label: { show: true, formatter: '{@[2]}' } }],
      },
    },
  },
]

export const CHART_IDS = CHART_TYPES.map((c) => c.id)

/** Aggregations the query engine implements. */
export const AGGREGATIONS = ['count', 'sum', 'avg', 'min', 'max', 'distinct', 'first', 'last', 'collect']

/** Filter operators the query engine implements. */
export const FILTER_OPS = [
  'eq', 'neq', 'in', 'contains', 'notContains', 'gt', 'gte', 'lt', 'lte',
  'between', 'isNull', 'notNull', 'before', 'after',
]

export const TIME_BUCKETS = ['hour', 'day', 'week', 'month', 'year']

/** Table cell conditional formats (P0-1). Every value is JSON, never a function. */
export const CELL_STYLE_KEYS = ['sign', 'format', 'chip', 'dot', 'icon', 'bar', 'color', 'align', 'bold']
export const ROW_STYLE_KEYS = ['when', 'bg', 'color']
export const CONDITION_OPS = ['gte', 'gt', 'lte', 'lt', 'eq', 'neq', 'between']
export const CONTROL_TYPES = ['tabs', 'chips', 'toggle', 'select']
export const ACTION_EVENTS = ['rowClick', 'seriesClick', 'pointClick', 'barClick', 'brush']
export const DOWNSAMPLE_MODES = ['auto', 'lttb', 'minmax', 'none']
export const TABLE_COLUMN_TYPES = ['text', 'number', 'sparkline', 'chip', 'dot', 'progress']

/**
 * Top-level ECharts option fields the `echarts` visualisation accepts. Anything
 * outside this list is dropped (and diagnosed), so a card cannot smuggle in an
 * option the preset does not understand. Data still comes from the query.
 */
export const ECHARTS_OPTION_KEYS = [
  'title', 'legend', 'grid', 'xAxis', 'yAxis', 'tooltip', 'series', 'visualMap',
  'dataZoom', 'brush', 'toolbox', 'graphic', 'polar', 'radiusAxis', 'angleAxis',
  'radar', 'color', 'backgroundColor', 'textStyle', 'animation',
  'animationDuration', 'animationEasing', 'axisPointer',
]

/** Per-series fields the `echarts` visualisation accepts. */
export const ECHARTS_SERIES_KEYS = [
  'type', 'name', 'data', 'dataFrom', 'label', 'labelLine', 'labelLayout',
  'itemStyle', 'lineStyle', 'areaStyle', 'markArea', 'markLine', 'markPoint',
  'symbol', 'symbolSize', 'symbolRotate', 'symbolOffset', 'encode', 'stack',
  'smooth', 'step', 'connectNulls', 'clip', 'barWidth', 'barMaxWidth', 'barGap',
  'barCategoryGap', 'showSymbol', 'showBackground', 'backgroundStyle', 'radius',
  'center', 'roseType', 'sort', 'startAngle', 'clockwise', 'minAngle', 'itemGap',
  'emphasis', 'blur', 'select', 'yAxisIndex', 'xAxisIndex', 'visualMapIndex',
  'universalTransition', 'trailLength', 'trailOpacity', 'coordinateSystem',
  'dimensions', 'seriesLayoutBy', 'roam', 'scale', 'aspectScale', 'layout',
  'edgeShape', 'nodeScaleRatio', 'progressive', 'progressiveThreshold', 'large',
  'largeThreshold', 'z', 'zlevel', 'silent',
]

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
    scriptTimeout: '默认 60 s，单源上限 600 s（limits.timeoutMs）',
  },
  cards: {
    layout: '12 列栅格，w/h 建议 4–12 / 3–8；省略时自动排布',
    group: '卡片分组标题（如“① 市场环境”）；同一 group 的卡连成一段，仪表盘 groups 数组可指定顺序',
    query: {
      dimensions: '最多 2 个字段。第 2 个字段会把图表拆成多条系列，例如 [\'date\',\'vendor\'] 画成每个厂商一条线',
      metrics: '{ field, agg, label?, format?, unit? } 数组，最多 6 个；agg 见 aggregations（first/last 用于文本、collect 收集数组给 sparkline）。label/format/unit 是该指标的显示信息：format 优先于 query.valueFormat，unit 只出现在表头/KPI 标签/图例里一次',
      filter: '{ field, op, value } 数组，op 见 filterOps。value 写 "$dashboardFilter.<名字>" 时由看板级筛选注入',
      timeField: '时间轴对应哪个字段（写 timeBucket 时通常省略，默认第一个维度）',
      timeBucket: '维度是时间字段时按 hour/day/week/month/year 聚合',
      limit: '最多返回的桶数，默认 200，上限 2000',
      downsample: "数据点多时抽样：'auto'（按卡片宽度 LTTB）、'lttb'、'minmax'、'none'（默认）",
      stack: "bar 图堆叠：true 普通堆叠，\"percent\" 归一化到 100%（历史仓位）",
      totals: 'table/pivot 合计行：sum/count 求和，avg 取平均，min/max 保留，first/last/collect 不合计',
      rowNumbers: 'table 是否显示行号列',
      valueFormat: "数值显示格式：'+0.00%'、'0.0'、'comma'；作用于 KPI、tooltip 与透视表",
      trend: "kpi 卡的趋势：{ field?, bucket?, points? }，按时间桶取序列并显示环比",
      min: 'gauge/heatmap 的最小值',
      max: 'gauge/heatmap 的最大值',
      target: 'gauge 的目标值（可以与 min/max 不同）；设置后卡片显示「目标 X · 差距 Y」',
      thresholds: "gauge 分段颜色：[{ value: 60, color: 'red' }, …]",
      sort: '{ metric?, by? (\'dimension\'), direction (\'asc\'|\'desc\') }',
      hideTruncated: 'true 时隐藏卡片上的“已截断”角标（配合 downsample 使用）',
    },
    table: {
      cellStyle: {
        '<字段或指标键>': {
          sign: { pos: 'green', neg: 'red' },
          format: "'+0.00%' | '0.0' | 'comma'",
          chip: { gte: 90, lte: 40, bg: 'warning', radius: 6, color: 'white' },
          dot: { lte: -15, color: 'warning' },
          icon: { gte: 0, text: '▲', color: 'green' },
          bar: { min: 0, max: 100, color: 'blue' },
          color: 'red',
          align: 'right',
        },
        note: '阈值按列显示单位写：format 含 % 时 gte/lte 的 -15 表示 -15%，不是 -0.15',
      },
      rowStyle: { when: { field: '综合Rank', gte: 90 }, bg: 'highlight' },
      rowGroupField: '按该字段插入分组标题行（必须是查询维度之一）',
      columns: '[{ field, label?, type? (text|number|sparkline|chip|dot|progress), width?, format?, template?, align? }]，template 用 {{键}} 引用同行值，\\n 换行',
      columnWidth: "{ 字段: 120 } 或 '120px'/'20%'",
      editableColumns: '可编辑的列（备注等），内容存在浏览器本地',
      totals: '表格底部显示合计行（sum/count 求和，avg 取平均，min/max 保留；默认 false）',
      rowNumbers: '显示行号列（默认 false）',
    },
    controls: [
      {
        type: 'tabs | chips | toggle | select',
        field: '被筛选的字段',
        values: '可选，固定候选值；省略且 optionsFrom=distinct 时从数据里取',
        optionsFrom: "'distinct'",
        op: "'eq' | 'in'（默认按 type 自动）",
        defaultValue: '初始选中值',
        label: '控件标题',
      },
    ],
    actions: [
      { on: 'rowClick | seriesClick | pointClick | barClick | brush', field: '取哪个字段的值', set: { dashboardFilter: '筛选名' } },
      { on: 'rowClick', field: 'name', openUrl: 'https://example.com/stock/{{name}}' },
    ],
    brush: { field: '时间字段', type: "lineX（默认）| lineY | rect", set: { dashboardFilter: 'dateRange' } },
    scatter: {
      labelField: '点旁标签取哪个字段',
      trailField: '每行一个 [[x,y],…] 数组（JSON 文本也可以），画浅色拖尾',
      quadrants: { x: 100, y: 100, labels: { tr: '领涨', tl: '转弱', bl: '落后', br: '转强' } },
      xRange: '[min, max] 固定 x 轴',
      yRange: '[min, max] 固定 y 轴',
      sizeField: '点大小按该字段缩放',
    },
    kpi: {
      trend: '可选：{ field?, bucket?, points? }，在数字下方显示环比与 sparkline',
      colorMap: '把指标名/指标键映射为 "sign"/"auto"（涨绿跌红）或颜色 token/十六进制，给大数字着色',
    },
    markdown: {
      query: '可选：first/last 等文本聚合，让文案随数据更新',
      template: '用 {{字段}} 引用查询结果，支持 **加粗**、*斜体*、`代码` 与换行',
    },
    composite: { panels: '[{ height: 0.7, viz, query }, …]，最多 3 个面板，共享 x 轴' },
    echarts: { option: 'ECharts option 片段（白名单字段）；series[].dataFrom 可写字段名（一维序列）或字段名数组（[x,y] 坐标）从 query 结果绑定' },
    colorMap: { 值: '颜色，如 {"沪深300":"#3b82f6","纳指100":"#a855f7"}' },
  },
  dashboards: {
    colorMap: '看板级固定配色（同一标的在多张卡颜色一致）；卡片 query.colorMap 可覆盖',
    groups: ['分组标题按此顺序渲染，例如 ["① 市场环境","② 动量榜"]'],
    filters: [
      {
        id: '渠道',
        label: '渠道',
        field: 'channel',
        type: 'select | multi | date | date-range',
        optionsFrom: "'distinct'（从数据取值）或自己给 options[]",
        op: "'eq' | 'in' | 'between'（默认按 type 自动：multi→in，date-range→between）",
        defaultValue: '初始值；date-range 用 { from, to }',
        required: '是否必填（仅影响提示，不阻断渲染）',
      },
      '卡片 query.filter 用 { field, op, value: "$dashboardFilter.渠道" } 读取；值 null 表示用户选了「全部」',
    ],
    pivot: {
      dimensions: '两个维度：[行维度, 列维度]',
      metrics: '一个指标作为格值',
      totals: '默认显示行/列合计，totals:false 可关闭',
      valueFormat: '格值格式，如 "+0.00%"',
    },
  },
  deletion: {
    tool: 'dashboard_delete',
    ask: '删除独占数据源的看板时，工具会先问用户两个问题：停掉自动更新？删掉历史数据？宿主没有用户界面时返回 needsDecision 和现成的提问文本。',
    explicit: '用户已经明确时传 stopRefresh 和 deleteData（两个都要传），跳过重复确认。',
    shared: '数据源被别的看板共用时只删看板，数据源、自动更新和历史数据都保留。',
    detached: '删板时选择保留数据源，它会在 dashboard_list 的 detachedSources 里出现（paused 表示已停止自动更新，但定义和周期还在）；dashboard_delete({ dataSourceId }) 可整份清理。',
  },
  interaction: {
    dashboardFilter: '卡片 actions/brush 写入看板级筛选；query.filter 的 value 写 "$dashboardFilter.<名字>" 读取它',
  },
}
