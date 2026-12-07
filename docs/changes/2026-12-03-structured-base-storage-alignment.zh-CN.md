> 已被 [`2026-12-03-base-shared-storage.zh-CN.md`](../design/2026-12-03-base-shared-storage.zh-CN.md) 取代：Base 不再使用 `edgeever-base-v1` 信封，改为直接写入共享记录存储。本文件保留为第二轮评审时的分析记录。

# Base 信封与 #879 共享记录存储的对齐

## 问题与目标

第二轮评审要求：在维护者决定 Base 如何契合 #879（多维表格改用共享记录存储）之前，不要合入
这个新的可编辑信封；同时要求给出 D1 与 Docker SQLite 上的混合版本升级、回滚证据。

本文件回答两件事：

1. Base 信封不是第二种记录格式，而是**只包住既有单表负载的容器**；把它拆成 #879 的「一条记录
   一行」是逐表的机械映射，不需要二次迁移。
2. 版本错配时到底会发生什么：新服务端 + 旧客户端、坏嵌套表、以及回滚到旧服务端，逐条给出
   可复现的断言。

## 允许的变更与验收

本文件不新增运行时行为，只补测试与说明：

- `apps/api/src/structured-base-storage-compatibility.test.mjs`（新增）：同一组兼容性用例分别在
  **D1 适配器契约**（`D1DatabaseShim`，与 Cloudflare 的 `prepare/bind/all/first/run/batch` 同形）
  与 **自托管 SQLite**（`createSelfHostedStorageAdapter`，Docker 镜像使用）上执行；另有一条用例
  通过 `fetchEdgeEverApp` 走真实 HTTP 路由。
- `packages/shared/src/table-base.test.mjs`：新增「base storage stays compatible with shared record
  storage (#879)」两条用例，断言信封内每张表的负载与独立单表笔记**逐字节相同**，且按
  `(workspace_id, table_id, position)` 拆行后重建完全无损。
- 验收命令见文末「完成核对」。

### 信封里到底存了什么

`TableBaseDocument` 只有三样东西：`schemaVersion`、`tables[]`（`id` / `name` / `content`）、
`activeTableId`。其中 `content` 就是既有单表笔记正文里的那一段
`<!-- edgeever-table-v1:<base64url> -->`，没有重新编码，也没有改变字段或记录的形状。

因此一张表在信封里和在独立笔记里是同一个负载：

```
独立单表笔记  = <!-- edgeever-table-v1:… -->
Base 信封     = <!-- edgeever-base-v1:<base64url({ tables: [{ content: "<!-- edgeever-table-v1:… -->" }] })> -->
```

### 映射到 #879

| 本 PR 的信封字段 | #879 目标 | 说明 |
| --- | --- | --- |
| `tables[].id` | `table_id` | 已有稳定 ID，迁移时直接沿用 |
| `tables[].name` | 表元数据 | 只影响展示 |
| `tables[].content` | 该表的字段元数据 + 逐条记录行 | 解析后按 `(workspace_id, table_id, record_id)` 写行，`cells` 进 JSON 列 |
| 表内 `records[].id` | 记录主键 | 已在负载里，不需要重新生成 |
| 表内 `view` / 命名视图 | 视图元数据 | 与 #805 已合并的命名视图一致 |
| `activeTableId` | 界面状态 | 不属于存储语义，可不迁移 |

拆分是逐表的：`parseTableBaseDocument` → 每张表 `parseTableDocument(content)` → 每张表各自
产生一批记录行。整个过程不跨表、不依赖信封，所以 #879 的迁移器把 Base 当成「N 张表」处理即可，
与处理 N 个独立单表笔记的路径相同。

### 版本错配时的实际行为

| 场景 | 结果 |
| --- | --- |
| 新服务端 + 旧客户端（只回写 Markdown 回退） | `table_base_update_required`（409），正文与附件都不动 |
| 新服务端 + 嵌套表损坏的信封 | `invalid_table_base`（400），正文与附件都不动 |
| 库里已存在坏嵌套表（守卫上线前写入） | 仍可用合法内容修复保存，不会 500，附件不会被释放 |
| 回滚到旧服务端 + 旧客户端保存 | 信封标记丢失（旧服务端没有守卫，这一点无法用代码阻止）；**附件不会被删**，因为旧服务端只认单表标记，看不懂信封时按「没有表」处理；若存在历史快照，`restore_memo_revision` 可原样恢复 |

最后一行是本 PR 无法消除的残余风险，只能靠运维约定（回滚前先导出 Base 笔记）与快照恢复兜底。
快照按「内容变化且距上次快照 ≥ 5 分钟」生成，因此不能假设任意时刻都有快照。

## 保持不变

- 单表笔记（`edgeever-table-v1`）的读写路径、正文格式与 `TableEditorPane` 行为不变。
- `schemaVersion` 仍为 4；本 PR 之后不再改动信封形状，等 #879 定案。
- 附件的引用与回收语义与单表一致：只有「保存成功后确认被移除」的资源才会释放。

## 完成核对

```
bun test apps/api/src/structured-base-storage-compatibility.test.mjs   # 9 pass / 53 expect
bun test packages/shared/src/table-base.test.mjs                      # 10 pass / 90 expect
bun test apps/api/src/database-write-optimizations.test.mjs           # 21 pass / 144 expect
bun run typecheck && bun run typecheck:mobile && bun run lint && bun run build:web
```

反向验证：把 `memo-service.ts` 里的 `if (unreadableTable)` 改成 `if (false && unreadableTable)`，
兼容性用例在两个后端上各失败一条（4 pass / 2 fail），恢复后全绿。

未覆盖：真实 Cloudflare D1 实例与真实旧版 Docker 镜像的升级/回滚演练。本机只能覆盖到适配器
契约与 SQLite 引擎这一层；#879 的验收清单要求的「真实旧版镜像 + 同一测试卷跑升级、中断续跑、
回滚」需要在发布流程里执行。


## 追加修复：自动保存窗口内重载会丢表

用户试用时新建第二张数据表后直接刷新页面，表消失；随后队列又把两张表推上服务端，形成「界面 1 张、服务端 2 张」的错位。

根因是 `BaseEditorPane` 的自动保存有 `EDITOR_LOCAL_SAVE_DELAY_MS` 防抖：这段时间内新建/删除/重命名的表只存在于 React state，IndexedDB 镜像仍是旧内容，重载自然回到旧表。

修复（`apps/web/src/components/base/BaseEditorPane.tsx`）：

- 新增 `saveStructureNow()`，在 `createTable`、`deleteTable`、`commitTableRename`（内联改名）、`submitTableDialog`（手机端改名弹窗）之后立即落盘，跳过防抖。
- `save()` 改为串行：保存进行中若又来结构改动，置 `pendingSaveRef` 并在 `finally` 补跑一次，避免同 `expectedRevision` 并发触发 409。
- 其余编辑（单元格、字段、视图）仍走防抖：重载或关闭标签时有 `beforeunload` 确认框兜底；但在应用内直接切到另一条笔记不会触发该确认框，最后 1.2 秒内的编辑仍可能丢失（与 markdown 编辑器等既有行为一致，本 PR 未改变）。

回归：`tests/e2e/structured-table-base.spec.ts` 新增 `keeps a table added right before a reload`——点新建后轮询 IndexedDB 镜像长度变大即 `page.reload()`，重开断言 2 张表且服务端最终 2 张（不再等「已保存」提示）。

残余风险：字段/单元格编辑仍依赖 1200ms 防抖，窗口内强制关闭标签只能靠浏览器确认框兜底。
