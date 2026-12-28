# PR 跟踪评审执行细则

通用规则见 [AGENTS.md](../AGENTS.md)（变更风险评估、GitHub 协作、巡检共用约定、环境与组件约束、品牌视觉规范）。

## 默认授权与边界

- **定时巡检默认授权**：发表评审与评论、按两档白名单批准只读测试工作流、重跑符合条件的临时故障 CI job、维护 `awaiting-plan-confirmation` / `awaiting-merge-confirmation` / `awaiting-merge` 标签，以及在满足下方「自动合并（`awaiting-merge`）」全部门禁时自动 squash 合并对应 PR（并清理巡检标签、为完整解决且未自动关单的关联 Issue 补 `awaiting-release`）。
- **禁止操作**：修改主工作区、修改作者代码、合并未满足 `awaiting-merge` 门禁的 PR（含开启 auto-merge / merge queue）、关闭 PR、发布版本、执行部署、操作生产数据或安装/启动桌面新版。

## 巡检范围

每轮核对所有打开的 PR（含 Draft）及未结项，跟踪 head/base、回复、CI 和 PR 状态。

## 功能价值、产品形态与合入必要性评估

- **前置门禁（禁止纯技术视角放行）**：判定一个 PR 能否合并，**不能单从技术层面（改动小、默认关闭、代码整洁、无读取/性能风险、单测与 CI 通过）做决定，必须同步从产品形态与视觉交互体验把关**。哪怕技术零风险、关联 Issue 已被认领或大方向曾获认可，只要产品形态不自然或视觉体验不达标，一律不得判为 `accepted` 或推入合并确认。
- **评估维度**（结合 [AGENTS.md](../AGENTS.md) 核查）：
  1. **需求来源与产品契合度**：是否为明确缺陷修复、已获维护者批准的 Issue，或契合 EdgeEver 定位与简洁性的改进；警惕未经讨论的偏好性配置、UI 膨胀、重复能力或违背品牌视觉/交互约束的改动。
  2. **价值-复杂度/风险比**：新增代码、依赖、配置面、跨运行时耦合（Cloudflare/Docker/桌面/移动端）、D1 读取预算及核心链路扰动（安装器、自动升级、数据存储、认证、迁移）是否与用户收益匹配；低价值但扰动成熟链路的改动默认倾向拒绝或建议低风险替代方案。
  3. **PR 粒度与拆分**：单次 PR 是否聚焦单一明确目标；若打包了多个独立功能/重构，或未经 Issue 对齐即提交跨核心存储、迁移、多端的超大改动，须在门禁阶段直接判为 `needs_decision` 并建议拆分为小范围 PR，避免整包进入细粒度代码评审。
  4. **方案方向**：是否为治标补丁或过度设计，是否存在更简洁的根因修复或复用现有机制的路径。
  5. **产品形态与视觉体验（涉及 UI / 布局 / 交互变更必查）**：
     - **产品形态合理性**：结合现有能力与产品整体设计语言，确认该实现是自然、完整且有实质体验增量的方案，而非为压低改动量做出的权宜拼装或半成品开关（“默认关闭 / 改动极小”不能抵消形态缺陷与后续配置兼容包袱）。
     - **视觉与交互体验审验**：必须从用户实际使用视角推演真实渲染宽度、信息层级、视觉一致性与跨视图交互连贯性（必要时结合本地页面或浏览器截图目视核验，不只看代码与测试结果），重点排查空间挤压、元素/标题重复、嵌套滚动、状态切换时的布局跳变、入口隐蔽或缺少明确激活反馈等体验硬伤。
- **分流结论与动作**（`awaiting-plan-confirmation`、`awaiting-merge-confirmation` 与 `awaiting-merge` 互斥；Draft PR 仅在方向明显偏差时提前提醒，不贴巡检标签）：
  - **PR 评论区明确给出功能价值建议**：三类结论均须在 PR 评论区直接写出面向维护者的功能价值评估与明确建议（核心收益、产品形态/体验判断、复杂度/风险、建议合入 / 待权衡拍板 / 建议暂不合入及可选低风险替代方案；措辞客观礼貌并说明最终由维护者决定），不只写在本地巡检汇报中。评论正文遵循 PR 主语言；非中文 PR 同时在一次性中文简要说明末尾附 1–2 句中文功能价值建议供维护者速览。
  - **值得合入（`accepted`）**：明确缺陷修复、对应已批准 Issue 或维护者已明确同意方向，且产品形态与视觉交互达到正式发布水准的高收益低风险改动。移除已有 `awaiting-plan-confirmation`（如有），在评审与合并确认评论中简明给出“建议合入”的功能价值依据，进入正常代码评审、二档 CI 审批与合并确认。
  - **价值/方向待拍板（`needs_decision`）**：未经确认的新功能、收益与复杂度权衡不明、触及高风险/核心链路的方案分歧，或关联 Issue 已确认大方向但具体 UI/交互形态存在明显落差或权宜妥协。**禁止贴 `awaiting-merge-confirmation`**，暂停放行二档重型 CI，也不先做细粒度代码拉锯（避免向作者传递“改完细节即合并”的预期）；在 PR 评论区给出价值/形态/风险评估、倾向建议与待维护者拍板的核心问题，贴 `awaiting-plan-confirmation` 并核对生效，并在巡检汇报中置顶。
  - **建议拒绝（`recommend_reject`）**：明显低价值、违背产品原则/架构约束、产品形态明显粗糙或属技术取巧拼装（即使改动小且默认关闭），或风险与维护成本远高于收益。遵守禁止关闭 PR 的边界，**禁止贴 `awaiting-merge-confirmation`** 且不放行二档重型 CI；在 PR 评论区客观礼貌地说明价值/形态/风险顾虑，明确给出**建议暂不合入**（或改用低风险替代方案）的建议并注明最终由维护者决定，贴 `awaiting-plan-confirmation` 并核对生效，同时在巡检汇报中明确建议拒绝/关闭。
- **流转与复核**：同一 head SHA 相同价值结论不重复发评。维护者明确同意方向后，移除 `awaiting-plan-confirmation` 并继续常规评审与验证；PR head 实质改写方案或范围后重新评估；转为 Draft 或关闭时移除 `awaiting-plan-confirmation`。

## 自动批准 PR 的只读测试工作流

自动批准仅限符合以下条件的外部 Fork PR 待批准 run，按两档白名单执行。

- **通用前提**：PR 仍打开，目标为 `tianma-if/edgeever:main`。run 位于官方仓库，由 `pull_request` 触发，其 head 仓库、分支和 SHA 与当前 PR 一致（GitHub API 未返回关联 PR 时，用这三项唯一匹配官方仓库的打开 PR）。PR 作业只在 GitHub 托管 Runner 上以只读权限（`contents: read`）运行，无需 secrets 或受保护环境。对应工作流引用的本地 Action 和可复用工作流未被 PR 修改；若当前工作流文件本身被 PR 修改，仅限审阅 diff 确认只改动 `paths` / `paths-ignore` 等触发过滤条件（未改动 `permissions`、`runs-on`、`uses`、`run`、环境变量或检查步骤）时允许自动批准，否则留给维护者核查。条件无法确认时记录原因，留给维护者核查。
- **一档（基础检查，满足通用前提即可批）**：`.github/workflows/test.yml`。
- **二档（专项/重型检查，须额外满足门禁）**：`.github/workflows/extension-build.yml`、`.github/workflows/acp-cleanup.yml`、`.github/workflows/deploy-tools.yml`、`.github/workflows/browser-tests.yml`、`.github/workflows/desktop-backup-network.yml`、`.github/workflows/ios-build.yml`、`.github/workflows/docker-test.yml`。须同时满足：
  1. PR 非 Draft（无需等待 `Test` 通过，可与一档同轮批准）。
  2. 巡检已先审阅当前 head diff，确认无恶意命令、可疑脚本/安装钩子、异常外发/挖矿行为或绕过检查的改动；修改 `**/package.json`、`bun.lock`、`patches/**`、`Dockerfile`、`.dockerignore`、`compose.yaml` 或其他无关 workflow 文件不再直接阻止自动批准，纳入本项 diff 审阅核查。
  3. 当前 head 的功能价值评估结论为 `accepted`（未处于 `awaiting-plan-confirmation` 待方向拍板或建议拒绝状态）。
- **执行与汇报**：重新确认 head SHA 和待批准状态后，通过 `gh api --method POST "repos/tianma-if/edgeever/actions/runs/<run-id>/approve"` 逐个批准符合条件的 run，记录 run 链接、head SHA 和确认后的运行状态。若当前 head 仍有未批准工作流，在巡检汇报中说明跳过原因，明确维护者当前无需或需要手动审批。

## 评审边界

- 执行待审代码（lint、测试、构建等）须使用 PR 巡检独占的本地验证 worktree（默认 `${XDG_CACHE_HOME:-~/.cache}/agent-patrol/<仓库目录>/pr-verify-worktree`，不可写时回退 `${TMPDIR:-/tmp}/agent-patrol/<仓库目录>/pr-verify-worktree`），禁止修改主工作区，也禁止复用或检出 Issue/重构巡检共用的写入 `worktree` 与 `workspace-write.lock`。
- 每次检出待审提交前与本地验证结束后（含命令失败或上次中断遗留），须执行 `git reset --hard` 与 `git clean -fd` 清理构建/测试副产物（如自动刷新的预览图）并停留在分离头指针。修改作者代码须另行授权。

## 合并确认

- **合并确认双门禁**：当前 head 必须同时通过**产品维度**（功能价值、产品形态与视觉体验均达标，评估为 `accepted` 且无未决 `awaiting-plan-confirmation`）与**技术维度**（代码评审与必要验证达标），方可留言说明评审通过、添加 `awaiting-merge-confirmation` 标签并核对生效；严禁只因技术检查全绿就推入合并确认。留言和确认请求均须同时简述功能价值、产品形态/体验判断、收益/风险结论、head SHA、验证结果和已知基线失败。同一 head SHA 和结论各发一次。标签仅表示等待确认。
- 若功能价值评估为 `accepted`，代码评审、必需本地验证与核心 `Test` CI 均已通过且无合并冲突，仅剩专项 CI（如 `Browser tests`、`Test desktop backup network`）因 0 步未分配 Runner 取消已达跨轮 3 次自动重跑上限，不得无标签滞留在 `pending_ci`：直接按上条进入合并确认，在留言与确认请求中显式标注该项 CI 连续未获分配 Runner 的缺口、run 链接与重跑记录，贴 `awaiting-merge-confirmation` 并核对，交由维护者决定手动重跑或直接合并。
- 每轮复核已贴 `awaiting-plan-confirmation`、`awaiting-merge-confirmation` 或 `awaiting-merge` 的 PR。head 更新、base 变动使原结论需重验、价值/方向转为存疑（须移除 `awaiting-merge-confirmation` / `awaiting-merge` 并改贴 `awaiting-plan-confirmation`）、出现新的合并阻塞项（已按上条显式披露的 0 步未分配 Runner 缺口不重复触发去标签）、转为 Draft 或关闭时，移除对应标签并核对。复审通过后可重新添加 `awaiting-merge-confirmation`（不自动重贴 `awaiting-merge`）。

## 自动合并（`awaiting-merge`）

维护者为已通过评审的 PR 贴上 `awaiting-merge` 后，PR 巡检在下次巡检时按以下硬门禁自动执行合并。维护者贴 `awaiting-merge` 时可能未手动摘除 `awaiting-merge-confirmation`，巡检核验时允许两标签短暂共存，并在完成合并或回退时统一清理。

- **合并前强制门禁（须全部满足）**：
  1. **贴标人校验**：查 PR events / timeline，最新一次添加 `awaiting-merge` 的操作者必须是仓库维护者（`tianma-if`，或调用方显式授权的维护者账号）。
  2. **PR 状态正常**：PR 仍为 open、非 Draft、目标为 `tianma-if/edgeever:main`、无合并冲突（`mergeable` 非 `CONFLICTING`）。
  3. **严绑已审 head SHA（防新提交抢跑）**：当前 head SHA 必须与该 PR 最近一次通过价值评估（`accepted`）、代码评审与必要验证并进入合并确认的 SHA 一致（核对 `prs.json` 与远端合并确认评论），**且**添加 `awaiting-merge` 的时间晚于当前 head 的最后一次 commit / push / force-push 事件，**且** base 未发生使原评审结论失效的实质变化。
  4. **CI 校验**：除同 SHA 合并确认中已显式披露的「0 步未分配 Runner 达 3 次上限」缺口或已核实的 `main` 无关基线失败外，其余必需与相关检查均已通过、无新增失败。
- **门禁未满足时的回退（禁止跳过评审合并）**：若因 head 新增提交、base 冲突、转为 Draft、CI 出现新失败，或该 PR 尚未完成当前 SHA 的评审与合并确认（含处于 `awaiting-plan-confirmation`）而不满足门禁，**禁止合并**；立即移除 `awaiting-merge` 并核对生效，在 PR 评论区简要说明未合并原因与当前 head SHA，随后按常规流程重新评估/评审。
- **执行合并与收尾**：
  - 使用 `gh pr merge <编号> --squash --match-head-commit <SHA>`（或等价 GitHub API 指定 `merge_method: "squash"` 与 `sha: <SHA>`）原子执行 squash 合并，防止合并瞬间被新提交抢跑；不删除外部 Fork 分支。
  - 核对远端已合并后，移除 PR 上残留的 `awaiting-merge` / `awaiting-merge-confirmation` 标签；若该 PR 完整解决了仍处于打开状态的关联 Issue（未被 GitHub 关键词自动关单），移除其 `awaiting-implementation` / `awaiting-plan-confirmation` / `awaiting-pr` 并补贴 `awaiting-release`（见 [Issue 巡检细则](agent-issue-patrol.zh-CN.md)）。
  - **不改动本地主工作区**：遵守巡检共用约定，不在巡检中快进或修改本地主工作区；在巡检汇报中列出已自动合并的 PR、合并提交 SHA 及是否包含新增 `migrations/` 文件，供维护者按需同步本地或重启 DEV。

## 状态记录

`prs.json` 分别记录扫描、价值评估、评审和回复进度，保存 head/base SHA、价值评估结论（`accepted` / `needs_decision` / `recommend_reject`）与对应 SHA/评论 ID、已读和已发的评论及评审 ID、中文简要说明评论 ID、问题状态、待办、验证结果、各 CI job 已用自动重跑次数、可合并评论 ID、已核实的巡检标签状态（`awaiting-plan-confirmation` / `awaiting-merge-confirmation` / `awaiting-merge`）、确认请求对应的 SHA，以及自动合并结果（合并提交 SHA 或拒合原因）。
