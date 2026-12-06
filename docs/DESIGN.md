# dsh-bi-dashboard 设计说明

面向后续开发。目标是让"每次改代码都知道该动哪个文件、为什么这么分"。

## 一句话架构

**agent 是 ETL，插件是编译器。**

- agent 输出**语义规格**（数据源 + 维度 + 指标 + 图型 + 条件格式/交互声明），不写 ECharts option；
- 插件负责把规格编译成好看的图，并把采集管道挂上定时器。

这条分工决定了模块边界：规格校验在 `tools.js`/`datasource/index.js`，视觉在 `client/presets.js`，中间是 `query.js`；运行时交互在 `client/Panel.jsx` + `view.js` 里编译成"有效查询"。

## 目录

```
src/
  index.js            apply()：装配 store / refresher / routes / tools / skill
  store.js            state.json + snapshots（原子写、串行写队列、行缓存）
  paths.js            DSH_HOME 定位 + 路径白名单校验
  query.js            类型推断、列画像、聚合引擎、时间分桶、$dashboardFilter、降采样
  view.js             卡片数据装配（有效查询 + 按 dsRevision/有效查询哈希缓存）
  refresh.js          刷新引擎 + 30s tick 调度 + 退避
  routes.js           POST /api/bi-dashboard/{state,refresh,delete,focus,diag,hello}
  deletion.js         删除看板的两问决策（停更新 / 删历史数据）、计划、问答映射与清理
  tools.js            10 个 agent 工具（纯对象定义，无 @deepseek-ai 导入）
  diagnose.js         卡片告警（字段不存在/空值/基数/条件格式/控件/联动/白名单）
  chart-types.js      图型目录 + 能力契约（dashboard_help 的返回值）
  skill.js            内嵌 skill（ctx.skills.register）
  datasource/         file / sqlite / http / script 适配器 + 定义校验
  client/
    index.jsx         注册 main 面板 + sidebar.panellist 行
    Panel.jsx         标签页、栅格、4s 轮询、声明式筛选条、控件状态、localStorage 记忆、focus 跟随、全屏
    ChartCard.jsx     ECharts 实例 + 表格/透视/KPI/说明渲染 + 点击/brush 事件 + PNG/CSV 导出
    presets.js        图型 → option（质量都在这里；含自定义 echarts / 复合图 / 漏斗 / 仪表盘 / 树图 / 雷达）
    table.jsx         表格渲染（条件格式/行分组/列配置/sparkline/合计/行号/可编辑备注）
    pivot.jsx         透视表渲染（双维度 × 单指标 × 行列合计）
    dynamic.js        纯函数：颜色、数字格式、阈值匹配、字段别名、模板、sparkline 点
    markdown.jsx      动态说明卡（{{绑定}} + 轻量行内格式）
    theme.js          --dsw-alias-* 主题 token 桥接 + 图表调色板/语义色
    date.js           日历数学（纯函数：ISO 解析、月视图 42 格），给自绘日期控件用
    locales.js        zh/en 文案，优先宿主 locale 服务
    styles.js         全部 CSS（bid- 前缀）；顶部是设计 token 层（间距/圆角/字阶/语义色/高程）
```

## 关键决策

### 1. 为什么不用 `storageDomain`

`defineDomain` 需要 `@deepseek-ai/dsh-storage-domain` 的值导入，而插件运行在 profile 的 node_modules 里，够不到 DSH 安装目录；把内部包装成依赖会带来两份 zod 的实例冲突风险。所以看板配置走 `state.json`（原子写 + 串行队列），行数据走 NDJSON。

代价：没有 schema 校验服务。补偿：写入前在 `normalizeDefinition` / `normalizeCard` 里校验，读入时容错跳过坏行。

### 2. 工具用纯对象定义

`defineTool` 同样是内部包的值导入。`ctx.tools.register(plainObject)` 这条路只校验 `output.schema`，**参数不校验**——所以每个工具在 `execute` 里手工检查参数，失败返回 `{ ok:false, error:{message,hint} }` 而不是抛异常（抛异常模型只看到一句报错，看不到 hint）。

`normalizeCard` / `normalizeQuery` 是唯一的归一化入口：白名单外的字段在这里被丢弃（例如未声明的 cellStyle key、非白名单的 echarts option 字段）。归一化过程会往 `notes` 里记下"被丢弃/被截断/枚举值非法"的原因，再与 `diagnose` 的语义告警合并成 `warnings` 返回给模型，让模型能看到自己写错或写多的地方并自行修正。

### 3. 行数据先落盘再聚合

每次刷新 → 适配器产出 rows → 校验/截断 → 写 NDJSON（replace 覆盖 / append 追加 / window 追加并裁剪）→ 内存缓存。卡片查询在内存里跑聚合，按 `(dsRevision, 有效查询哈希)` 缓存结果。

不把原始行发给浏览器：面板只收聚合后的点（默认 200 桶，上限 2000；长序列可声明 `downsample` 抽样）。

### 4. 图型编译而不是让模型写 option

`presets.js` 每种图型一套策展配置：间距、字号、图例、tooltip、数字格式、类别过多时自动旋转标签。模型只选 `viz` + 字段。质量下限由代码保证，不由模型发挥。

**第二个维度的语义是"拆系列"**：`dimensions: ['date','vendor']` + 单指标 → 每个厂商一条线；两个维度 + 多指标则不拆（只用第一个指标），并在 `warnings` 里说明。这条规则写在 skill 里，否则模型很容易写出"一条平均线冒充三条厂商线"的图——这正是第一次跑示例时暴露的问题。

例外是 `viz: "echarts"`：内建图型覆盖不了时，允许模型写**白名单内**的 option 片段，数据仍由 `series[].dataFrom` 绑定查询结果（见第 9 条）。

### 5. 刷新用单一 tick 而不是每源一个定时器

每 30 秒扫一遍 `nextRunAt`。好处：增删改数据源不需要管理定时器生命周期；坏处：`interval: '1m'` 最小粒度就是 30 秒（可接受）。

单飞：同一数据源并发调用共享同一个 promise。全局并发上限 `maxConcurrentRefreshes`（默认 2）。失败按 1m→2m→5m→15m→30m 退避。

### 6. 左栏入口两个 slot

`main`（key=`dsh-bi-dashboard`）放面板，`sidebar.panellist`（id 同 key）放图标行，`order: 50` 让它落在"更多"之上。**main 必须先注册**，否则宿主拒绝选中没有页面的行。

### 6.5 工具返回值分两半：`execute` 与 `output.render`

`execute` 的返回是给程序读的规范值，**模型只看到 `output.render` 生成的文本**。这里踩过一次坑：render 写成"给人看的一句话摘要"，结果模型拿到的 `dashboard_help` 只有 69 个字符、`dashboard_list` 没有字段名——真实会话里 agent 因此去翻源码找接口。现在所有工具统一 render 完整 JSON，并由测试 `the model-facing render carries the whole result` 守住。

### 7. 路由自带准入检查

DSH 的 `/api` 围栏是前缀路由，exact 注册的插件路由不会经过它。这里按 Host 头判断：缺失（Desktop 的 IPC 桥）放行，非回环 authority 拒绝。跨域写操作另由 JSON content-type 触发的 CORS 预检挡住。

### 8. 有效查询：控件与看板筛选在服务端编译

存储的卡片**永远不被用户点击改写**。用户交互有两条路径：

1. **卡片控件**（`card.controls`）：`Panel` 记住每张卡的选择，`applyControlValues()` 把它变成该卡（以及复合卡每个 panel）`query.filter` 里追加的 `eq`/`in`/`contains`；
2. **看板筛选**（`card.actions` / `card.brush` 写入）：`Panel` 记住每个看板的筛选值，`resolveCardFilters()` 把 `query.filter` 里的 `"$dashboardFilter.<名字>"` 占位符替换成实际值；没有值的占位符整条丢弃（卡片不会因为"还没点"而变空）。

`Panel` 每次轮询把 `{ filters, controls }` 一起 POST 到 `/api/bi-dashboard/state`，所以后台刷新不会把用户点出来的视图冲掉。v0.3 起两者都写浏览器 `localStorage`（键 `bid-interactions:v1`，按看板 id 分组）：刷新页面、切回标签页都保留，「清除筛选」清空该看板的筛选值（含声明式与点击/brush 产生的临时筛选）：声明式控件写成显式 null（等价于「全部」，同时阻止默认值重新播种），卡片控件恢复默认值；跨窗口仍不同步——插件没有「用户」概念，不做服务端会话。存储失败（隐私模式/配额）只降级为当前页面可用，不阻塞面板。

**缓存键必须包含运行时输入**：`cardKey = dsId:revision:stableKey({ v, q, p, w })`，其中 `q` 是注入控件/筛选之后的有效 query，`p` 是复合面板的有效 query，`w` 是卡片宽度（影响 auto 抽样目标）。切控件/筛选天然换键，刷新时 `invalidate(sourceId)` 按前缀清掉整源缓存（上限 600 条，先进先出）。

### 9. 表格/说明卡从 presets 拆出来

v0.2 前 `presets.js` 同时管图型和表格；表格逻辑长起来后拆成三层：

- `dynamic.js`：**纯函数**（无 React、无 DOM）——颜色 token 解析、`formatCellValue`、`matchCondition`、字段别名表、`fillTemplate`、sparkline 折线点。表格、tooltip、模板共用同一套格式，且能在 Node 里直接单测；
- `table.jsx`：只负责 React 渲染——列配置、行分组、条件格式样式、sparkline SVG、可编辑备注；
- `markdown.jsx`：只负责动态文案（`{{绑定}}` + `**加粗**`/`*斜体*`/`` `代码` ``/`{green:文字}`/换行），只输出 React 节点，绝不 `dangerouslySetInnerHTML`（数据来自外部源）。

`presets.js` 因此专注"语义规格 → ECharts option"：line/area/bar/pie/donut/scatter/heatmap/funnel/gauge/treemap/radar/echarts/composite，以及 `metricLabel`/`seriesColor`。表格与透视表都不走 ECharts：`table.jsx` 自己渲染条件格式，`pivot.jsx` 只把服务端返回的 tidy 行摆成交叉表（见决策 13）。

### 10. 自定义 ECharts 的透传安全

`viz: "echarts"` 是本插件唯一"模型直接写渲染配置"的入口，按三层收口：

1. **持久化前裁剪**：`tools.normalizeOption()` 只保留 `ECHARTS_OPTION_KEYS`（23 个顶层字段）和 `ECHARTS_SERIES_KEYS`（series 字段），其余丢弃；序列化后超过 20,000 字符直接拒绝；JSON 克隆保证函数/`undefined` 进不来。
2. **渲染前再裁剪**：`presets.sanitizeOption()` 用同一份字段清单再过滤一遍，然后 `mergeOption()` 合并到主题 base 上（数组替换、对象深合并）。这样即使 state.json 被手改，也不会把未知字段交给 ECharts。
3. **数据绑定而不是手写数据**：`series[].dataFrom` 用字段名（维度/原始字段/`avg_x` 指标键）从查询结果取值；`xAxis` 是 category 且没给 data 时自动填第一个维度；`data: "$rows"` / `"$auto"` 是内部兜底。`diagnose` 会检查白名单外字段和未知 `dataFrom` 引用并给出 warning。

代价：白名单常量在 `src/chart-types.js`（host）和 `src/client/presets.js`（浏览器 bundle）各有一份——client 构建不导入 host 模块，这是有意的边界，但**改白名单必须同步两处**（否则会出现"工具收下了、渲染时被丢"或反之）。

### 11. 本地状态与本地备注

- 看板筛选、控件选择：`Panel` 状态，随每次 poll 发送；v0.3 起镜像到浏览器 `localStorage` 的 `bid-interactions:v1`（见决策 12），不写 `state.json`。
- 表格可编辑列（`editableColumns` / `column.editable`）：写浏览器 `localStorage`，键 `bid-notes:<dashboardId>:<cardId>`，行键由查询维度值拼接。不同步服务端、不跨设备；private mode 写失败时只保证当前页面可用。
- 这是"单用户本地看板"的定位：没有账号、没有协作、没有服务端会话。

### 12. 声明式看板筛选：值由服务端编译进有效查询

`dashboard.filters` 只是在 `state.json` 里多存一份**声明**（id / 字段 / 控件类型 / 默认值），它不是一张会自动套到所有卡片上的 WHERE。运行时：

1. `view.js` 的 `enrichDashboardFilters()` 用数据列去重补齐 `optionsFrom: "distinct"` 的候选值（按列类型排序、上限 50），面板只负责画控件；
2. 面板把用户选的值按看板 id 放进 `{ filters }` POST 给 `/api/bi-dashboard/state`；
3. `resolveCardFilters()` 把卡片 `query.filter` 里的 `"$dashboardFilter.<id>"` 替换成值；仍由卡片自己声明 `op`——`multi` 给数组走 `in`，`date-range` 给 `{from,to}`，服务端再按 `between`/`after`/`before`/`eq` 展开（`eq` 遇到区间自动升级为 `between`）；
4. 没选值时整条 filter 丢弃，卡片回到不带该条件的状态。

因此「筛选控件不生效」几乎总是因为卡片没写占位符，而不是控件坏了；`dashboard_update({filters: []})` 只删声明，不会动已经发出的筛选值（下次 poll 时占位符找不到对应值就被丢弃）。`required` 只做标签上的 `*`，没有提交动作可校验，这一点在 `chart-types`/帮助文案里如实说明，避免 agent 以为必填会拦截。

### 13. 透视表是渲染器，不是 ECharts

`viz: "pivot"` 的服务端部分与普通表一样：`query.js` 照常按两个维度分组、返回 tidy 行（这也是 `query.limit`、`filter`、看板筛选全部复用的原因）。`pivot.jsx` 只在浏览器里做三件事：按行维度/列维度建索引、算行/列/总计、排版成 `<table>`。

- 选 `<table>` 而不是 ECharts 的 `dataset`/`matrix`：HTML 表格的表头粘性、透视表首列固定、合计行吸底与窄屏滚动都是现成的，且不引入第二套渲染路径；
- 合计默认显示（`query.totals: false` 才隐藏，normalizer 只对 pivot 保留 `false`），因为交叉表没有合计几乎不可读；
- 代价：条件格式、行内 sparkline、可编辑列这些表格能力不跨到 pivot；需要它们就用 `table`。

### 14. 导出在浏览器里做，不开服务端路由

卡片导出是纯前端行为：图表先取 `echartsInstance.renderToSVGString()`（客户端统一用 SVG renderer），把 SVG 塞进 `<img>` 再画到 2 倍尺寸的 canvas 上落成真 PNG（`getDataURL()` 在 SVG renderer 下返回的是 SVG data URL，直接存成 `.png` 会是假 PNG）；表格/透视表把当前 `data.rows` 序列化成 CSV（BOM + CRLF + 转义）。不新增 `/export` 路由的理由：

- 面板拿到的已经是聚合后的数据（服务端只发画图需要的点），再回服务端导出反而要多一次查询和一份权限面；
- 导出应该是「我看到什么就导出什么」，在浏览器里做天然一致（含当前筛选、当前主题背景）；
- 没有服务端状态就不存在导出文件的清理/生命周期问题。

代价：只支持 PNG/CSV，PDF/XLSX 不做；`kpi`/`markdown` 没有可下载的图或表，也不显示按钮。

### 15. 新图型的预设边界

v0.3 加的 funnel / gauge / treemap / radar 都走「一种图型一个 option 函数」的既有路线（决策 4），并由 `diagnose` 守字段形状：funnel/treemap 1 维 1 指标、gauge 0 维 1 指标、radar 1 维 1–3 指标。没有为了通用性引入「图型参数 DSL」——代价是每种图型只覆盖最常见的一种表达（例如树图单层、雷达轴最大值自动），更花哨的形状仍走 `echarts` 透传。

### 16. KPI 趋势在 view 层计算并复用卡片缓存

`trend` 不是浏览器再发一次查询，而是 `view.js` 的 `trendData()` 用同一组指标、同一组有效 filter、按时间桶再跑一次 `runQuery`，把 labels + 每条 metric 的序列塞进 `data.trend`。它发生在 `assemble()` 里，因此：

- 走和卡片数据同一个缓存键（`dsRevision + 有效 query`），一次 poll 不会重复算；
- 时间字段/桶的默认值推导（`timeField` → 数据源第一个时间列；`timeBucket` → `day`）也在服务端，浏览器只管画 ▲/▼ 与 sparkline；
- 环比本身（最后两桶相减/相除）放在渲染层，服务端只给序列，这样「趋势」能力可以独立于「KPI」以后复用到别的卡片。

### 17. 下钻 URL 的白名单与占位符

`actions[].openUrl` 在 normalizer 里只接受 `http(s)://`、`mailto:`、`/` 开头的站内路径（`/(?!\/)`，即排除 `//host/path` 这种协议相对地址，也拒绝 `javascript:`/`file:` 等），长度 500；浏览器端把 `{{...}}` 统一替换成 `encodeURIComponent(点击值)`，再 `window.open('_blank', 'noopener,noreferrer')`。刻意限制：

- **所有占位符替换同一个点击值**：这覆盖「点一行/一个点跳到对应详情页」的 90% 场景，多字段插值会把工具契约和 XSS 面一起放大；
- 协议白名单在写入时收口一次、渲染时不再拼 HTML（URL 只进 `window.open`），即使 `state.json` 被手改也不会执行脚本；
- 需要「跳转 + 联动」时同一个 action 可以既写 `set.dashboardFilter` 又给 `openUrl`，先联动再开新页。

### 18. 视觉规范：借鉴 Ant Design / 飞书的规则，不引入它们的组件库

面板的视觉由 `client/styles.js` 顶部的一层 token 决定。这一节记录为什么这么做、规则从哪来、以及哪些东西**没有**引入。

**判断**：看板需要的不是 antd 的组件，而是 antd / 飞书后台那套**规则**——间距节奏、窄字阶、中性色分层、描边优先于阴影、数字对齐、状态色语义、克制的动效。这些用 CSS 变量就能落地，代价接近 0；而引入组件库本体要付出：

| | 引入 antd 组件库 | 只借鉴 token + 规则（当前做法） |
|---|---|---|
| 体积 | antd 5.29 全量约 **452KB gzip**，另有 49 个运行时依赖 | 0，仅 CSS 变量与几十行 TS |
| 主题 | antd 的 CSS-in-JS 默认注入带 hashId 的样式，要用 `StyleProvider hashPriority="low"` 或 cssVar 才能与宿主 token 对齐 | 直接读宿主的 `--dsw-alias-*`，天生同色 |
| React | v5 面向 16–18，React 19 还要额外补丁包 | 与宿主 React 版本无关 |
| 一致性 | 面板会出现两套设计语言（宿主外壳 + antd） | 只有一套：宿主是唯一的颜色来源 |

结论：**组件库不引入，规范照抄**。等哪天真的需要固定列 + 虚拟滚动 + 可排序的表头（antd Table 的核心价值），再按需引入 Table 并锁 5.29.x，而不是引入整个 antd。

**规则来源**（数值核对自官方文档与包内 token）：Ant Design v5 的 seed/alias token（`colorPrimary #1677FF`、`borderRadius 6/8`、`controlHeight 32/24`、`colorFillAlter #FAFAFA`、`colorBorderSecondary #F0F0F0`、`boxShadowTertiary`、`motionDurationMid 0.2s`；Table 表头 `#FAFAFA`、无阴影、只留横线、行 hover `#FAFAFA`、三档行高 54/46/38；Segmented 轨道 `#F5F5F5` + 选中白底投影；Tabs ink bar 2px）与飞书设计规范（主色 `#1456F0`、文字 `#1F2329/#646A73/#8F959E/#BBBFC4`、分隔 `#1F2329 15%`、圆角 4/6/8/10、字阶 12/14/16/20/24/30、字重只用 400/500/600、"面积越大圆角越大"、"同层用描边、跨层才用投影"、数值同有效位右对齐）。

**落地方式**：`.bid-root` 上的一个 token 块，颜色全部指向宿主变量，几何量按 4px 节奏固定；下面的规则不再出现十六进制色值。

```css
/* 间距 / 圆角 / 字号：4px 基数，圆角四档（越小越贴边） */
--bid-space-1..5: 4/8/12/16/24px
--bid-radius-xs/sm/md/lg: 4/6/8/10px
--bid-fs-10..16: 10/11/12/13/14/16px
/* 颜色：宿主 token 优先，缺省值只用于脱离宿主渲染（harness） */
--bid-label-1..4: --dsw-alias-label-primary / secondary / tertiary / quaternary
--bid-border / border-control / border-weak: border-l2 / l3 / l1
--bid-bg / canvas: bg-layer-1 / bg-layer-1 混 2.5% 文字色（暗色下混黑）
--bid-fill-1/2, head: 文字色 4% / 7% / 3% —— 用 color-mix，亮暗自动正确
--bid-accent: --dsw-alias-state-business-primary
--bid-up/down/warn/danger: success / error / warn / error 语义 token
/* 高程：只有两级卡片阴影，暗色下退化为描边 */
--bid-shadow-1/2/3, --bid-focus
```

几个用 `color-mix` 而不是再定义一套暗色 token 的原因：宿主的暗色值可以通过 `label-primary`（近白）自然推出"白色的 4%"，与宿主自己的 "白色 6%" 边框同一思路；语义文字色混一点前景色后，在白底和 `#232324` 上都够对比度，不必维护两套。

**已落地的具体规则**：

1. **页面分层**：工具条（header / meta / 筛选）保持纯背景色，卡片区铺一层 2.5% 的"画布"色，卡片浮在上面。这就是 antd `colorBgLayout` + `colorBgContainer` 的关系，也是"页面背景与卡片要有足够对比"的飞书原则。
2. **卡片**：10px 圆角、1px `border-l1` 描边、一级极轻阴影；hover 只加一档阴影、不位移；内边距 12/16。不做"卡片套卡片"的投影。
3. **表格**：表头 `fill 3%`（等价 antd `#FAFAFA`）且是不透明底色（sticky 要遮住滚动内容）、行只留横线、行 hover 用同一层 4% 填充、数字列右对齐 + `tabular-nums`、合计行吸底。
4. **控件**：按钮/下拉/输入框高度 26px、6px 圆角、**描边用 `border-l3`（控件要看得见）**，分隔线/卡片边仍用 `l1`；Segmented 控件选中项白底 + `shadow-1`；所有可聚焦元素有 `box-shadow: var(--bid-focus)` 的 2px 焦点环。
5. **字阶只有 6 档**：10（角标）/11（轴、元信息）/12（表格、正文辅助）/13（正文、卡片标题）/14（暂无）/16（空状态标题）/30（KPI）。没有 12.5/11.5 这种半像素字号了。
6. **图表**（`presets.js`）：调色板换成 AntV 的八色轮换、首位取宿主业务蓝；**只有 `area` 才填充，线图不再带半透明面积**（多指标线图叠三层面会把图糊成一团，这是改版前最大的视觉问题）；网格线从虚线改实线发丝线；坐标轴去掉轴线、坐标标签 11px 降低一档；柱状图 24px 上限 + 3px 顶圆角 + 基线；tooltip 变成 8px 圆角 + 阴影的浮层；热力图去掉单元格描边（白 1px 网格像 Excel），也不给圆角（四角会在四格交界处漏出菱形底色）；漏斗/树图的标签按填充色亮度自动选黑/白。
7. **状态色语义固定**：涨/跌/警告/危险只从 `state-success/warn/error` 来，不再散落 `#16a34a`、`#b45309`。
8. **动效克制**：只有 160ms 的 hover/展开过渡；`prefers-reduced-motion` 下全部关闭。

改版前后（同一块看板、同一份数据）：

![改版前后](images/panel-before-after.png)

**踩过的坑**：把宿主 `body` 的 `font-family`（含 `"Segoe UI"` 这类带引号的族名）直接塞进 ECharts `textStyle.fontFamily`，SVG renderer 会把它原样写进属性，导致导出 PNG 时 SVG 不是合法 XML、`<img>` 静默 onerror。现在 `theme.js` 会把引号剥掉再交给 ECharts，`npm run e2e` 的 "PNG download is a real PNG" 就是这条的回归。

### 19. 信息设计：日期控件、转化率、目标与数字单位

视觉统一之后，剩下三件"看起来像 BI 但不像专业 BI"的事。这一节记录它们怎么做的、边界在哪。

**自绘日期控件**。原生 `<input type="date">` 自带浏览器语言、原生日历图标、28px 高度和默认焦点环，混在自绘的 chip/select 里一眼就是"没做完"。现在 `Panel.jsx` 的 `DateField` 自己画：26px 高、6px 圆角、和 select 同一套描边/焦点环，弹出 42 格月视图（周一起始）、今天有描边、选中填强调色、底部「今天 / 清除」。日历数学抽到 `client/date.js`（纯函数，5 个用例覆盖 ISO 往返、月视图起点、周日/周一索引、加月不溢出），交互仍然只有点击：不做键盘方向键、不做年份下拉——那些是完整日期组件的活，等真有需求再抽。

**漏斗的转化率**。只画阶段名和色块是装饰；现在每级标签两行：`阶段  数值` + `转化 x%`（相对上一级，第一级 100.0%），数值走指标 `format`；`minSize: '16%'` 保证最小一级还能放下标签。转化率在浏览器里算（数据本来就够），不改查询契约。

**仪表盘的目标与差距**。新增 `query.target`：量程仍由 `min/max` 定义，`target` 只回答"对标多少"。设置后大数字下方多一行「目标 X · 差距 Y」（用同一个指标格式和单位），不设就不出现——不给 `target` 时不猜、不拿 `max` 冒充目标。

**指标级数字格式**。`query.valueFormat` 只能整卡一个格式，但一张 KPI 卡经常同时有价格（102.46）和涨跌幅（1.33）：统一成百分比会把价格乘 100，统一成小数又丢了百分号。现在 `metrics` 的每个对象可以带 `label` / `format` / `unit`：

```jsonc
"metrics": [
  { "field": "price", "agg": "avg", "label": "均价", "format": "0.00", "unit": "元" },
  { "field": "chg",   "agg": "avg", "label": "日涨跌", "format": "+0.00%" }
]
```

优先级：**列配置 `cellStyle.format` > 指标 `format` > 卡片 `valueFormat`**。`unit` 只在表头/KPI 标签/图例出现一次（「收入（元）」），数值本身不带单位，tooltip / 漏斗 / 树图方块上跟在数字后面。展示信息由 `view.js` 放进 `data.columns`（`{ name, kind: 'metric', label, format, unit }`），浏览器端 `presets.js` 的 `metricMeta` / `metricDisplayLabel` 是唯一读取点——所以 KPI、表格、透视表、图表 tooltip、CSV 表头用的是同一份声明，不会各写各的。

**没做的**：百分比不猜语义（`ret1d = 0.004` 到底是 0.4% 还是 0.004%，只有数据源知道，必须由 `format` 声明）；表头不做多级分组；日期控件不接管键盘输入。

## 数据模型

```ts
Dashboard {
  id, title, description, dataSourceId, cards[], order, createdAt, updatedAt,
  colorMap?: Record<string, string>,   // 看板级固定配色
  groups?: string[],                   // 分节标题顺序；卡片用 group 引用
  filters?: DashboardFilter[],         // v0.3 声明式筛选控件（≤8）
}
DataSource {
  id, kind, config, retention{mode,days}, refresh{mode,every,at,timezone},
  limits{timeoutMs(≤600000), maxRows}, status{lastRunAt,lastOkAt,lastError,rows,nextRunAt,consecutiveFailures}, detail,
}
Card {
  id, title, viz, query, layout{x,y,w,h},
  text?, template?,                     // markdown 卡
  panels?: Panel[],                     // composite
  controls?: Control[],                 // 卡片内控件
  actions?: Action[],                   // 点击写看板筛选 / 打开 URL
  brush?: Brush,                        // 拖选写入看板筛选
  option?: object,                      // 仅 viz=echarts，白名单字段
  colorMap?: Record<string, string>,    // 卡片级覆盖
  group?: string,
}
Query {
  dimensions[] (≤2), metrics[] (≤6, {agg, field, label?, format?, unit?}), filter[] (≤10),
  timeBucket?, timeField?, sort?, limit (1..2000, default 200),
  downsample?: 'auto'|'lttb'|'minmax'|'none', points? (40..2000), hideTruncated?,
  stack?: true | 'percent',
  colorMap?,
  // 表格 / 透视表
  cellStyle?, rowStyle?, rowGroupField?, columns?, columnWidth?, editableColumns?,
  totals?: boolean,                    // table 合计行；pivot 默认 true，false 隐藏
  rowNumbers?: boolean,                // table 行号列
  // 指标卡 / 图表
  valueFormat?: string,                // '+0.00%' | '0.0' | 'comma' | '1,234' 风格
  trend?: true | { field?, bucket?, points? },   // 仅 kpi
  // 散点 / RRG
  labelField?, trailField?, sizeField?, quadrants?, xRange?, yRange?,
  // 热力图 / 仪表盘
  colorScale?, min?, max?, target?, showLabel?, thresholds?,
}
DashboardFilter {
  id, field, type:'select'|'multi'|'date'|'date-range',
  label?, optionsFrom?:'distinct', options?: string[], op?:'eq'|'in'|'between'|'after'|'before'|'contains',
  defaultValue?, required?,
}
Control { id, type:'tabs'|'chips'|'toggle'|'select', field, values?, optionsFrom?:'distinct', op?:'eq'|'in'|'contains', multiple?, defaultValue?, label? }
Action { on:'rowClick'|'seriesClick'|'pointClick'|'barClick'|'brush', field?, set?:{dashboardFilter}, openUrl?, valueFrom?:'name'|'series'|'x'|'y', clearOnReselect? }
Brush { field, type:'lineX'|'lineY'|'rect', set:{dashboardFilter} }
Panel { height, viz:'line'|'area'|'bar'|'hbar', query, showXAxisLabel? }
```

运行时不进 `state.json`、但属于面板状态的有两份：`localStorage['bid-interactions:v1'] = { filters: {dashboardId: {filterId: value}}, controls: {dashboardId: {cardId: {controlId: value}}} }` 与备注 `bid-notes:<dashboardId>:<cardId>`。声明式筛选的候选值由 `view.js` 在服务端补齐后以 `filterWidgets` 下发给面板；`dashboard.filters` 的原始声明只留在 `state.json`。

一行数据额外带 `__fetchedAt`（毫秒），`window` 保留策略靠它裁剪。

## 已知差异（内部残留，不影响已文档化契约）

- 复合面板只保留 `height` / `viz` / `query` / `showXAxisLabel`；面板级 `title`/`text` 不在契约里（要标题就把整卡标题写清楚）。
- `quadrants.labels` 只认 tr/tl/bl/br 四角；其它 key 会被忽略。
- `HELP` 的表格条件格式里补了“阈值按列显示单位”的说明（format 带 % 时 `lte: -15` 表示 -15%），这是渲染语义而非独立字段。
- `required` 只渲染标签上的 `*`：面板是即时查询，没有提交时刻可校验，normalizer 也不拒绝空值。
- 声明式筛选只提供值：卡片必须自己写 `"$dashboardFilter.<id>"`，控件不会自动套到全部卡片上（这是契约的一部分，不是遗漏）。
- `openUrl` 的所有 `{{...}}` 占位符都用同一个点击值替换；多字段插值不在契约里。
- `pivot` 的 `totals: false` 只对 pivot 保留；`table` 的 `totals` 只有 `true` 有意义（默认不显示）。pivot 不套用 `cellStyle`/`rowStyle`/行内 sparkline/可编辑列。
- `table` 的合计按指标自己的聚合方式算（`sum`/`count` 求和，`avg` 求平均，`min`/`max` 取极值，`first`/`last`/`collect` 不合计），但**只对返回行**计算，受 `limit`/`truncated`/筛选影响，不是对全量数据重新聚合。
- `kpi` 的环比固定比「最后两个时间桶」，不是可配置周期的同比/环比；趋势序列最多 400 点。
- `gauge` 的 `thresholds` 只保留前 8 个；`radar` 的轴最大值按轴各自自动推导，量纲差异大的指标不适合放同一张雷达。
- `funnel` 按值排序（阶段顺序不能手动固定）；`treemap` 只有单层。

v0.3 升级中曾发现并已修复的契约差异（文档已按当前实现更新，证据见 `docs/ACCEPTANCE.md` v0.3 第 6 节）：

- `pivot` 的 `query.totals: false` 原本会被 `normalizeQuery` 丢弃（normalizer 只放行 `true`），导致合计永远显示 → 现在只对 `viz: "pivot"` 保留 `false`（`table` 仍然只认 `true`，因为表格合计默认关闭）；
- `openUrl` 曾放行协议相对地址（`/` 开头即可，`//evil.example` 实际指向外站）→ 白名单收紧为 `\/(?!\/)`；
- `table` 合计曾一律求和（`avg` 列被错加总）→ 改为聚合感知：`sum`/`count` 求和、`avg` 求平均、`min`/`max` 取极值、`first`/`last`/`distinct`/`collect` 不合计；
- `dashboard_update` 传坏 `filters` 会静默清空 → 非数组/整组无效时保留现有筛选并给 warning，只有 `[]` 明确清空。

v0.2 升级中曾发现并已修复的契约差异：`stack: "percent"` 的 normalizer 透传、`chart-types.js` 里 `stack=true` 的文案、表格 `chip/dot/progress` 列类型渲染、百分比列的阈值显示单位、hbar 百分比堆叠的数值轴。对应回归在 `test/features.test.js` 与 `test/presets-extras.test.js`。

## 开发

```bash
npm install          # 只有 esbuild + echarts（构建期）；harness 另需 react/react-dom
npm run build        # src/client/** -> lib/client.js
npm test             # node --test：单元 + 集成 + 适配器 + 预设 + bundle 契约 + v0.3 契约（当前 109 例）
npm run e2e          # CDP 驱动 harness，检查行点击/图表点击/控件/brush/看板筛选控件/持久化/真实 CSV+PNG 下载/KPI 环比/全屏的交互 wiring
node scripts/seed-demo.mjs   # 用 sample/ 造 6 块示例看板（v0.2 + v0.3 特性展示；改完 host 代码后需在插件页关/开一次才重新读盘）
```

### 不打开 DSH 也能看面板

`harness/` 把真实的 `Panel` 组件挂在假数据上，用无头 Chrome 截图，改样式的循环不用碰正在跑的 DSH：

```bash
node scripts/make-fixture.mjs                    # 从 <DSH_HOME>/bi-dashboard 导出当前看板数据
./node_modules/.bin/esbuild harness/main.jsx --bundle --outfile=harness/app.js \
  --jsx=transform --platform=browser --format=iife --define:process.env.NODE_ENV='"production"'
chrome --headless=new --window-size=980,780 --screenshot=harness/shot-light.png \
  file:///.../harness/page.html                  # ?theme=dark 切换暗色
```

`npm run verify:bundle` 更进一步：它**不读源码**，而是把宿主真正分发的 `lib/client.js` 按模块加载器契约（`window.__ModuleLoader__.load({id, factory})`）加载进无头 Chrome，跑一遍 `apply()`，断言 `sidebar.panellist` 与 `main` 都注册成功、面板能挂载渲染，最后打印卡片数。这是机器能到达的、最接近"在应用里能用"的验证——`npm test` 里的 bundle 用例只在 Node 里跑工厂，不渲染。

变体：`?fixture=empty|multi|error|pending` 分别渲染空态、多标签溢出、错误态与首屏骨架；`?board=N` 按 dashboards 下标切到看板（0 基；干净种子顺序下 2–4 是三块 v0.2 特性展示板，5 是 v0.3 的运营漏斗板）；`?theme=dark` 切暗色。

`harness/page.html` 里的 `--dsw-alias-*` 值取自 `@deepseek-ai/dsh-client-ui-theme`，所以配色与宿主一致；截图不能替代真机验证，但能稳定复现布局、字号、轴标签这类问题——第一版里"y 轴从 0 起把三条线压平""30 个日期标签糊成一团"就是在这里看出来的。

安装：插件页 → 添加插件 → 选目录 `E:\DSH\dsh-bi-dashboard`（已装过会链接该目录，改完 host 代码由 HMR 重载，改完 client 代码要 `npm run build` 再刷新页面）。

## 尚未实现（按优先级）

1. **卡片拖拽与编辑 UI**：目前布局由 agent 写入，用户只能让 agent 改（筛选/控件状态已有 localStorage 记忆，但布局仍不可拖）。
2. **更多图型/更深的交叉表**：桑基、瀑布、关系图、分层树图还没有；透视表只做双维度 × 单指标 + 合计，换轴、多指标、小计层级不做（需要的话用 `echarts` 透传或拆卡）。
3. **agent 定时刷新模式**：对只有 agent 能拿到的数据，用 `ctx.get('schedule').create()` 每天唤起一次，用 `datasource_push` 回填。
4. **服务端渲染预览图**：ECharts SSR → SVG → resvg-wasm → PNG，让 agent 真的"看一眼"。
5. **导出/导入看板**：JSON 包，便于分享；导出卡片只做了 PNG/CSV（PDF/XLSX 不做）。
6. **SQL 下推**：sqlite 源目前全量取回再聚合，大表应把 GROUP BY 推到 SQL。
7. **交互状态同步/书签**：localStorage 只解决"同一浏览器记住上次筛选"，跨窗口/跨设备不同步，也没有可分享的 URL 书签。
8. **联动筛选（linked filters）**：声明式控件的候选值不会随另一个控件的选择联动收窄；目前候选值总是来自全量快照的 distinct。
