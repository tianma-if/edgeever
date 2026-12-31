# PR 跟踪评审执行细则

通用规则、工作区/worktree 隔离、GitHub 写入校验与标签定义见 [AGENTS.md](../AGENTS.md)。

## 授权边界与巡检范围

- **默认授权**：发表评审与评论、按两档白名单批准只读 CI、按 `AGENTS.md` 规则重跑临时故障 CI job、维护 `awaiting-plan-confirmation` / `awaiting-merge-confirmation` / `awaiting-merge` 标签、满足「自动合并」全部门禁时自动 squash 合并并清理标签（完整解决且未自动关单的关联 Issue 补 `awaiting-release`）。
- **额外禁止**（除 `AGENTS.md` 巡检共用禁令外）：修改作者代码、合并未满足 `awaiting-merge` 门禁的 PR（含开启 auto-merge / merge queue）。
- **范围**：每轮核对所有打开的 PR（含 Draft）及未结项，跟踪 head/base、回复、CI 与状态。

## 价值、体验与合入必要性门禁

- **禁止纯技术放行**：不得仅凭改动小、默认关闭、代码整洁或测试/CI 全绿判 `accepted`；须同步核查产品契合度、复杂度/风险（含 Cloudflare/Docker/桌面/移动端耦合、D1 读取预算及核心链路）与实际用户体验。涉及 UI/交互改动时，必要时通过本地页面或截图目视核验，不只看代码与单测。
- **存量能力退化与跨端分裂红线（不限 UI 文件）**：
  - **不得为罕见边缘场景牺牲主流核心能力**：不得为适配少见的边缘场景或异常环境，直接删除、默认关闭或显著弱化主流正常场景下的重要功能（边缘问题应走兜底、降级或根因修复）。
  - **核实“规避型”改动的主流程可达性**：凡以跳过、禁用、占位符或附加严格前置条件规避问题的改动，须沿真实主流程调用链核实前置条件能否自然达成（不能只看单测 mock 或复述 PR 摘要），并核查是否导致存量可见能力退化或 Android / iOS / Web 跨端体验分裂（即使作者声明仅改单端）。
- **PR 粒度与拆分**：打包多个独立目标、未经对齐的跨核心存储/迁移/多端大改动，或在高质量修复中夹带争议性能力降级（即使总 diff 很小），直接在门禁阶段判 `needs_decision` 要求拆分。
- **三类结论与动作**（`awaiting-plan-confirmation` / `awaiting-merge-confirmation` / `awaiting-merge` 互斥；Draft PR 仅方向明显偏差时提醒，不贴巡检标签；三类结论均须直接发在 PR 评论区并注明最终由维护者决定，非中文 PR 并在中文简要说明附 1–2 句结论）：
  - **`accepted`**：缺陷修复、已批准 Issue 或已对齐方向，且形态、体验与风险达标。摘除 `awaiting-plan-confirmation`（如有），进入代码评审、二档 CI 审批与合并确认。
  - **`needs_decision`**：方向未对齐、权衡不明、触及高风险核心链路，或触发上述能力退化/跨端分裂/拆分门禁。贴 `awaiting-plan-confirmation` 并核对，**禁止贴 `awaiting-merge-confirmation`、暂停二档 CI、不做细粒度代码拉锯**，巡检汇报置顶。
  - **`recommend_reject`**：低价值、违背架构/产品约束、为罕见边缘场景直接砍掉或显著弱化主流核心能力，或权宜拼装（即使默认关闭）。遵守不关闭 PR 边界，贴 `awaiting-plan-confirmation` 并核对，**禁止贴 `awaiting-merge-confirmation`、暂停二档 CI**，评论区写明建议暂不合入及可选低风险替代方案，巡检汇报明确建议拒绝/关闭。
- **复核**：同 head SHA 同结论不重复发评；维护者拍板后摘 `awaiting-plan-confirmation` 继续评审；head 实质改写后重评；转 Draft 或关闭时摘标。

## 自动批准只读 CI（外部 Fork PR）

- **通用前提**：PR 打开、目标 `tianma-if/edgeever:main`；run 位于官方仓库、`pull_request` 触发且 head 仓库/分支/SHA 与 PR 一致；作业仅在 GitHub 托管 Runner 以 `contents: read` 运行且无 secrets / 受保护环境；未改所引用的本地 Action / 可复用工作流；若改工作流文件本身，仅限仅改动 `paths` / `paths-ignore` 等触发过滤。条件不明则跳过并交维护者核查。
- **一档（满足通用前提即批）**：`.github/workflows/test.yml`。
- **二档（专项/重型，须额外满足 3 项）**：`.github/workflows/extension-build.yml`、`.github/workflows/acp-cleanup.yml`、`.github/workflows/deploy-tools.yml`、`.github/workflows/browser-tests.yml`、`.github/workflows/desktop-backup-network.yml`、`.github/workflows/ios-build.yml`、`.github/workflows/docker-test.yml`。
  1. PR 非 Draft（无需等 `Test` 通过，可同轮批准）。
  2. 已审阅当前 head diff 无恶意或绕过检查的改动（改 `**/package.json`、`bun.lock`、`patches/**`、`Dockerfile`、`.dockerignore`、`compose.yaml` 或无关 workflow 纳入本项审阅，不再直接阻断）。
  3. 当前 head 价值结论为 `accepted`。
- **执行**：复核 head SHA 与待批准状态后，以 `gh api --method POST "repos/tianma-if/edgeever/actions/runs/<run-id>/approve"` 批准并记录链接、SHA 与状态；跳过项在汇报中说明原因及是否需维护者手动批。

## 合并确认

- **双门禁**：当前 head 须同时通过价值/体验门禁（`accepted` 且无未决 `awaiting-plan-confirmation`）与代码评审/必需验证，方可发合并确认评论、贴 `awaiting-merge-confirmation` 并核对生效。评论与汇报须含价值/体验/风险结论、head SHA、验证结果与已知基线失败；同 SHA 同结论各发一次。
- **0 步未分配 Runner 上限逃生**：若 `accepted`、本地验证与核心 `Test` CI 均通过且无冲突，仅剩专项 CI 因 0 步未分配 Runner 取消达跨轮 3 次自动重跑上限，不得滞留 `pending_ci`——显式披露缺口、run 链接与重跑记录后直接贴 `awaiting-merge-confirmation`，由维护者决定手动重跑或合并。
- **持续复核**：head 更新、base 实质变动、价值转存疑（摘 `awaiting-merge-confirmation` / `awaiting-merge` 并改贴 `awaiting-plan-confirmation`）、新增阻塞项（已披露的 0 步未分配缺口除外）、转 Draft 或关闭时，立即摘标并核对。复审通过后可重贴 `awaiting-merge-confirmation`（不自动重贴 `awaiting-merge`）。

## 自动合并（`awaiting-merge`）

维护者贴 `awaiting-merge` 后（允许与 `awaiting-merge-confirmation` 短暂共存），须同时满足：

1. 最新添加 `awaiting-merge` 的操作者为 `tianma-if`（或显式授权维护者），目标为 `tianma-if/edgeever:main`。
2. 当前 head SHA 与最近一次进入合并确认的已审 SHA 一致（核对 `prs.json` 与远端评论），且贴标时间晚于最后一次 push / force-push。
3. CI 仅允许豁免已披露的「0 步未分配 3 次上限」缺口与已核实的 `main` 基线失败。

- **未过门禁**：摘除 `awaiting-merge`、评论说明原因与 head SHA，回常规流转。
- **执行与收尾**：用 `gh pr merge <编号> --squash --match-head-commit <SHA>` 合并（不删 Fork 分支）；合并后清理 PR 的 `awaiting-merge` / `awaiting-merge-confirmation`，完整解决且未自动关单的关联 Issue 改贴 `awaiting-release`（摘除其他巡检标签）；巡检汇报列出合并提交 SHA 及是否含新增 `migrations/`。

## 状态记录

`prs.json` 记录各 PR 的扫描、价值评估、评审与回复进度：head/base SHA、价值结论（`accepted` / `needs_decision` / `recommend_reject`）及对应 SHA/评论 ID、已读/已发评论与评审 ID、中文简要说明评论 ID、问题状态、待办、验证结果、各 CI job 已用重跑次数、合并确认评论 ID、已核实的巡检标签、确认请求 SHA，以及自动合并结果（合并 SHA 或拒合原因）。
