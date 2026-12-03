# M1 验收记录

记录「哪些断言成立、用什么证据成立」。每一条都能用仓库里的命令或接口复现。

时间：2026-12-01 · DSH 0.2.2-rc.5 · profile `desktop`

## 1. 安装与加载

| 断言 | 证据 | 复现 |
|---|---|---|
| bundle 已装入 profile 并激活 | `plugin_manager install_bundle` 返回 `application: applied` | 插件页可查 |
| 宿主侧插件运行 | 内嵌技能 `dashboard` 出现在会话技能目录 | 新会话可见 |
| 数据路由存活 | `POST /api/bi-dashboard/state` 返回 `{ok:true,view:{...}}` | `curl -X POST ...​/state -d '{}'` |
| 客户端 bundle 已发布 | 启动图 91 个条目中含 `dsh-bi-dashboard` | `POST /api/bi-dashboard/diag` → `bundle: true` |
| 浏览器侧代码执行 | `probe.applyAt` 有值，`href: dsh-app://app/` | 同上 |
| 面板组件挂载 | `probe.panelAt` 有值 | 同上 |

## 2. 发布产物本身可用

`npm run verify:bundle` 不读源码：起静态服务器 → 无头 Chrome 按 `window.__ModuleLoader__.load({id, factory})` 契约加载 `lib/client.js` → 用宿主同款 `require` 注入 React → 跑 `apply()` → 断言两个槽位注册并渲染。

```
ok  loader entry "dsh-bi-dashboard"
ok  factory -> { name, inject: ["slots"], apply }
ok  apply() returned without throwing
ok  register main key=dsh-bi-dashboard
ok  register sidebar.panellist id=dsh-bi-dashboard
ok  row label "数据看板" order=50
ok  panel key "dsh-bi-dashboard"
ok  panel mounted
cards: 4  tabs: 2
```

## 3. 数据链路

两块示例看板在真实宿主里跑通：

```
示例：内存现货价   4 卡   line kpi bar table        90 行   每天 08:00
示例：渠道结构     6 卡   donut area pie hbar scatter markdown   48 行   每小时
```

刷新调度器算出的下次执行时间正确（`daily 08:00` → 次日 08:00）。

## 4. 自动化测试

`npm test` → **35 个用例**（node:test，无浏览器）：

- 单元：CSV/TSV 解析、类型推断、聚合引擎、时间分桶、调度计算、定义校验、路径白名单、私网判定、图表预设（含二维拆系列、双轴、饼/环图例按宽分档）
- 集成：假 Cordis 上下文里跑真 store / 真刷新引擎 / 真工具 —— 建板→出数、字段告警、append 累积、脚本采集与失败退出码、`card_add`/`card_edit`/`dashboard_open`、栅格排布、状态落盘、路径越界拒绝
- 适配器：起真实 HTTP 服务验证 JSON/CSV 取数与行数上限、非 2xx 报错、回环地址默认拒绝；用真实 SQLite 文件验证只读 SELECT、聚合结果、以及拒绝非只读语句
- 契约：client bundle 导出形状与两个槽位注册

## 5. 视觉验收

`npm run preview` + 无头 Chrome，在 **2000 / 980 / 640** 三个宽度截图核对（`docs/images/`）：

- 2000px（DSH 主区实际宽度）：内容居中在 1440px，行高随视口 44→62px，图表不再被压成长条
- 980px：两列布局
- 640px：单列
- 暗色模式走 `--dsw-alias-*` token

查图过程中改掉的问题：折线 y 轴被钉在 0 导致趋势被压平、30 个日期标签糊在一起、明细表按指标乱序、KPI 显示英文键名、饼/环图图例压在环上、散点轴名挤在角落、环心没有合计、卡片高度参差。

## 6. 真实模型调用实测

用子 agent（真实模型 + 真实工具通道）调了 `dashboard_help` 与 `dashboard_list`。第一次的结论是**工具能用，但模型什么都看不到**：help 只返回 69 个字符的摘要，list 只有两行 bullet，没有字段名、没有卡片 id。

根因：DSH 的工具返回值分两半——`execute` 的规范值给程序用，**`output.render` 渲染出来的文本才是模型读到的内容**。之前把 render 写成"给人看的一句话"，等于把契约、字段名、卡片 id 全丢了。

修复后复测：help 返回约 1 万字符的完整 JSON（10 种图型、6 种 agg、14 种 filter op、4 种数据源、retention/refresh/limits 全在），list 返回每个看板的 `columns` 与 `cards[{id,title,viz}]`。模型仅凭工具返回就能回答"这块板有哪些字段""『明细』卡的 id 是多少"，无需读源码。

## 7. 未覆盖

- **agent 真实调用**：工具经 `ctx.tools.register` 注册、形状与 dsh-ops 一致、在假上下文里全部跑通，但没有让真模型在真会话里调过一次。建议首次使用时观察一次 `dashboard_create` 的返回。
- **SQLite 在 Electron 运行时**：本机 Node 22.18 的 `node:sqlite` 已实测通过（建表、聚合查询都跑通），但 DSH 的 Electron 是否编入该模块未实测；代码做了特性探测，没有时回退到 `sqlite3` CLI，两者都没有会给出明确报错。
- **agent 定时刷新**（`refresh.mode: 'agent'`）：设计已定，未实现，属 M4。
- **拖拽编辑、热力图/漏斗/桑基**：属 M2/M5。

---

# v0.2 验收记录

时间：2026-12-02 · 工作树 v0.2 升级（未发版） · node:test（无浏览器、无网络）

本节记录 v0.2 新增能力的断言与取证方式；上面的 M1 记录保持原样。命令均在仓库根目录执行。

## 1. 自动化测试

`npm test` → **# tests 78 / # pass 78 / # fail 0**（原有 47 + v0.2 新增 31：`test/features.test.js` 23 例、`test/presets-extras.test.js` 8 例）。新增用例与能力对应：

| 能力 | 测试用例（文件） |
|---|---|
| 表格条件格式 / 行分组 / 列配置 / sparkline / 可编辑列 | `a full-featured table card persists with no warnings`、`invalid card extras produce warnings that name the offending field`、`diagnose warns about configs the normaliser silently strips`（features） |
| sparkline 数据（`agg: "collect"`） | `collect keeps every value of a group, parsing JSON arrays and delimited cells`、`first and last aggregations keep the edge cell of each group`（features） |
| RRG 散点（labelField/trailField/quadrants/xRange/yRange/sizeField） | `an RRG scatter carries labels, trails, four quadrants and fixed ranges`（presets-extras） |
| 自定义 ECharts（白名单 + `dataFrom` 绑定） | `a custom echarts option is merged, bound through dataFrom and whitelisted`（presets-extras） |
| 动态 markdown 模板 | `a markdown card gets bindings for metric keys and source field names`（features） |
| 热力图（colorScale/min/max） | `a heatmap keeps its configured colour scale on the visual map`（presets-extras）、`heatmap and table cards keep column metadata in the view`（features） |
| 复合图（panels、共享 x 轴/联动指针） | `a composite card exposes per-panel data and mirrors its first panel`（features）、`a composite option builds one grid per panel and links the axis pointer`（presets-extras） |
| 2000 桶上限 | `runQuery keeps a 675-point series and caps buckets at 2000`（features） |
| 降采样（auto/lttb/minmax、points） | `lttbIndices keeps both ends of a long series and stays sorted`、`minmaxIndices keeps spikes and both ends`、`downsampleResult keeps the first and last bucket in x-axis order`、`downsampleResult unions kept buckets across split series`（features） |
| 卡片控件（tabs/chips/toggle/select、optionsFrom distinct） | `buildView applies dashboard filters and card control values`、`controls with optionsFrom distinct get sorted and capped options`（features） |
| 看板筛选 / actions / brush | `resolveFilterVariables substitutes $dashboardFilter placeholders for every operator shape`、`resolveFilterVariables drops a filter whose variable has no dashboard value`、`card configs and tool results survive a JSON round-trip`（features） |
| colorMap / groups / `dashboard_update` | `dashboard_update sets and clears colorMap and groups`（features）、`colorMap paints matching series and pie slices with the same colour`（presets-extras） |
| 600s 脚本超时上限 | `data-source limits clamp the timeout to 600 seconds`（features） |
| 规范化告警 / 上限截断 | `public tools return normalisation warnings for invalid card config`、`tools warn when a card exceeds a documented cap`、`card_edit reports normalisation warnings for a patched card`（features） |
| KPI 大数字颜色（`colorMap` 映射 `sign`/`auto`/颜色 token） | `sign rule colours positive values with the up token` 等 6 例（kpi-value-color） |
| 堆叠柱（`stack: true` / `"percent"`，含 hbar） | `stack true stacks every series and percent normalises each category to 100`、`hbar percent stack normalises the value axis, not the category axis`（presets-extras） |
| first/last/collect 的系列名与后缀 | `first, last and collect metrics get their own labels and suffixes`（presets-extras） |

复现：

```bash
npm test          # node --test test/*.test.js
```

## 2. 端到端复现（示例看板）

`node scripts/seed-demo.mjs` 走真实的 store / refresh / query / tools 路径，用 `sample/` 里的数据建 5 块示例看板（2 块基础 + 3 块 v0.2 特性展示）。随后 `npm run preview` 起 harness（或直接打开 `harness/page.html`）。`?board=N` 是 dashboards 数组下标（0 基）；干净的 `DSH_HOME` 下种子顺序为 0 内存现货价、1 渠道结构、2 行业动量观察、3 领导股清单、4 ETF 双动量：

| 看板 | 覆盖 |
|---|---|
| `?board=2` 行业动量观察 | RRG 四象限与拖尾、30 日 Rank 热力图、表格条件格式、自定义 echarts（markArea/markLine 透传）、100% 堆叠柱、点击行业联动、`groups` 分节 |
| `?board=3` 领导股清单 | 按板块行分组、行内 sparkline、可编辑备注列、卡片 tabs 控件、固定 `colorMap` |
| `?board=4` ETF 双动量 | 复合图（净值 + 回撤）、`downsample: "auto"`、brush 区间联动、675 点不抽样对照 |

断言（截图或肉眼核对）：

- RRG：四角有「领涨/转弱/落后/转强」标签，点有名称标签与浅色拖尾，坐标范围固定在 `xRange`/`yRange`；
- 热力图：右侧有 visualMap 色带，格子颜色随 Rank 变化，悬停显示「日期 · 行业 + 值」；
- 自定义 ECharts：Rank 走势卡有 markArea 背景带与 markLine 参考线，数据来自 `dataFrom`，白名单外的 option 字段会在 warnings 里点名；
- 表格：1D% 正绿负红、Rank 高亮 chip、回撤圆点、命中行整行高亮、板块分组标题带条数、sparkline 有折线、备注可输入且刷新后仍在（localStorage）；
- 复合图：上下两块共享 x 轴，tooltip 竖向指针联动；
- 控件：点「只看板块」后本卡立即按选中值重查；`defaultValue` 初始选中；
- 联动：点表格任意一行 → 顶部出现「板块 / 值」筛选 chip，右侧柱状图只显示该板块；再点同值或点 chip 的 × 取消；
- brush：在日线卡上拖选区间 → 顶部出现「区间 / from ~ to」chip，下游「区间超额」卡按 `between` 过滤；
- 降采样：`?board=4` 的 675 点卡不抽样仍能画出完整序列，`downsample: "auto"` 卡点数明显减少但保留首尾与极值；被截断的卡右上角有「已截断」角标，`hideTruncated: true` 可隐藏。

### 交互 wiring 自动化（`npm run e2e`）

`scripts/e2e-harness.mjs` 用本机 Chrome/Edge 通过 CDP 驱动 harness 里的真实 bundle，断言面板自己负责的交互接线（输出 `ok`/`FAIL` 行，全部通过时退出码 0）：

```
npm run e2e
```

覆盖：表格行点击写入「板块」筛选 → 筛选 chip 渲染 → 下一次轮询的请求体里带着该筛选；控件 chip 点击后变选中并把值发给宿主；柱状图点击写入「板块」筛选；「清除全部」移除筛选 chip；ETF 看板上 brush 拖选写入「区间」筛选、区间值随请求发送、被筛卡片重渲染、「清除选区」清掉筛选；最后断言 bundle 没有 console error。

## 3. 发布产物

`npm run verify:bundle`：按宿主契约（`window.__ModuleLoader__.load({id, factory})`）加载 `lib/client.js`，断言 loader 条目、factory 形状、`sidebar.panellist` 与 `main` 两个槽位注册、面板挂载并渲染卡片。取证命令是 `npm run build && npm run verify:bundle`——v0.2 客户端改动合入前必须重新构建，确认产物与源码同步（工作树里的 `lib/client.js` 已更新，但以该命令的输出为准）。

## 4. 工具契约

`dashboard_help` 返回完整 JSON：13 种图型、9 种聚合、14 种 filter op、4 种数据源，以及表格（cellStyle/rowStyle/rowGroupField/columns/columnWidth/editableColumns）、散点 RRG、markdown 模板、复合图、echarts 白名单、控件/动作/brush、`colorMap`/`groups` 字段；limits 为 2000 桶、600s 脚本超时。`dashboard_list` 返回每块板的 `colorMap`/`groups` 与卡片 `id/title/viz`。新增 `dashboard_update` 可改 `title`/`description`/`colorMap`/`groups`（传 `{}` / `[]` 清除）。所有工具仍 render 完整结果 JSON（见 M1 第 6 节）；归一化告警（字段被丢弃/被截断/枚举非法）与 `diagnose` 告警合并成 `warnings` 返回，`card_edit` 路径同样会重新检查。

## 5. 升级中修掉的问题

v0.2 文档化契约与实现已经对齐，没有遗留的用户可见差异。升级过程中发现并修复、且有回归覆盖的点：

1. **`stack: "percent"` 在工具归一化里被丢弃**：normalizer 现在放行 `'percent'`（`true` 仍是普通堆叠）；`hbar + percent` 的 100% 上限与 `%` formatter 落在数值轴。回归：`stack true stacks every series and percent normalises each category to 100`、`hbar percent stack normalises the value axis, not the category axis`。
2. **`chart-types.js` 的 Bar 文案**把 `stack=true` 描述成 100% 堆叠，与实现不符 → 改成 `true` 堆叠 / `"percent"` 归一化到 100%。
3. **表格 `columns[].type` 的 `chip`/`dot`/`progress`** 只被 normalizer 接受、实际渲染成文本 → `table.jsx` 补齐三种列类型（`cellStyle` 规则同时存在时以规则为准）。
4. **百分比列的阈值**按原始小数比较（`-15%` 被当成 -0.15）→ 改为按列显示单位比较：`format` 带 `%` 时 `lte: -15` 就是 -15%。
5. **工具只在 `diagnose` 层报问题**，normalizer 静默丢弃/截断配置 → 归一化 notes 与 `diagnose` 告警合并进 `warnings`（回归：`public tools return normalisation warnings for invalid card config`、`tools warn when a card exceeds a documented cap`、`card_edit reports normalisation warnings for a patched card`）。

内部残留（不影响已文档化契约）见 `docs/DESIGN.md` 的「已知差异」：`quadrants.labels` 只认四角 key；复合面板只保留 `height`/`viz`/`query`/`showXAxisLabel`（面板级 `title`/`text` 不在契约内）；未文档化的 `query.colorField` 已从 scatter preset 移除。

## 6. 未覆盖

- **真机桌面端**：v0.2 视觉证据来自 harness 无头渲染，尚未在桌面 DSH 里逐项点击。
- **浏览器 localStorage 备注跨刷新**：逻辑在 `table.jsx`，Node 侧无 DOM，未做浏览器自动化。
- **真模型从零创建 v0.2 卡片**：工具契约由测试覆盖，但没有让真模型在真会话里完整走一遍"条件格式 + 控件 + 联动 + brush"。

---

# v0.3 验收记录

时间：2026-12-02 · 工作树 v0.3 升级（0.3.0，未发版） · node:test（无浏览器、无网络）+ CDP e2e

本节记录 v0.3 新增能力的断言与取证方式；上面的 M1 / v0.2 记录保持原样。命令均在仓库根目录执行。

## 1. 自动化测试

`npm test` → **# tests 109 / # pass 109 / # fail 0**（原有 78 + v0.3 新增 31：`test/v03-features.test.js` 25 例 + `test/kpi-value-color.test.js` 6 例）。新增用例与能力对应：

| 能力 | 测试用例（`test/v03-features.test.js`） |
|---|---|
| 图型目录：funnel / gauge / treemap / radar / pivot | `the v0.3 chart catalogue adds funnel, gauge, treemap, radar and pivot` |
| `dashboard_help` 契约（新查询字段 / openUrl / 新图型 / 看板筛选 / pivot） | `dashboard_help documents the v0.3 query fields, openUrl actions and new charts`、`dashboard_help exposes the dashboard filter widgets and pivot contract` |
| `totals` / `rowNumbers` / `valueFormat` 归一化 | `table totals, row numbers and valueFormat normalise to their documented shape` |
| KPI `trend`（true/对象、bucket 与 points 夹取） | `kpi trend accepts true or an options object and clamps its controls` |
| gauge `min`/`max`/`thresholds` | `gauge bounds and thresholds are normalised before they are stored` |
| 下钻 URL 白名单（含 `//host` 拒绝） | `actions keep http, mailto and root-relative drill-through URLs and drop the rest`、`openUrl drops protocol-relative URLs but keeps http(s), mailto and /local paths` |
| 看板筛选归一化、默认值、非法/重复/未知字段告警 | `dashboard filters normalise defaults and warn about invalid, duplicate and unknown entries` |
| `dashboard_update` 整组替换 / `[]` 清空 / 非数组保护 | `dashboard_update replaces the filter list wholesale and [] clears it`、`dashboard_update keeps existing filters when filters is not an array` |
| distinct 候选值（无卡片也补、排序、上限 50） | `declared filters need no card and expose sorted distinct options capped at 50` |
| view 层合计（聚合感知）与行号 | `a table with query.totals gets data.totals while rowNumbers stays in the query`、`table totals are aggregate-aware for every aggregation` |
| KPI 趋势取样、响应筛选、无时间列时省略 | `a kpi trend samples the inferred time field and obeys dashboard filters`、`a kpi trend without a time column is omitted from the view` |
| pivot 数据仍来自 runQuery（2 维 1 指标） | `a pivot card data still comes from runQuery with two dimensions and one metric` |
| 区间筛选：标量 → between、date 筛选端到端 | `resolveFilterVariables expands a scalar dashboard value into a between range`、`a dashboard date filter drives a between card filter end to end` |
| 新图型预设 | `the funnel preset sorts stages by their measure`、`the gauge preset honours min, max and threshold colours on its axis line`、`the treemap preset keeps only positive tile values`、`the radar preset turns the dimension into axes and metrics into series` |
| pivot 不走 ECharts、`valueFormat` 改 tooltip | `the pivot card is rendered by the table renderer, not an ECharts option`、`query.valueFormat rewires the ECharts tooltip value formatter` |

复现：

```bash
npm test          # node --test test/*.test.js
```

## 2. 示例看板与截图（`?board=5`）

`node scripts/seed-demo.mjs` 现在建 **6 块**示例看板；干净 `DSH_HOME` 下的种子顺序为 0 内存现货价、1 渠道结构、2 行业动量观察、3 领导股清单、4 ETF 双动量、**5 运营漏斗**：

| 看板 | 覆盖 |
|---|---|
| `?board=5` 运营漏斗 | 看板级筛选控件（渠道 select / 阶段 multi / 日期 date-range）、漏斗、仪表盘（`min`/`max`/`thresholds`）、KPI 环比 + sparkline、透视表（行列合计 + `valueFormat`）、矩形树图、雷达图、`totals` + `rowNumbers` 明细、`groups` 分节 |

截图：`docs/images/panel-ops.png`（harness 无头渲染，1600×1550）。核对点：

- 顶部有「筛选 / 渠道 / 阶段 / 日期 / 清除筛选」，渠道默认「线上直营」，阶段是「全部」的多选；
- 漏斗按用户数递减，仪表盘有 `0–120` 刻度与 60/90/105 分段配色，指针落在完成度；
- KPI「收入」下方有 ▲ + 百分比与 sparkline；
- 透视表有行合计列与底部「合计」行；明细表带 `#` 行号。

## 3. 交互 wiring 自动化（`npm run e2e`）

`scripts/e2e-harness.mjs` 用本机 Chrome/Edge 通过 CDP 驱动 harness 里的真实 bundle（输出 `ok`/`FAIL`，全部通过时退出码 0，末行 `all interaction checks passed`）。v0.2 已有断言（表格行点击/图表点击写入筛选、控件重查、brush、清除）保留，v0.3 新增：

- **看板筛选控件**：渲染 ≥2 个 `.bid-widget`；默认值「线上直营」生效；select 改成「电商平台」后值出现在下一次 `/state` 请求体；multi 下拉展开并勾选后值随请求发送；date-range 起止日期改值后随请求发送；声明式控件不会退化成临时筛选 chip；「清除筛选」按钮存在且点击后控件值被清空（第一个声明式 select 回到「全部」，不会跳回默认值）；
- **透视表 / 表格**：`.bid-pivot` 有数据行、`tfoot` 合计格与「合计」文本；明细表渲染 `.bid-row-number`；
- **导出**：卡片工具栏出现 CSV/PNG 按钮；点击 CSV 真的下载出文件且内容含「渠道」；点击 PNG 下载出以 PNG 签名开头的真实文件（由 SVG 画布栅格化）；
- **KPI**：`.bid-kpi-delta` 出现；`.bid-card-tools` ≥2；
- **持久化**：`localStorage['bid-interactions:v1']` 里有「电商平台」；`Page.navigate` 重载 `?board=5` 后 select 仍为「电商平台」；
- **全屏**：头部 `.bid-actions .bid-btn` ≥2（全屏 + 立即刷新）；
- 全程无 console error。

本轮实际复跑（2026-12-02，工作树）：

```
npm run e2e
ok   ops: declared dashboard filter widgets render
...
ok   ops: reset-filters button exists
ok   ops: reset clears widget values
ok   ops: fullscreen button exists next to refresh
ok   no console errors from the bundle

all interaction checks passed        # 共 41 项断言，退出码 0
```

复现：`npm run e2e`（需要本机 Chrome 或 Edge；脚本自己起 `serve-harness.mjs` 与 headless 浏览器，不写仓库文件）。

## 4. 发布产物

`npm run verify:bundle`：按宿主契约加载 `lib/client.js`，断言 loader 条目、factory 形状、`sidebar.panellist` 与 `main` 两个槽位注册、面板挂载并渲染卡片。本轮工作树复跑（15:39 构建的 `lib/client.js`）：

```
ok  loader entry "dsh-bi-dashboard"
ok  factory -> { name, inject: ["slots"], apply }
ok  apply() returned without throwing
ok  register main key=dsh-bi-dashboard
ok  register sidebar.panellist id=dsh-bi-dashboard
ok  row label "数据看板" order=50
ok  panel key "dsh-bi-dashboard"
ok  panel mounted

cards: 4  tabs: 6
```

v0.3 客户端改动合入前必须重新构建（`npm run build`），确认产物与源码同步；上面的输出就是构建产物本身跑通的证据。

## 5. 工具契约

图型目录从 v0.2 的 13 种增至 **18 种**（新增 `funnel` / `gauge` / `treemap` / `radar` / `pivot`）。`dashboard_help` 现在额外返回：

- `dashboards.filters`：`id`/`label`/`field`/`type`/`optionsFrom`/`op`/`defaultValue`/`required`，以及用 `query.filter` 的 `"$dashboardFilter.<id>"` 读取；
- `dashboards.pivot`：两个维度（行/列）、一个指标、合计默认显示（`totals: false` 关闭）、`valueFormat`；
- `query.totals` / `rowNumbers` / `valueFormat` / `trend` / `min` / `max` / `thresholds` 的说明（合计为聚合感知：sum/count 求和、avg 平均、min/max 极值、first/last/distinct/collect 不合计）；
- `actions` 示例含 `openUrl`。

`dashboard_create` 与 `dashboard_update` 都接受顶层 `filters`；`dashboard_update` 传 `[]` 清空，传非数组或整组无有效项时保留现有筛选并给 warning。`dashboard_list` 返回每块板的 `filters`。

## 6. v0.3 升级中修掉的问题

1. **pivot 的 `totals: false` 被 normalizer 丢弃**：normalizer 只放行 `true`，导致合计永远显示 → 仅对 `viz: "pivot"` 保留 `false`。
2. **`openUrl` 曾放行协议相对地址**：`/` 开头即可通过，`//evil.example` 实际指向外站 → 白名单改成 `\/(?!\/)`，`//host` 被拒。
3. **table 合计曾一律求和**：`avg` 列被错加总 → 改为按指标聚合方式计算（sum/count 求和、avg 平均、min/max 极值、first/last/distinct/collect 不合计）。
4. **`dashboard_update` 传坏 `filters` 会静默清空**：现在非数组/无有效项时保留现有筛选并给 warning，只有 `[]` 明确清空。
5. **清除筛选后第一个控件跳回默认值（真机复验发现）**：`resetDashboard` 删除筛选键后，默认值播种逻辑把它重新设回 `defaultValue`，表现为「从全部随机跳到某个选项」→ 现在清除时给声明式控件写显式 `null`（服务端等价于无筛选，且默认值播种只认「键不存在」），控件稳定回到「全部」；e2e 增加 `reset returns declared filters to 全部` 断言。

## 7. 未覆盖

- **真机桌面端**：v0.3 发布时视觉与交互证据来自 harness（无头 Chrome）+ e2e，尚未在桌面 DSH 里逐项点击。→ **已由第 8 节覆盖**。
- **下载在 Electron 内的行为**：发布时 CSV/PNG 下载只在 headless Chrome 断言过。→ **已由第 8 节覆盖**。
- **真模型从零创建 v0.3 卡片**：发布时工具契约由测试覆盖，但没有让真模型在真会话里完整走一遍。→ **已由第 8 节覆盖**。
- **跨窗口/跨设备**：localStorage 只在同一浏览器同一页面上下文生效；多窗口同步与可分享书签未实现，也未验收。

## 8. 真机复验（2026-12-02，DSH Desktop / Electron）

重启 DSH 桌面端后，对第 7 节列出的三项未覆盖内容做了一次真机复验。环境：桌面端（Electron，暗色主题），宿主 v0.3，`/api/bi-dashboard/diag` 返回 `bundle: true` 且 `probe.panelAt` 有值（客户端 bundle 已执行、面板已挂载）。

### 8.1 真模型工具链（本会话直接调用插件工具，非 mock）

- `dashboard_create` 建临时板「自检：v0.3 真机验证」：1 个 file 数据源（`sample/ops-board.json`，480 行）、3 个看板筛选（渠道 select / 阶段 multi / 日期 date-range）、8 张卡（funnel、gauge、KPI trend、pivot、treemap、radar、table `totals`+`rowNumbers`、markdown 模板）。工具返回 `ok:true`、`warnings:[]`、`filterWarnings:[]`。
- `dashboard_open` 后左栏面板出现第二个 tab；`card_add` 追加一张带 `controls` 的 bar 卡，返回 `warnings:[]`。
- 这同时覆盖「真模型从零创建 v0.3 卡片」：配置由模型生成、经真实工具校验与持久化。

### 8.2 真机 UI

- 面板暗色主题渲染正常；筛选条显示「渠道 select（默认 线上直营）/ 阶段 multi / 日期 date-range / 清除筛选」；分组标题、漏斗、仪表盘、KPI 环比 + sparkline、透视表（行/列合计）、treemap、radar、动态 markdown、表格行号均可见。
- 将「渠道」从「线上直营」切到「全部」后，依赖 `$dashboardFilter.渠道` 的卡片立即重算：透视表从 1 行变 4 行、treemap/radar 出现全部渠道、KPI 从 94,618,272 变为 296,795,950（▲3.1%）。
- 表格底部有「合计」行、首列有 `#` 行号；悬停卡片出现 CSV / PNG 工具按钮。
- 截图：`docs/images/panel-desktop.png`（1920×1080，真机暗色）。

### 8.3 真机下载（Electron 原生「另存为」）

- **PNG**：点雷达卡 PNG → 弹出 Electron 原生另存为对话框（文件名 `渠道评分对比.png`，类型 PNG Image）→ 保存后文件 90,777 字节、PNG 签名正确、1364×672（2x 栅格化）。
- **CSV**：点明细卡 CSV → 保存后 571 字节、UTF-8 BOM、首行 `渠道,阶段,用户数,收入`。
- 结论：桌面端是原生保存对话框（用户选择目录），不是静默下载；内容与 harness 下载一致。

### 8.4 真宿主 API（不是 fixture/mock）

- `POST /state` 带 `filters: { 渠道: "电商平台", 阶段: ["曝光"] }`：pivot 只剩 1 行 `{电商平台, 曝光, 417022}`；table `totals = { sum_用户数: 417022, sum_收入: 40034112 }`；markdown bindings 更新；funnel 只剩「曝光」。
- `POST /state` 带 `controls: { <cardId>: { channelOnly: "海外" } }`：控件卡 rows 从 4 个渠道变为 1 个（海外 / 200073）；不带 controls 时 4 行。
- Electron 的 `Local Storage/leveldb` 中已写入 `bid-interactions:v1`，含该看板的筛选键值（渠道为显式 `null`，表示用户选了「全部」），证明真机持久化写路径；刷新后的读取路径由 e2e 的 reload 用例覆盖。

### 8.5 真机复验发现并修复的问题

- **清除筛选后第一个筛选控件被默认值回填**：点「清除筛选」后 `渠道` 会从「全部」跳回 `defaultValue`（线上直营），看起来像随机选中了某个选项。根因是 `resetDashboard` 删除筛选键后，默认值播种逻辑在下一个 view 又把它补回。修复：清除时对声明式控件写显式 `null`（服务端按无筛选处理，且默认值只在键不存在时播种），控件稳定回到「全部」；`npm run e2e` 新增 `reset returns declared filters to 全部` 回归断言。修复后用 `Ctrl+Shift+R` 重载真机 bundle 复验：渠道保持「全部」、清除按钮在无有效筛选时隐藏。

### 8.6 本轮未做

- 全屏按钮的实际切换：桌面控制权被用户收回，未继续点击；按钮已在真机渲染（`全屏`）。
- 真机页面刷新后的读取：`Ctrl+R` 前用户接管桌面，未执行；e2e 已覆盖 reload 读取路径。
- 临时自检板「自检：v0.3 真机验证」保留在桌面 DSH 中供查看，可随时删除（或让 agent 删除）。

## 9. 删除看板的两问确认（2026-12-03）

问题：删掉一块看板后，它的数据源可能还在按计划跑采集脚本、快照也继续留在磁盘上；用户从面板上看不到任何东西，但后台一直在更新、数据一直冗余。反过来，直接连数据一起删又可能误删用户还想留的历史。

做法：`dashboard_delete` 在删除**独占数据源**的看板前，先判断"有没有自动更新"和"有没有已存数据"两个决策是否真的存在，再通过宿主的 user-questions seam 向用户提问：

1. **要不要停掉自动更新？**（停掉 / 继续更新）
2. **要不要删掉已存的历史数据？**（删掉 / 保留）

- 两个都选「删」→ 数据源、定时任务、快照整份清掉（与旧行为一致）。
- 停更新 + 留数据 → 看板删掉，数据源标记为 `paused`（定义与刷新周期保留），快照保留，之后可以整份清理。
- 留更新 + 留数据 → 看板删掉，数据源继续自动更新，出现在 `dashboard_list.detachedSources`。
- 留更新 + 删数据 → 快照立即清空，下次定时刷新重新写入（工具会说明这一点）。
- 数据源被别的看板共用 → 只删这块板，数据源、更新和数据都不动；显式要求"停更新/删数据"会被拒绝并提示先处理其它看板。
- 用户已经明确时，agent 传 `stopRefresh` 和 `deleteData` 两个布尔值跳过弹窗；只传一个会被拒绝，避免猜错。
- 宿主没有用户界面（headless、子代理）时，工具**不删除任何东西**，返回 `needsDecision` + 现成的提问文本 + `askUserQuestion.questions`，由模型在对话里问清楚再带参数重调。
- 删板时选择保留的数据源进入 `detachedSources`，可以用 `dashboard_delete({ dataSourceId })` 整份清理；有看板在用的数据源拒绝这条清理路径。

并发保护：刷新如果正好在采集，删除时先给数据源打 tombstone（`store.retireSource`），在途刷新不会把快照目录写回来；`dashboard_list` 与删除提示里的行数/体积来自 `store.snapshotInfo`。

证据（本机）：

- `node test/deletion.test.js`：提问文案、选项映射、自由文本兜底、跳过问题不当成许可、行数/体积格式化。
- `node test/integration.test.js`：新增断言覆盖「先问不删」「没有更新也没有数据时直接清理」「停更留数据后可清理」「继续更新保留计划」「共用数据源拒绝并保留」「工具内弹窗按答案执行」「取消不删」「只传一个参数被拒」。
- 未做：真机弹窗点击复验（宿主代码改动需要重启 DSH 才会加载；本轮的 UI 行为由 user-questions seam 的接口契约与 mock 覆盖）。
