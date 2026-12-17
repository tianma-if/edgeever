# Issue 巡检执行细则

通用规则见 [变更风险评估](../AGENTS.md#变更风险评估)、[GitHub 协作](../AGENTS.md#github-协作)和[巡检共用约定](../AGENTS.md#巡检共用约定)。

## 默认授权与边界

- **定时巡检默认授权**：发表 Issue 评论、拆分多问题 Issue 并创建独立子 Issue（可挂载 GitHub Sub-issues 及设置分类标签）、维护本细则约定的巡检标签（`awaiting-implementation`、`awaiting-plan-confirmation`）、在巡检专用 worktree 中完成低风险缺陷修复或已批准实现并验证后直推 `origin/main`。
- **禁止操作**：修改主工作区、关闭 Issue、发布版本、执行部署、操作生产数据或安装/启动桌面新版。

## 巡检范围

- 首次检查最近 24 小时新增或更新的 Issue。之后从上次成功扫描位置继续，并主动复查未结项，同时每轮列出所有打开且带 `awaiting-implementation` 或 `awaiting-plan-confirmation` 标签的 Issue。有可执行的下一步就当轮推进，无需等待新评论。上轮因巡检 worktree 只读或临时环境问题而暂停的修复或实现，在恢复后继续。
- 已有 PR 覆盖某个问题时，将该问题交给 [PR 巡检](agent-pr-review.zh-CN.md)；若整条带 `awaiting-implementation` 或 `awaiting-plan-confirmation` 的 Issue 均已由 PR 覆盖，移除对应标签并核对。同一 Issue 的其他问题继续跟进。

## 处理规则

- 代码修改在写入专用 worktree 中基于 `origin/main` 以分离头指针进行，验证通过后非强制直推 `origin/main`（`HEAD:refs/heads/main`），推送后保留干净 worktree 复用，不主动同步主工作区；仅用于诊断或因阻塞中止实现时，收尾须还原本次产生的未提交改动与构建副产物，保持写入 worktree 干净。
- 同一打开的 Issue 含 2 项及以上彼此独立的问题或需求时，自动拆分为独立子 Issue（超过 6 项不自动建单，评论请维护者确认；纯咨询及与现有 Issue/PR 重复项不拆）。建单前查远端防重，子 Issue 注明来源与 `@原作者` 并尝试挂载为 Sub-issues，不自动添加或继承 `awaiting-implementation` / `awaiting-plan-confirmation`。拆完后在原 Issue 发汇总评论（原单若带这两类巡检标签则移除并请维护者按子单重贴），已拆项改由各子 Issue 跟进；不满足拆分条件的多项反馈仍在原单逐项推进。
- 已确认的低风险产品缺陷默认当轮自动修复，无需另外确认。改代码前在巡检状态中记录 worktree 路径、Issue 编号、起始 `origin/main` 提交和计划修改的文件。验证通过后当轮在巡检 worktree 内提交并推送至 `origin/main`，在提交说明中写 `Refs #<编号>`，避开自动关闭关键词。确认远端已包含该提交后，才记为已推送，并在 Issue 回复提交链接、验证结果和发布状态。
- 打开且带 `awaiting-implementation` 标签的 Issue 视为维护者已批准自动实现，按上条相同的状态记录、验证、直推 `origin/main`（`Refs #<编号>`）和回复流程逐个顺序推进。多个排队时**当轮须连续逐个推进**：每完成 1 个的提交、推送、回复并移除 `awaiting-implementation` 后，立即继续处理下一个（禁止做完 1 个就主动收尾）；遇阻塞项按下一条规则转 `awaiting-plan-confirmation` 后继续下一个，仅在上下文将满、已临近下一轮排程或队列清空时才收尾，未轮到的保留标签并在汇报中说明停止原因由下轮继续。若该 Issue 同时带有 `awaiting-plan-confirmation` 且此前阻塞点已获维护者确认解决，先移除 `awaiting-plan-confirmation` 并核对后再推进；确认提交已推送且回复发出后，移除 `awaiting-implementation` 标签并核对已生效。
- 带 `awaiting-implementation` 的 Issue 若仅因巡检 worktree 只读或临时环境问题暂停，保留标签并在状态中记录，待恢复后继续；若因需求信息不足、方案未决、触发未获维护者确认的高风险改动（如数据库迁移、认证、数据存储、安装器/自动升级）或无法充分验证而不能直接推进时，停止写代码，在 Issue 评论说明阻塞点、风险和待确认方案，移除 `awaiting-implementation` 并添加 `awaiting-plan-confirmation`（核对两项标签均已生效），同时在巡检汇报中列出，待维护者补充确认并重新贴回 `awaiting-implementation` 后再触发；若维护者重贴 `awaiting-implementation` 但阻塞点仍未解决，重新评论说明，移除 `awaiting-implementation` 并保留 `awaiting-plan-confirmation`。
- 每轮收尾核对本轮修复或实现是否仍有未提交改动、未推送提交、待更新标签或待发回复。未完成时记录已做到哪一步、worktree 路径、涉及文件或提交、阻塞原因及下一步，并在巡检汇报中明确说明；下轮先核对巡检 worktree 和远端实际状态，再接着处理。恢复前须确认遗留改动属于上次未完成巡检，遇归属不明改动时按只读规则处理。已推送提交若遗漏 Issue 编号，在 Issue 评论补上提交链接。
- 证据不足时先完成可做的复现和验证，缺少外部信息时记录所需证据。确认缺陷后重新分级。已确认缺陷若涉及高风险改动或仍无法充分验证，给出待确认方案并添加 `awaiting-plan-confirmation` 标签（核对已生效），等维护者审阅确认后再改；获维护者明确确认进入修复，或维护者明确暂缓/拒绝该方案时，移除 `awaiting-plan-confirmation` 并核对。
- 值得做的功能建议给一份方案，实现和排期由维护者决定；常规功能建议与日常低风险 Issue 不添加 `awaiting-plan-confirmation`，维护者添加 `awaiting-implementation` 标签后纳入自动实现。
- 逐条发送并核对 GitHub 返回的评论 ID，拿到回执才记为已发。一条失败不阻断其他 Issue。收尾时核对本轮应发回复；遇发送报错先查评论是否已落地，确认未发且当轮可恢复就重试，其余记入待办并在巡检汇报中列出。

## 状态记录

`issues.json` 分别记录巡检 worktree 路径、提交、推送、标签和回复进度，保存已读更新时间和评论 ID、中文简要说明评论 ID、分类、已核实的 `awaiting-implementation` 与 `awaiting-plan-confirmation` 标签状态、关联 PR、拆分映射与汇总评论 ID、待办、修复或实现提交、验证结果和已发回复 ID。未拆分的混合反馈在同一个 Issue 条目内按子项记录分类、进度、验证结果、下一步和等待条件。
