# dsh-bi-dashboard

Agent-driven BI dashboards for DeepSeek Harness — tell the agent what to watch, it builds the data pipeline and the charts, and you read them in the left sidebar every day.

给 DeepSeek Harness 用的 BI 看板：跟 agent 说一句要盯什么数据，它自己配数据源、刷新周期和图表，你每天在左侧栏看结果。

> **不是任务看板**（Trello 式），是 BI 仪表盘：折线、面积、柱/条、饼/环、散点（含 RRG 四象限）、热力图、复合图、指标卡（含环比趋势）、表格、透视表、漏斗、仪表盘、矩形树图、雷达图、动态说明、自定义 ECharts；v0.3 起有看板级筛选控件、数值格式、PNG/CSV 导出、全屏与下钻 URL。
> 需要 DSH `>= 0.2.2-rc.1`。

## 安装

**不需要插件市场，也不需要命令行。** DSH 的 **插件** 页 →「**添加插件**」接受三种输入：

| 填什么 | 适用 |
|---|---|
| `dsh-bi-dashboard` | 能连 npm 时最省事（装的是 npm 上的最新发布版） |
| `https://github.com/ai7eam-dev/dsh-bi-dashboard` | npm 不通、或想装最新提交 |
| 本机上的目录路径（先 `git clone`） | 完全离线，或者想改代码 |

步骤：

1. 打开 DSH 的 **插件** 页 → **添加插件**，按上表填入一种，安装；
2. **重启 DSH 或刷新页面** —— 客户端插件在页面启动时装配，不刷新看不到左栏入口；
3. 左栏顶部出现「**数据看板**」（在「更多」上方）。

克隆方式不需要 `npm install`、也不需要构建：`lib/client.js` 已作为构建产物提交在仓库里，运行时零依赖。只有要改前端代码时才需要 `npm run build`。

> **桌面端注意**：`dsh plugin --profile web add` 会装进 `profiles/web`，**不会**出现在桌面应用里（桌面端用的是 `desktop` profile）。桌面端请用应用内的插件入口。

**命令行**（有 `dsh` CLI 时）

```sh
dsh plugin --profile <profile> add dsh-bi-dashboard
```

`<profile>` 是宿主实际使用的 profile（桌面端 `desktop`，`dsh web` 默认 `web`）。

**从源码**

```sh
git clone https://github.com/ai7eam-dev/dsh-bi-dashboard
cd dsh-bi-dashboard
npm install && npm run build        # 只有改前端时才需要
```

然后在插件页「添加插件」里填入这个目录的路径。目录方式安装是链接的，改 host 代码会热重载，改 client 代码要 `npm run build` 再刷新页面。

> **npm v12 用户注意**：v12 起依赖的安装脚本默认不执行，而 `esbuild` 需要它的 postinstall 装平台二进制。clone 后首次安装如果 `npm run build` 报找不到 esbuild，先执行 `npm approve-scripts`（或改用 pnpm）。

## 更新插件

DSH **不会后台自动升级第三方插件**，但插件页提供了原地更新：打开 **插件 → dsh-bi-dashboard**，有新版时会显示「更新到 x.y.z」；点更新、按提示重启 DSH 即可。不需要先卸载。

**看板不会因为更新或卸载插件而丢失**：看板、数据源和快照都在 `<DSH_HOME>/bi-dashboard/`，与插件包分开；只有主动删除看板（或删除这个数据目录）才会丢。

不同安装来源的更新方式：

| 安装方式 | 更新方式 |
|---|---|
| 在插件页输入 `dsh-bi-dashboard`（npm 注册表） | 插件页打开本插件 → **更新到最新版** → 重启 DSH |
| GitHub URL | 插件页「发现/重新添加」该仓库地址，或重新安装后重启 |
| 本地目录 / `link:` | 在目录里 `git pull`，重启 DSH（`lib/client.js` 已随仓库提交，无需现场构建） |

更新后可在插件详情里确认版本；命令行可用 `npm view dsh-bi-dashboard version` 查看 npm 上的最新版。

## 怎么用

在对话里说人话：

> 把 `D:/data/prices.csv` 做成看板，价格用折线图，各厂商销量用柱状图，其它你自己定。

agent 会读图型契约、摸清列类型、配好数据源与刷新周期、建卡、按返回的 `warnings` 自我修正，最后把面板切到新看板。

增改删也都在对话里：

| 想做的事 | 话术 |
|---|---|
| 加图表 | "在『内存现货价』里加一张按厂商统计销量的柱状图" |
| 加看板级筛选 | "给『运营漏斗』加一个渠道下拉筛选，所有卡都跟着变" |
| 加透视表 | "按渠道 × 阶段做一张透视表，带行列合计" |
| 加目标 | "给完成度仪表盘定个 100% 的目标" |
| 删图表 | "把『内存现货价』里的『明细』删掉" |
| 改图型 | "把『各厂商均价对比』改成横向条形图" |
| 新建看板 | "盯一下 https://api.example.com/prices，每天 8 点更新" |
| 立刻刷新 | "内存那块刷新一下" |
| 删整块看板 | "把渠道结构删掉"（agent 会先问：停掉自动更新？删掉历史数据？） |

## 能做什么

- **图型**：折线 / 面积 / 柱 / 横向条 / 饼 / 环 / 散点 / 热力图 / 复合图（主图+副图，共享 x 轴与联动指针）/ 指标卡 / 表格 / 透视表 / 漏斗（每级标注数值与转化率）/ 仪表盘（min/max、target 目标与差距、分段阈值）/ 矩形树图 / 雷达图 / 说明卡 / 自定义 ECharts。散点支持 RRG 四象限（标签、拖尾、固定坐标范围），说明卡可以用 `template` + 查询做「随数据更新的 banner」。
- **表格与透视表**：表格条件格式（涨跌色、数字格式、chip、圆点、图标、进度条、整行高亮）、按字段行分组、列配置（标签/宽度/对齐/模板/多行）、行内 sparkline、可直接编辑的备注列（存在浏览器本地）、合计行与行号；透视表是「行维度 × 列维度 × 一个指标」的交叉表，自带行/列/总计。
- **指标卡**：`query.trend` 让数字带上最近两个时间桶的环比（▲/▼ + 百分比）和 sparkline，跟随看板筛选/控件一起重算。
- **看板级筛选**：`dashboard.filters` 声明一次（select / multi / date / date-range，候选值可从数据 distinct，支持默认值），顶部渲染成筛选条，日期是自绘的月历控件（与下拉同一套高度/圆角/焦点环，不依赖浏览器原生控件）；卡片在 `query.filter` 里用 `"$dashboardFilter.<名字>"` 取用。筛选/控件状态记在浏览器 `localStorage`，刷新页面保留，「清除筛选」一键清空（声明式控件回到「全部」）。
- **交互**：卡片内控件（tabs / chips / toggle / select，点一下立即重查）、点击图表或表格行写入看板级筛选并联动其它卡、时间区间 brush 选区联动；`actions[].openUrl` 可以带 `{{值}}` 占位符跳到详情页（只允许 http(s)、mailto、站内单斜杠路径，`//host` 也会被拒）。
- **数值与单位**：格式既可以是整卡的 `query.valueFormat`（`+0.00%`、`comma`、`0.0`），也可以写在指标上——`metrics: [{ field, agg, label, format, unit }]`，一张卡里价格用 `0.00 元`、涨跌幅用 `+0.00%` 互不干扰；单位只出现在表头/KPI 标签/图例一次。优先级：`cellStyle.format` > 指标 `format` > 卡片 `valueFormat`。
- **展示**：图表卡片悬停可导出 PNG、表格/透视表导出 CSV（表头带单位）；面板右上角有全屏按钮。
- **组织**：看板级 `groups` 分节标题、`colorMap` 固定系列颜色（同一标的在多张卡里颜色一致），卡片用 `group` 归入某一节。
- **性能**：每张卡最多 2000 个桶，长序列可声明 `downsample`（LTTB / min-max / 按卡宽自动）抽样；表格在浏览器里最多渲染 200 行。

## 长什么样

左栏常驻入口「数据看板」，点开是多标签的仪表盘工作区。示例看板用 `npm run seed` 生成，覆盖 v0.2/v0.3 的主要能力：

运营漏斗（v0.3）：顶部筛选条（渠道 / 阶段 / 日期区间）、漏斗、仪表盘（分段阈值）、KPI 环比 + sparkline、透视表（含合计）、矩形树图、雷达图、合计 + 行号明细：

![运营漏斗](docs/images/panel-ops.png)

行业动量观察：RRG 四象限、30 日 Rank 热力条、表格条件格式、自定义 echarts、分节标题和点击联动：

![行业动量](docs/images/panel-light.png)

领导股清单：按板块分组的表格、涨跌色/chip/圆点、行内 sparkline、可编辑备注、卡片控件：

![领导股清单](docs/images/panel-leaders.png)

ETF 双动量：主图 + 回撤复合卡、downsample 抽样、brush 区间联动：

![ETF 双动量](docs/images/panel-etf.png)

暗色模式走宿主的 `--dsw-alias-*` token：

![暗色](docs/images/panel-dark.png)

渠道结构（饼/环/面积/条形/散点/说明文字）：

![渠道看板](docs/images/panel-channel.png)

宽屏（DSH 主区约 2000px）内容居中在 1440px，行高随视口放大：

![宽屏](docs/images/panel-wide.png)

窄屏（≤720px）自动单列：

![窄屏](docs/images/panel-narrow.png)

## 数据源

| 类型 | 适合 | 会自动更新吗 |
|---|---|---|
| `file` | 本地 CSV / TSV / JSON / NDJSON | 文件被别人更新时才会变 |
| `sqlite` | 本地 SQLite（只读 SELECT） | ✅ 重跑查询 |
| `http` | JSON / CSV 接口 | ✅ 定时拉取 |
| `script` | 跑命令才能拿到的数据（爬虫、CLI、Python/Node 脚本） | ✅ 定时执行脚本 |

刷新方式：`manual` / `interval`（如 `15m`）/ `daily`（如 `08:00`）。保留策略：`replace`（覆盖）/ `append`（累积成时间序列）/ `window`（累积但只留最近 N 天）。

采集脚本默认 60 秒超时，单源可配到最多 600 秒；单数据源默认 20 万行 / 50 MB，超了截断并在卡片上标注。

## 文档

- [`docs/DETAIL.md`](docs/DETAIL.md) — 用法、图型与表格、交互、数据源、边界、常见问题（插件详情页展示的就是它）
- [`docs/DESIGN.md`](docs/DESIGN.md) — 架构、关键决策、数据模型、已知差异、后续路线
- [`docs/ACCEPTANCE.md`](docs/ACCEPTANCE.md) — M1 + v0.2 + v0.3 验收记录：每条断言对应什么证据、怎么复现
- [与主流开源 BI 的对比](docs/COMPARISON.md) — v0.3 补齐了声明式筛选控件、透视表、合计/行号、导出、全屏、KPI 环比与数值格式；告警订阅、分享嵌入、多用户权限、拖拽布局设计器、通用 SQL 编辑器与语义层是**刻意不做**（与「agent 建板、单用户本地」的定位冲突），理由写在文末。

## 开发

```bash
npm install
npm run build        # src/client/** -> lib/client.js
npm test             # node --test：单元 + 集成 + 适配器 + 预设 + bundle 契约 + v0.3 契约（当前 109 例）
npm run e2e          # 用 Chrome/Edge 驱动 harness，验证点击/控件/brush/筛选控件/持久化/导出/KPI 环比的交互 wiring
npm run preview      # 用无头浏览器渲染面板截图，改 UI 的循环不用碰 DSH
npm run verify:bundle   # 按宿主契约加载发布产物，断言两个槽位注册并渲染
```

`npm run seed` 会用 `sample/` 里的示例数据建六块示例看板（两块基础 + 三块 v0.2 特性展示 + 一块 v0.3 运营漏斗：RRG/热力/表格条件格式/自定义 echarts/复合图/联动筛选/看板级筛选控件/透视表/新图型/KPI 环比/导出），方便本地预览。`npm run demo:data` 可重新生成这几份演示数据。

`harness/` 预览时用 `?board=N` 按 dashboards 下标切到看板（0 基；`?board=5` 是运营漏斗板），`?theme=dark` 切暗色，`?fixture=empty|multi|error|pending` 看空态/多标签/错误/骨架。

## 目录

```
src/            host（Cordis 插件：store / refresh / routes / tools / skill / datasource）
src/client/     浏览器半边（React + ECharts，构建成单文件 lib/client.js）
lib/client.js  提交进仓库的构建产物（从 GitHub 安装时无需现场构建）
docs/           DETAIL / DESIGN / ACCEPTANCE + 截图
sample/         示例数据（仓库内，不随 npm 包发布）
harness/        本地渲染台（不参与打包）
```

## 数据放在哪

看板、数据源、快照都在 `<DSH_HOME>/bi-dashboard/`，与包目录分离，**升级插件不会丢看板**。

删除某块看板时，agent 会先弹窗问两件事：**要不要停掉自动更新**、**要不要删掉已存的历史数据**。两个都选「删」就整份清掉（数据源、快照、定时任务）；只停更新会留下一个暂停的数据源和历史数据，之后随时可以让 agent 清理；被别的看板共用的数据源不会被改动。选了保留的数据源会出现在 `dashboard_list` 的 `detachedSources` 里，可以随时让 agent 整份清理。

看板筛选/控件的当前选择、表格里手填的备注只存在浏览器 `localStorage`（筛选状态键 `bid-interactions:v1`，备注按看板/卡片分键），不上传、不跨设备。

## 发版

打 tag 触发 GitHub Actions：CI 校验版本与构建产物、跑测试、然后 `npm stage publish`（暂存）；你在 npm 上过一次 2FA 批准才对外可见。

```bash
npm version minor --no-git-tag-version    # 0.2.x -> 0.3.0
npm run build && npm test
git add -A && git commit -m "release: v0.3.0"
git tag v0.3.0 && git push origin main --tags
```

详见 [`docs/RELEASE.md`](docs/RELEASE.md)（一次性设置：`NPM_TOKEN` secret 或 Trusted Publishing）。

## 许可

MIT
