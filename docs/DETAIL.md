# 数据看板 / BI dashboard

跟 agent 说一声要盯什么数据，它自己配好数据源、刷新周期和图表；你每天在左侧栏点开就能看。

不是任务看板，是 **BI 仪表盘**：折线、面积、柱/条、饼/环、散点（RRG）、热力图、复合图、指标卡、表格、透视表、漏斗、仪表盘、矩形树图、雷达图、动态说明、自定义 ECharts；v0.3 起支持看板级筛选控件、KPI 环比、数值格式、PNG/CSV 导出、全屏与下钻 URL。

## 怎么用

在任意对话里说人话就行：

> 把 `D:/data/prices.csv` 做成看板，价格用折线图，各厂商销量用柱状图，其它你自己定。

agent 会：

1. 调 `dashboard_help` 读图型契约，调 `datasource_preview` 摸清列类型；
2. 决定数据怎么来（文件 / SQLite / HTTP / 采集脚本），配好刷新周期；
3. `dashboard_create` 一次建好看板与卡片；
4. 按返回的 `warnings` 自我修正（字段不存在、空值率高、类别太多、条件格式写错…）；
5. `dashboard_open`，左侧栏自动切到这块看板。

之后按你设的周期自动刷新，面板上显示"3 分钟前更新 / 下次 08:00"。

## 图型

| viz | 适合 |
|---|---|
| `line` / `area` | 时间趋势；面积图强调体量 |
| `bar` / `hbar` | 分类比大小；类别 > 12 或标签长用 `hbar`；`stack: true` 堆叠、`stack: "percent"` 归一化到 100% |
| `pie` / `donut` | 占比；类别 ≤ 5 / 4–8 |
| `scatter` | 两个数值的关系；再给 `labelField`/`trailField`/`quadrants`/`xRange`/`yRange` 就是 RRG |
| `heatmap` | 两个分类维度 + 一个数值的密度（如「日期 × 行业 × Rank」） |
| `funnel` | 流程阶段转化（曝光→点击→下单）；第一个维度是阶段，按值从大到小画，自动标注每级数值与转化率 |
| `gauge` | 单指标对标目标/区间（完成率、健康度）；可用 `min`/`max`/`target`/`thresholds` 定制刻度、目标与分段颜色 |
| `treemap` | 占比/体量：一个维度一枚方块，指标决定面积；适合类别略多、又要看整体构成的场景 |
| `radar` | 多个指标在多个类别上的对比（渠道评分卡）；一个维度是轴，1–3 个指标是系列 |
| `pivot` | 交叉表：行维度 × 列维度 × 一个指标，自带行/列/总计（Excel 透视表的轻量版） |
| `composite` | 主图 + 副图上下对齐、共享 x 轴与联动指针（净值 + 回撤） |
| `kpi` | 单个关键数字；可加 `trend` 显示环比与 sparkline |
| `table` | 明细、维度基数大（> 50）、或需要条件格式/分组/行内 sparkline/合计/行号 |
| `markdown` | 口径说明、结论；带 `query` + `template` 时文案随数据更新 |
| `echarts` | 内建图型覆盖不了的表达；只透传白名单字段，数据用 `dataFrom` 绑定 |

### 堆叠柱（bar / hbar）

`query.stack: true` 普通堆叠；`"percent"` 归一化到 100%（hbar 也适用，百分比落在数值轴）：

```jsonc
{
  "viz": "bar",
  "query": {
    "dimensions": ["date"],
    "metrics": [
      { "field": "w_core", "agg": "avg" },
      { "field": "w_sat", "agg": "avg" },
      { "field": "w_cash", "agg": "avg" }
    ],
    "timeBucket": "month",
    "stack": "percent"
  }
}
```

### 散点 / RRG 四象限

前两个 metric 是 x / y；额外的 metric 用来把 `trail`、`Rank` 之类的字段带进每一行：

```jsonc
{
  "viz": "scatter",
  "query": {
    "dimensions": ["行业"],
    "metrics": [
      { "field": "RS-Ratio", "agg": "avg" },
      { "field": "RS-Momentum", "agg": "avg" },
      { "field": "trail", "agg": "first" },      // [[x,y],…] 数组或 JSON 文本，画浅色拖尾
      { "field": "Rank", "agg": "avg" }          // 给 sizeField 用
    ],
    "filter": [{ "field": "date", "op": "eq", "value": "2026-11-27" }],
    "labelField": "行业",                        // 点旁标签；省略时取第一个维度
    "trailField": "trail",
    "sizeField": "Rank",                        // 点大小按该字段缩放
    "quadrants": { "x": 100, "y": 100, "labels": { "tr": "领涨", "tl": "转弱", "bl": "落后", "br": "转强" } },
    "xRange": [92, 136],                        // 固定坐标范围；quadrants.x/y 省略时取范围中点
    "yRange": [69, 128]
  }
}
```

### 热力图

`dimensions` 两个：第一个当 x 轴、第二个当 y 轴；只用一个 metric 当格值。

```jsonc
{
  "viz": "heatmap",
  "query": {
    "dimensions": ["date", "sector"],
    "metrics": [{ "field": "rank", "agg": "avg" }],
    "timeBucket": "day",
    "colorScale": ["#eff6ff", "#93c5fd", "#1d4ed8"],   // 至少 2 个颜色
    "min": 0,
    "max": 100,
    "showLabel": false                                  // true 时强制在格子里显示数值
  }
}
```

### 漏斗图（funnel）

一个维度当阶段、一个指标当阶段大小，按值自动从大到小排序。每级标签显示「阶段 数值」和「转化 x%」（相对上一级，第一级固定 100.0%），最小一级有 16% 的高度保底；tooltip 与标签都走指标的 `format`/`unit`，没有就回退 `valueFormat`：

```jsonc
{
  "viz": "funnel",
  "query": {
    "dimensions": ["阶段"],
    "metrics": [{ "field": "用户数", "agg": "sum", "label": "用户数", "format": "comma" }],
    "filter": [{ "field": "日期", "op": "between", "value": "$dashboardFilter.日期" }]
  }
}
```

阶段顺序由数值决定（漏斗天然是递减的）；要固定非数值顺序（如「访问→加购」但加购人数反而多），改用 `bar`/`hbar`。

### 仪表盘（gauge）

没有维度、只有一个指标。`min`/`max` 定义刻度范围（省略时 `min=0`、`max` 取数据最大值 ×1.2）；`target` 是对标值，设置后大数字下方会多一行「目标 X · 差距 Y」（差距取绝对值，用同一个指标格式），不设就不显示；`thresholds` 按 `value` 从小到大给刻度环分段染色：每个阈值是它那一段的终点，最后一个阈值到 `max` 之间用主题强调色；完全不给 `thresholds` 时整条刻度环是中性边框色：

```jsonc
{
  "viz": "gauge",
  "query": {
    "metrics": [{ "field": "完成度", "agg": "avg", "label": "完成度", "format": "0.0", "unit": "%" }],
    "min": 0,
    "max": 120,
    "target": 100,
    "thresholds": [
      { "value": 60, "color": "red" },
      { "value": 90, "color": "warning" },
      { "value": 105, "color": "green" }
    ],
    "filter": [{ "field": "日期", "op": "eq", "value": "2026-11-27" }]
  }
}
```

`color` 可以是颜色 token（`green`/`red`/`warning`/`amber`/`blue`/`purple`/十六进制等），超过 8 个阈值只保留前 8 个。仪表盘没有维度，所有数据行会按指标聚合成一个值（`avg`/`sum`/`last` 决定口径）；要限定范围就用 `filter`。

### 矩形树图（treemap）

一个维度 + 一个指标，面积按指标值分配；非正值（0/负数）的方块会被跳过：

```jsonc
{
  "viz": "treemap",
  "query": {
    "dimensions": ["渠道"],
    "metrics": [{ "field": "收入", "agg": "sum" }],
    "valueFormat": "comma"
  }
}
```

它只有一层（没有下钻层级）；需要层级时用 `echarts` 透传，或拆成两张卡。

### 雷达图（radar）

一个维度（类别即轴）+ 1–3 个指标（每个指标一条系列）；每个轴的最大值按该类别数据自动取，多指标时会显示图例：

```jsonc
{
  "viz": "radar",
  "query": {
    "dimensions": ["渠道"],
    "metrics": [
      { "field": "增长评分", "agg": "avg" },
      { "field": "质量评分", "agg": "avg" },
      { "field": "风险评分", "agg": "avg" }
    ],
    "valueFormat": "0.0"
  }
}
```

不同量纲的指标放在同一张雷达图上会互相压扁（自动 max 是按轴各自算的），量纲差异大时优先拆卡。

### 指标卡与趋势（kpi + trend）

`query.trend` 让指标卡在数字下方显示最近两个时间桶的变化（▲/▼ + 百分比）与一条 sparkline；趋势序列由服务端用**同一组指标、同一组筛选**按时间桶重算，所以看板筛选、卡片控件改了，数字和环比一起变：

```jsonc
{
  "viz": "kpi",
  "query": {
    "metrics": [{ "field": "收入", "agg": "sum" }],
    "trend": { "field": "日期", "bucket": "day", "points": 30 },
    "valueFormat": "comma",
    "filter": [{ "field": "渠道", "op": "eq", "value": "$dashboardFilter.渠道" }]
  }
}
```

- `trend: true` 是简写：时间字段默认取 `timeField`，再退回数据源里第一个时间列；桶默认取 `query.timeBucket`，再退回 `day`。
- `trend.field` 指定时间字段（数据源里要有该列，否则 `warnings` 会提示）；`trend.bucket` 是 `hour`/`day`/`week`/`month`/`year`；`trend.points` 是取样点数，默认 30，范围 3–400。
- 环比 = 最后一个时间桶相对上一个桶的变化率；上一个桶为 0 时改为显示绝对差值。没有时间列就画不了趋势：`trend` 只适用于 `kpi`，其它图型写了会进 `warnings`。

KPI 大数字本身也可以按规则着色：`query.colorMap` 里把指标名（或聚合后的指标键）映射成 `"sign"` / `"auto"` 时按正负使用主题的涨/跌色（默认涨绿跌红），映射成颜色 token 或十六进制时直接使用该颜色。例如 `"colorMap": { "1D%": "sign" }`。

### 数值格式与单位（metric.format / unit）

格式只改「显示」不改「计算」：`+0.00%`（乘 100、正数补 `+`、两位小数）、`0.0`（一位小数）、`comma`（整数千分位）、`1,234` 这类带分隔符的写法也支持。字符串或无法解析成数字的值原样显示（`—` 表示空）。

显示信息可以写在**指标对象**上，也可以作为整卡的兜底：

```jsonc
{
  "metrics": [
    { "field": "price", "agg": "avg", "label": "均价", "format": "0.00", "unit": "元" },
    { "field": "chg",   "agg": "avg", "label": "日涨跌", "format": "+0.00%" }
  ]
}
```

- `label`：改用这个名字（仍用 `field` 参与聚合）；不写就用 `avg_price` 这类聚合键去掉前缀后的字段名。
- `format`：优先级 **列配置 `cellStyle.format` > 指标 `format` > 卡片 `query.valueFormat`**。
- `unit`：只出现一次——`kpi` 标签、`table`/`pivot` 表头、图例写成「收入（元）」；tooltip / 漏斗标签 / 树图方块上数值后面跟单位；`%` 直接贴数字（`75.0%`），其它单位加空格。同一张卡混了价格和涨跌幅时，就该用指标级 `format`，不要拿一个卡片级 `valueFormat` 强行统一。

作用范围：`kpi` 主数值、图表 tooltip/坐标轴、漏斗/仪表盘/树图/环形图中心、`table` 自动列与配置列、`pivot` 单元格与合计、CSV 表头。

### 复合图（主图 + 副图）

最多 3 个面板，`height` 按比例分（加起来约等于 1）；每个面板有自己的 `query`，x 轴上下对齐、tooltip 指针联动。

```jsonc
{
  "viz": "composite",
  "panels": [
    {
      "height": 0.7,
      "viz": "line",
      "query": { "dimensions": ["date"], "metrics": [{ "field": "nav", "agg": "avg" }], "timeBucket": "day", "limit": 675 }
    },
    {
      "height": 0.3,
      "viz": "area",
      "query": { "dimensions": ["date"], "metrics": [{ "field": "drawdown", "agg": "avg" }], "timeBucket": "day", "limit": 675 }
    }
  ]
}
```

### 动态说明卡

`template` 里用 `{{字段}}` 引用查询结果（`first` / `last` 之类），支持 `**加粗**`、`*斜体*`、`` `代码` ``、`{green:文字}` 和换行 `\n`：

```jsonc
{
  "viz": "markdown",
  "query": {
    "metrics": [
      { "field": "regime", "agg": "first" },
      { "field": "hs300", "agg": "last" },
      { "field": "ma200", "agg": "last" }
    ]
  },
  "template": "**{{regime}}** · 沪深300 {{hs300}} vs MA200 {{ma200}}\n{green:核心仓 ≤ 34%，等 MA200 拐头再放宽}"
}
```

不写 `query` 时退回静态 `text`。模板里引用了不存在的字段会出现在 `warnings` 里。

### 自定义 ECharts

`viz: "echarts"` 时把 `option` 片段合并到主题之上。只接受白名单字段（`title`/`legend`/`grid`/`xAxis`/`yAxis`/`tooltip`/`series`/`visualMap`/`dataZoom`/`brush`/`axisPointer` 等），白名单外的字段会被丢弃并给出 warning。`series` 里的数据用 `dataFrom` 绑定查询结果，不要手写数据：

```jsonc
{
  "viz": "echarts",
  "query": {
    "dimensions": ["industry"],
    "metrics": [
      { "field": "rs_ratio", "agg": "avg" },
      { "field": "rs_momentum", "agg": "avg" }
    ]
  },
  "option": {
    "xAxis": { "type": "value", "min": 92, "max": 136 },
    "yAxis": { "type": "value", "min": 69, "max": 128 },
    "series": [{ "type": "scatter", "symbolSize": 10, "dataFrom": ["avg_rs_ratio", "avg_rs_momentum"] }]
  }
}
```

`xAxis` 是 category 且没给 `data` 时会自动填第一个维度；`dataFrom` 可以是一个字段名（一维序列）或字段名数组（如 `[x, y]` 点坐标）。option 序列化后上限 20,000 字符；JSON 里写不了函数，formatter 只能写字符串模板。

### 长序列：limit 与 downsample

时间序列超过约 400 个点时，优先声明 `downsample` 抽样（只影响显示点数，不改变聚合结果）；不要用 `limit` 粗暴减少点数——时间序列被截断时保留的是最新一段，早期数据就没了：

```jsonc
{
  "viz": "line",
  "query": {
    "dimensions": ["date"],
    "metrics": [{ "field": "nav", "agg": "avg" }],
    "timeBucket": "day",
    "limit": 675,
    "downsample": "auto",     // auto | lttb | minmax；auto 只对折线/面积按卡宽抽样
    "points": 240,             // 可选：目标点数 40–2000；省略时按卡宽取 80–1200
    "hideTruncated": true      // 可选：隐藏卡片上的“已截断”角标（抽样后通常不需要）
  }
}
```

## 表格

### 条件格式

`cellStyle` 按字段/指标键配置，`rowStyle` 命中条件时整行高亮（可以是数组，第一条命中的生效）：

```jsonc
{
  "viz": "table",
  "query": {
    "dimensions": ["name", "sector"],
    "metrics": [
      { "field": "ret1d", "agg": "avg" },
      { "field": "rank", "agg": "avg" },
      { "field": "drawdown", "agg": "avg" }
    ],
    "sort": { "by": "dimension", "direction": "asc" },
    "cellStyle": {
      "ret1d": { "sign": { "pos": "green", "neg": "red" }, "format": "+0.00%" },
      "rank": { "chip": { "gte": 80, "bg": "warning", "radius": 6 }, "format": "0" },
      "drawdown": { "dot": { "lte": -14, "color": "warning" }, "format": "0.0%" },
      "name": { "bold": true }
    },
    "rowStyle": { "when": { "field": "rank", "gte": 92 }, "bg": "highlight" }
  }
}
```

- `sign`：按正负着色（`pos` / `neg` / `zero`，值为颜色 token 或十六进制）。
- `format`：`"+0.00%"`、`"0.0"`、`"comma"` 这类小格式；`%` 会乘 100，开头的 `+` 会给正数补正号。
- `chip` / `dot` / `icon` / `bar`：阈值对象，支持 `gte` / `gt` / `lte` / `lt` / `eq` / `neq` / `between`；`chip` 可配 `bg`/`color`/`radius`，`dot` 可配 `color`，`icon` 可配 `text`/`color`，`bar` 可配 `min`/`max`/`color`。
- 阈值按**列显示单位**写：`format` 带 `%` 时，`dot: { "lte": -15 }` 表示 -15%（页面上看到的数字），不用写成 -0.15；`bar.min/max` 同理。没有 `%` 格式时按解析后的数值比较（`"-15%"` 解析为 -0.15）。
- `color` / `align` / `bold`：直接作用于单元格。
- `rowStyle.when` 用同一个字段/阈值语法，`bg`/`color` 选颜色 token 或十六进制。

写错字段名或规则（未知 key、阈值不是数字、颜色不认识）会出现在 `warnings` 里，不会静默失败。

### 行分组、列配置、行内 sparkline

```jsonc
{
  "viz": "table",
  "query": {
    "dimensions": ["name", "sector"],
    "metrics": [
      { "field": "spark", "agg": "collect" },     // sparkline 需要 collect：每行一个数组
      { "field": "ret1d", "agg": "avg" },
      { "field": "stop_loss", "agg": "first" },
      { "field": "distance", "agg": "first" }
    ],
    "rowGroupField": "sector",                    // 必须是查询维度之一
    "columns": [
      { "field": "name", "label": "名称", "width": 104 },
      { "field": "sector", "label": "板块", "width": 84 },
      { "field": "spark", "label": "20 日 Rank", "type": "sparkline", "width": 92 },
      { "field": "ret1d", "label": "1D%", "type": "number", "format": "+0.00%", "align": "right" },
      { "field": "stop_loss", "label": "止损 / 距止损", "template": "{{stop_loss}}\n距 {{distance}}" },
      { "field": "备注", "label": "笔记", "template": "", "editable": true }
    ],
    "columnWidth": { "name": 104, "spark": "92px" },
    "editableColumns": ["备注"]
  }
}
```

- `columns` 不写时按「维度 + 指标」自动出列；写了就按数组顺序渲染。`type`：`text` / `number` / `sparkline` / `chip` / `dot` / `progress`——`chip`/`dot`/`progress` 自带默认视觉，`cellStyle` 规则同时存在时以规则为准。
- `template` 用 `{{键}}` 引用同一行的值，`\n` 换行；`field` 不是查询字段时，必须给 `template` 才能出「合成列」。
- `width` 可写数字（px）或 CSS 长度；`columnWidth` 是同一件事的简写。
- `editableColumns` / `editable: true` 的列会渲染成输入框，内容存在**浏览器 localStorage**（按看板/卡片分键），不上传、不跨设备；点输入框不会触发行点击。

### 合计与行号

`query.totals: true` 在表格底部加一行指标合计；`query.rowNumbers: true` 在左侧加 `#` 行号列：

```jsonc
{
  "viz": "table",
  "query": {
    "dimensions": ["渠道", "阶段"],
    "metrics": [
      { "field": "用户数", "agg": "sum" },
      { "field": "收入", "agg": "sum" }
    ],
    "totals": true,
    "rowNumbers": true,
    "valueFormat": "comma",
    "limit": 200
  }
}
```

合计行按指标自己的聚合方式算：`sum`/`count` 求和、`avg` 求平均、`min`/`max` 取极值，`first`/`last`/`distinct`/`collect` 不合计（该格留空）；计算范围是**当前返回的这些行**（不是对数据源重新聚合）——卡片被 `limit` 截断或带了筛选时，合计也只覆盖看到的那批行。合计列的数字格式按 `cellStyle[].format` → 列 `format` → `query.valueFormat` 依次回退。行号按渲染顺序从 1 开始，分组标题行不占号、跨组连续。

### 透视表（pivot）

恰好两个维度（`[行维度, 列维度]`）+ 恰好一个指标；服务端照常返回 tidy 行，浏览器端再摆成交叉表。行/列/总计默认显示，`query.totals: false` 可隐藏：

```jsonc
{
  "viz": "pivot",
  "query": {
    "dimensions": ["渠道", "阶段"],
    "metrics": [{ "field": "用户数", "agg": "sum" }],
    "valueFormat": "comma",
    "limit": 500
  }
}
```

- 行按行合计从大到小排序；列保持查询返回的顺序，但如果列名都长得像日期（`YYYY-MM-DD` 等）会按时间先后排；第一列表头是「行维度 \ 列维度」。
- 维度基数有软上限：行维度 > 200、列维度 > 60、或格子数 > 6000 会进 `warnings`，建议先加 `filter` 或用 `bar`/`table`。
- `pivot` 只做「双维度 × 单指标 + 合计」，不做拖拽换轴、多指标或小计层级；需要多指标就拆成多张透视表。
- 条件格式（`cellStyle`/`rowStyle`）目前只作用于 `table`，不作用于 `pivot` 的数据格。

## 交互

### 看板级筛选控件（v0.3）

声明一次、挂在看板顶部筛选条上，值由所有**声明了依赖**的卡片共享。`date` / `date-range` 是自绘的月历控件（26px 高、与下拉同一套描边和焦点环，不依赖浏览器原生日期控件）：

![日期筛选控件](images/panel-date-picker.png)

写法是 `dashboard_create` / `dashboard_update` 的顶层 `filters`（不是卡片字段）：

```jsonc
{
  "title": "运营漏斗",
  "dataSource": { "kind": "file", "config": { "path": "D:/data/ops.json" } },
  "filters": [
    { "id": "渠道", "label": "渠道", "field": "渠道", "type": "select", "optionsFrom": "distinct", "defaultValue": "线上直营" },
    { "id": "阶段", "label": "阶段", "field": "阶段", "type": "multi", "optionsFrom": "distinct" },
    { "id": "日期", "label": "日期", "field": "日期", "type": "date-range" }
  ],
  "cards": [
    {
      "title": "运营漏斗",
      "viz": "funnel",
      "query": {
        "dimensions": ["阶段"],
        "metrics": [{ "field": "用户数", "agg": "sum" }],
        "filter": [
          { "field": "渠道", "op": "eq", "value": "$dashboardFilter.渠道" },
          { "field": "阶段", "op": "in", "value": "$dashboardFilter.阶段" },
          { "field": "日期", "op": "between", "value": "$dashboardFilter.日期" }
        ]
      }
    }
  ]
}
```

字段：

| 字段 | 说明 |
|---|---|
| `id` | 筛选名，卡片用 `"$dashboardFilter.<id>"` 读取；省略时等于 `field`，重复的 id 只保留第一个 |
| `label` | 控件标题，省略时显示 id |
| `field` | 参与筛选的数据列；不存在会进 `warnings` |
| `type` | `select`（单选）/ `multi`（多选 checkbox）/ `date`（单日）/ `date-range`（起止日期）；默认 `select` |
| `optionsFrom` | 写 `"distinct"` 时从数据里取候选值（按列类型排序，最多 50 个）；`select`/`multi` 既没给候选也没写它会在 `warnings` 里提示 |
| `op` | 声明这个筛选值**期望**的算符，默认按类型：`select`/`date` → `eq`，`multi` → `in`，`date-range` → `between`，也接受 `contains`/`after`/`before`。运行时真正生效的是卡片 `query.filter` 自己的 `op`，这里只是给读契约的人/agent 看的意图标注 |
| `defaultValue` | 首次加载时的初始值（字符串、数组或 `{ "from", "to" }`）；之后以浏览器里记住的值为准 |
| `required` | 只在标签后加一个 `*`；面板是即时查询，没有「提交」动作，因此不做必填校验 |

- 每块看板最多 **8 个**筛选控件（多出的会被截断并进 `warnings`）。
- 控件本身**不会**自动过滤所有卡片：只有 `query.filter` 里写了对应占位符的卡片才受影响，所以「加一个筛选但某张卡不跟着变」是预期行为，不是 bug。
- 值在服务端被编译进「有效查询」：`select`/`date` 是单值，`multi` 是数组走 `in`，`date-range` 是 `{ "from", "to" }`，服务端按 `between` 展开成区间；卡片原来写 `eq` 的 filter 遇到区间会自动变成 `between`。
- 没选值（或选了「全部」）时占位符整条丢弃，卡片回到不带该条件的状态。
- 改筛选用 `dashboard_update({ dashboardId, filters: [...] })`：**整组替换**；传 `[]` 清空全部筛选控件的声明；传非数组（或整组都无效）时保留现有筛选并在 `warnings` 里说明，不会误删。
- 状态持久化：筛选值写浏览器 `localStorage`（键 `bid-interactions:v1`，按看板 id 分开存），**刷新页面、切换标签页回来都保留**；后台每 4 秒轮询也不会把值冲掉。筛选条上的「清除筛选」会清空该看板的所有筛选值（声明式控件 + 点击/brush 产生的临时筛选）：声明式控件回到「全部」，卡片控件恢复默认值。这与 v0.2 的「刷新页面就重置」不同——v0.3 起筛选和控件选择默认被记住。
- 点击/brush 产生的临时筛选同样会被记住；它们显示在单独的「临时筛选」条里，用「清除全部」或逐个点 chip 的 × 清掉。只有声明式控件才有「清除筛选」按钮。

### 卡片控件

控件只影响本卡（复合卡影响它自己的所有面板），点一下立即按新条件重查：

```jsonc
{
  "viz": "bar",
  "query": {
    "dimensions": ["sector"],
    "metrics": [{ "field": "rank", "agg": "avg" }]
  },
  "controls": [
    { "type": "tabs", "field": "sector", "optionsFrom": "distinct", "label": "只看板块", "op": "eq" },
    { "type": "chips", "field": "market", "values": ["沪深300", "纳指100"], "defaultValue": ["沪深300"], "label": "市场" }
  ]
}
```

- `type`：`tabs` / `chips` / `toggle` / `select`；`chips` 默认多选，其余单选。
- `values` 固定候选；省略且写 `optionsFrom: "distinct"` 时从数据里去重取值（排序后最多 50 个）。
- `op` 默认按类型自动（多选走 `in`，单选走 `eq`），也可以显式写 `eq` / `in` / `contains`。
- 控件选择与看板筛选值一起存在浏览器 `localStorage`：刷新页面后保留；点「清除筛选」时声明式筛选回到「全部」（不会回填 `defaultValue`），卡片控件恢复默认。

### 点击联动与看板筛选

卡片点击（图表系列/点/柱，或表格行）把值写进**看板级筛选**；其它卡在 `query.filter` 里用 `"$dashboardFilter.<名字>"` 读取：

```jsonc
{
  "viz": "table",
  "query": {
    "dimensions": ["sector"],
    "metrics": [{ "field": "rank", "agg": "avg" }]
  },
  "actions": [{ "on": "rowClick", "field": "sector", "set": { "dashboardFilter": "行业" } }]
}
```

```jsonc
{
  "viz": "bar",
  "query": {
    "dimensions": ["sector"],
    "metrics": [{ "field": "rank", "agg": "avg" }],
    "filter": [{ "field": "sector", "op": "eq", "value": "$dashboardFilter.行业" }]
  }
}
```

- `actions[].on`：`rowClick`（表格行）/ `seriesClick` / `pointClick` / `barClick`；`field` 决定取哪个字段的值，`set.dashboardFilter` 是筛选名。
- 再点同一个值会取消筛选（`clearOnReselect: false` 可关掉）；顶部筛选条里每个 chip 可单独移除，也有「清除全部」。
- 没有被点击时占位符解析为空，依赖它的 filter 会被丢弃，所以卡片不会因为"还没点"而变空。
- 筛选状态存在浏览器 `localStorage`，刷新页面后保留（见上节「看板级筛选控件」）。

### 下钻 URL（openUrl，v0.3）

`actions[]` 除了写筛选，还可以带 `openUrl` 在点击后打开外链；URL 里的 `{{...}}` 会被替换成**这次点击得到的值**（`encodeURIComponent` 处理，直接拼进路径或查询串都安全）：

```jsonc
{
  "viz": "table",
  "query": {
    "dimensions": ["名称", "板块"],
    "metrics": [{ "field": "1D%", "agg": "avg" }]
  },
  "actions": [
    { "on": "rowClick", "field": "名称", "openUrl": "https://example.com/stock/{{name}}" }
  ]
}
```

- 点击取哪个值由 `field` 决定（表格行取该列，图表取点击点/系列的对应字段；也可以用 `valueFrom`：`name`/`series`/`x`/`y`）。
- 所有 `{{...}}` 占位符都替换成同一个点击值——模板里的名字只是可读性写法，不做多字段插值。
- 只允许 `http(s)://`、`mailto:` 和以单个 `/` 开头的站内相对路径；`javascript:`、`file:` 等其它协议会被丢弃并给 warning；`//host/path` 这类协议相对地址也拒绝（它其实指向外站）。
- 同一个 action 可以既有 `openUrl` 又写 `set.dashboardFilter`：先按筛选名联动看板，再打开链接；只想跳转就省略 `set`（`openUrl` 单独存在是合法的）。
- 链接在新标签页打开（`noopener,noreferrer`）；如果被浏览器拦截弹窗，筛选仍然生效。

### Brush 区间联动

在时间轴卡片上拖选一段区间，写进看板筛选，让其它卡按 `between` / `after` / `before` 过滤：

```jsonc
{
  "viz": "line",
  "query": {
    "dimensions": ["date"],
    "metrics": [{ "field": "nav", "agg": "avg" }],
    "timeBucket": "day",
    "limit": 675
  },
  "brush": { "field": "date", "type": "lineX", "set": { "dashboardFilter": "区间" } }
}
```

下游卡片：

```jsonc
{
  "viz": "area",
  "query": {
    "dimensions": ["date"],
    "metrics": [{ "field": "excess", "agg": "avg" }],
    "timeBucket": "day",
    "filter": [{ "field": "date", "op": "between", "value": "$dashboardFilter.区间" }]
  }
}
```

`type` 可选 `lineX`（默认）/ `lineY` / `rect`。拖选后卡片右上角有「清除选区」；筛选条里的「区间」chip 也能清掉。

## 导出与全屏

- **导出**：鼠标移到卡片标题行，右侧出现 `PNG` / `CSV` 小按钮（不悬停时隐藏，避免干扰阅读）。
  - `PNG`：所有 ECharts 渲染的图型（折线/面积/柱/条/饼/环/散点/热力/漏斗/仪表盘/树图/雷达/复合图/自定义 echarts）可下载当前画布，2 倍像素、带当前主题背景。
  - `CSV`：`table` 和 `pivot` 可下载；UTF-8（带 BOM，Excel 直接打开不乱码）、CRLF 换行、逗号/引号转义；表头用本地化的指标名，单元格是原始值（不受 `valueFormat` 影响）。
  - 导出完全在浏览器里完成，**没有服务端导出路由**，也不会上传数据；`kpi` / `markdown` 卡没有导出按钮。暂不支持 PDF / XLSX。
- **全屏**：面板右上角「立即刷新」旁的「全屏」按钮调用浏览器 Fullscreen API，把整个看板工作区（标签页 + 筛选条 + 卡片）铺满屏幕，按钮文字变为「退出全屏」；Esc 也能退出。适合投屏/演示时看。

## 分组与配色

看板级 `groups` 控制分节标题顺序，卡片用 `group` 归入某一节；`colorMap` 让同一标的在多张卡里颜色一致：

```jsonc
{
  "title": "行业动量观察",
  "dataSource": { "kind": "file", "config": { "path": "D:/data/momentum.json" } },
  "colorMap": { "半导体": "#3b82f6", "软件服务": "#a855f7", "新能源": "#22c55e" },
  "groups": ["① 市场环境", "② 龙头与动量", "③ 仓位结构"],
  "cards": [
    { "title": "今日市场环境", "viz": "markdown", "group": "① 市场环境", "query": { "metrics": [{ "field": "regime", "agg": "first" }] }, "template": "**{{regime}}**" },
    { "title": "RRG", "viz": "scatter", "group": "② 龙头与动量", "query": { "dimensions": ["sector"], "metrics": [{ "field": "rs_ratio", "agg": "avg" }, { "field": "rs_momentum", "agg": "avg" }] } }
  ]
}
```

`colorMap` 可以写在看板级（`dashboard_create` / `dashboard_update`）、卡片顶层或 `query.colorMap`；越靠近卡片优先级越高。值可以是颜色 token（`green` / `red` / `warning` / `amber` / `blue` / `purple` / `gray` / `highlight` / `danger` / `muted` / `white` / `black`）或十六进制色值。

## 数据源

| 类型 | 适合 | 每天能自动更新吗 |
|---|---|---|
| `file` | 已经躺在本地的 CSV / TSV / JSON / NDJSON | 文件被别人更新时才会变 |
| `sqlite` | 本地 SQLite，一条只读 SELECT | ✅ 重跑查询 |
| `http` | 稳定的 JSON / CSV 接口 | ✅ 定时拉取 |
| `script` | 要跑命令才能拿到：爬页面、调 CLI、把接口加工成表 | ✅ 定时执行脚本 |

`script` 的口径很简单：**脚本的 stdout 就是数据**（CSV / JSON / NDJSON），每次刷新重跑一遍。所以"我发现这个数据有意思"能直接变成"明天它自己会更新"。脚本默认 60 秒超时，单源可以用 `limits.timeoutMs` 配到最多 600 秒。

## 刷新与保留

- 刷新：`manual`（手动）、`interval`（如 `15m`）、`daily`（如 `08:00`）。
- 保留：`replace`（每次覆盖，适合全量事实表）、`append`（每次追加，适合"今天一个数"跑成时间序列）、`window`（追加但只留最近 N 天）。
- 失败不静默：卡片状态变红、写入 `lastError`、按 1m→2m→5m→15m→30m 退避重试，面板上点"立即刷新"可手动重试。

## 边界

- 单数据源默认 **20 万行 / 50 MB**，超了截断并在卡片上标注；行数上限可用数据源 `limits.maxRows` 调到最多 200 万。
- 采集脚本默认 **60 秒**超时，单源上限 **600 秒**（`limits.timeoutMs`）。
- 每张卡最多返回 **2000 个桶**（`query.limit`，默认 200）；时间序列被截断时保留最新的一段，卡片右上角会出现「已截断」角标（`query.hideTruncated: true` 可隐藏）。数据点太多可以声明 `query.downsample`（`auto` / `lttb` / `minmax`），`auto` 只对折线/面积图按卡宽抽样，抽样只影响显示点数，不改变聚合结果。
- 表格在浏览器里最多渲染 **200 行**，超出会提示"显示前 200 行"；`query.limit` 可以更大，但表格显示有上限。`query.totals` 的合计是对**当前返回的这些行**求和，行被 `limit` 截断时合计也只覆盖这部分。
- 透视表恰好 2 个维度 + 1 个指标；行维度基数 > 200、列维度 > 60 或格子数 > 6000 会进 `warnings`，不阻止渲染但会很挤。透视表在浏览器里没有单独的渲染行数上限，靠行维度基数与 `query.limit` 控制。
- 看板级筛选控件每块看板最多 **8 个**；候选值从数据里取时每列最多 **50 个**；筛选值只匹配数据里真实存在的值（拼写不同就是空结果）。
- KPI 趋势的 `trend.points` 默认 30，范围 **3–400**；趋势需要数据源里有时间列（或写了 `trend.field`）。
- 自定义 ECharts 的 `option` 序列化后上限 **20,000 字符**。
- 超过上限或被丢弃的配置（维度/指标/列数、白名单外字段、非法枚举值）会合并进工具返回的 `warnings` 并注明原因，不会静默失败。
- 每次 `dashboard_create` / `card_add` 最多 8 张卡，一块看板最多 40 张；每张卡最多 2 个维度、6 个指标、10 条 filter、6 个控件、6 个动作（`openUrl` 也算一个动作）、3 个复合面板；表格列配置最多 16 列。
- `query.stack`：`true` 普通堆叠柱；`"percent"` 归一化到 100%（hbar 也适用，百分比落在数值轴）。
- 看板里每张图背后是一次**聚合查询**（1–2 个维度 + 最多 6 个指标），不做任意 SQL 编辑器。
- 只有 agent 能拿到的数据（MCP、需要推理加工的）目前不会自动更新；agent 会先用文件落盘建板并明确告诉你。

## 更新与升级

DSH 不会自动升级第三方插件，但 npm 注册表安装的插件可以在插件页原地更新：

1. 打开 **插件 → 数据看板（dsh-bi-dashboard）**；
2. 有新版时页面会出现**版本区块 / 可更新**标记与「更新」按钮（打开页面时检查，可点「重新检查」）；
3. 点更新后 Host 会替换插件包并保留启用状态，通常需要重启 DSH；
4. 更新完成后看板与数据源继续可用。

**更新或卸载插件不会删除看板**：所有看板配置与行快照在 `<DSH_HOME>/bi-dashboard/`（Windows 一般是 `C:\Users\<你>\.dsh\bi-dashboard\`），插件包只包含代码。只有主动删除看板，或手动删除该数据目录，才会丢数据。

**删除看板会先问数据怎么处理**：如果这块板独占一个数据源，而且该数据源还有自动更新或已存行数，`dashboard_delete` 会先问用户两件事——要不要停掉自动更新、要不要删掉历史数据。两个都选「删」才会连数据源和快照一起清掉；只停更新会把数据源标记为 `paused`（定义和刷新周期都保留，只是不再跑）；只删数据会让自动更新在下次 tick 时重新写入。被其它看板共用的数据源不会被动到。用户已经明确时，agent 直接传 `stopRefresh` 和 `deleteData` 跳过确认。

非注册表安装的更新方式：

| 安装方式 | 更新方式 |
|---|---|
| 插件页输入 `dsh-bi-dashboard`（npm） | 插件页 → 本插件 → 更新 → 重启 DSH |
| GitHub URL | 插件页「发现 / 重新添加」或重新安装该地址后重启 |
| 本地目录 / `link:` | `git pull` 后重启 DSH |

> 没有「更新」按钮通常是 DSH 版本较旧、或安装来源不是 registry 包名；此时按上表的后两种方式处理。升级 DSH 到当前版本后，registry 安装的插件会恢复原地更新。

## 数据放在哪

- 看板、数据源定义：`<DSH_HOME>/bi-dashboard/state.json`
- 行数据快照：`<DSH_HOME>/bi-dashboard/snapshots/<数据源id>/`
- 删板后保留的数据源：仍在上面的 `state.json` 里（没有看板引用，`detachedAt` 有值；选了停更的还会带 `paused: true`），会出现在 `dashboard_list` 的 `detachedSources`；用 `dashboard_delete({ dataSourceId })` 整份清理
- 采集脚本：放在工作区或插件数据目录（由 agent 指定，注册时会告诉你路径）
- 看板筛选与卡片控件的当前选择：浏览器 `localStorage`（键 `bid-interactions:v1`，按看板 id 分组存 `filters` 与 `controls`），不上传、不跨设备
- 表格里手填的备注：浏览器 `localStorage`（键 `bid-notes:<看板id>:<卡片id>`），不上传

## 常见问题

**看板是空的？** 让 agent 调 `datasource_refresh`，或点面板上的"立即刷新"，返回的 error 会说明原因。

**数字不对？** 用 `datasource_preview` 看列画像：`1,234` 能解析成数字，`约 3 元` 不能。

**图很丑？** 大概率是图型选错或类别太多——超过 12 类用横向条形图，超过 50 类改用表格；两个分类维度 + 一个数值改用热力图；主图加回撤/副指标用复合图。

**在哪改图？** 直接跟 agent 说"这张改成柱状图"或"去掉这张"，它用 `card_edit` 改；分节标题与固定配色用 `dashboard_update` 改，不必手点。

**点了筛选/控件没反应？** 筛选只影响 `query.filter` 里声明了 `$dashboardFilter.<同名>` 的卡片；控件只影响它所在的那张卡。看板级筛选控件只提供值，不会自动套到每张卡上。

**刷新页面后筛选还在，怎么恢复默认？** v0.3 起筛选与控件选择存在浏览器本地，刷新/切回标签都保留。点筛选条上的「清除筛选」清空该看板所有筛选值（声明式控件回到「全部」）并让卡片控件回到默认值；没有声明式控件的看板，点临时筛选条的「清除全部」。

**导出按钮在哪？** 鼠标移到卡片标题行，右侧出现 `PNG`（图）/ `CSV`（表格、透视表）；导出在浏览器里完成，没有服务端接口。

**下钻链接点了没反应？** `openUrl` 只允许 `http(s)://`、`mailto:` 和 `/` 开头的站内路径（`//host` 这种协议相对地址也会被拒），其它协议会被丢弃并在 `warnings` 里提示；浏览器可能拦截新标签页，允许弹窗即可。

**表格为什么只显示 200 行？** 浏览器端渲染上限；要更多明细就给表格加 `filter` 缩小范围，或拆成多张卡。

**自定义 ECharts 写的字段没生效？** 白名单外的顶层/系列字段会被丢弃并给出 warning；数据要用 `series[].dataFrom` 绑定查询字段（维度、原始字段名或 `avg_x` 这类指标键）。
