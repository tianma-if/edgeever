# 工作区附件库实施计划

> 状态：附件库、公开分享、站内分享、接收视图与统一分享管理已经落地。本文记录附件领域模型、实施决策、迁移结果、最终 API 契约和路由对照。
>
> 相关文档：分享管理的产品交互、权限矩阵、只读预览、下载、转存和验收结果见[分享管理与接收内容下载、转存设计](share-management-design.zh-CN.md)。

## 目标

把现有“绑定在单篇笔记上的附件”升级为工作区级附件库，并保留笔记内附件能力。

用户需要能够：

- 创建多级文件夹并查看直接子文件夹和文件。
- 新建纯文本文件或上传文件。
- 多选移动文件或文件夹。
- 在应用内打开和编辑常见纯文本、代码文件。
- 在笔记中上传新附件，或从附件库插入已有附件。
- 为文件或文件夹创建公开链接，并配置密码、有效期、自定义地址和访问统计。
- 将文件或文件夹站内分享给其他用户，并支持修改权限、有效期和撤销。
- 在“与我共享”和统一分享管理中预览、下载、转存和取消分享。
- 使用现有 API Token 访问目录级资源。
- 在图片、文档和其他 Tab 中查看整个工作区对应类别资源。

## 固定决策

- 上传大小链路保持现状：Web 在 5 MiB 以上切换到分片上传，普通单请求上传上限为 100 MiB，分片附件上限为 1 GiB，图片上限为 100 MiB。
- 在线文本编辑上限为 20 MiB。产品文案可显示为 20 MB，代码常量使用 20 MiB。
- 普通二进制文件上传仍要求至少 1 字节；纯文本文件的创建、编辑和保存允许 0 字节内容。
- 不按文件内容去重。相同内容允许存在多份资源，SHA-256 只用于完整性、ETag 和并发控制。
- 同一目录内文件名和文件夹名唯一，并共用命名空间；不同目录允许同名。
- 上传或移动发生重名时自动编号，例如 `报告 (2).pdf`；手工改名发生冲突时返回 `409 asset_name_conflict` 和可用的 `suggestedName`。
- 文件夹分享代表动态递归子树，移动资源后访问范围随之变化。
- 附件公开页面使用 `/share/asset/{code}`，单文件原文使用 `/share/asset/{code}/raw`，文件夹内文件使用 `/raw/{fileCode}` 和 `/files/{fileCode}`。
- 新增路由使用统一命名空间：
  - 资源所有者站内分享：`/api/v1/assets/files/:id/internal-shares`、`/api/v1/assets/folders/:id/internal-shares`。
  - 接收侧：`/api/v1/shared-with-me/assets/...`，沿用上游“与我共享”命名空间。
  - 跨类型分享管理：`/api/v1/shares/...`。
  - 路径层级只使用单个英文单词，不使用 `share-management`、`resource-bytes`、`batch-cancel` 等多词连字符片段。
- 不保留预发布阶段使用过的旧路由别名。`GET /api/v1/share-management`、`POST /api/v1/internal-shares/batch` 以及被重命名的旧路径均已移除。
- 公开分享随机地址仅使用 `[a-z0-9]`。API 创建可选 8–32 位，默认 16 位；自定义地址同样要求 8–32 位，且不能使用保留片段 `notebook`。
- `resources.public_code` 是文件夹分享中的单文件定位码，数据库默认生成 32 位 `[a-z0-9]` 随机值。
- 公开分享和站内分享的访问统计均为显式上报且默认关闭。只有 `trackViews=true` 时，内容成功打开后调用专用 `views` 接口才累加次数。
- 站内分享的 `showLocation` 默认为 `true`。关闭后，接收侧不展示来源工作区中分享根目录以上的路径。
- 公开笔记仍使用 `/share/note/{slug}`，原始内容统一使用 `/share/note/{slug}/raw`；旧 `.md` 链接以及旧单段 `/share/{slug}`、`/share/{slug}/raw` 保持可读。因此 `/share/asset` 是合法笔记地址，不需要把 `asset` 设为保留字。
- 站内分享必须支持授权、更新和撤销；公开分享和站内分享都具备完整生命周期。
- 首版附件目录浏览和写操作要求在线；已有缓存的文件内容仍可离线读取。
- 删除文件夹时递归软删除整个子树及其中的资源；子树内任一有效资源仍被笔记引用（包括回收站中的笔记）时，整次删除返回 `409 resource_in_use`，不产生部分删除。
- 删除文件夹保持同步请求，采用集合式递归 CTE 和有界并发对象清理，不引入后台任务、进度查询或幂等键。
- 分享管理不新增物化汇总表。列表由公开分享表和站内分享表按“方向 + 内容类型”实时聚合。

## 当前实现事实

- `resources` 已增加工作区、目录、类别、名称键、revision 和 `public_code`；`memo_id` 改为可空并只表示来源笔记。资源通过 `memo_resource_references` 与多篇笔记建立引用关系，不再通过来源笔记判断权限。
- 每个工作区存在一个隐藏根目录 `rf_root_<workspaceId>`；目录列表、搜索和移动均以 `resource_folders` 为准。
- 附件库 API、公开附件分享、附件站内分享、“与我共享”附件视图和 `/api/v1/shares/...` 分享管理 API 均已实现。
- 附件页和文件夹搜索使用服务端分页：目录条目接口返回直接子项，`/search` 接口递归搜索当前文件夹后代并返回相对路径。
- 删除文件夹采用同步请求：集合式递归 CTE 在同一个数据库批次中完成关联校验、资源与目录软删除和分享清理；成功后按本次 `deleted_at` 清理对象内容，外部 S3 删除最多 8 个并发请求。
- 附件页类别 Tab 直接查询工作区中的 `image`、`document`、`other` 资源；类别在写入时解析并持久化，不再依赖前端判断。
- 笔记编辑器和附件文本编辑器均使用 CodeMirror；语言包按需加载，Markdown 预览仅用于 1 MiB 以内内容。
- API Token 的附件访问同时受 `read:resources` / `write:resources` scope 和目录白名单约束；`NULL` 表示整个工作区，`[]` 表示无权限，非空数组表示所列目录及其后代。
- 公开附件分享在 Demo 模式下不可访问：公开读取返回 `404`，创建返回 `403 demo_mode_restricted`。
- 公开附件页面和接口设置 `X-Robots-Tag: noindex, nofollow, noarchive`。
- 分享管理、“与我共享”和站内分享管理接口要求交互式用户会话，不能由 Agent API Token 调用。
- 访问统计通过 `POST /share/asset/:code/views` 和 `POST /api/v1/shared-with-me/views` 等接口显式上报；普通列表、分页、预览和下载读取不会自动累加。
- `GET /api/v1/shared-with-me/summary` 只做一次存在性查询，检查接收授权、来源对象、所属工作区和账号状态是否可见；当前不按 `expires_at` 过滤。过期校验由列表、详情、内容访问、转存和显式访问上报接口执行。

## 领域模型

### 资源

`resources` 继续表示文件内容主体。

新增字段：

- `public_code`：文件夹分享中的单文件定位码，8–32 位 `[a-z0-9]`，唯一，默认 32 位随机值。
- `workspace_id`：资源所属工作区。
- `folder_id`：当前目录。
- `name_key`：NFKC 规范化后的小写名称键。
- `asset_category`：`image | document | other`。
- `revision`：元数据和内容变更版本。

调整：

- `memo_id` 改为可空，仅表示来源笔记。
- 资源 ID 保持不变，`/api/v1/resources/:id/blob` 继续作为稳定 URL。

### 文件夹

新增 `resource_folders`：

- `id`
- `workspace_id`
- `parent_id`
- `name`
- `name_key`
- `revision`
- `created_at`
- `updated_at`
- `deleted_at`

每个工作区有一个隐藏根文件夹。根文件夹不能移动、改名或删除，也不出现在普通列表中。

目录和资源共用同一个父目录命名空间；数据库部分唯一索引与触发器共同防止文件与文件夹跨表重名。删除目录会递归软删除整个子树及其中的资源，并同步清理子树内目录和资源的公开分享、站内分享。

关联校验和实际写操作位于同一个数据库批次：只要子树内任一有效资源仍被笔记引用（包括回收站中的笔记），整批更新都不生效并返回 `409 resource_in_use`，覆盖检查后又被关联的竞态。成功删除后按本次写入的 `deleted_at` 找出被删除的资源并尽力清理对象存储；清理失败只记录日志并留下孤立对象供后续回收，不恢复已不可见的资源记录。

### 笔记引用

新增 `memo_resource_references`：

- `memo_id`
- `resource_id`
- `created_at`

主键为 `(memo_id, resource_id)`。一篇笔记可以插入同一资源多次，但只保存一条引用关系。

附件改名时通过引用表找到关联笔记。笔记渲染优先从 `resourceId` 读取最新资源名称，保存到笔记内容中的名称只是兼容和导出缓存。

### 公开附件分享

新增 `asset_shares`：

- `id`
- `workspace_id`
- `resource_id` 或 `folder_id`
- `public_code`：公开 URL 中的 code；数据库约束允许历史 3–32 位，新 API 写入严格限制为 8–32 位 `[a-z0-9]`
- `token`：仅用于密码加密和 Cookie 签名，不暴露在公开 URL 中
- `password_hash`、`password_encrypted`
- `unlock_failed_count`、`unlock_window_started_at`、`unlock_blocked_until`
- `expires_at`
- `view_count`、`last_viewed_at`
- `track_views`：是否允许显式访问上报累加统计，默认 `0`
- `created_by`、时间字段

文件和文件夹分享使用同一张表，并通过检查约束保证只有一个目标。同一资源或同一文件夹最多保留一条 `asset_shares` 记录；重复创建返回已有记录。

### 站内分享

站内分享继续使用三类表：

- `internal_memo_shares`
- `internal_notebook_shares`
- `internal_asset_shares`

三张表共享以下分享属性：

- `permission`：`read | download`
- `expires_at`：`NULL` 表示永久有效
- `view_count`、`last_viewed_at`
- `track_views`：是否开启显式访问统计，默认关闭
- `show_location`：是否向接收者展示来源路径，默认开启
- `created_by`、`created_at`、`updated_at`

`internal_asset_shares` 通过检查约束保证 `resource_id` 与 `folder_id` 二选一，并对 `(resource_id, target_user_id)` 和 `(folder_id, target_user_id)` 分别建立唯一索引。

### 分享管理读取模型

分享管理不建立新表，也不提供 `GET /api/v1/shares` 聚合接口。服务端按 `direction`（`outgoing | incoming`）和 `kind`（`note | notebook | asset`）分别查询并聚合相关公开分享、站内分享和接收授权。

列表行表示“分享配置”或“接收授权”，不是内容自身。公开链接与站内分享互不覆盖；接收侧的祖先笔记本授权不展开为独立笔记接收记录。

### API Token 目录授权

在 `api_tokens` 增加：

- `resource_access_json`
- `resource_access_level`
- `resource_access_configured`

语义：

- `NULL`：工作区全部目录。
- `[]`：无目录权限。
- 文件夹 ID 数组：对应文件夹及其后代。
- `read`：只读。
- `write`：读取和写入。
- `resource_access_configured`：区分尚未配置的旧 Token 和明确配置为空白名单。

资源 API 必须同时通过 scope 和目录 ACL。移动操作要求源目录和目标目录都有写权限；目录浏览可经过祖先路径，但不能读取未授权子树内容。

## 名称规则

- 名称先去首尾空格，并使用 Unicode NFKC 规范化。
- `name_key` 使用规范化后的名称并转为小写。
- 文件与文件夹使用同一目录命名空间。
- 上传或移动发生冲突时，服务端按 `名称 (2).扩展名` 形式自动生成可用名称。
- 手工改名发生冲突时返回 `409 asset_name_conflict` 和 `suggestedName`，避免静默修改用户输入。
- 禁止空名称、`.`、`..`、路径分隔符和控制字符。
- 名称长度上限为 160 字符。

## 类别规则

- `image`：图片资源。
- `document`：PDF、Office、Markdown、TXT、CSV、代码、脚本、日志和电子书。
- `other`：音视频、压缩包、安装包、字体、镜像、数据库、设计文件、模型、证书和未知类型。

类别在写入和改名时解析并持久化。全局类别查询使用复合索引，不递归遍历目录。

## 在线文本编辑

### 支持范围

首版支持 `text/*`、JSON、XML、YAML、TOML、SQL、Markdown、CSS、JavaScript、TypeScript 及常见脚本和代码扩展名，也识别 `Dockerfile`、`.env*`、`.gitignore` 等常见文本文件名。图片始终不可作为文本编辑，`.DS_Store`、`.localized` 等二进制点文件也不可编辑。

### 限制与并发

- 最大 20 MiB；超过限制返回 `413 resource_too_large_to_edit` 或 `editable_text_too_large`。
- 仅支持严格 UTF-8；NUL 字节、无效 UTF-8 和明显二进制内容返回 `415 resource_not_editable` / `editable_text_binary`。
- 允许空文本文件和空内容保存；普通附件上传仍要求非空。
- 读取返回 `etag`，保存必须通过 `If-Match` 提供当前 ETag；缺失返回 `428 precondition_required`，陈旧 ETag 返回 `409 resource_conflict`。
- `etag` 来自内容 SHA-256。旧资源缺少 SHA-256 时，首次打开会在 20 MiB 上限内计算并持久化。
- 保存成功后刷新资源列表、统计和已打开引用。

### 性能

- CodeMirror 和代码语言包不进入附件页初始 bundle，语言扩展按文件类型异步加载。
- 编辑器提供行号、折叠、当前行高亮和自动换行。
- 加载和保存使用真实字节数；大文本内容不进入 React Query 缓存。
- Markdown 仅对 1 MiB 以内的内容使用只读 Tiptap 预览，更大的文件保持源码模式。
- 保存使用原始字节 PUT，避免 JSON 转义造成体积膨胀。

## REST API

以下为迁移完成后的当前 API 契约。除公开分享路由外，接口均位于当前工作区的认证上下文中；错误统一返回：

```json
{
  "error": {
    "code": "machine_readable_code",
    "message": "Human readable message",
    "details": {}
  }
}
```

### 认证与权限边界

- **附件库接口**：`/api/v1/assets...` 使用交互式会话或具备相应 scope 的 API Token。读取要求 `read:resources`，写入要求 `write:resources`；API Token 还必须通过附件目录 ACL。
- **公开附件分享**：`/share/asset/:code/...` 无需登录，但会校验密码、有效期、Cookie、密码尝试限流和 Demo 模式。
- **公开分享管理、站内分享、“与我共享”和 `/api/v1/shares...`**：要求交互式用户会话，Agent API Token 返回 `403`。
- **公开附件分享管理**：`/api/v1/assets/shares...` 要求交互式用户会话；Demo 模式禁止创建公开分享。

### 路由命名空间

| 命名空间 | 作用 |
| --- | --- |
| `/api/v1/assets...` | 资源所有者的附件库：目录、列表、搜索、上传、移动、改名、删除和文本编辑 |
| `/api/v1/assets/files/:id/internal-shares` | 资源所有者管理单个附件的站内分享 |
| `/api/v1/assets/folders/:id/internal-shares` | 资源所有者管理附件文件夹的站内分享 |
| `/api/v1/internal-shares/recipients` | 查询站内分享接收人，与上游原有接口保持一致 |
| `/api/v1/shared-with-me...` | 接收者的“与我共享”视图，覆盖笔记、笔记本和附件 |
| `/api/v1/shares...` | 跨内容类型的统一分享管理和转存 |
| `/share/asset/:code...` | 公开附件页面、数据、原文、下载、解锁和访问上报 |

### 附件库：目录与列表

| 方法 | 路径 | 查询参数 / 请求体 | 响应与关键行为 |
| --- | --- | --- | --- |
| `GET` | `/api/v1/assets` | `category=image\|document\|other`、`folderId`、`query`、`cursor`、`limit` | `limit` 被限制为 1–200，默认 100。`query` 匹配文件名和来源笔记标题；返回 `{ resources, summary?, nextCursor }`。仅在无 `cursor` 的首屏返回工作区或授权范围统计 `summary`。 |
| `GET` | `/api/v1/assets/tree` | 无 | 返回 `{ folders }` 嵌套目录树；API Token 受限时只返回可浏览的祖先与授权子树。 |
| `GET` | `/api/v1/assets/folders/:id/items` | `category`、`query`、`cursor`、`limit` | 返回 `{ folder, breadcrumb, folders, resources, nextCursor }`；`folders` 是直接子目录，`resources` 是当前目录直接资源。 |
| `GET` | `/api/v1/assets/folders/:id/search` | `query`、`limit` | 递归搜索当前目录的后代文件和文件夹，最大深度 64。`limit` 被限制为 1–100，默认 50。返回 `{ hits }`；每个命中含 `id`、`targetType`、`resourceId`、`title`、`folderId`、`relativePath`、`folderPath`、`mimeType`、`byteSize`、`assetType`。文件名和来源笔记标题均可命中。 |
| `GET` | `/api/v1/assets/folders/:id/breadcrumb` | 无 | 返回 `{ breadcrumb }`，从根目录到当前目录。 |
| `POST` | `/api/v1/assets/folders` | `{ name, parentId }` | 创建文件夹，返回 `201 { folder }`；同目录跨文件/文件夹重名返回 `409` 与 `suggestedName`。 |
| `PATCH` | `/api/v1/assets/folders/:id` | `{ name }` | 重命名文件夹；根目录返回 `400 resource_root_immutable`，冲突返回 `409`。 |
| `DELETE` | `/api/v1/assets/folders/:id` | 无 | 递归软删除该文件夹及其全部子目录和资源，返回 `{ ok: true }`。子树内任一资源仍被笔记引用时返回 `409 resource_in_use` 且不产生部分删除；关联校验与实际写操作在同一个数据库批次中完成。删除成功后清理子树内公开分享和站内分享，并尽力清理对象存储内容。 |

### 附件库：资源、移动和在线编辑

| 方法 | 路径 | 输入 | 响应与关键行为 |
| --- | --- | --- | --- |
| `POST` | `/api/v1/assets/folders/:id/files` | `multipart/form-data`，字段 `file`，可选 `resourceId` | 单请求上限 100 MiB；Content-Length 或实际文件超过上限返回 `413 multipart_upload_required`。空文件拒绝。成功返回 `201 { resource }`，图片走图片处理链路，其他文件走附件链路。 |
| `POST` | `/api/v1/assets/folders/:id/uploads` | `{ filename, mimeType?, byteSize, resourceId? }` | 启动可恢复分片上传。`byteSize` 必须是正安全整数；返回 `201 { upload }`，后续复用现有分片上传接口完成。 |
| `POST` | `/api/v1/assets/folders/:id/text` | `{ folderId, filename, content }` | 创建文本资源，返回 `201 { resource }`。允许 `content` 为空；当前处理器以请求体 `folderId` 为目标目录，路径 `:id` 应与 `folderId` 保持一致。 |
| `POST` | `/api/v1/assets/move` | `{ resourceIds, folderIds, targetFolderId }` | 每类 ID 最多 200 个、必须去重，且至少提供一个目标；在事务中移动。目标重名自动编号；文件夹不能移入自身或后代，否则返回 `409 resource_folder_cycle`；任一权限或对象错误使整批不生效。 |
| `PATCH` | `/api/v1/assets/files/:id` | `{ filename }` | 重命名资源并重新计算类别和 `name_key`；冲突返回 `409` 与 `suggestedName`。成功后会同步更新引用笔记中的资源标签。 |
| `DELETE` | `/api/v1/assets/files/:id` | 无 | 被任何笔记引用时返回 `409 resource_in_use`，包含 `memoReferenceCount`，在调用者具备笔记读取权限时还可返回非回收站 `memoReferences`。无引用时软删除资源、删除相关公开和站内分享，并尽力清理对象存储内容。 |
| `GET` | `/api/v1/assets/files/:id/content` | 无 | 仅可编辑文本且不超过 20 MiB。返回 `{ resource, text, language, byteSize, maxBytes, etag }`，并设置 `ETag` 与 `Cache-Control: no-store`。 |
| `PUT` | `/api/v1/assets/files/:id/content` | 原始 UTF-8 字节；请求头 `If-Match` 必填 | 保存文本内容；缺失 `If-Match` 返回 `428`，超过 20 MiB 返回 `413`，内容冲突返回 `409`。响应 `{ resource, etag }` 并设置新的 `ETag`。 |

### 附件库：公开分享管理

| 方法 | 路径 | 查询参数 / 请求体 | 响应与关键行为 |
| --- | --- | --- | --- |
| `GET` | `/api/v1/assets/shares` | `offset`、`limit` | 返回 `{ shares, nextOffset }`。`limit` 限制为 1–100，默认 50；按 `updated_at DESC, id DESC` 排序。仅列出当前工作区中目标仍有效的公开分享。 |
| `GET` | `/api/v1/assets/shares/:id` | 无 | 返回 `{ share }`，包含目标名称、路径、资源或文件夹摘要；有密码时向当前工作区内已认证的交互式用户返回恢复出的密码。 |
| `POST` | `/api/v1/assets/shares` | `{ resourceId? | folderId?, codeLength?, trackViews? }` | `resourceId` 与 `folderId` 必须二选一。`codeLength` 为 8–32，默认 16；`trackViews` 默认 `false`。同一目标重复创建返回已有记录，而不是创建第二条。成功返回 `201 { share }`；Demo 模式返回 `403`。 |
| `PATCH` | `/api/v1/assets/shares/:id` | `{ passwordProtected?, password?, code?, codeLength?, expiresAt?, trackViews? }` | 至少提供一个字段。`code` 可设为 8–32 位小写字母数字、设为 `null` 按 `codeLength` 重新生成；冲突返回 `409 asset_share_code_taken`。密码变更会重置密码尝试限流状态。 |
| `DELETE` | `/api/v1/assets/shares/:id` | 无 | 立即删除公开分享，后续访问失效；返回 `{ ok: true }`。 |

### 公开附件分享：公开读取与访问上报

| 方法 | 路径 | 输入 | 响应与关键行为 |
| --- | --- | --- | --- |
| `POST` | `/share/asset/:code/unlock` | `{ password }` | 校验分享密码并设置仅作用于该分享路径的访问 Cookie。不需要密码返回 `400 share_password_not_required`；密码错误返回 `403`；尝试过多返回 `429 share_unlock_rate_limited`；过期返回 `410 share_expired`。 |
| `POST` | `/share/asset/:code/views` | 无 | 显式访问上报。服务端重新校验分享存在、未过期及密码 Cookie；仅 `trackViews=true` 时原子递增，返回 `{ ok: true, tracked, viewCount?, lastViewedAt? }`。未开启统计时返回 `tracked: false`。 |
| `GET` | `/share/asset/:code/data` | `cursor`、`limit` | `limit` 限制为 1–200，默认 200。返回 `{ share: { share, target, folder, folders, resources, nextCursor } }`。首屏包含分享根目录以下完整目录树和第一页资源；后续游标页只返回下一页资源并沿用最新目录关系。单文件分享资源 URL 为 `/share/asset/{code}/raw`，文件夹内资源 URL 为 `/share/asset/{code}/raw/{publicCode}`。 |
| `GET` | `/share/asset/:code/raw` | 无 | 单文件分享原文。受密码保护且未解锁时 `302` 跳转到分享页并附带 `next`；解锁成功后以整页导航返回 `next` 指定的原始路径并直接显示内容。 |
| `GET` | `/share/asset/:code/raw/:fileCode` | 无 | 读取公开文件夹子树内指定 `resources.public_code` 的原文；资源必须仍在分享子树中。 |
| `GET` | `/share/asset/:code/files/:fileCode` | 无 | 下载公开文件夹子树内指定文件，响应带附件 `Content-Disposition`。 |

公开读取的通用行为：

- `/share/asset/*` 在 Demo 模式返回 `404`；所有响应设置 `X-Robots-Tag: noindex, nofollow, noarchive`。
- 资源或分享目标已删除、已撤销、已移出文件夹分享子树时返回 `404`。
- 分享过期返回 `410 share_expired`。
- 数据接口和访问上报在密码未解锁时返回 `403`；`raw` 和 `files` 在密码未解锁时跳转到 `/share/asset/{code}?next=...`，解锁成功后回到原路径，原始内容直接显示或下载直接开始。
- `GET /share/asset/:code/data`、原文和下载接口本身不会自动累加访问次数。

### 站内分享：所有者管理与批量接口

上游已有的笔记、笔记本和“与我共享”接口继续保留。本仓库为附件新增的所有者接口采用 `/internal-shares`，并在统一分享管理下新增批量授权和撤销。

#### 上游原有接口

| 方法 | 路径 | 输入 | 响应与关键行为 |
| --- | --- | --- | --- |
| `GET` | `/api/v1/internal-shares/recipients` | `q?` | 查询可分享接收人，最多 50 条；排除当前用户和禁用账号，支持用户名/显示名模糊匹配。响应 `{ recipients }`。 |
| `GET` | `/api/v1/memos/:id/internal-shares` | 无 | 查询笔记的站内分享列表，响应 `{ shares }`。 |
| `POST` | `/api/v1/memos/:id/internal-shares` | `{ userId? | username?, permission?, expiresAt?, trackViews?, showLocation? }` | 创建或更新对同一接收人的站内分享，返回 `201 { share }`。默认 `permission=read`、`trackViews=false`、`showLocation=true`。 |
| `DELETE` | `/api/v1/memos/:id/internal-shares/:userId` | 无 | 撤销笔记站内分享，返回 `{ ok: true }`。 |
| `GET` | `/api/v1/notebooks/:id/internal-shares` | 无 | 查询笔记本的站内分享列表，响应 `{ shares }`。 |
| `POST` | `/api/v1/notebooks/:id/internal-shares` | 同上 | 创建或更新笔记本站内分享，返回 `201 { share }`。 |
| `DELETE` | `/api/v1/notebooks/:id/internal-shares/:userId` | 无 | 撤销笔记本站内分享，返回 `{ ok: true }`。 |

接收用户不能是当前用户本人，也不能属于当前工作区；找不到或已禁用返回 `404`。

#### 附件所有者接口

| 方法 | 路径 | 输入 | 响应与关键行为 |
| --- | --- | --- | --- |
| `GET` | `/api/v1/assets/files/:id/internal-shares` | 无 | 查询文件的站内分享，响应 `{ shares }`。 |
| `POST` | `/api/v1/assets/files/:id/internal-shares` | `{ userId? | username?, permission?, expiresAt?, trackViews?, showLocation? }` | 创建或更新文件站内分享，返回 `201 { share }`；`permission` 默认 `read`，`showLocation` 默认 `true`，`trackViews` 默认 `false`。 |
| `DELETE` | `/api/v1/assets/files/:id/internal-shares/:userId` | 无 | 撤销文件站内分享，返回 `{ ok: true }`。 |
| `GET` | `/api/v1/assets/folders/:id/internal-shares` | 无 | 查询文件夹的站内分享，响应 `{ shares }`。 |
| `POST` | `/api/v1/assets/folders/:id/internal-shares` | 同上 | 创建或更新文件夹站内分享，返回 `201 { share }`。 |
| `DELETE` | `/api/v1/assets/folders/:id/internal-shares/:userId` | 无 | 撤销文件夹站内分享，返回 `{ ok: true }`。 |

#### 批量授权与撤销

旧的 `POST /api/v1/internal-shares/batch` 已按操作语义拆分并彻底移除，请求体不再包含 `action` 字段。

| 方法 | 路径 | 请求体 | 响应与关键行为 |
| --- | --- | --- | --- |
| `POST` | `/api/v1/shares/internal/grant` | `{ targets, userId? | username?, permission?, expiresAt?, trackViews?, showLocation? }` | 对同一接收用户批量创建或更新站内分享。`targets` 为 1–100 个 `{ kind: memo\|notebook\|resource\|folder, targetId }`；重复目标自动去重；响应 `{ changed, skipped, results }`。 |
| `POST` | `/api/v1/shares/internal/revoke` | `{ targets, userId }` | 批量撤销同一接收用户对指定内容的站内分享；`targets` 为 1–100；响应结构同上。 |

批量结果项为 `{ kind, targetId, status, targetKey }`，其中 `status` 为 `granted | revoked | skipped | missing`。`changed` 统计实际新增、更新或撤销数量，`skipped` 包含无变化、缺失或不存在授权等未改变项。只有当前操作者创建的分享可被更新或撤销，否则返回 `403`。

### “与我共享”：接收端接口

| 方法 | 路径 | 查询参数 | 响应与关键行为 |
| --- | --- | --- | --- |
| `GET` | `/api/v1/shared-with-me/summary` | 无 | 返回 `{ hasShared }`，判断接收者是否存在可见的站内分享来源：授权记录存在、来源工作区不是当前工作区、内容未删除且相关账号未禁用。当前不按 `expires_at` 过滤；过期校验由列表、详情、内容访问、转存和访问上报接口执行。 |
| `POST` | `/api/v1/shared-with-me/views` | JSON：`{ shareId, kind: note\|notebook\|asset }` | 接收侧显式访问上报。服务端验证接收资格、来源状态和有效期；仅 `trackViews=true` 时累加。过期返回 `410`，非接收者返回 `404`。 |
| `GET` | `/api/v1/shared-with-me/notebooks` | 无 | 返回 `{ notebooks }`，包含共享根、祖先关系和去重后的共享笔记本树。 |
| `GET` | `/api/v1/shared-with-me/memos` | `notebookId`、`q`、`cursor`、`limit` | 返回 `{ memos, nextCursor }`。`limit` 限制为 1–100，默认 60；`q` 匹配标题和正文搜索条件；可由直接笔记分享或祖先笔记本分享产生。 |
| `GET` | `/api/v1/shared-with-me/memos/:id` | 无 | 返回 `{ memo }` 详情、权限和分享元数据；不在有效共享范围内返回 `404`。 |
| `GET` | `/api/v1/shared-with-me/assets` | `q`、`sharedFrom`、`sharedTo`、`cursor`、`limit` | 返回 `{ assets, nextCursor }`。`limit` 限制为 1–100，默认 60；`sharedFrom` 为包含边界，`sharedTo` 为不包含边界的有效 ISO 时间。 |
| `GET` | `/api/v1/shared-with-me/assets/folders/:id/items` | `category`、`query`、`cursor`、`limit`、`includeRecursiveCounts=1` | 返回 `ResourceFolderItemsResponse`：`{ folder, breadcrumb, folders, resources, nextCursor }`。仅允许进入已共享文件夹子树；`query` 只过滤当前目录的直接文件名。`includeRecursiveCounts=1` 时返回递归文件/文件夹计数。 |
| `GET` | `/api/v1/shared-with-me/assets/folders/:id/search` | `query`、`limit` | 只搜索当前共享文件夹子树，返回 `{ hits }`。`limit` 限制为 1–100，默认 50；命中路径相对于被搜索根目录，不泄露分享根目录以上的祖先。 |

“与我共享”附件根列表的查询语义：

- `q` 模糊匹配文件名、文件夹名、分享发起人的用户名和显示名。
- 仅当 `q` 存在时才递归展开共享文件夹查找匹配文件；仅发起人命中时只返回共享根文件夹和直接共享文件，不展开所有后代文件。
- 直接共享文件、直接共享文件夹以及递归命中的后代文件合并后，按共享时间倒序和结果 ID 倒序分页，并按目标去重。直接文件分享优先于包含它的文件夹分享；多个文件夹匹配时使用最新的匹配分享。
- 嵌套文件沿用所属文件夹分享的分享时间、发起人和权限；分享时间范围过滤作用于该文件夹分享。
- 文件夹遍历最大深度 64。每页使用递归聚合查询完成过滤、去重、排序和分页，再批量加载结果路径，不按条目逐条查询。
- `showLocation=false` 时，返回路径和面包屑从分享根目录开始；为 `true` 时可展示来源工作区中的完整祖先路径。

### 统一分享管理 API

分享管理覆盖 `outgoing`（分享记录）和 `incoming`（接收记录），内容类型为 `note | notebook | asset`。旧聚合接口 `GET /api/v1/share-management` 已彻底移除，当前也不提供 `GET /api/v1/shares`。页面交互和验收规则见[分享管理设计](share-management-design.zh-CN.md)，本节只定义接口契约。

| 方法 | 路径 | 输入 | 响应与关键行为 |
| --- | --- | --- | --- |
| `GET` | `/api/v1/shares/counts` | 无 | 返回 `{ outgoing: { notes, notebooks, assets }, incoming: { notes, notebooks, assets } }`。 |
| `GET` | `/api/v1/shares/:direction/:kind` | 查询参数见下 | 返回 `{ records, totalCount, nextCursor }`。`totalCount` 在无游标首屏计算，后续页为 `null`。 |
| `GET` | `/api/v1/shares/:direction/:kind/:contentId` | `method?`、`shareId?` | 返回 `{ preview }`。同一内容可能同时公开和站内分享，客户端可用 `method` / `shareId` 精确绑定打开的记录。接收侧已过期返回 `410`，分享者仍可预览自己的内容。 |
| `GET` | `/api/v1/shares/:direction/:kind/:contentId/resources/:resourceId` | `method?`、`shareId?` | 校验资源属于该分享作用域，返回 `{ resource }` 元数据。 |
| `GET` | `/api/v1/shares/:direction/:kind/:contentId/resources/:resourceId/content` | `method?`、`shareId?`、`download?` | 返回资源字节。支持 `Range`；`download=1` 时接收记录必须具备 `download` 权限，否则 `403`，并设置附件 `Content-Disposition`。源对象缺失返回 `409 shared_resource_missing`。 |
| `POST` | `/api/v1/shares/transfers` | `{ records, targetNotebookId?, targetFolderId? }` | 将接收记录复制到当前用户工作区，返回 `{ transferred, notes, notebooks, assets }`。详见下方转存限制。 |
| `POST` | `/api/v1/shares/outgoing/cancel` | `{ items: [{ method, kind, contentId }] }` | 批量取消自己创建的分享；`items` 为 1–100；响应 `{ ok: true, cancelled, missing }`。包含他人创建的分享时返回 `403`。 |
| `DELETE` | `/api/v1/shares/outgoing/:kind/:contentId` | 查询参数 `method=public\|internal` 必填 | 取消单条公开分享或整组站内分享，返回 `{ ok: true }`；不存在返回 `404`。 |
| `PATCH` | `/api/v1/shares/outgoing/:kind/:contentId` | 查询参数 `method=internal` 必填；JSON：`{ recipientIds, permission, expiresAt, trackViews, showLocation }` | 在事务中替换/更新接收人集合及统一设置。`recipientIds` 为 1–100；过期时间必须是未来时间；只允许修改自己创建的站内分享。成功返回 `{ share }`。 |
| `DELETE` | `/api/v1/shares/incoming/:kind/:shareId` | 无 | 删除当前用户的一条直接接收授权；服务端从会话取得用户 ID，只删除 `target_user_id` 匹配的记录，不删除源内容。返回 `{ ok: true }`。 |

列表查询参数：

- `cursor`：绑定当前排序的不透明稳定游标；与 `sortBy` / `sortDir` 不匹配返回 `400 invalid_cursor`。
- `limit`：必须是 1–50 的整数，默认 20；非法值返回 `400 invalid_limit`。
- `q`：服务端搜索。附件文件夹分享会递归匹配后代文件名，并把命中项放在该分享记录的 `searchHits` 中，不伪造独立分享记录。
- `method=public|internal`：分享方式筛选；接收记录本身只有 `internal`。
- `permission=read|download`：接收及站内分享权限筛选。
- `status=valid|expired`：按服务端当前时间判断。
- `sharedFrom`、`sharedTo`：`YYYY-MM-DD` 分享日期范围；服务端按 UTC 日边界转换，结束日期包含当天。
- `sortBy=title|method|owner|path|permission|createdAt|expiresAt|status|viewCount`。
- `sortDir=asc|desc`；`createdAt`、`expiresAt`、`viewCount` 默认降序，其余默认升序。

列表记录的关键字段：

- 标识与内容：`id`、`kind`、`method`、`contentId`、`shareId`、`shareIds`、`title`、`notebookId`、`notebookName`、`path`、`metadata`、`searchText`。
- 分享与权限：`owner`、`recipients`、`permission`、`expiresAt`、`status`、`createdAt`、`updatedAt`。
- 能力位：`canPreview`、`canCopy`、`canDownload`、`canTransfer`、`canManage`、`canDeleteRecord`、`inherited`。
- 公开链接：`link`、`rawLink`、`customCode`、`passwordProtected`、`password?`、`viewCount`、`lastViewedAt`、`trackViews`、`showLocation`。
- 附件：`resourceId`、`folderId`、`assetType`、`mimeType`、`byteSize`，文件夹搜索时附带 `searchHits`。

转存限制与行为：

- `records` 为 1–100 条，每条包含 `{ kind, contentId, shareId, assetSelection? }`。
- `assetSelection` 仅用于文件夹分享，包含 `includeNodeIds` 和 `excludeNodeIds`，各最多 1000 个 ID，不能重叠；超出分享子树返回 `400 invalid_selection`。
- 单次转存最多包含 100 篇笔记、100 个文件和 64 MiB 文件字节；超限返回 `413 transfer_too_large`。
- 笔记转存必须提供 `targetNotebookId`；附件默认转存到工作区根目录，也可指定 `targetFolderId`。目标不存在返回 `404`。
- 转存前先校验来源分享仍有效、当前用户有转存权限、源对象存在及批次总量；随后深复制为当前工作区的新记录。名称冲突自动编号。
- 接收分享已过期返回 `410`；无转存权限返回 `403`；源对象缺失返回 `409 shared_resource_missing`。

### 访问统计与位置展示

- `trackViews` 在公开分享创建、站内分享创建和批量授权中默认关闭。
- 客户端在内容成功加载或打开只读预览后显式调用对应 `views` 接口，每次打开上报一次；列表、分页、内容读取、下载和原文读取接口不自行累加。
- 公开分享返回 `tracked`、可选的 `viewCount` 和 `lastViewedAt`；站内分享使用相同响应结构。
- 分享过期后访问上报返回 `410`；密码未解锁的公开附件上报返回 `403`；非接收者的站内上报返回 `404`。
- `showLocation` 仅控制来源路径展示，不改变实际权限；关闭后，接收侧路径、面包屑和搜索结果都从被分享的根目录开始。

### 迁移完成后的路由对照

以下旧路径均已移除，不保留兼容别名。数据库表结构迁移与路由重命名相互独立；API 不因兼容原因继续接受旧地址。

| 能力 | 旧路径 | 当前路径 |
| --- | --- | --- |
| 文件站内分享查询/创建 | `/api/v1/assets/files/:id/grants` | `/api/v1/assets/files/:id/internal-shares` |
| 文件站内分享撤销 | `/api/v1/assets/files/:id/grants/:userId` | `/api/v1/assets/files/:id/internal-shares/:userId` |
| 文件夹站内分享查询/创建 | `/api/v1/assets/folders/:id/grants` | `/api/v1/assets/folders/:id/internal-shares` |
| 文件夹站内分享撤销 | `/api/v1/assets/folders/:id/grants/:userId` | `/api/v1/assets/folders/:id/internal-shares/:userId` |
| 接收附件列表 | `/api/v1/assets/received` | `/api/v1/shared-with-me/assets` |
| 接收附件文件夹条目 | `/api/v1/assets/received/folders/:id/items` | `/api/v1/shared-with-me/assets/folders/:id/items` |
| 所有者文件夹搜索 | `/api/v1/assets/folders/:id/search-hits` | `/api/v1/assets/folders/:id/search` |
| 接收文件夹搜索 | `/api/v1/assets/received/folders/:id/search-hits`、`/api/v1/assets/received/folders/:id/search` | `/api/v1/shared-with-me/assets/folders/:id/search` |
| 收件人查询 | `/api/v1/share/recipients`（本仓库曾改） | `/api/v1/internal-shares/recipients`（上游原路径） |
| 批量站内授权 | `/api/v1/internal-shares/batch`（`action=grant`） | `/api/v1/shares/internal/grant` |
| 批量站内撤销 | `/api/v1/internal-shares/batch`（`action=revoke`） | `/api/v1/shares/internal/revoke` |
| 分享与接收统计 | `/api/v1/share-management/counts` | `/api/v1/shares/counts` |
| 按方向和类型列表 | `/api/v1/share-management/:direction/:kind` | `/api/v1/shares/:direction/:kind` |
| 内容预览 | `/api/v1/share-management/preview/:direction/:kind/:contentId` | `/api/v1/shares/:direction/:kind/:contentId` |
| 共享资源信息 | `/api/v1/share-management/resources/:direction/:kind/:contentId/:resourceId` | `/api/v1/shares/:direction/:kind/:contentId/resources/:resourceId` |
| 共享资源内容 | `/api/v1/share-management/resource-bytes/:direction/:kind/:contentId/:resourceId` | `/api/v1/shares/:direction/:kind/:contentId/resources/:resourceId/content` |
| 转存 | `/api/v1/share-management/transfers` | `/api/v1/shares/transfers` |
| 批量取消分享 | `/api/v1/share-management/outgoing/batch-cancel` | `/api/v1/shares/outgoing/cancel` |
| 单条取消分享 | `/api/v1/share-management/outgoing/:kind/:contentId?method=...` | `/api/v1/shares/outgoing/:kind/:contentId?method=...` |
| 更新站内分享 | `/api/v1/share-management/outgoing/internal/:kind/:contentId` | `/api/v1/shares/outgoing/:kind/:contentId?method=internal` |
| 删除接收记录 | `/api/v1/share-management/incoming/:kind/:shareId` | `/api/v1/shares/incoming/:kind/:shareId` |
| 聚合分享列表 | `GET /api/v1/share-management` | 已彻底移除，不提供替代聚合接口 |

### 常见状态码

- `400`：参数类型、枚举、日期范围、非法游标、空选择或无效移动请求。
- `403`：缺少 scope、目录 ACL 拒绝、非分享创建者操作、密码未解锁、无下载/转存权限或 Demo 模式限制。
- `404`：资源、目录、分享或接收授权不存在，或当前用户无权感知该对象。
- `409`：名称冲突、文件夹循环、资源被笔记引用（包括删除文件夹时命中子树内资源）、内容并发冲突、分享地址重复或源对象缺失。
- `410`：分享已过期。
- `413`：超过上传或文本编辑限制、转存批次超限。
- `415`：文件类型不支持在线文本编辑、二进制内容或非 UTF-8 文本。
- `428`：文本保存缺少 `If-Match`。
- `429`：分享密码尝试过多。

## API 流程

### 独立上传与分片上传

1. 客户端在浏览器端校验文件；普通附件至少 1 字节，文本文件可创建为空。
2. 小于等于 5 MiB 可由 Web 单请求上传；更大文件使用可恢复上传。
3. `POST /api/v1/assets/folders/:id/files` 接收 multipart `file`；`POST /api/v1/assets/folders/:id/uploads` 只创建上传会话。
4. 服务端解析目标目录、MIME 和类别，分配不冲突名称。
5. 上传完成后写入资源和目录索引，返回稳定 `Resource`。
6. 单请求超过 100 MiB 返回 `413 multipart_upload_required`；分片上传总大小仍受现有 1 GiB 上限约束。

### 笔记中插入或上传附件

1. 打开附件选择器，按目录、类别和搜索条件调用分页 API。
2. 插入已有附件时只保存资源 ID，不上传新字节，也不复制资源记录。
3. 从笔记编辑器上传新附件时沿用现有上传流程，记录当前笔记为来源；默认进入工作区根目录，之后可在附件库中移动。
4. 保存笔记时解析资源 ID 并写入 `memo_resource_references`。

### 移动、改名与删除

1. 批量移动在一个数据库事务中执行；服务端同时检查源目录和目标目录写权限。
2. 目标重名自动编号；文件夹移动到自身或后代返回 `409 resource_folder_cycle`。
3. 手工改名先检查同目录文件和文件夹命名空间；冲突返回 `409` 和 `suggestedName`。
4. 改名成功后，通过引用表更新关联笔记中的资源标签；笔记 revision CAS 冲突时不会覆盖并发编辑。
5. 删除文件夹时，服务端用集合式递归 CTE 在同一个数据库批次中完成关联校验、资源软删除、分享清理和目录软删除；任一资源仍被笔记引用时整批不生效并返回 `409 resource_in_use`，不会按目录逐项遍历或产生部分删除。
6. 删除单个资源前检查全部 `memo_resource_references`；只要存在引用，包括引用笔记位于回收站，也返回 `409 resource_in_use`。
7. 删除单个无引用资源时，先软删除并清理公开/站内分享，再尽力删除对象内容；对象清理失败只留下可后续回收的孤立对象，不会留下仍可见但内容已丢失的资源行。

### 公开分享

1. 调用 `POST /api/v1/assets/shares` 为单个资源或文件夹创建分享，服务端生成随机 code。
2. 通过 `PATCH /api/v1/assets/shares/:id` 配置密码、有效期、自定义地址和访问统计开关。
3. 公开页读取 `/share/asset/:code/data`；文件夹分享首屏返回目录树和第一页文件，后续通过 `nextCursor` 继续读取。
4. 密码保护时先调用 `/unlock`，服务端设置该分享路径范围的 Cookie；如果解锁入口带有 `next`，页面随后回到原原始内容或下载路径，否则加载数据和原文。
5. 开启 `trackViews` 时，客户端在数据或内容成功展示后调用 `/share/asset/:code/views`。
6. 撤销分享后记录立即删除，公开访问返回 `404`；过期返回 `410`。

### 站内分享与“与我共享”

1. 所有者通过资源下的 `/internal-shares` 接口或 `/api/v1/shares/internal/grant` 授权给其他工作区用户。
2. 服务端校验接收用户非本人、非当前工作区、未禁用，并写审计日志。
3. 接收者通过 `GET /api/v1/shared-with-me/assets` 查看直接分享和命中的递归文件；进入共享文件夹后使用 `/items` 分页浏览，使用 `/search` 递归搜索。
4. 接收者预览后按需调用 `POST /api/v1/shared-with-me/views`；系统只对开启 `trackViews` 的授权计数。
5. 所有者可逐用户撤销、批量撤销或在统一分享管理弹窗中更新接收人集合、权限、有效期、访问统计和位置展示。
6. 接收者可调用 `DELETE /api/v1/shares/incoming/:kind/:shareId` 删除自己的直接接收记录；源内容和其他接收者不受影响。

### 分享管理与转存

1. 分享管理页分别请求 `GET /api/v1/shares/counts` 和各“方向 + 类型”列表，不请求聚合接口。
2. 列表在服务端执行搜索、筛选、排序、游标分页和能力位计算；附件文件夹搜索通过 `searchHits` 返回后代命中。
3. 预览根据记录绑定的 `method` 和 `shareId` 调用预览接口；附件内容按需请求元数据或字节，下载时必须重新校验权限。
4. 接收内容转存调用 `POST /api/v1/shares/transfers`，在目标笔记本或附件文件夹中创建深复制。
5. 转存失败不会将过期、无权限或源对象缺失误报为成功；超限返回明确 `413`。
6. 取消分享从列表删除对应公开链接或站内分享组；接收者删除记录只移除自己的直接授权。

## UI 方案

### 附件页

- 顶部显示面包屑和当前目录；工具栏提供新建文件夹、新建文件、上传、移动、分享和显示模式。
- 当前目录列表展示直接子文件夹和资源；类别 Tab 展示整个工作区对应类别。
- 文件悬停时在删除按钮旁显示编辑按钮，仅对可编辑文本显示。
- 搜索使用 `/api/v1/assets/folders/:id/search` 递归命中当前子树，命中结果展示相对路径；普通列表使用稳定游标分页。
- 新建文本文件可先创建空文件再进入编辑器；保存由 ETag 并发控制。

### 附件选择器

- 目录树或面包屑导航，服务端搜索、类别筛选和分页。
- 多选后返回资源 ID，不复制字节。
- 展示名称、类型、大小、来源笔记和路径。

### 文本编辑器

- 独立全屏编辑视图，显示文件名、路径、大小、语言和编码状态。
- 保存、关闭、冲突提示和未保存离开确认。
- 支持空文件；20 MiB 以上、二进制或非 UTF-8 文件不进入编辑模式。

### 分享管理

- 文件、文件夹、笔记和笔记本共用 `/api/v1/shares/...` 分享管理页面，但按“方向 + 类型”独立分页。
- 公开链接创建使用 8–32 位滑杆，默认 16 位；自定义地址同样为 8–32 位小写字母或数字，不允许 `-`、`_` 和保留片段 `notebook`；清除后按当前长度重新生成随机 code。
- 文件夹分享只有一个分享 code，不同文件通过 `resource.publicCode` 组成 `/raw/{fileCode}` 与 `/files/{fileCode}`。
- 公开页区分原始内容与下载地址；图片预览使用 raw，下载按钮使用 files 路由。
- 站内分享标签页展示接收人、统一权限、覆盖数量和访问情况，并支持逐人或整组撤销。
- 分享记录中的公开链接显示密码遮罩和复制入口；站内记录显示接收人、权限、访问统计和最近访问时间。
- 接收记录显示分享人、来源路径、状态、权限及预览/下载/转存/删除记录操作。
- “与我共享”根页保持搜索框和时间范围控件并排；文件名、发起人和共享时间可以组合过滤。
- 搜索输入使用防抖；过期请求取消，下一批加载期间保留上一批结果。
- 递归搜索命中在父记录内展示文件名、分享人、共享时间和相对路径；当前文件夹搜索直接替换目录列表并展示相对路径。
- 接收侧 `showLocation=false` 时隐藏分享根目录以上的路径。
- 复用现有密码、有效期、二维码、Tooltip、撤销和确认弹窗组件。

### API Token

- Token 编辑器提供附件目录树和只读/读写级别选择。
- 选择目录时同时包含后代目录并显示继承关系；空白名单表示明确无权限，而非全部目录。
- 资源读取、上传、改名、移动和删除都使用同一套目录 ACL 校验。

## Migration

附件库与分享管理由以下递增迁移组成，不修改已经执行过的旧 migration：

| Migration | 作用 |
| --- | --- |
| `0124_attachment_library.sql` | 建立 `resource_folders`、每工作区根目录、跨表命名空间保护、重建 `resources` 并回填 `workspace_id` / `folder_id` / `name_key` / `asset_category` / `public_code`，建立 `memo_resource_references`、`asset_shares`、初始 `internal_asset_shares`，为资源上传和待处理资源补 `folder_id`，并为 `api_tokens` 增加附件目录授权字段。 |
| `0125_share_management.sql` | 为 `notebook_shares` 增加有效期与访问统计；重建 `internal_memo_shares`、`internal_notebook_shares`、`internal_asset_shares`，将权限扩展为 `read | download`，增加有效期、访问次数和最近访问时间，同时保留原有 ID、外键和唯一约束。 |
| `0126_share_management_queries.sql` | 为分享记录、接收记录、创建者过滤和按时间排序补充索引。 |
| `0127_share_privacy_and_tracking.sql` | 为公开分享增加 `track_views`，为站内分享增加 `track_views` 和 `show_location`，默认访问统计关闭、来源位置展示开启。 |

附件库迁移步骤：

1. 创建 `resource_folders` 和每工作区根目录。
2. 创建 `memo_resource_references`、`asset_shares`、`internal_asset_shares`，并为资源与公开分享生成 code。
3. 为 `api_tokens` 增加目录授权字段。
4. 为资源增加工作区、目录、名称键、类别、revision，重建备份触发器和依赖约束。
5. 把现有资源回填到工作区根目录，并按 `memo_id` 建立笔记引用。
6. 对根目录中同名资源按稳定顺序自动编号，回填 `name_key` 和 `asset_category`。
7. 增加目录、类别、引用、上传和分享索引。
8. 分享管理迁移再补充有效期、权限、访问统计与隐私字段及其索引。

补充约束：

- `resources.public_code` 使用数据库随机默认值，避免 `INSERT ... RETURNING` 在触发器补值前返回 `NULL`。
- `asset_shares.public_code` 由服务端生成或接收用户自定义值；`token` 仍只用于密码加密和 Cookie 签名。
- 迁移不删除对象存储文件，不改变资源 ID 和对象键。
- 历史 `asset_shares.public_code` 的数据库检查仍兼容 3–32 位；新建和修改分享的 API 校验为 8–32 位。
- 路由迁移不依赖额外数据库结构，但客户端、服务端和测试必须同时使用最终路径；不保留 `grants`、`received`、`share-management`、`internal-shares/batch` 等旧入口。

## ZIP v4 备份兼容

附件库和分享元数据之外，归档需要完整进入备份恢复链路，不能只依赖笔记内附件副本：

- 归档继续使用 `manifest.json`，出现附件库结构时升级为格式版本 `4`。
- `resource-folders.json` 保存工作区附件目录及父子关系。
- `resource-library.json` 保存独立附件、所属目录、归档路径和多个 `memoIds` 引用。
- v1、v2、v3 归档仍可导入；缺少附件库条目时按空目录和空独立附件处理。
- v4 校验目录 ID 唯一；存在目录时只能有一个根目录；目录父链必须完整且不能成环。
- v4 校验独立附件位于归档目录中，`memoIds` 全部指向归档内笔记。
- 资源计数包含笔记附件和独立附件；同一资源被多篇笔记引用时只保存一份文件内容。
- 恢复顺序为提示词、笔记本、附件目录、笔记、附件内容。独立附件找不到目标目录时返回明确错误，不回退到根目录。
- 归档根目录映射到目标工作区根目录；直接位于归档根目录下的独立文件恢复时使用目标根目录 ID。
- 恢复同名文件时自动编号，并让所有相关笔记继续引用同一份恢复后的资源。

公开文件夹分享的读取使用游标分页：

- `GET /share/asset/:code/data?cursor=&limit=`
- 首屏返回完整目录树和分享子树第一页资源；后续页只返回下一页资源，不重复读取目录树。
- `nextCursor=null` 表示加载完成；资源移动进出分享子树后，后续页按最新目录关系生效。
- 每个资源返回 `publicCode`，用于构造该文件的 raw 和 download 地址。

## 实施状态

| 阶段 | 内容 | 状态 |
| --- | --- | --- |
| 1 | 附件目录、资源、引用、公开分享、站内分享、上传字段和 API Token ACL 迁移 | 已完成 |
| 2 | 目录 CRUD、面包屑、分页列表、递归搜索、上传、移动、改名、删除和文本编辑 API | 已完成 |
| 3 | Web 附件页、服务端分类 Tab、搜索和分页 | 已完成 |
| 4 | 笔记附件选择器、引用持久化和多笔记共享引用 | 已完成 |
| 5 | 20 MiB 文本编辑、CodeMirror 懒加载、ETag / If-Match 并发控制 | 已完成 |
| 6 | 公开附件分享、站内附件分享、接收视图、密码/过期/撤销/限流 | 已完成 |
| 7 | 分享管理聚合查询、预览、下载、转存、批量取消、接收记录删除和访问统计 | 已完成 |
| 8 | 路由命名空间统一、旧路径移除和迁移文档同步 | 已完成 |

## 测试与验收重点

- 旧库迁移后资源数量、ID、对象键和笔记引用不变。
- 同目录文件重名自动编号；不同目录允许同名；文件与文件夹跨表重名冲突。
- 文件夹不能移动到自身或后代；批量移动任一权限或循环错误时整批不生效。
- 普通附件上传空文件被拒绝；新建和保存 0 字节文本文件成功。
- 20 MiB 文本可编辑，超过 20 MiB 返回 `413`；二进制或非 UTF-8 返回 `415`；陈旧 ETag 返回 `409`。
- 多笔记引用同一附件，改名后显示一致；被引用资源不能直接删除，包括引用笔记位于回收站时。
- 删除文件夹会递归软删除全部后代目录和资源，清理其公开/站内分享并尽力删除对象内容；子树内任一资源仍被笔记引用（包括回收站笔记）时整次删除返回 `409 resource_in_use`，不产生部分删除，同批次条件写同时覆盖检查后被重新关联的竞态。
- 深层或宽目录树使用集合式递归 CTE 和有界并发对象删除，不按节点逐条查询或无限创建并发请求。
- 备份和 Markdown 导出不会遗漏来源笔记已进入回收站、但仍有效的资源。
- 文件夹分享只能访问子树中的资源；移动资源进出子树后后续读取立即生效。
- 公开分享密码、过期、cookie、限流、Demo 模式、撤销和 `X-Robots-Tag` 行为正确。
- 显式访问上报只对 `trackViews=true` 的分享计数；列表、预览读取、分页和下载不自动增加浏览量。
- `showLocation=false` 时，共享附件路径、面包屑和搜索命中不泄露分享根目录以上的祖先。
- “共享给我”附件搜索每页使用一次 HTTP 请求和有界 SQL 查询完成过滤、去重、排序与路径加载；仅发起人命中时不会展开整个共享文件夹。
- 重叠的文件夹分享和直接文件分享按目标去重；已删除的后代目录和资源被排除。
- 分享管理列表首屏返回 `totalCount`，后续页返回 `null`；游标与排序不匹配返回 `400`。
- 分享管理附件搜索递归命中后代文件并以 `searchHits` 聚合到父记录。
- 转存预校验权限、过期、源对象存在性和 100 篇笔记 / 100 个文件 / 64 MiB 上限；名称冲突自动编号。
- 接收者只能删除自己的直接授权；分享者只能取消和修改自己创建的分享。
- API Token 目录 ACL 同时约束列表、读取、上传、改名、移动和删除；移动要求源和目标写权限。
- 路由测试确认旧路径不存在，最终路径全部注册并且不含连字符多词片段。

## 风险和回滚

最高风险是资源表重建、跨工作区分享授权和分享管理的组合查询。

回滚策略：

- 数据库新增表和字段保持向后兼容；迁移期间不删除旧资源。
- 资源 ID、对象键和原 blob URL 保持不变。
- 路由、客户端和测试一起发布；当前不保留旧 API 别名，应用回滚必须同时回退服务端、Web 客户端和调用测试。
- 已写入的对象和附件库数据保留；对象清理失败的孤立对象通过后续垃圾回收处理。
- 分享撤销和接收记录删除立即生效，不增加隐藏字段，也不保存已取消记录。
- 迁移前使用真实旧库副本验证；失败时恢复数据库快照，不通过修改已执行 migration 修复。

未验证项：

- 代表性数据量下 D1 的目录树、类别、递归搜索和分享管理查询计划。
- 超大或极深目录树在同一个同步请求内删除时的实际耗时与平台请求时限边界。
- 单个资源被大量笔记引用时的改名同步成本。
- 超大共享文件夹转存时的内存峰值和失败补偿清理。
