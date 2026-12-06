# 发版流程

目标：**改代码 → 打 tag → CI 暂存 → 你在 npm 点一次批准 → 上线**。你不需要在本地跑 `npm publish`。

## 一次性设置（二选一）

### A. 用 npm token（最快，今天就能用）

1. https://www.npmjs.com/settings/ai.7eam/tokens → **Generate New Token** → **Granular Access Token**
2. 权限 `Read and write`，范围勾 `dsh-bi-dashboard`
3. **不需要**勾 "Bypass 2FA" —— CI 只做「暂存」，暂存本身不需要 2FA
4. 复制 token，去 https://github.com/ai7eam-dev/dsh-bi-dashboard/settings/secrets/actions
   → New repository secret → Name 填 `NPM_TOKEN` → 粘贴

### B. 用 Trusted Publishing（无长期 token，推荐长期用）

1. https://www.npmjs.com/package/dsh-bi-dashboard → Settings → **Trusted Publishing**
2. Provider 选 GitHub Actions，Repository 填 `ai7eam-dev/dsh-bi-dashboard`，
   Workflow filename 填 `release.yml`，Environment 留空
3. 不用配 secret —— workflow 里的 `id-token: write` 已经就绪

## 每次发版

```bash
# 1. 改版本号（语义化：补丁 0.3.2 / 功能 0.4.0 / 破坏 1.0.0）
npm version minor --no-git-tag-version     # 或手动改 package.json
# 2. 重新构建并提交产物 —— CI 会校验 lib/client.js 是否最新
npm run build && npm test
git add -A && git commit -m "release: v0.3.0"
# 3. 打 tag 推上去，触发 workflow
git tag v0.3.0 && git push origin main --tags
```

发版前顺手确认两件和市场有关的事（`npm test` 会守住第二条）：

- `icon` 仍是 GitHub 托管的位图（SVG 不被市场接受）；
- 根目录 `screenshots.json` 是 **1–8** 张相对路径的 png/jpg/webp——超过 8 张时市场会整组丢弃，卡片变成没有截图（v0.4.0 就踩过：当时列了 9 张，于是详情页一直空着）。更新截图后不用改市场条目，下一次夜间构建会从本仓库自动抓取。

CI 会：校验 tag 与 `package.json` 版本一致 → 校验 `lib/client.js` 不是过期产物 → 跑全部测试 → `npm stage publish`。

## 批准

CI 跑完后，版本**还没对公众可见**，需要你过一次 2FA：

- 网页：https://www.npmjs.com/package/dsh-bi-dashboard → **Staged publishes** → **Approve**
- 或命令行（npm ≥ 11.15）：
  ```bash
  npm stage list dsh-bi-dashboard
  npm stage approve <stage-id>
  ```

批准后 `dist-tags.latest` 才会指向新版本。

## 为什么用 `npm stage publish` 而不是 `npm publish`

npm 从 2025 年起给发布加了「人在场」（proof of presence）要求：2FA 账号的直接发布会被转成暂存。暂存不需要 2FA、任何 token 都能做；批准才需要。这样 CI 可以全自动，安全边界留在你手上。

预计 2027 年 1 月，绕过 2FA 的 token 将完全失去直接发布能力，只剩暂存 + 批准——这套流程正好是官方推荐形态。

## 首次发布

0.1.0 已手工发布；v0.2 / v0.3 为特性版本。上面的流程从 0.1.1 之后开始生效。
