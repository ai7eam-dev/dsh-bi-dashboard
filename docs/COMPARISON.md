# 与主流开源 BI 的看板能力对比（v0.3）

调研时间：2026-12-02。目标：找出 dsh-bi-dashboard 相对「轻量开源 BI」的看板能力差距，并决定哪些值得补、哪些是刻意不做。

## 1. 对比对象与选择口径

「轻量」按三个维度取：单机/单进程即可跑、不需要数仓或建模平台、看板是核心界面（而不是纯图表库/纯 SQL 编辑器）。同时参考社区规模与活跃度。

| 项目 | 形态 | 为什么拿它对比 | 来源 |
|---|---|---|---|
| **Metabase** | Java 服务 + 浏览器 | 开源 BI 的事实标准；仪表盘交互（滤镜/点击/钻取/订阅）最完整，是最好的「功能全集」参照 | [dashboard intro](https://www.metabase.com/docs/latest/dashboards/introduction)、[filters](https://www.metabase.com/docs/latest/dashboards/filters)、[interactivity](https://www.metabase.com/docs/latest/dashboards/interactive)、[export](https://www.metabase.com/docs/latest/questions/exporting-results) |
| **Rill** | Go 单二进制 + DuckDB/ClickHouse | 本地优先、agent-first、BI-as-code；和本插件定位最接近 | [GitHub](https://github.com/rilldata/rill)、[Dashboards](https://docs.rilldata.com/guide/dashboards/) |
| **Lightdash** | Node 服务 + dbt 语义层 | 看板交互（筛选、date zoom、参数、cross-filter、下钻）设计现代 | [Interacting with dashboards](https://docs.lightdash.com/explore/dashboards/interact) |
| **Evidence** | 静态站点（Markdown+SQL） | 「代码即看板」；输入控件、数值格式化、定时报告值得借鉴 | [Components](https://docs.evidence.dev/components/dropdown)、[Queries/inputs](https://docs.evidence.dev/core-concepts/queries) |
| **Redash** | Python 服务 + 浏览器 | 轻量 SQL-first BI 的代表；参数、定时刷新、告警、分享 | [GitHub README](https://github.com/getredash/redash) |
| **Apache Superset** | Python 服务 | 功能最全的开源 BI（不加限定词时的一般答案）；用来看「重度工具」的边界 | [GitHub README](https://github.com/apache/superset) |
| **Perspective** | WASM 组件/应用 | 高性能透视表 + 图表组件，验证「透视表/交叉表」的刚需 | [GitHub README](https://github.com/finos/perspective) |
| **SQLPad** | Node 单服务 | 极轻的 SQL 查询 + 简单图表；验证「不做资产管理的下限」 | [GitHub README](https://github.com/rickbergfalk/sqlpad) |
| **DataRoom** | Java + Vue 大屏设计器 | 国内轻量大屏/仪表板，重拖拽布局与组件库；观察「设计器」路线 | [GitHub README](https://github.com/gcpaas/dataroom) |

## 2. 能力矩阵

图例：✅ 原生支持；🟡 部分/需插件或 SQL；— 不适用。

| 能力 | Metabase | Rill | Lightdash | Evidence | Redash | Superset | Perspective | 本插件 v0.3 |
|---|---|---|---|---|---|---|---|---|
| 免写 SQL 建图 | ✅ | ✅ | ✅（语义层） | 🟡（SQL + 组件） | —（SQL-first） | ✅ | 🟡 | ✅（agent 代写） |
| 图表类型数量 | 20+ | 10+ | 10+ | 15+ | 12+ | **40+** | 15+ | **18** |
| 透视表 / 交叉表 | ✅ | ✅ | 🟡（表格分组） | 🟡 | 🟡 | ✅ | ✅ | ✅ |
| 表格条件格式 | ✅ | 🟡 | 🟡 | 🟡（组件） | 🟡 | ✅ | ✅ | ✅（已有） |
| 表格合计 / 行号 | ✅ | ✅ | ✅ | 🟡 | 🟡 | ✅ | ✅ | ✅ |
| 看板级筛选控件 | ✅（date/text/number/boolean，可默认/必填/联动） | ✅（filters & comparisons） | ✅（filter/date zoom/参数） | ✅（inputs/variables） | ✅（query 参数 → 控件） | ✅ | —（组件） | ✅（select/multi/date/date-range） |
| 卡片内控件 | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅（已有） |
| 点击联动 / cross-filter | ✅ | ✅ | ✅ | 🟡（query 参数） | 🟡 | ✅ | ✅ | ✅（已有） |
| 下钻 / 自定义跳转 | ✅（drill-through、自定义目标、URL 传参） | ✅（TDD/drill） | ✅（drill into rows） | 🟡 | 🟡 | ✅ | 🟡 | ✅（actions.set + actions.openUrl 模板） |
| 区间 brush | 🟡（时间筛选） | ✅（time series filter） | 🟡 | 🟡 | 🟡 | ✅ | 🟡 | ✅（已有） |
| 导出 CSV / PNG / PDF | ✅ | ✅ | ✅ | ✅（static/print） | ✅ | ✅ | 🟡 | ✅（CSV/PNG；无 PDF） |
| 定时刷新 | ✅ | ✅ | ✅ | ✅（scheduled reports） | ✅ | ✅ | — | ✅（已有，宿主调度） |
| 阈值告警 / 订阅 | ✅ | ✅ | 🟡 | ✅ | ✅ | ✅（reports） | — | ❌（见 §4，延后） |
| 分享链接 / 嵌入 | ✅ | ✅（public URL/bookmark） | ✅ | ✅（static/embed） | ✅ | ✅ | ✅（组件） | ❌（本地桌面定位） |
| 看板内分节 / tab | ✅（tabs + sections） | 🟡 | ✅ | ✅（pages/layouts） | 🟡 | ✅ | — | ✅（groups；无 tab） |
| 记住筛选状态 / 书签 | ✅ | ✅（bookmarks） | 🟡 | 🟡 | ✅（URL） | ✅ | — | ✅（localStorage；无书签管理） |
| 全屏 / 展示模式 | ✅ | 🟡 | 🟡 | 🟡 | 🟡 | ✅ | — | ✅ |
| KPI 趋势 / 环比 | ✅ | ✅（time comparisons） | ✅ | ✅ | 🟡 | ✅ | — | ✅（trend + 环比 + sparkline） |
| 数值格式（货币/百分比/小数） | ✅ | ✅ | ✅ | ✅（value formatting） | ✅ | ✅ | ✅ | ✅（query.valueFormat，KPI/tooltip/pivot/表格） |
| 语义层 / 指标定义 | ✅（models/metrics） | ✅ | ✅（dbt） | 🟡 | — | 🟡 | — | ❌（数据源 + query 即语义；刻意不做） |
| 多用户 / 权限 / RLS | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | — | ❌（单用户本地） |
| 拖拽布局设计器 | ✅ | 🟡（canvas） | ✅ | 🟡 | ✅ | ✅ | ✅ | ❌（agent 写 layout；刻意不做） |
| 通用 SQL 编辑器 | ✅ | ✅ | ✅ | ✅（SQL 文件） | ✅ | ✅（SQL Lab） | — | ❌（agent 是查询界面） |
| Agent / MCP 能力 | 🟡（Metabot/MCP） | ✅（MCP/agent-first） | 🟡 | ✅（agent） | — | 🟡 | — | ✅（核心差异：agent 建板 + 内嵌 skill） |

## 3. 差距结论（按「主流程度 × 实现成本」排序）

**补齐（v0.3 已实现并验证）：**

1. **看板级筛选控件**（Metabase/Rill/Lightdash/Evidence/Redash 全有）：声明式 `dashboard.filters`，支持 select / multi / date / date-range，候选值可从数据 distinct，默认值/必填，渲染为顶部控件，值统一走 `$dashboardFilter.<id>`。
2. **导出**（Metabase/Rill/Redash/Superset 全有）：图表 PNG、表格/透视表 CSV，卡片右上角一键下载。
3. **透视表**（Metabase/Rill/Perspective）：`viz:"pivot"`，行维 × 列维 × 指标，带行/列合计。
4. **表格合计与行号**：`query.totals` / `query.rowNumbers`。
5. **KPI 趋势/环比**：`query.trend` 自动按时间桶取样，卡片显示末值 + 环比箭头 + sparkline。
6. **数值格式**：`query.valueFormat`（如 `+0.00%`、`comma`）作用于 KPI / 图表 tooltip / 透视表。
7. **更多内建图型**：funnel、gauge、treemap、radar（Metabase/Superset/Rill 常见，避免每次都用 echarts 透传）。
8. **本地记忆 + 全屏**：筛选/控件状态写入 localStorage（Metabase 记住上次筛选、Rill bookmarks 的轻量等价物），加清除与全屏按钮。
9. **下钻 URL**：`actions[].openUrl` 支持 `{{…}}` 模板（Metabase custom destination 的轻量等价物）。
10. **验证**：`npm test`（单元/集成/预设）、`npm run e2e`（筛选控件改值 → 请求 → 刷新保留 → 清除、透视表、合计/行号、CSV/PNG 真下载、KPI 环比、全屏按钮）、`npm run preview` 截图。

**刻意不做（并说明为什么）：**

- **告警/订阅**：需要宿主通知/邮件/定时唤起通道。当前插件已有「刷新失败标红 + 调度失败退避 + 面板可见状态」，但阈值告警要等 DSH 的通知服务或 schedule 能力成熟；强行做会变成半成品。
- **分享链接/嵌入**：本插件运行在 DSH 桌面端左栏，是单用户本地面板；没有公网服务与权限体系，分享/嵌入天然不匹配。
- **多用户/RLS/审计**：同上，单用户本地定位。
- **拖拽布局设计器**：本插件的分工是「agent 写 layout，人只读」，拖拽 UI 与 agent 生成会形成两套真相；如果以后要，应作为独立编辑模式。
- **通用 SQL 编辑器**：agent + `sqlite` 数据源已经覆盖「临时查数」；在桌面面板里做 SQL IDE 收益低。
- **语义层**：数据源 + query 就是本插件的语义层；引 dbt/metrics 模型会把轻量路线做重。

## 4. 参考实现细节（用于对齐行为）

- Metabase 的筛选控件可挂在整块看板/标题/单卡三级，支持日期、文本、ID、数字、布尔；支持默认值、必填、联动（linked filters）、关闭 auto-apply。本插件先做 dashboard 级 + 默认值/必填，不做 linked filters。
- Metabase「记住上次筛选值」是 per-dashboard per-user 的本地状态；本插件用 localStorage 实现同等效果，并提供「清除」。
- Rill 的 pivot/TDD 证明「时间 × 维度 × 指标」交叉表是日常分析刚需；本插件 pivot 采用行/列双维度 + 单指标 + 合计，不做拖拽 pivot 设计器。
- Metabase 导出支持 CSV/XLSX/JSON/PNG/PDF 与 pivot 的两种导出；本插件只做 CSV（表格/透视）+ PNG（图表），够本地使用。
- Evidence 的 value formatting 与 input 组件说明「显示格式」和「输入控件」应解耦；本插件用 `query.valueFormat` 做轻量版。
- Lightdash 的 date zoom/参数控件说明「看板级时间粒度切换」很常用；本插件用 `dashboard.filters[].type:"date-range"` + 卡片的 `timeBucket` 组合覆盖 80% 场景，粒度切换留给卡片控件。

## 5. 验收方式

- `npm test`：schema 归一化、筛选占位符、pivot 预置、导出/格式纯函数、KPI trend、新图型 option。
- `npm run e2e`：看板筛选控件改值 → 请求带值；刷新页面后筛选保留；清除恢复；导出按钮存在；全屏按钮存在。
- `npm run preview`：示例看板肉眼核对（见 `docs/ACCEPTANCE.md` v0.3 节）。
