# dsh-bi-dashboard 设计说明

面向后续开发。目标是让"每次改代码都知道该动哪个文件、为什么这么分"。

## 一句话架构

**agent 是 ETL，插件是编译器。**

- agent 输出**语义规格**（数据源 + 维度 + 指标 + 图型），不写 ECharts option；
- 插件负责把规格编译成好看的图，并把采集管道挂上定时器。

这条分工决定了模块边界：规格校验在 `tools.js`/`datasource/index.js`，视觉在 `client/presets.js`，中间是 `query.js`。

## 目录

```
src/
  index.js            apply()：装配 store / refresher / routes / tools / skill
  store.js            state.json + snapshots（原子写、串行写队列、行缓存）
  paths.js            DSH_HOME 定位 + 路径白名单校验
  query.js            类型推断、列画像、聚合引擎、时间分桶
  view.js             卡片数据装配（按 dsRevision+卡片哈希缓存）
  refresh.js          刷新引擎 + 30s tick 调度 + 退避
  routes.js           POST /api/bi-dashboard/{state,refresh,delete,focus}
  tools.js            9 个 agent 工具（纯对象定义，无 @deepseek-ai 导入）
  diagnose.js         卡片告警（字段不存在/空值/基数/图型不匹配）
  chart-types.js      图型目录 + 能力契约（dashboard_help 的返回值）
  skill.js            内嵌 skill（ctx.skills.register）
  datasource/         file / sqlite / http / script 适配器 + 定义校验
  client/
    index.jsx         注册 main 面板 + sidebar.panellist 行
    Panel.jsx         标签页、栅格、4s 轮询、focus 跟随
    ChartCard.jsx     ECharts 实例 + 表格/KPI/说明渲染
    presets.js        图型 → option（质量都在这里）
    theme.js          --dsw-alias-* 主题 token 桥接
    locales.js        zh/en 文案，优先宿主 locale 服务
    styles.js         全部 CSS（bid- 前缀）
```

## 关键决策

### 1. 为什么不用 `storageDomain`

`defineDomain` 需要 `@deepseek-ai/dsh-storage-domain` 的值导入，而插件运行在 profile 的 node_modules 里，够不到 DSH 安装目录；把内部包装成依赖会带来两份 zod 的实例冲突风险。所以看板配置走 `state.json`（原子写 + 串行队列），行数据走 NDJSON。

代价：没有 schema 校验服务。补偿：写入前在 `normalizeDefinition` / `normalizeCard` 里校验，读入时容错跳过坏行。

### 2. 工具用纯对象定义

`defineTool` 同样是内部包的值导入。`ctx.tools.register(plainObject)` 这条路只校验 `output.schema`，**参数不校验**——所以每个工具在 `execute` 里手工检查参数，失败返回 `{ ok:false, error:{message,hint} }` 而不是抛异常（抛异常模型只看到一句报错，看不到 hint）。

### 3. 行数据先落盘再聚合

每次刷新 → 适配器产出 rows → 校验/截断 → 写 NDJSON（replace 覆盖 / append 追加 / window 追加并裁剪）→ 内存缓存。卡片查询在内存里跑聚合，按 `(dsRevision, 卡片查询哈希)` 缓存结果。

不把原始行发给浏览器：面板只收聚合后的点（≤400 桶）。

### 4. 图型编译而不是让模型写 option

`presets.js` 每种图型一套策展配置：间距、字号、图例、tooltip、数字格式、类别过多时自动旋转标签。模型只选 `viz` + 字段。质量下限由代码保证，不由模型发挥。

**第二个维度的语义是"拆系列"**：`dimensions: ['date','vendor']` + 单指标 → 每个厂商一条线；两个维度 + 多指标则不拆（只用第一个指标），并在 `warnings` 里说明。这条规则写在 skill 里，否则模型很容易写出"一条平均线冒充三条厂商线"的图——这正是第一次跑示例时暴露的问题。

### 5. 刷新用单一 tick 而不是每源一个定时器

每 30 秒扫一遍 `nextRunAt`。好处：增删改数据源不需要管理定时器生命周期；坏处：`interval: '1m'` 最小粒度就是 30 秒（可接受）。

单飞：同一数据源并发调用共享同一个 promise。全局并发上限 `maxConcurrentRefreshes`（默认 2）。失败按 1m→2m→5m→15m→30m 退避。

### 6. 左栏入口两个 slot

`main`（key=`dsh-bi-dashboard`）放面板，`sidebar.panellist`（id 同 key）放图标行，`order: 50` 让它落在"更多"之上。**main 必须先注册**，否则宿主拒绝选中没有页面的行。

### 6.5 工具返回值分两半：`execute` 与 `output.render`

`execute` 的返回是给程序读的规范值，**模型只看到 `output.render` 生成的文本**。这里踩过一次坑：render 写成"给人看的一句话摘要"，结果模型拿到的 `dashboard_help` 只有 69 个字符、`dashboard_list` 没有字段名——真实会话里 agent 因此去翻源码找接口。现在所有工具统一 render 完整 JSON，并由测试 `the model-facing render carries the whole result` 守住。

### 7. 路由自带准入检查

DSH 的 `/api` 围栏是前缀路由，exact 注册的插件路由不会经过它。这里按 Host 头判断：缺失（Desktop 的 IPC 桥）放行，非回环 authority 拒绝。跨域写操作另由 JSON content-type 触发的 CORS 预检挡住。

## 数据模型

```ts
Dashboard { id, title, description, dataSourceId, cards[], order, createdAt, updatedAt }
DataSource { id, kind, config, retention{mode,days}, refresh{mode,every,at,timezone}, limits, status{lastRunAt,lastOkAt,lastError,rows,nextRunAt,consecutiveFailures}, detail }
Card { id, title, viz, query{dimensions[],metrics[],filter[],timeBucket,timeField,sort,limit}, layout{x,y,w,h}, text? }
```

一行数据额外带 `__fetchedAt`（毫秒），`window` 保留策略靠它裁剪。

## 开发

```bash
npm install          # 只有 esbuild + echarts（构建期）；harness 另需 react/react-dom
npm run build        # src/client/** -> lib/client.js（约 548 KiB）
npm test             # node --test：31 个用例（单元 + 集成 + 预设 + bundle 冒烟）
node scripts/seed-demo.mjs   # 用 sample/dram-prices.csv 造一块示例看板（改完 host 代码后需在插件页关/开一次才重新读盘）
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

变体：`?fixture=empty|multi|error|pending` 分别渲染空态、多标签溢出、错误态与首屏骨架，`?theme=dark` 切暗色。

`harness/page.html` 里的 `--dsw-alias-*` 值取自 `@deepseek-ai/dsh-client-ui-theme`，所以配色与宿主一致；截图不能替代真机验证，但能稳定复现布局、字号、轴标签这类问题——第一版里"y 轴从 0 起把三条线压平""30 个日期标签糊成一团"就是在这里看出来的。

安装：插件页 → 添加插件 → 选目录 `E:\DSH\dsh-bi-dashboard`（已装过会链接该目录，改完 host 代码由 HMR 重载，改完 client 代码要 `npm run build` 再刷新页面）。

## 尚未实现（按优先级）

1. **卡片拖拽与编辑 UI**：目前布局由 agent 写入，用户只能让 agent 改。
2. **热力图/漏斗/桑基/树图**：图型目录已留位，缺 preset。
3. **agent 定时刷新模式**：对只有 agent 能拿到的数据，用 `ctx.get('schedule').create()` 每天唤起一次，用 `datasource_push` 回填。
4. **服务端渲染预览图**：ECharts SSR → SVG → resvg-wasm → PNG，让 agent 真的"看一眼"。
5. **导出/导入看板**：JSON 包，便于分享。
6. **SQL 下推**：sqlite 源目前全量取回再聚合，大表应把 GROUP BY 推到 SQL。
