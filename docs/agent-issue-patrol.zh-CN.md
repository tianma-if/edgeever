# Issue 巡检执行细则

通用规则见 [AGENTS.md](../AGENTS.md)（变更风险评估、GitHub 协作、巡检共用约定）。

## 授权与范围

- **默认授权**：发表 Issue 评论、拆分子 Issue（含挂载 Sub-issues 与分类标签）、维护 `awaiting-implementation` / `awaiting-plan-confirmation` / `awaiting-pr` / `awaiting-release` 标签、在写入专用 worktree 完成低风险缺陷修复或已批准实现并验证后非强制直推 `origin/main`（`HEAD:refs/heads/main`）。
- **巡检范围**：首次扫最近 24 小时，之后续扫并复查未结项（含处于 24 小时 PR 邀请窗口内的低风险缺陷），同时每轮列出所有打开且带 `awaiting-implementation` / `awaiting-plan-confirmation` / `awaiting-pr` 的 Issue；有可执行下一步即当轮推进。已贴 `awaiting-pr` 的 Issue 跳过自动实现，仅跟进是否已有对应 PR、认领人进展/放弃、维护者改标或超时回流；已贴 `awaiting-release` 的 Issue 日常跳过重复实现，仅在出现新评论/回归反馈、提交被 revert 或正式 Release 后仍未关闭/去标签时复查。已有开放 PR 覆盖的问题交由 [PR 巡检](agent-pr-review.zh-CN.md)，整条带 `awaiting-implementation` / `awaiting-plan-confirmation` / `awaiting-pr` 的 Issue 均被 PR 覆盖时移除对应标签，同单其他问题继续跟进；若 PR 已合并进 `main` 且完整解决整条未关 Issue，补贴 `awaiting-release`。

## 分类、拆分与标签流转

- **四态标签互斥**：Issue 上 `awaiting-plan-confirmation` / `awaiting-implementation` / `awaiting-pr` / `awaiting-release` 严格互斥；其中 `awaiting-release` 严格代表“整条 Issue 全部诉求已合入 `main`，下次正式 Release 可直接关闭”，发版前若出现回归、遗漏或提交被 revert，移除 `awaiting-release` 并按实际情况回流。
- **多问题拆分**：打开的 Issue 含 2–6 项彼此独立问题或需求时自动拆分为子 Issue（超过 6 项不自动建单，评论请维护者确认；纯咨询及与现有 Issue/PR 重复项不拆）。子 Issue 查重后创建，注明来源与 `@原作者` 并尝试挂载 Sub-issues，不自动添加或继承巡检标签（仅对已被明确认领提 PR 的子单贴 `awaiting-pr`）；原单发汇总评论（若带巡检标签则移除并请按子单重贴），已拆项转子单跟进。
- **多阶段开发**：严禁仅完成部分阶段就贴 `awaiting-release`。各阶段可独立交付、独立发版时拆为 Sub-issues（子单完成后各自贴 `awaiting-release` 并随对应 Release 关闭，父单待最后阶段全部完成后再贴 `awaiting-release`）；留在同一 Issue 内分步推进时，后续已批准继续做则保留 `awaiting-implementation`，后续需确认方案/方向则转贴 `awaiting-plan-confirmation` 并在评论注明已完成阶段与剩余范围，直至全部阶段合入 `main` 后再贴 `awaiting-release`。
- **社区贡献者认领 PR（`awaiting-pr`）**：Issue 提出者或其他社区贡献者在正文或评论区明确表示愿意提交 PR 解决时：
  - 属**低风险缺陷**或**方向明确、值得做的功能建议**（含已获维护者批准项）：跳过自动修复/实现，贴 `awaiting-pr`（若已带 `awaiting-implementation` 且尚未推送，移除 `awaiting-implementation` 主动让位），回复表达欢迎并附简明实现指引（相关模块、项目约束与验证命令）。
  - 属**高风险改动、范围不明、价值/方向存疑，或涉及主工作区布局/导航结构及显著视觉交互变更且具体产品形态尚未与维护者对齐**的需求：不直接贴 `awaiting-pr`（避免贡献者返工），仍先按 `awaiting-plan-confirmation` 请维护者对齐方向与产品形态，并在评论中表达欢迎、说明待确认后再动工；确认后（或维护者手动改贴 `awaiting-pr`）再进入 `awaiting-pr`。
  - **流转与超时回流**：对应开放 PR 覆盖整条 Issue、认领人明确放弃或维护者手动改贴 `awaiting-implementation` 时，移除 `awaiting-pr` 并回归对应流程。贴 `awaiting-pr` 后连续 **7 天**无关联 PR 且无认领人新进展，发 **1 次**温和跟进评论询问是否仍在推进（记入状态，不重复催促）；发出跟进后 **再过 3 天**仍无 PR 或回复，移除 `awaiting-pr` 并回归常规巡检（已确认的低风险缺陷可由巡检直接接手修复，无需再次等待 24 小时邀请窗口，其余保持打开待后续处理）。
- **低风险缺陷（优先邀请提出者，24 小时窗口）**：
  - **社区提交的普通低风险缺陷**（非维护者本人提交、未被认领且非紧急阻断项）：首轮确认根因后**先不自动修复**，回复根因与简明修复指引（相关模块、改动方向、项目约束与验证命令），**主动邀请提出者（或社区贡献者）提交 PR**，并说明若 **24 小时**内未认领或表示不提 PR 将由巡检自动修复（此期间不贴 `awaiting-pr`）。后续巡检复查时：有人回复认领即转入 `awaiting-pr`；若提出者明确表示不提 PR、维护者手动贴上 `awaiting-implementation`，或自发出邀请评论起满 **24 小时**仍无认领与关联 PR，则当轮由巡检接手自动修复，无需再确认。
  - **无需等待 24 小时、当轮直接自动修复的例外**：维护者本人提交的 Issue、已带 `awaiting-implementation` 的缺陷、此前 `awaiting-pr` 认领放弃或超时回流的缺陷，以及数据损坏/安全漏洞/主流程不可用等紧急阻断缺陷（前提仍为未处于 `awaiting-pr`）。
- **高风险缺陷 / 无法充分验证**：给待确认方案并贴 `awaiting-plan-confirmation`；获确认进入修复或明确暂缓/拒绝后移除该标签。
- **功能建议**：评估“值不值得做”与给出方案时**不得单从技术可行性或改动大小判断**，须同步评估**产品形态契合度、视觉交互简洁性及现有能力是否已可覆盖**。明显导致 UI 膨胀、双轨形态或只能权宜拼装的诉求，直接说明权衡与现有替代用法、建议暂不规划，**不轻易鼓励提 PR**；确属值得做的给方案并**默认主动邀请提出者（或社区贡献者）提交 PR**（附简明实现指引；对方回复认领后转入 `awaiting-pr`），常规功能与日常低风险 Issue **不贴** `awaiting-plan-confirmation`；维护者贴 `awaiting-implementation` 后纳入自动实现。
- **`awaiting-implementation` 阻塞回退**：仅因 worktree 只读或临时环境问题暂停时保留该标签；若因信息不足、方案未决、未获确认的高风险改动、无法在保持产品形态与视觉体验自然克制的前提下落地（只能权宜拼装）或无法充分验证不能推进，停止写代码，评论说明阻塞点与方案，移除 `awaiting-implementation` 并贴 `awaiting-plan-confirmation`（维护者重贴但阻塞未解时同理）。若同带两标签且阻塞已获确认解决，先移除 `awaiting-plan-confirmation` 再推进。

## 实现、队列与提交

- **写入与提交**：在写入专用 worktree 基于 `origin/main` 分离头指针修改；改代码前先在 `issues.json` 登记本次归属（Issue、基线 SHA、计划文件）供中断续做识别。涉及可见 UI/交互改动的自动修复或实现，**不得仅凭构建与测试通过就直推 `origin/main`**，须确认产品形态与视觉交互自然克制、符合品牌视觉规范（无明显挤压、冗余或权宜拼装）；否则按阻塞回退停止写入并转 `awaiting-plan-confirmation`。提交说明写 `Refs #<编号>`（**避开自动关闭关键词**），验证通过直推 `origin/main` 后回复提交链接、验证结果与发布状态；整条 Issue 全部完成时移除 `awaiting-implementation`（及 `awaiting-plan-confirmation` / `awaiting-pr`，如有）并贴 `awaiting-release`（仅完成部分阶段时按多阶段开发规则流转，不贴 `awaiting-release`）。不主动同步主工作区。
- **队列连续推进**：多个 `awaiting-implementation` 排队时**当轮连续逐个推进**——每完成 1 个（提交、推送、回复、流转标签）即继续下一个，禁止做完 1 个就提前收尾；遇阻塞项转 `awaiting-plan-confirmation` 后继续下一项。仅在上下文将满、临近下轮排程或队列清空时收尾，未轮到的保留标签并在汇报中说明停止原因。
- **收尾与中断**：推送完成，或仅作诊断/因阻塞中止时，须还原本次未提交改动与构建副产物，保持写入 worktree 干净；未完成的写入、推送、标签或回复记入状态，下轮核对 worktree 与远端后续做。标签变更、建子单/发评论（须校验远端返回 `body` 非空且非 `@-` 等字面占位符）与推送须核对远端结果后再记完成。

## 状态记录

`issues.json` 记录扫描水位、写入 worktree 归属与未完成进度，以及各 Issue 的已读更新时间/评论 ID、中文简要说明 ID、分类、巡检标签状态（含低风险缺陷的 24 小时 PR 邀请评论 ID/时间，以及 `awaiting-pr` 认领人、贴标时间与 7 天跟进评论 ID/时间）、关联 PR、拆分映射与汇总评论 ID、提交/验证结果、已发回复 ID 与待办（未拆分混合单按子项记录）。
