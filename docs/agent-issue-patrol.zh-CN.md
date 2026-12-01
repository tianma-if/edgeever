# Issue 巡检执行细则

通用规则见 [变更风险评估](../AGENTS.md#变更风险评估)、[GitHub 协作](../AGENTS.md#github-协作)和[巡检共用约定](../AGENTS.md#巡检共用约定)。

## 巡检范围

- 首次检查最近 24 小时新增或更新的 Issue。之后从上次成功扫描位置继续，并主动复查未结项，同时每轮列出所有打开且带 `awaiting-implementation` 标签的 Issue。有可执行的下一步就当轮推进，无需等待新评论。上轮因巡检 worktree 只读或临时环境问题而暂停的修复或实现，在恢复后继续。
- 已有 PR 覆盖某个问题时，将该问题交给 [PR 巡检](agent-pr-review.zh-CN.md)；若整条带 `awaiting-implementation` 的 Issue 均已由 PR 覆盖，移除该标签并核对。同一 Issue 的其他问题继续跟进。

## 独立工作区（git worktree）

- 自动修复与 `awaiting-implementation` 实现统一在巡检专用 `git worktree` 中执行（默认 `${XDG_CACHE_HOME:-~/.cache}/agent-patrol/<仓库目录>/worktree`，不可写时回退 `${TMPDIR:-/tmp}/agent-patrol/<仓库目录>/worktree`，可由调用方指定；禁止建在主工作区或 `.git/` 内），禁止在主工作区改代码、切分支、reset 或 rebase。主工作区存在未提交改动或位于其他分支不阻塞巡检。
- 写入前获取状态目录中的 `workspace-write.lock`，先 `git fetch origin main`；首次创建或确认巡检 worktree 干净时以分离头指针检出 `origin/main`（`git worktree add --detach` / `git checkout --detach origin/main`），避免与主工作区 `main` 分支冲突。若缺少依赖或 `bun.lock` 变更，在 worktree 内执行 `bun install --frozen-lockfile`。
- 验证通过后在 worktree 内提交，并以非强制方式直推 `git push origin HEAD:refs/heads/main`。若因远端 `main` 前进被拒，在 worktree 内 `git fetch origin main` 并 `git rebase origin/main`，无冲突时重验后再推；遇冲突则 `git rebase --abort` 并记录阻塞，不强推。
- 推送成功后核对巡检 worktree 干净并切回最新 `origin/main` 保留复用（保留 `node_modules` 缓存），不主动修改主工作区。仅巡检 worktree 本身存在归属不明改动、持锁失败或无法无冲突推送时转为只读暂停。

## 处理规则

- 同一 Issue 含多项反馈时，逐项判断和推进。
- 已确认的低风险产品缺陷默认当轮自动修复，无需另外确认。改代码前在巡检状态中记录 worktree 路径、Issue 编号、起始 `origin/main` 提交和计划修改的文件。验证通过后当轮在巡检 worktree 内提交并推送至 `origin/main`，在提交说明中写 `Refs #<编号>`，避开自动关闭关键词。确认远端已包含该提交后，才记为已推送，并在 Issue 回复提交链接、验证结果和发布状态。
- 打开且带 `awaiting-implementation` 标签的 Issue 视为维护者已批准自动实现，按上条相同的状态记录、验证、直推 `origin/main`（`Refs #<编号>`）和回复流程逐个顺序推进；多个排队时完成一个提交推送后再处理下一个，未轮到的保留标签由下轮继续。确认提交已推送且回复发出后，移除 `awaiting-implementation` 标签并核对已生效。
- 带 `awaiting-implementation` 的 Issue 若仅因巡检 worktree 只读或临时环境问题暂停，保留标签并在状态中记录，待恢复后继续；若因需求信息不足、方案未决、触发未获维护者确认的高风险改动（如数据库迁移、认证、数据存储、安装器/自动升级）或无法充分验证而不能直接推进时，停止写代码，在 Issue 评论说明阻塞点、风险和待确认方案，移除 `awaiting-implementation` 标签并核对已移除，同时在巡检汇报中列出，待维护者补充确认并重新贴回标签后再触发。
- 每轮收尾核对本轮修复或实现是否仍有未提交改动、未推送提交、待移除标签或待发回复。未完成时记录已做到哪一步、worktree 路径、涉及文件或提交、阻塞原因及下一步，并在巡检汇报中明确说明；下轮先核对巡检 worktree 和远端实际状态，再接着处理。恢复前须确认遗留改动属于上次未完成巡检，遇归属不明改动时按只读规则处理。已推送提交若遗漏 Issue 编号，在 Issue 评论补上提交链接。
- 证据不足时先完成可做的复现和验证，缺少外部信息时记录所需证据。确认缺陷后重新分级。高风险改动或仍无法充分验证的改动，等维护者审阅方案后再改。
- 值得做的功能建议给一份方案，实现和排期由维护者决定；维护者添加 `awaiting-implementation` 标签后纳入自动实现。
- 逐条发送并核对 GitHub 返回的评论 ID，拿到回执才记为已发。一条失败不阻断其他 Issue。收尾时核对本轮应发回复；遇发送报错先查评论是否已落地，确认未发且当轮可恢复就重试，其余记入待办并在巡检汇报中列出。

## 状态记录

`issues.json` 分别记录巡检 worktree 路径、提交、推送、标签和回复进度，保存已读更新时间和评论 ID、中文简要说明评论 ID、分类、已核实的 `awaiting-implementation` 标签状态、关联 PR、待办、修复或实现提交、验证结果和已发回复 ID。混合反馈在同一个 Issue 条目内按子项记录分类、进度、验证结果、下一步和等待条件。
