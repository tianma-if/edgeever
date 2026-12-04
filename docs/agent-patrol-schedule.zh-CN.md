# EdgeEver 巡检触发入口与排程

巡检规则全部维护在仓库文档中，不绑定具体 Agent 客户端或调度工具（任意支持定时的 Agent、自动化或 cron + CLI 均可触发并无缝交接）。

- **共享状态与隔离**：各调度器共用 `$(git rev-parse --git-common-dir)/agent-patrol/<仓库目录>/` 状态与锁，代码写入统一在独立 `git worktree` 中执行，见 [AGENTS.md](../AGENTS.md#巡检共用约定)。
- **薄入口原则**：调度器中只填写下方标准入口提示词（声明读取的规则文档与本轮授权边界），不在调度器里重复维护分支、工作区或流程细节，避免与仓库细则脱节。

## 标准入口提示词

### Issue 巡检与修复

```text
执行本仓库的 Issue 定时巡检。
先读取仓库根目录 AGENTS.md 和 docs/agent-issue-patrol.zh-CN.md，并严格按其中规则执行（含独立 git worktree 写入、锁与状态交接）。
本轮常规写入授权：允许发表 Issue 评论、维护 awaiting-implementation 和 awaiting-plan-confirmation 标签、在巡检专用 worktree 中完成低风险缺陷修复或已批准实现并验证后直推 origin/main。
禁止操作：不得修改主工作区，不得关闭 Issue、发布版本或执行部署。
```

### PR 跟踪评审

```text
执行本仓库的 PR 定时巡检。
先读取仓库根目录 AGENTS.md 和 docs/agent-pr-review.zh-CN.md，并严格按其中规则执行。
本轮常规写入授权：允许发表评审与评论、按两档白名单批准只读测试工作流、重跑符合条件的临时故障 CI job、维护 awaiting-merge-confirmation 标签。
禁止操作：不得修改主工作区、修改作者代码、合并 PR、关闭 PR、发布版本或执行部署。
```

## 参考排程（北京时间 Asia/Shanghai）

| 巡检 | 建议频率 | 规则文档 |
| --- | --- | --- |
| Issue 巡检与修复 | 每 4 小时（如 09:30、13:30、17:30、21:30） | [Issue 巡检细则](agent-issue-patrol.zh-CN.md) |
| PR 跟踪评审 | 每 2–3 小时（如 09:00、12:00、15:00、17:00、21:00、23:00） | [PR 巡检细则](agent-pr-review.zh-CN.md) |

实际触发时间与承载工具由维护者在外部调度器中自行配置。
