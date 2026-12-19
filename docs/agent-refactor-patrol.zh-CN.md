# 每日重构巡检执行细则

通用规则见 [AGENTS.md](../AGENTS.md)（变更风险评估、巡检共用约定、环境与组件约束）。

- **授权**：在巡检专用 worktree 基于 `origin/main` 分离头指针完成 1 个小范围等价重构，验证全绿后以单条 `refactor(nightly): <摘要>` 提交非强制直推 `origin/main`（`HEAD:refs/heads/main`）；上轮自身提交引发 `main` CI 回归时自动修复或 `git revert` 并直推。
- **边界**：不强推、不改依赖，避开当前开放 PR 正在修改的文件。
- **选题**：优先治理 >1000 行的非 i18n/数据/样式/测试业务文件（见 `bun run check:file-lines`），每次按职责抽离 1 个内聚子模块，禁止机械切片；基线文件变短后用 `bun run check:file-lines -- --ratchet` 收紧。
- **流程**：
  1. 先用 `gh run list --branch main --commit <sha>` 查上轮重构提交的 CI：运行中则跳过；引发回归则先修复或 `git revert` 并结束本轮。
  2. 否则自主选 1 个高收益小重构实施，跑通 `bun run lint`、`bun run typecheck`、`bun run typecheck:mobile`、`bun run build:web`、`bun run test` 及受影响专项测试后直推；未通过则丢弃改动并保持 worktree 干净。
- **状态**：`refactor.json` 仅记录最近提交 SHA / CI 状态及已处理或回滚避让的主题。
