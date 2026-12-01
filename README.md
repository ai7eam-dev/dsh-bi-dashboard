# dsh-bi-dashboard

Agent-driven BI dashboards for DeepSeek Harness — tell the agent what to watch, it builds the data pipeline and the charts, and you read them in the left sidebar every day.

给 DeepSeek Harness 用的 BI 看板：跟 agent 说一句要盯什么数据，它自己配数据源、刷新周期和图表，你每天在左侧栏看结果。

## 状态

M0 + M1 已实现：左栏入口、多标签面板、四种数据源、九种图型、9 个 agent 工具、内嵌 skill。
拖拽编辑、热力图/漏斗/桑基、agent 定时刷新模式、SSR 预览图仍是后续工作（见 `docs/DESIGN.md`）。

## 安装 / 开发

```bash
npm install
npm run build     # src/client/** -> lib/client.js
npm test          # 22 个用例
```

在 DSH 的插件页「添加插件」选择本目录即可；已安装时该目录是链接的，改 host 代码会热重载，改 client 代码需要 `npm run build` 再刷新页面。

## 长什么样

左栏常驻入口「数据看板」，点开是多标签的仪表盘工作区：

![面板](docs/images/panel-light.png)

第二块示例看板覆盖饼/环/面积/条形/散点/说明文字：

![渠道看板](docs/images/panel-channel.png)

宽屏（DSH 主区约 2000px）内容居中在 1440px，行高随视口放大：

![宽屏](docs/images/panel-wide.png)

窄屏（≤720px）自动单列：

![窄屏](docs/images/panel-narrow.png)

## 文档

- [`docs/DETAIL.md`](docs/DETAIL.md) — 用法、数据源、边界、常见问题（插件详情页展示的就是它）
- [`docs/DESIGN.md`](docs/DESIGN.md) — 架构、关键决策、数据模型、后续路线
- [`docs/ACCEPTANCE.md`](docs/ACCEPTANCE.md) — M1 验收记录：每条断言对应什么证据、怎么复现，以及还没覆盖的部分

## 目录

```
src/            host（Cordis 插件：store / refresh / routes / tools / skill / datasource）
src/client/     浏览器半边（React + ECharts，构建成单文件 lib/client.js）
test/           node --test：单元 + 集成 + bundle 冒烟
```

## 许可

个人项目，未声明开源许可；正式发布前补 LICENSE。
