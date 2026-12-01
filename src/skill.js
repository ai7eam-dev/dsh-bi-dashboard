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
- 单个数（总量/最新值）→ \`kpi\`
- 明细、或维度基数 > 50 → \`table\`
- 需要解释口径/结论 → \`markdown\` 卡

纪律：
1. 一个看板 4–8 张卡；每张卡只回答一个问题。
2. 标题写结论，不写字段名（"DRAM 现货价" 而不是 "price"）。
3. 多指标不同量纲 → 拆成多张卡，**不要双 Y 轴**。
4. 时间维度一定要配 \`timeBucket\`（日数据用 \`day\`，月度用 \`month\`）。
5. **想看"每个厂商一条线"，就把厂商放进 dimensions 第二个位置**：\`dimensions: ['date','vendor']\` + 单指标 → 自动拆成 3 条系列。第二个维度的取值要 ≤ 8 个，否则图例会挤爆。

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

1. \`dashboard_create({ title, description, dataSource, cards })\` 一次建完；
2. 看返回的 \`warnings\`：字段不存在、空值率高、类别爆炸、类型不匹配，**先修再收工**（\`card_add\` / \`card_edit\`）；
3. \`dashboard_open(dashboardId)\`，用户左栏会自动切到这块看板；
4. 回复里说清：数据从哪来、多久更新一次、哪几张卡。

## 六、出错怎么查

- 看板空着 → \`datasource_refresh\`，读返回的 error；常见是路径不对、脚本非零退出、SQL 不是只读 SELECT；
- 数字不对 → \`datasource_preview\` 看列画像和样例行，确认字段类型（"1,234" 能解析成数字，但 "约 3 元" 不能）；
- 图很丑 → 大概率是图型选错或类别太多，按第三节换图型或加 \`filter\`/\`limit\`。

## 七、别做的事

- 不要为了好看而编造数据；取不到就如实说。
- 不要建没有数据源的看板（接口不允许，必须先配好）。
- 不要在用户没要求时删除看板。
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
    metadata: { plugin: 'dsh-bi-dashboard', version: '0.1.0' },
  })
  return typeof dispose === 'function' ? dispose : () => {}
}
