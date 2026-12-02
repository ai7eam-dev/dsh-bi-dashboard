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
