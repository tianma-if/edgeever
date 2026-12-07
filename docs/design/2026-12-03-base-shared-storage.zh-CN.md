# 多维表格改用共享记录存储（实施说明）

## 目标

一篇笔记里可以有多张数据表。数据不再放在笔记正文的 `edgeever-base-v1` 信封里，而是直接落到 #900 合入的共享记录存储（`ee_table_heads` / `ee_table_records` / `ee_table_commits` / `ee_table_versions`）。前端协议不变，接口返回的仍然是同一份 Base 文档。

## 存储布局

| 行 | `table_id` | `memo_id` | `header_json` |
|---|---|---|---|
| 容器行 | `base:<笔记ID>` | 笔记 ID | 表清单（顺序、当前表、schema 版本） |
| 子表行 | `tbl_xxx` | 笔记 ID | 该表的字段与视图 |

- `ee_table_records` 按 `(workspace_id, table_id)` 存行，子表各自独立分块、独立 revision。
- 容器行用 `base:<笔记ID>` 作 `table_id`，避免与「笔记自身那行单表头」撞主键。
- 归属判定统一走 `COALESCE(h.memo_id, h.table_id)`：老行 `memo_id` 为 NULL，语义与今天完全一致。

## 迁移

`migrations/0113_base_table_container.sql`

1. 给 `ee_table_heads` 加 `memo_id TEXT REFERENCES memos(id) ON DELETE CASCADE`（可空）。
2. 去掉 `table_id` 上的 `REFERENCES memos(id)`，否则子表 ID 插不进去。
3. 新建 `ee_table_heads_next`（新结构）并从旧头表复制数据，随后回填 `memo_id = table_id`（`UPDATE ee_table_heads_next SET memo_id = table_id WHERE memo_id IS NULL`）——它在文件里是第 9 条语句，早于暂存子表，此时 `_next` 还没有改名。老行今天的归属语义就是「以笔记 id 为键」，读侧仍用 `COALESCE(memo_id, table_id)` 兜底。
4. SQLite 无法就地删外键，因此重建该表：把 `ee_table_records` / `ee_table_versions` / `ee_table_commits` / `ee_table_memo_receipts` 的行先搬进无外键的 `*_stage` 暂存表并删掉子表，再删旧头表、把 `_next` 改名成 `ee_table_heads`，最后按正式名重建四张子表（外键指向 `ee_table_heads`）并从暂存表回填；`ee_table_search_*` 与 `ee_table_backfill_yield` 触发器、`memo_contents_for_read` 视图在最后重建。子表从不引用 `_next`，因此不依赖 `RENAME` 重写外键。

**D1 限制（实测）**：D1 的 `batch()` 本身是一个事务（任一条失败整批回滚），但 `PRAGMA legacy_alter_table` 是会话级设置，不会在 batch 的语句之间保留——这正是不依赖它的原因。同样不能依赖 `RENAME` 重写外键：SQLite 只在 `PRAGMA foreign_keys` 打开时才改子表的 `REFERENCES`，而桌面 applier 全程不开外键。

因此迁移既不使用 pragma，也不依赖改名重写，按「暂存子表行 → 换头表 → 按正式名重建子表」做：

1. `CREATE TABLE ee_table_heads_next`（新结构），从旧头表复制数据
2. `UPDATE ee_table_heads_next SET memo_id = table_id WHERE memo_id IS NULL`（回填，必须早于第 3 步，此时表还叫 `_next`）
3. 四张子表各 `CREATE TABLE IF NOT EXISTS *_stage`（无外键），`INSERT OR IGNORE ... SELECT * FROM` 原子表后 `DROP TABLE` 原子表
4. `DROP TABLE ee_table_heads`（此时已无子表引用）
5. `ALTER TABLE ee_table_heads_next RENAME TO ee_table_heads`
6. 以正式名重建四张子表（`REFERENCES ee_table_heads(workspace_id, table_id) ON DELETE CASCADE`），从 `*_stage` 回填后 `DROP TABLE` 暂存表
7. 重建 `ee_table_search_*` 触发器、`ee_table_backfill_yield` 触发器与 `memo_contents_for_read` 视图

本地 bun:sqlite 与 Miniflare D1 两条路径均已跑通（`table-storage-migration.integration.test.mjs` 29 pass）。

## 迁移失败与恢复

桌面端 applier（`crates/desktop-sidecar/src/database.rs`）按文件开事务，失败即整文件回滚。自托管端（`scripts/self-hosted-server.mjs`）虽然也包了事务，但执行用的是 Bun 的 `db.exec()`：语法错误或对象缺失会立即抛错，但 UNIQUE / NOT NULL / FOREIGN KEY 这类**约束错误可能被跳过**，单文件中间语句失败时事务仍会提交并把迁移记为已应用。因此恢复前必须备份，不能假设自托管端一定不会留下半套结构。

仓库**不依赖也不保证**单文件迁移的原子性，但随仓库发布的三个 applier 都没有「跑一半停下」的形态：自托管端用 `db.exec()` 跑整个文件，语法错误会中止并回滚，约束错误（UNIQUE、NOT NULL、FOREIGN KEY）则被跳过、文件照常跑完并提交；D1 本地 `d1 execute` 把整个文件交给一次 `batch()`，Miniflare 用 `transactionSync` 包住整批，本地失败会整文件回滚；桌面端按文件开事务、失败整文件回滚。只有远程 `migrations apply` 的 `/query` 路径尚未实测，理论上才可能逐条提交。因此真实留下 `*_next` / `*_stage` 中间表的来源是手工恢复，不是自动应用；诊断要分口径——桌面端看 `foreign_key_check`，自托管端不会停在语句之间，它的失败形态是 `foreign_key_check` 干净而 `memo_id IS NULL`。

- **0113 支持半途重跑。** 每个重建块都先 `CREATE TABLE IF NOT EXISTS` 把上次已经删掉的源表补回来，再用 `INSERT OR IGNORE` 把源表折进 `*_stage` 暂存表，最后按正式名重建子表、从暂存表回填并删掉暂存表；因此从任何语句边界重跑都收敛到同一结构，且不删任何行。反过来，**完整执行成功后的 0113 不能重跑**：复制会把 `memo_id` 写成 NULL 再回填 `memo_id = table_id`，而重跑时 `tbl_...` 子表在 `memos` 里没有对应行，回填就撞外键。以下两个「留下违约 / 留 NULL」的结果都只在「0113、0114 已应用、0115 尚未应用」的窗口成立；0115 之后再重放会响亮报错并整文件回滚。三个 applier 表现不同：桌面端（`crates/desktop-sidecar`）的迁移连接没有开 `PRAGMA foreign_keys`，回填会成功，把容器行（`memo_id` 变成 `base:<笔记ID>`）与每个 `tbl_...` 子表的 `memo_id` 都改写成自己的 `table_id`，留下「1 个容器 + N 张子表 = N+1 条」外键违约——之后 `planMemoBase` 的子表归属检查会抛 409 `table_ownership_conflict`（`planBaseContainer` 是同一路径的后一道），这个 base 再也存不回去；而且重放**当场**就丢数据，不只影响以后：0113 重建的表重新带上内联 `table_id ... UNIQUE`，两个 workspace 若共享同一个子表 id，`INSERT OR IGNORE` 会静默丢掉后一个 workspace 的表头；自托管端随后每张子表的单条 `INSERT ... SELECT` 又因外键违约被整条跳过，再 `DROP` 源表，records/versions/commits/receipts 直接清空（`foreign_key_check` 还是干净的，查不出来）；桌面端保住子表行，子表也指向真实父表，只有被丢表头的那个 workspace 的 4 行成为孤儿（实测 3 个头 + 4 个子表行 = 7 条违约，而不是 N+1），重放 0114 也清不掉。所以重放 0113 之后必须重放 0114，且这类重放只能当作灾难恢复，不能当作常规回滚；自托管端（Bun `db.exec()`）这条 UPDATE 被整条跳过、其余语句继续，容器行与所有子表的 `memo_id` 都留 NULL，读侧对子表只能兜底成 `tbl_...` 这种不存在的笔记 id，容器行仍可按 `table_id` 直接读取；D1 逐语句执行，在第 9 条 UPDATE 上抛 `FOREIGN KEY constraint failed` 并停住，数据不丢，重试仍停在这一条，需要人工处理（`already exists` 是 0114 的行为，见下条）。0115 之后再重放 0114 或 0115 则是响亮失败：0115 给 `ee_table_records` / `ee_table_versions` 加了列，0114 的暂存表仍是旧列数，灌进暂存表时就撞 `table ee_table_records_stage has 9 columns but 11 values were supplied`；0115 自己则撞 `duplicate column name: created_at`，两者都整文件回滚、数据不动。迁移器不会重复应用已记录的文件，这只影响手工重跑。
- **0114 不支持重跑，而且是故意的。** 它不在开头 `DROP TABLE IF EXISTS ee_table_heads_next`：残留的 `_next` 可能装着上一次中断的运行已经复制好、只差改名的表头，那条 DROP 会把它们当垃圾丢掉。现在残留 `*_next` 会让重跑停在第一条 `CREATE TABLE` 上并报 `table ee_table_heads_next already exists`，在任何一行被改写之前失败。但危险形态恰好没有残留：在打开了外键的库上、且 heads 里存在悬空 `memo_id` 时重放 0114，`INSERT ... SELECT` 会因外键违约被整条跳过，`_next` 因此为空，随后 `DROP` 原表就把 heads 与四张子表静默清空，`foreign_key_check` 也查不出来；恢复时必须先修归属或先关外键，不能直接重跑 0114。

恢复步骤（D1）：

1. 先备份：`wrangler d1 export <db> --output backup.sql`，或用 Dashboard 的 Export。
2. 0113 半途：直接重跑 0113，不需要清理。
3. 0114 半途：**先修头表，再倒暂存表**。头表：`ee_table_heads` 不存在而 `ee_table_heads_next` 在，就 `ALTER TABLE ee_table_heads_next RENAME TO ee_table_heads`；两者都在说明 `_next` 是残留副本，核对行数后可 `DROP TABLE IF EXISTS ee_table_heads_next`（子表现在指向正式名，不会再被级联清空）。再倒暂存表：正式子表 `X` 存在就 `INSERT OR IGNORE INTO X SELECT * FROM X_stage`，不存在就先按 `migrations/0114_base_table_heads_workspace_unique.sql` 里的建表语句把 `X` 建出来再回填，然后 `DROP TABLE X_stage`；某张暂存表不存在就跳过它。顺序不能反：子表外键指向 `ee_table_heads`，父表还没就位时回填会报 `no such table: main.ee_table_heads`。处理完再重跑 0114。
4. 0114 不会自动清理任何残留：报 `already exists` 说明上次运行停在中间，必须按上一步人工处理，重跑不会自愈。

回归测试见 `apps/api/src/base-storage-integrity.test.mjs` 的 `migration 0114 > a partial re-run refuses instead of dropping child rows`、`migration 0113 > a half-applied run can be replayed`、`migration 0113 > a replay after a completed run rewrites every owner with foreign keys off (desktop applier)` 与 `... leaves every owner NULL with foreign keys on (self-hosted applier)`、`migration 0113 > a replay of 0113 drops the workspace-scoped uniqueness that 0114 added` 与 `migration 0113 > replaying 0114 with dangling owners and foreign keys on empties the tables`、`migration 0113 > a replay with two workspaces sharing a table id drops the second workspace and every child row` 与 `... orphans every child row with foreign keys off (desktop applier)`，以及 `desktop applier (foreign keys off) > a full run leaves every child on ee_table_heads and foreign_key_check clean` 与 `... a replay of 0113 keeps every child on ee_table_heads instead of orphaning it`。

## 记录时间戳

`migrations/0115_table_record_timestamps.sql`

Base 笔记的正文是从共享存储重建的，而 `createdTime` / `updatedTime` 系统字段读的是 `TableRecord.createdAt` / `updatedAt`。旧存储只保存 `cells_json`，重建后这两个字段就是空的。

- `ee_table_records` 与 `ee_table_versions` 各加 `created_at TEXT`、`updated_at TEXT`，可空；用 `ALTER TABLE ADD COLUMN`，不重建表，D1 与自托管 SQLite 行为一致。
- `apps/api/src/shared-table-store.ts`：`normalizeSharedRecord` 保留时间戳；`rowStatement` 写入两列，冲突时 `created_at=COALESCE(ee_table_records.created_at,excluded.created_at)`（创建时间不可改写）、`updated_at=COALESCE(excluded.updated_at,ee_table_records.updated_at)`；`versionStatement` 同样写入，单条记录的 PUT 不带时间戳时沿用库里的值，历史 revision 才不会丢字段；`currentSnapshotPage` / `historicalSnapshotPage` 的 SELECT 补上两列，`snapshotResult` 只回填非空值。
- 老行的时间戳是 NULL，系统字段继续为空——不编造时间。

## 代码改动

- `apps/api/src/shared-table-store.ts`
  - `SharedHead.memo_id`；`head()` / `guard()` / `memoSnapshot()` 的归属 join 用 `COALESCE(h.memo_id, h.table_id)`
  - `memoHeads(workspace, memoId)`、`tableOwner(workspace, tableId)`、`readBaseContainer(workspace, memoId)`
  - `planMemoBase(...)` 返回语句数组，由调用方与正文放进同一个 `db.batch`；归属断言失败返回 409 `table_ownership_conflict`
- `apps/api/src/table-base-service.ts`：`readBaseDocument`（返回 `{ document, incomplete, missingTables }`，读失败的表不静默跳过）、`planBaseDocument`、`detachForeignTableIds`（创建时重映射同工作区已被占用的子表 id）、`baseStorageComplete`（容器、heads 与每表 `row_count` 三重校验）
- `apps/api/src/memo-service.ts`：创建/更新都把正文与全部子表语句放进同一批；`getMemoDetail` 在正文带 base 标记时用存储重建，读取不完整时保留原正文；存储不完整且提交的正文漏表时返回 409 `table_storage_incomplete`
- `apps/api/src/memo-duplicate-service.ts`：复制时为每张子表生成新 id、复制 head 与行、重映射附件 `resourceId`

## 实现结果

1. 正文保留序列化投影：`memo-service.ts` 用 `serializeTableBaseDocument(nextBase)` 生成 `content_markdown` / `content_json`，与全部子表语句在**同一个** `db.batch` 中提交；正文是备份通道与人工恢复的来源，读路径以共享存储为准。
2. 内容哈希同样基于归一化后的序列化结果，只改视图（分组、列宽、排序）的保存不会被判定为「无变化」而丢弃。
3. 子表 id：创建时若同工作区已有笔记占用该 id，服务端重新分配并同步改写 envelope 与 `activeTableId`；更新时归属不符返回 409，不再静默抢表。
4. 读路径：`getMemoDetail` 在正文带 base 标记时用 `readBaseDocument` 重建；读表失败时标记 `incomplete` 并保留原正文，保存时若正文缺表直接拒绝（409 `table_storage_incomplete`），避免用部分结果删掉整张表。
5. 全文搜索：`sharedTableSearch` 以笔记为锚点（`note.id = COALESCE(h.memo_id, h.table_id)`），子表命中的行归到所属笔记。
6. 附件释放以存储为准：`baseRemovedAttachmentIds` 取「该笔记全部子表行里引用的附件 id」减去「本次提交正文引用的 id」，只按 `type === "attachment"` 的字段取值；存储半写时也能安全释放，不会误删仍被别的表引用的文件。
7. 丢表判定只看容器：`dropped` 与当前容器 `currentContainer.tables` 取交集，库里遗留的 `memo_id` 为 NULL 的旧式表头不会被误判成「被丢掉的表」。
8. 存储拒绝可读：`table_storage_incomplete` / `table_ownership_conflict` 经 `getMemoSaveErrorReasonKey` 映射到 `editor.saveState.errorReason`，桌面与移动端（含离线重试队列）都显示「刷新后重试」，而不是通用保存失败。
9. 升级路径：正文里还带着信封的老笔记照常打开，第一次保存写入共享存储；`structured-base-storage-compatibility.test.mjs` 在 D1 与自托管 SQLite 两条后端上都覆盖了这段。
10. 记录时间戳：见上一节，`created_at` / `updated_at` 随行持久化，系统字段在重建后仍可读。

## 验证

| 项目 | 命令 | 结果 |
| --- | --- | --- |
| 类型检查 | `bun run typecheck` | 通过 |
| 移动端类型检查 | `bun run typecheck:mobile` | 通过 |
| Lint | `bun run lint` | 0 warnings / 1 error（`apps/web/src/lib/plugins/plugin-host.ts:565`，`main` 上既有） |
| Web 构建 | `bun run build:web` | 通过（`dist/sw.js`） |
| API + shared 单测 | `bun test apps/api/src packages/shared/src` | 1837 pass / 0 fail（174 文件） |
| 迁移 | `migrations/` 下 111 个文件（编号到 `0115`，缺 `0008`）依次 apply 到空 SQLite | 通过：`ee_table_heads` 主键为 `(workspace_id, table_id)`、子表外键指向 `ee_table_heads`、触发器与视图齐备、`PRAGMA foreign_key_check` 为空 |
| 迁移边界 | 0113 每个语句边界重放、0114 每个边界重跑 | 0113 全边界收敛；0114 无残留时收敛、有残留时响亮失败且零数据变化 |
| 多维表格 E2E | 8 个 spec 共 12 条（base / base-fields / option-colors / mvp / header-controls / narrow / virtual-grid / image-preview），`--timeout 180000` | 12 passed（3.2m） |

E2E 只覆盖「保存完成后刷新仍保留全部表，并且服务端随后追平」这条主路径：有待同步改动时刷新按钮本身就是禁用的，`flushPendingMemoUpdate` 返回 false 的兜底分支在界面上走不到，属防御性代码，暂无 E2E 覆盖。

手机端（390×844，@2x）截图见 `docs/changes/evidence/2026-12-03-base-shared-storage/`：网格、视图与工具面板（五种布局 + 字段配置 / 筛选 / 分组 / 排序）、更多菜单（含重命名与删除数据表）、记录面板，均走新的共享存储读取路径。

## 已知取舍

- 保存仍是整篇 Base 提交（客户端协议未变），服务端按表做行级 diff；行级增量同步留到后续。
- 装过 Base 的实例回滚到旧版服务端后读不到这些表（旧版只认 `edgeever-base-v1` 信封）。
- 未验证：D1 生产实例的混合版本升级（本地只有 miniflare D1 与 Docker SQLite 的迁移集成测试）。
- **正文保留序列化投影**：Base 笔记的 `memo_contents.content_markdown` 仍存 `serializeTableBaseDocument(base)`，`content_text` 存可读表格文本。原因是备份/版本历史/旧客户端的通道都只认正文与「一篇笔记一张表」的 `readBackupTablePage`，子表 `tbl_xxx` 与容器行 `base:<笔记ID>` 都取不到；若正文留空，导出会把表与记录整篇丢掉（已用探针确认：导出正文长度 0）。共享存储仍是读写的权威来源，正文只是备份投影。
- **待办（后续 PR）**：给备份协议加多表通道——`readBackupTablePage` 接受 `tableId`，客户端按 Base 的表清单逐表拉页，`ChunkedTableRestore` 的 `snapshot` 带 `tableId`；做完后可去掉正文投影。
