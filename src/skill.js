// The embedded skill: strategy the agent loads on demand. The tool
// descriptions carry the mechanics; this carries the judgement — when to build a
// dashboard at all, which chart to pick, and how to make the data refresh by
// itself tomorrow.

export const SKILL_NAME = 'dashboard'

export const SKILL_DESCRIPTION =
  '把用户觉得有价值的数据做成每天自动更新的看板：选图型、配数据源、建卡片。当用户说"做成看板/仪表盘/盯一下这个数据/每天给我看"，或问某个看板为什么没更新时使用。'

export const SKILL_CONTENT = `# 数据看板（BI dashboard）

把"一次性的数据发现"变成"每天自动更新的看板"。用户会在普通对话里提出需求，你负责把整条链路建好：数据怎么来、多久刷新一次、画成什么图。

## 一、先读契约

每次任务开头调用一次 \`dashboard_help\`。它返回当前的图型清单、查询字段、数据源类型和上限。
**不要凭记忆写 viz 或 agg 名字**，清单随版本变化。

## 二、判断取数方式（这是最关键的一步）

先问自己：**明天这个时候，这个数据还能自动拿到吗？**

| 现状 | 选什么 | 备注 |
|---|---|---|
| 数据已经在本地文件里（CSV/TSV/JSON） | \`kind: 'file'\` + \`retention: 'replace'\` | 文件被别人更新时看板才会变；如果是有人每天导出的，够用 |
| 有稳定的 HTTP 接口 | \`kind: 'http'\` + \`refresh: { mode: 'daily', at: '08:00' }\` | 用 \`rowsPath\` 指明数组位置，如 \`data.items\` |
| 数据在本地 SQLite | \`kind: 'sqlite'\` + 只读 SELECT | 优先在 SQL 里聚合（SUM/GROUP BY），比拉全表再算快得多 |
| 需要跑命令/爬页面/调 CLI 才能拿到 | \`kind: 'script'\` | 见第四节，先写脚本、先用 bash 跑通 |
| 只有你（模型）能拿到，比如 MCP 工具返回的数据 | 先用 \`file\` 把当前数据落盘建板，并在回复里告诉用户"这份不会自动更新" | 自动刷新要等 agent 定时模式，M4 才有 |

**判断口径**：能让宿主自己跑的，就别依赖每天唤起模型；能写成脚本的，就别写成手工流程。

## 三、选图型（用户说"你定"时按这张表）

- 时间趋势 → \`line\`；要强调体量 → \`area\`
- 分类比大小，类别 ≤ 12 → \`bar\`；类别 > 12 或标签长 → \`hbar\`
- 占比，类别 ≤ 5 → \`pie\`；4–8 类 → \`donut\`；> 8 类 → 改 \`hbar\`
- 两个数值的关系 → \`scatter\`（两个 metric，第一个当 x）
- 单个数（总量/最新值）→ \`kpi\`；想看最近走势就给 \`query.trend\`（环比 + sparkline）
- 明细、或维度基数 > 50 → \`table\`
- 两个分类维度交叉看一个指标 → \`pivot\`（行 × 列 × 单指标，自带行列合计）
- 流程阶段转化 → \`funnel\`（1 维 1 指标，按值从大到小，自动标注逐级转化率）
- 单值对标目标/区间（完成率、健康度）→ \`gauge\`（0 维 1 指标，\`min\`/\`max\`/\`thresholds\` 分段；给 \`target\` 会显示目标与差距）
- 占比但类别较多、想看体量 → \`treemap\`（1 维 1 指标，单层，比饼图能放更多类）
- 多个指标在多个类别上对比（评分卡）→ \`radar\`（1 维 + 1–3 指标；量纲差异大就拆卡）
- 需要解释口径/结论 → \`markdown\` 卡
- 两个分类维度 + 一个数值的密度 → \`heatmap\`（第一个维度当 x、第二个当 y）
- 主图 + 副图要共享 x 轴（净值 + 回撤）→ \`composite\`（1–3 个面板，\`height\` 加起来约 1）
- 两个数值的关系或行业轮动 → \`scatter\`；RRG 再给 \`labelField\`/\`trailField\`/\`quadrants\`/\`xRange\`/\`yRange\`
- 内建图型表达不了的（markArea、visualMap、特殊 series）→ \`echarts\`：只写白名单字段，数据用 \`series[].dataFrom\` 绑字段名
- 结论/口径要随数据更新 → \`markdown\` + \`query\`（\`first\`/\`last\`）+ \`template\`

纪律：
1. 一个看板 4–8 张卡；每张卡只回答一个问题。
2. 标题写结论，不写字段名（"DRAM 现货价" 而不是 "price"）。
3. 多指标不同量纲 → 拆成多张卡，**不要双 Y 轴**。
4. 时间维度一定要配 \`timeBucket\`（日数据用 \`day\`，月度用 \`month\`）。
5. **想看"每个厂商一条线"，就把厂商放进 dimensions 第二个位置**：\`dimensions: ['date','vendor']\` + 单指标 → 自动拆成 3 条系列。第二个维度的取值要 ≤ 8 个，否则图例会挤爆。

## 三·五、表格、联动与组织（v0.2）

**表格条件格式**：明细表要让用户一眼看出好坏（涨跌、排名、回撤、距止损）时写 \`cellStyle\`——\`sign\` 正负色、\`format\` 数字格式、\`chip\`/\`dot\`/\`icon\`/\`bar\` 阈值、\`rowStyle\` 整行高亮；字段名用维度/指标/原始字段名，写错会进 warnings。明细按板块分组用 \`rowGroupField\`（必须是查询维度），行内走势用指标 \`agg: 'collect'\` + 列 \`type: 'sparkline'\`，列太多/要改名用 \`columns\`，用户要记笔记用 \`editableColumns\`（只存浏览器本地）。

**什么时候加交互**（一块板 1–2 组联动就够，别每张卡都接）：
- 同一张卡要在几个标的/周期之间切换 → \`controls\`（tabs/chips/toggle/select；候选值写 \`optionsFrom: 'distinct'\` 自动取）；
- 点一下要联动多张卡 → \`actions\`（rowClick/pointClick/...）写 \`set.dashboardFilter\`，需要联动的卡在 \`query.filter\` 里用 \`value: '$dashboardFilter.<名字>'\` 读取；
- 时间区间联动 → \`brush: { field, type: 'lineX', set: { dashboardFilter: '区间' } }\`，下游用 \`between\` + 占位符。

**组织与性能**：卡片 > 6 张用看板 \`groups\` 分节 + 卡片 \`group\`；同一标的跨卡出现时用 \`colorMap\` 固定颜色。超过约 400 个点给 \`downsample: 'auto'\`（只对折线/面积按卡宽抽样）或 \`'lttb'\`/\`'minmax'\`，不要用 \`limit\` 硬砍最新数据；每卡上限 2000 桶。单源默认 20 万行 / 50 MB，采集脚本默认 60s、单源最多 600s（\`limits.timeoutMs\`）。

## 三·六、v0.3 的筛选、透视与展示（怎么选）

**看板级筛选 vs 卡片控件**（先决定交互形态）：
- 多张卡要共享一个筛选维度 → 写看板 \`filters\`（一次声明，顶部筛选条）；每张要联动的卡必须在 \`query.filter\` 里写 \`value: '$dashboardFilter.<id>'\`，不写不会自动套用。
- 只影响一张卡、或在同卡里切换标的/周期 → 用卡片 \`controls\`，别为一张卡加看板级筛选。
- 类型：单值用 \`select\`，多选用 \`multi\`（按 \`in\`），单日用 \`date\`，区间用 \`date-range\`（按 \`between\`）；候选值写 \`optionsFrom: 'distinct'\`，初始值写 \`defaultValue\`。\`required\` 只是标签上的星号、不校验。
- 一块板 1–2 个声明式筛选就够；筛选/控件状态会记住，点「清除筛选」清空并回到默认值。用户说"筛选没反应"先看卡片有没有占位符，不要重建看板。

**透视表 vs 表格**：
- 两个分类维度交叉看一个指标 → \`pivot\`（自带行列合计，\`totals: false\` 隐藏）；行/列基数大先加 \`filter\`。
- 明细、条件格式、行内 sparkline、可编辑备注 → \`table\`；合计用 \`totals: true\`，行号用 \`rowNumbers: true\`。
- pivot 不做条件格式、只吃一个指标；要这些就拆卡或换 \`table\`。

**新图型**（内建能表达就别写 \`echarts\`）：阶段转化 → \`funnel\`；单值对标目标/区间 → \`gauge\`（多行数据先用 \`filter\` 收敛到一行）；占比且类别较多 → \`treemap\`；多个指标跨类别对比 → \`radar\`（1–3 个指标，量纲差异大就拆卡）。

**KPI 趋势**：单个数 + 最近走势 → \`kpi\` 加 \`query.trend: true\` 或 \`{ field, bucket, points }\`；需要时间列，趋势跟随筛选/控件一起重算，环比是最后两个时间桶。

**数值格式与单位**：整张卡同一种量纲 → \`query.valueFormat\`（百分比/带符号 \`'+0.00%'\`、千分位 \`'comma'\`、一位小数 \`'0.0'\`）；一张卡里混了不同量纲（价格 + 涨跌幅、人数 + 金额）时，把显示信息写到**指标对象**上：\`metrics: [{ field: 'price', agg: 'avg', label: '收盘价', format: '0.00', unit: '元' }, { field: 'chg', agg: 'avg', label: '日涨跌', format: '+0.00%' }]\`。优先级：列配置 \`cellStyle.format\` > 指标 \`format\` > 卡片 \`valueFormat\`；\`unit\` 只在表头/KPI 标签/图例出现一次，数值本身不带单位。用户要转发/存档时，图用卡片悬停出现的 PNG、表格/透视表用 CSV（都在浏览器端，别承诺 PDF/XLSX）；点行/点图跳详情页用 \`actions[].openUrl\`（\`{{占位符}}\` 全部替换成同一个点击值，协议只允许 http(s)、mailto、/ 开头），既要跳转又要联动就同时给 \`set.dashboardFilter\`。全屏是面板右上角按钮，不用配置。

## 四、写采集脚本（kind: script）

脚本的 **stdout 就是数据**，支持 CSV / JSON / NDJSON。约定：

1. **路径一律写绝对路径**。宿主的 workspace 服务不是每个构建都暴露，相对路径会被解析到应用目录而不是你的工作区，最后报一个很难懂的 ENOENT；
2. 只输出数据，不要把日志打到 stdout（日志走 stderr）；
3. 用 **bash 工具先跑一遍**，确认输出是干净的表；
4. 再注册：\`{ kind: 'script', config: { scriptPath: '<脚本绝对路径>', format: 'csv' } }\`。

**运行时不一定是 Node**。用 Python / 虚拟环境 / 其它解释器时，用 \`config.command\` 指定解释器绝对路径：

\`\`\`jsonc
{
  "kind": "script",
  "config": {
    "scriptPath": "E:/my-project/collectors/sndk.py",      // 脚本本身，绝对路径
    "command": "E:/my-project/.venv/Scripts/python.exe",   // 解释器，绝对路径
    "format": "csv",
    "args": []                                             // 可选；省略时默认把 scriptPath 当唯一参数
  }
}
\`\`\`

\`config.cwd\` 可选，省略时用脚本所在目录。

模板：

\`\`\`js
// dashboard-collectors/dram-price.mjs
const res = await fetch('https://example.com/api/price')
if (!res.ok) throw new Error('HTTP ' + res.status)
const data = await res.json()
const rows = data.items.map(i => ({ date: i.date, price: i.price }))
process.stdout.write('date,price\\n' + rows.map(r => \`\${r.date},\${r.price}\`).join('\\n'))
\`\`\`

脚本跑完就结束，**每次刷新重新执行**，所以"明天的数据"天然就有了。

## 五、建板 → 自检 → 打开

1. \`dashboard_create({ title, description, dataSource, filters?, cards })\` 一次建完；多张卡共享的筛选写顶层 \`filters\`，不是每张卡各写一份；
2. 看返回的 \`warnings\`：字段不存在、空值率高、类别爆炸、类型不匹配、筛选/pivot/trend 配置错，**先修再收工**（\`card_add\` / \`card_edit\` / \`dashboard_update\`）；
3. \`dashboard_open(dashboardId)\`，用户左栏会自动切到这块看板；
4. 回复里说清：数据从哪来、多久更新一次、哪几张卡；
5. 要改分节标题或固定配色时用 \`dashboard_update\`，不要重建看板。

## 六、出错怎么查

- 看板空着 → \`datasource_refresh\`，读返回的 error；常见是路径不对、脚本非零退出、SQL 不是只读 SELECT；
- 数字不对 → \`datasource_preview\` 看列画像和样例行，确认字段类型（"1,234" 能解析成数字，但 "约 3 元" 不能）；
- 图很丑 → 大概率是图型选错或类别太多，按第三节换图型或加 \`filter\`/\`limit\`。
- 表格/联动不生效 → 看 warnings：cellStyle 字段名、rowGroupField 是否维度、控件/actions/brush 的字段与 dashboardFilter；echarts 字段被丢也会提示。
- 筛选/透视/趋势不生效 → 看 warnings：看板筛选的字段是否在数据里、卡片有没有写 \`$dashboardFilter.<id>\`；pivot 是否恰好 2 维 1 指标、是否超过行/列基数；trend 有没有时间列、bucket 是否合法。

## 七、删除看板（先问清楚数据怎么处理）

用户说"删掉某块看板"时，**不要自己猜数据怎么处理**。\`dashboard_delete\` 在数据源独占、并且还有自动更新或已存数据时，会自动弹出确认问题：要不要停掉自动更新、要不要删掉历史数据。你只传 \`dashboardId\` 就行。

- 用户已经说清：「连数据一起删」→ \`{ dashboardId, stopRefresh: true, deleteData: true }\`；「脚本停了，数据留着」→ \`{ stopRefresh: true, deleteData: false }\`；「让它继续跑，数据也留着」→ \`{ stopRefresh: false, deleteData: false }\`。两个参数要么都传，要么都不传。
- 数据源被别的看板共用时，工具只删这块板，数据源、自动更新和历史数据都保留；要整份清理，先把那些看板也删掉。
- 宿主没有用户界面时，工具返回 \`needsDecision\`、\`question\` 和 \`askUserQuestion\`：用 \`ask_user_question\` 把这些选项原样问用户，拿到答案后再带参数调用一次。
- 删板后选择保留的数据源会出现在 \`dashboard_list.detachedSources\`；用户要清理时用 \`dashboard_delete({ dataSourceId })\`。

## 八、别做的事

- 不要为了联动而联动：没有联动需求的卡不要挂 actions/controls。
- 不要用 \`echarts\` 透传写内建图型已经能做好的东西。
- 不要为了好看而编造数据；取不到就如实说。
- 不要建没有数据源的看板（接口不允许，必须先配好）。
- 不要在用户没要求时删除看板，也不要在用户没确认数据去留时替用户决定 \`stopRefresh\` / \`deleteData\`。
- 不要用 \`script\` 做用户没同意的写操作或高风险命令。
`

/**
 * Register the skill when the profile composes the skill registry.
 * @param {object} options
 */
export function registerSkill({ ctx }) {
  const skills = ctx.get('skills')
  if (skills === undefined || typeof skills.register !== 'function') {
    ctx.logger?.debug?.('bi-dashboard: no skills service; the embedded skill is not registered')
    return () => {}
  }
  const dispose = skills.register({
    name: SKILL_NAME,
    description: SKILL_DESCRIPTION,
    content: SKILL_CONTENT,
    // The loader validates the definition it hands to the model; a runtime skill
    // without `source` fails with "loaded skill ... source must be a string".
    source: 'dsh-bi-dashboard',
    invocation: { modelInvocable: true, userInvocable: false },
    metadata: { plugin: 'dsh-bi-dashboard', version: '0.4.0' },
  })
  return typeof dispose === 'function' ? dispose : () => {}
}
