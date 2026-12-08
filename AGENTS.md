# AGENTS.md — Komari Next Stable 工作规则

本仓库是 `tonyliuzj/komari-next` 的稳定维护镜像，聚焦可复现构建、主题包布局校验与 Passkey 登录兼容；默认不改动无关界面或业务逻辑。

## 按需查阅

- 基线差异与维护边界：`UPSTREAM.md`、`SECURITY.md`、`komari-theme.json`。
- 打包与门禁：`scripts/package-theme.sh`、`scripts/validate-theme-package.py`、`.github/REQUIRED_CHECKS.md`。

## 核心红线

- **元数据与署名**：保持 `short = next`、`url = https://github.com/xinian5216/komari-next-stable`、原作者署名与 MIT License 不变。
- **静态构建与兼容**：保持 `next.config.ts` 静态导出（`images.unoptimized`）、Komari 模板占位符保护以及登录弹窗 `.km-login-dialog` / `.km-login-form` 挂载点。
- **包布局与不可变**：主题包根目录保持 `komari-theme.json` / `preview.png` / `dist/`；禁止覆盖既有 tag / Release 资产。

## 分级验证

- **纯文档改动**：运行 `git diff --check`（修改 workflow 时补跑 `python3 .github/scripts/check-workflow-pins.py`）。
- **源码 / 构建 / 打包改动**：运行 `npm run build`、`bash scripts/package-theme.sh` 与 `python3 scripts/validate-theme-package.py dist-release.zip`（上游基线自带 lint 警告不阻塞，仅确保不新增 error）。
- **登录 / Passkey UI 改动**：补跑 `npm run test:plugin-hooks` 及对应的 Playwright 回归测试。
- **重型门禁**：`npm audit`、CodeQL、`gitleaks`、完整打包与发布资产校验由 GitHub Actions 门禁执行。

## 合并与发布

- 所有变更经 PR 合入 `stable` 并通过 `.github/REQUIRED_CHECKS.md` 门禁；边界或来源变化同步更新 `UPSTREAM.md`。
- Release tag 严格等于 `v<komari-theme.json version>`；Server 侧随包主题需另行更新 `bundled-themes.lock.json` 并重新发布。
