# 在 genshin-axis 上工作

原轴是原神配队 DPS 计算器：`ui/`（React + Vite）和 `server.ts` 提供页面与接口，`lib/` 负责排轴与回放分析，`shared/` 是界面和模拟共用的队伍、配装与战斗规则，`rust/` 是战斗模拟引擎（原生 CLI 与浏览器 WASM）。动手前先读 [README.md](README.md) 了解运行方式和用户可见行为；引擎相关内容见 [rust/README.md](rust/README.md) 与历史基线记录 [docs/engine/README.md](docs/engine/README.md)。

训练录像识别模型前，先读模型仓库 `genshin-axis-models/AGENTS.md`。默认用 Colab CLI 训练，将笔记本、定期更新的日志和结果保存到 Google Drive，并把查看链接发给用户。

## 代码放在哪里

- `shared/`：队伍、配装、命中说明等纯函数，不引用 `lib/`、`ui/` 或 Node。
- `lib/`：排轴搜索与结果分析，服务端和浏览器 Worker 都会运行，不引用 Node。读文件、启动引擎进程等放在 `lib/node/`。
- `server/`：基于 Hono，由 `Bun.serve` 运行。一个 `routes/` 文件对应一组接口，在 `server/app.ts` 注册；`server.ts` 只负责启动。
- 从浏览器存储或文件读入的队伍先经过 `shared/team/schema.ts` 的 Zod 校验再使用。
- `ui/src/entries/` 只负责挂载页面。组件按页面分在 `components/` 的 `calculator/`、`timeline/`、`recording/`、`review/`、`video/`，状态逻辑放 `hooks/`，请求与 Worker 放 `engine/`。
- `public/` 只放直接对外提供的文件和构建产物，不放源码。
- Rust 新角色：写好角色模块后，在 `rust/axis-kits/src/roster.rs` 加一行，并在 `start_delay.rs` 补上普攻触发延迟。
- `rust/axis-core/` 只放所有队伍共用的规则，不出现角色名或武器名；专属逻辑写在 `axis-kits`，接入方式见 [rust/README.md](rust/README.md#where-code-goes)。

`test/architecture.test.ts` 会检查这些 TypeScript 依赖方向。

## 提交前检查

- 环境：Bun 1.4.5（与 CI 一致，最低 1.2）、Rust stable（含 `wasm32-unknown-unknown` 目标）。
- 在新的 worktree 中先运行 `bun install --frozen-lockfile` 和 `bun run setup`（生成 `.engine/` 与前端产物）。
- pre-commit 钩子（`.githooks/pre-commit`）会运行 `bun run format:check` 和 `bun run lint`，不要用 `--no-verify` 绕过。
- 与 `.github/workflows/ci.yml` 保持一致，提交前本地运行：
  - `bun run typecheck`
  - `bun run lint`
  - `bun run format:check`
  - `bun test`
- 涉及 Rust 引擎时运行 `cargo test --locked --manifest-path rust/Cargo.toml --workspace`、`bun run build:wasm` 和 `bun run validate:field`；必要时再跑 `bun scripts/audit-rust-invariants.ts --stress 500 --jobs 2` 和 `bun scripts/fuzz-rust.ts --count 1000 --jobs 2 --out <目录>`。
- 修复 bug 或新增机制时在 `test/` 补充对应的回归测试，用 `bun test` 运行。
- GitHub Actions 已开启，PR 上会跑 CI。不要关闭或绕过 CI，也不要在 PR 里漏写没跑的检查。

## 界面改动

- 改了界面要在运行中的应用里实际走一遍正常交互，不能只看单元测试。
- UI 改动必须在 PR 中附前后对比截图或视频，两边使用相同的输入、视口和主题。
- 用 `gh pr create --attach './before.png#Before: ...' --attach './after.png#After: ...'` 把图贴到 PR 上（已有 PR 用 `gh pr comment --attach`），不要提交进仓库；只有文档明确引用的图片才放进仓库。需要 `gh` 2.99.0 或更新版本（用 `gh --version` 检查，过低先升级）。
- 界面文字通过 `ui/src/lib/i18n/` 的 `t(...)` 使用，并同步更新 `ui/src/lib/locales/` 下的 `zh-CN.ts`、`en.ts`、`ko.ts`、`ja.ts`；`test/i18n.test.ts` 会检查各语言的键和占位符一致。
- 界面显示数据或交互有变化时，同步更新 `README.md` 中对应的使用说明。

## 文档同步

用户可见的行为、命令、配装、机制或术语变化时，更新 `README.md`；引擎改动同步更新 `rust/README.md` 与 `docs/engine/` 中相关文档。

## 分支、提交与 PR

- 从最新的 `main` 拉分支，按类型命名：`feat/…`、`fix/…`、`docs/…`、`chore/…`、`ci/…`、`style/…`、`perf/…`。
- 不直接推 `main`，改动经 PR 合并。保持提交干净，只包含本次改动；可以用 rebase 和 squash 压缩无关提交。
- 提交信息沿用仓库的 Conventional Commits 风格，如 `feat(i18n): …`、`fix(rust): …`，说明用中文写清原因。
- 开 PR 时按 `.github/pull_request_template.md` 填写：改动摘要、界面前后对比（仅界面改动需要）、验证结果。验证结果要列出实际跑过的命令与结果，以及没有跑的检查。
- 写 PR 说明、评审或回复时，像对同事说话一样平实具体、站在读者角度；发布前先把要发的话给本人看，除非本人要求直接发。
