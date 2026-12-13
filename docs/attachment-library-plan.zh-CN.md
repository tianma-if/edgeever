# 工作区附件库实施计划

## 目标

把现有“绑定在单篇笔记上的附件”升级为工作区级附件库，并保留笔记内附件能力。

用户需要能够：

- 创建多级文件夹。
- 新建纯文本文件或上传文件。
- 进入文件夹查看直接子文件夹和文件。
- 多选移动文件或文件夹。
- 在应用内打开和编辑常见纯文本、代码文件。
- 在笔记中上传新附件，或从附件库插入已有附件。
- 分享文件或文件夹，并通过链接读取原始内容。
- 使用现有 API Token 访问目录级资源。
- 在图片、文档和其他 Tab 中查看整个工作区对应类别资源。

## 固定决策

- 上传大小链路保持现状，不修改单请求阈值、分片阈值、图片上限或附件上限。
- 在线文本编辑上限为 20 MiB。产品文案可显示为 20 MB，代码常量使用 20 MiB。
- 不按文件内容去重。相同内容允许存在多份资源，SHA-256 只用于完整性、ETag 和并发控制。
- 同一目录内文件名和文件夹名唯一，并共用命名空间。
- 不同目录允许同名。上传或移动发生重名时自动编号，例如 `报告 (2).pdf`。
- 空文件不能上传、保存或替换。新建文本文件先在客户端对话框编辑，提交非空内容后才创建资源。
- 文件夹分享代表动态递归子树，移动资源后访问范围随之变化。
- 附件公开链接使用 `/share/asset/{code}`，单文件原文使用 `/share/asset/{code}/raw`。
- 新增附件路由每一级使用语义明确的单个英文单词，不使用连字符拼接路径，例如使用 `grants`、`received`、`recipients`。
- 随机 code 仅使用 `[a-z0-9]`，创建时可选 8–32 位，默认 16 位；自定义 code 为 3–32 位并直接替换随机 code。
- 笔记短链仍匹配单段 `/share/{slug}`，因此 `/share/asset` 仍是合法笔记地址，不需要把 `asset` 设为保留字。
- 附件站内共享必须支持撤销；公开分享和站内共享都具备完整生命周期。
- 首版附件目录浏览和写操作都要求在线；已有缓存的文件内容仍可在离线状态读取。
- 首版删除文件夹只允许空目录，避免隐式递归删除。

## 当前实现事实

- Web 客户端超过 5 MiB 后自动切换到 5 MiB 分片上传。
- 普通服务端上传接口上限为 100 MiB，分片附件上限为 1 GiB，图片上限为 100 MiB。
- `resources.memo_id` 当前为必填，资源权限通过所属笔记所在笔记本判断。
- `resources` 当前没有文件名唯一约束，也没有工作区或目录字段。
- 附件页当前一次最多读取 500 条后在前端筛选。
- 当前 `other` Tab 的筛选逻辑无法命中普通附件，因为所有附件都被当作文档。
- 笔记编辑器使用 CodeMirror；附件文本编辑器同样使用 CodeMirror，代码语言包按需加载，Markdown 仅对 1 MiB 以内的文档渲染预览。

## 领域模型

### 资源

`resources` 继续表示文件内容主体。

新增字段：

- `public_code`: 文件夹分享中的单文件定位码；8–32 位 `[a-z0-9]`，默认 32 位随机值。
- `workspace_id`: 资源所属工作区。
- `folder_id`: 当前目录。
- `name_key`: 规范化后的名称键。
- `asset_category`: `image | document | other`。
- `revision`: 元数据和内容变更版本。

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

每个工作区有一个根文件夹。根文件夹不出现在普通列表中。

### 笔记引用

新增 `memo_resource_references`：

- `memo_id`
- `resource_id`
- `created_at`

主键为 `(memo_id, resource_id)`。一篇笔记可以插入同一资源多次，但只保存一条引用关系。

附件改名时通过引用表找到关联笔记。笔记渲染优先从 `resourceId` 读取最新资源名称，保存到笔记内容中的名称只是兼容和导出缓存。

### 分享

新增 `asset_shares`：

- `id`
- `workspace_id`
- `resource_id` 或 `folder_id`
- `public_code`: 公开 URL 中的 code，3–32 位 `[a-z0-9]`
- `token`: 仅用于密码加密和 Cookie 签名，不暴露在公开 URL 中
- `password_hash`
- `password_encrypted`
- `expires_at`
- `view_count`
- `last_viewed_at`
- `created_by`
- 时间字段

文件和文件夹分享使用同一张表，并通过检查约束保证只有一个目标。

### API Token 目录授权

在 `api_tokens` 增加：

- `resource_access_json`
- `resource_access_level`

语义与笔记本白名单一致：

- `NULL`: 工作区全部目录。
- `[]`: 无目录权限。
- 文件夹 ID 数组: 对应文件夹及其后代。

资源 API 必须同时通过 scope 和目录 ACL。移动操作要求源目录和目标目录都有写权限。

## 名称规则

- 名称先去首尾空格。
- 使用 Unicode NFKC 规范化。
- `name_key` 使用规范化后的名称并转为小写。
- 文件与文件夹使用同一目录命名空间。
- 上传或移动发生冲突时，服务端自动生成可用名称。
- 手工改名发生冲突时返回 `409`，并返回建议名称，避免静默修改用户输入。
- 禁止空名称、`.`、`..`、路径分隔符和控制字符。
- 名称长度沿用当前 160 字符上限。

## 类别规则

- `image`: 图片资源。
- `document`: PDF、Office、Markdown、TXT、CSV、代码、脚本、日志、电子书。
- `other`: 音视频、压缩包、安装包、字体、镜像、数据库、设计文件、模型、证书和未知类型。

类别在写入时解析并持久化。全局类别查询使用复合索引，不递归遍历目录。

## 在线文本编辑

### 支持范围

首版支持：

- `text/*`
- JSON、XML、YAML、TOML、SQL
- Markdown
- CSS、JavaScript、TypeScript 及常见脚本和代码扩展名

不支持的资源不显示编辑按钮。

### 限制

- 最大 20 MiB。
- 仅支持 UTF-8。
- 检测 NUL 字节和明显的二进制内容。
- 空内容不能保存。
- 使用资源 revision 和内容 SHA-256 进行并发控制。
- 保存成功后刷新资源列表、统计和已打开引用。

### 性能

- 编辑器按需加载，不在附件页初始 bundle 中加载代码语言包。
- CodeMirror 和代码语言包不进入附件页初始 bundle，语言扩展按文件类型异步加载。
- 源码编辑器使用 CodeMirror，提供行号、折叠、当前行高亮和自动换行。
- 输入过程中不反复计算 UTF-8 Blob 大小；加载和保存时使用真实字节数，新建文件对话框使用防抖字节统计。
- Markdown 仅对 1 MiB 以内的内容使用只读 Tiptap 预览，更大的文件保持源码模式。
- 20 MiB 内容不进入 React Query 缓存。
- 编辑器状态只保留当前文件，离开页面后释放。
- 保存使用原始字节 PUT，避免 JSON 转义额外放大。
- 桌面 Web 端已按 20 MiB 上限完成编辑性能验证。

## REST API

### 目录

- `GET /api/v1/assets?category=&folderId=&query=&cursor=&limit=`
- `GET /api/v1/assets/tree`
- `GET /api/v1/assets/folders/:id/breadcrumb`
- `GET /api/v1/assets/folders/:id/items?cursor=&limit=`
- `POST /api/v1/assets/folders`
- `PATCH /api/v1/assets/folders/:id`
- `DELETE /api/v1/assets/folders/:id`

### 资源

- `POST /api/v1/assets/folders/:id/files`
- `POST /api/v1/assets/folders/:id/uploads`
- `POST /api/v1/assets/folders/:id/text`
- `PATCH /api/v1/assets/files/:id`
- `DELETE /api/v1/assets/files/:id`
- `GET /api/v1/assets/files/:id/content`
- `PUT /api/v1/assets/files/:id/content`

内容更新使用 `If-Match`。兼容现有 `PUT /api/v1/resources/:id/blob` 和笔记绑定上传接口。

### 批量移动

`POST /api/v1/assets/move`

请求包含文件 ID、文件夹 ID 和目标文件夹 ID。一个批次在一个事务中完成，任何权限或循环目录错误都会使整批失败。

### 分享

- `GET /api/v1/assets/shares`
- `POST /api/v1/assets/shares`
- `PATCH /api/v1/assets/shares/:id`
- `DELETE /api/v1/assets/shares/:id`
- `POST /share/asset/:code/unlock`
- `GET /share/asset/:code/data?cursor=&limit=`
- `GET /share/asset/:code/raw`
- `GET /share/asset/:code/raw/:fileCode`
- `GET /share/asset/:code/files/:fileCode`

公开页面为 `/share/asset/{code}`。密码、过期、Cookie、限流、二维码和撤销逻辑复用现有分享代码。未设密码的公开链接和原文链接无需登录；受密码保护的原文请求会先跳转到分享页并携带 `next`，解锁成功后返回原请求。Cookie 只用于在当前浏览器记住该分享已通过密码验证，不是公开访问的前置登录条件。

### 站内共享

- `GET /api/v1/share/recipients?q=`
- `GET /api/v1/assets/files/:id/grants`
- `POST /api/v1/assets/files/:id/grants`
- `DELETE /api/v1/assets/files/:id/grants/:userId`
- `GET /api/v1/assets/folders/:id/grants`
- `POST /api/v1/assets/folders/:id/grants`
- `DELETE /api/v1/assets/folders/:id/grants/:userId`
- `GET /api/v1/assets/received`
- `GET /api/v1/assets/received/folders/:id/items?category=&query=&cursor=&limit=`

站内共享 UI 同时提供授权和撤销，不保留只能添加、不能取消的中间状态。

## API 流程

### 独立上传

1. 客户端校验非空。
2. 客户端按现有大小规则选择单请求或分片。
3. 服务端解析目标目录和类别。
4. 服务端分配不冲突名称。
5. 上传完成后创建资源并写入目录索引。
6. 返回稳定资源 URL。

### 笔记中插入已有附件

1. 打开附件选择器。
2. 服务端按目录、类别和搜索条件分页返回资源。
3. 用户多选后，编辑器插入图片、PDF 或普通附件节点。
4. 保存笔记时解析资源 ID 并更新 `memo_resource_references`。
5. 不上传新字节，也不复制资源记录。

### 笔记中上传新附件

1. 使用现有上传流程。
2. 资源归属当前笔记来源；笔记编辑器上传默认进入工作区根目录，之后可在附件库中移动。
3. 插入编辑器后保存引用。

### 改名

1. 服务端校验目录内唯一性并更新资源 revision。
2. 通过引用表查找关联笔记。
3. UI 优先按资源 ID 显示最新名称。
4. 使用笔记 revision CAS 更新已保存标签。
5. CAS 冲突不覆盖笔记，后续保存或修复任务再同步。

### 删除

1. 检查 `memo_resource_references`。
2. 被引用时默认阻止，并返回引用数量。
3. 无引用时软删除资源。
4. 文件夹只在没有文件和子文件夹时允许删除。

## UI 方案

### 附件页

- 顶部显示面包屑和当前目录。
- 工具栏提供新建文件夹、新建文件、上传、移动、分享、显示模式。
- 文件夹和文件使用统一列表项。
- 文件悬停时在删除按钮旁显示编辑按钮，仅对可编辑文本显示。
- 类别 Tab 展示整个工作区对应类别，目录视图只展示当前目录直接子项。
- 搜索和分页由服务端执行。

### 附件选择器

- 目录树或面包屑导航。
- 服务端搜索。
- 图片、文档和其他筛选。
- 多选。
- 显示名称、类型、大小和路径。

### 文本编辑器

- 独立全屏编辑视图。
- 文件名、路径、大小和编码状态清晰可见。
- 保存、关闭和冲突提示。
- 未保存离开确认。

### 分享

- 文件和文件夹共用分享管理列表。
- 创建公开链接时用滑杆选择 8–32 位随机 code，默认 16 位；批量创建时每个目标使用当前选择长度。
- 自定义 code 为 3–32 位小写字母或数字，不允许 `-`、`_`；保存后直接替换当前 code，清除后按当前长度重新生成随机 code。
- 文件夹分享只有一个分享 code，不同文件通过 `resource.publicCode` 组成 `/raw/{fileCode}` 与 `/files/{fileCode}`。
- 公开页区分原始内容与下载地址；图片预览使用 raw，下载按钮使用 files 路由。
- 站内共享标签页展示每位接收人的覆盖数量，并允许直接取消已有共享。
- 复用现有密码、过期、二维码和撤销组件。

### API Token

- 在 Token 编辑器中增加附件目录树。
- 支持只读和读写。
- 显示继承后代的权限说明。

## Migration

附件分享 URL 调整直接修改尚未发布的 `migrations/0117_attachment_library.sql`，不为尚未投入使用的旧附件分享链接另加兼容 migration。

迁移步骤：

1. 创建 `resource_folders` 和每工作区根目录。
2. 创建 `memo_resource_references`、`asset_shares`、`internal_asset_shares`，并为资源和公开分享写入 `public_code`。
3. 为 `api_tokens` 增加目录授权字段。
4. 为资源增加 `workspace_id`、`folder_id`、`name_key`、`asset_category`、`revision`。
5. 把现有资源回填到工作区根目录，并按现有 `memo_id` 建立引用。
6. 对根目录中的同名资源按稳定顺序自动编号。
7. 回填 `name_key` 和 `asset_category`。
8. 重建资源备份触发器，使其按 `workspace_id` 工作。
9. 增加目录、类别、引用和分享索引。

`resources.public_code` 使用数据库随机默认值，避免 `INSERT ... RETURNING` 在触发器补值前返回 `NULL`。`asset_shares.public_code` 由服务端生成或接收用户自定义值；`token` 继续只作为密码加密与 Cookie 签名材料。迁移不删除对象存储文件，不改变资源 ID 和对象键。

## ZIP v4 备份兼容

附件库需要完整进入备份恢复链路，不能只依赖笔记内的附件副本。

- 归档继续使用 `manifest.json`，并在出现附件库元数据时升级为格式版本 `4`。
- 新增 `resource-folders.json`，保存工作区附件目录及父子关系。
- 新增 `resource-library.json`，保存独立附件、所属目录、归档路径和多个 `memoIds` 引用。
- v1、v2、v3 归档仍可导入，缺少附件库条目时按空目录和空独立附件处理。
- v4 校验目录 ID 唯一；存在目录时必须只有一个根目录；目录父链必须完整且不能成环。
- v4 校验独立附件位于归档目录中，且 `memoIds` 全部指向归档内笔记。
- 资源计数包含笔记附件和独立附件；同一资源被多篇笔记引用时只保存一份文件内容。
- 恢复顺序为提示词、笔记本、附件目录、笔记、附件内容。独立附件找不到目标目录时返回明确错误，不回退到根目录。
- 归档根目录会映射到目标工作区根目录。直接位于归档根目录下的独立文件在恢复时使用空目录 ID；非根目录缺失时仍返回明确错误。
- 恢复同名文件时自动改名，并让所有相关笔记继续引用同一份恢复后的资源。

文件夹分享的公开读取接口使用游标分页：

- `GET /share/asset/:code/data?cursor=&limit=`
- 首屏返回完整目录树元数据和当前分享子树的第一页资源；后续页只返回下一页资源，不重复读取目录树。
- `nextCursor` 为 `null` 表示加载完成；移动资源进出分享子树后，后续读取按最新目录关系生效。
- 每个资源返回 `publicCode`，用于构造该文件的 raw 和 download 地址。

## 实施顺序

### 阶段 1: 数据模型和迁移

- 在尚未发布的 `0117_attachment_library.sql` 中完成附件库和分享 URL 所需结构，不为未启用的附件分享另加 migration。
- 更新共享类型、schema 和映射。
- 补旧库迁移测试。
- 完成标准：现有附件仍能按 ID 读取，旧笔记仍能加载附件。

### 阶段 2: 目录和资源 API

- 目录 CRUD、面包屑和当前目录列表。
- 资源类别、分页、搜索、改名、移动和删除。
- 独立上传复用现有上传服务。
- 完成标准：API 集成测试覆盖同名、跨目录、递归移动和空文件。

### 阶段 3: 附件页

- 目录导航、工具栏、上传、新建、移动、改名、删除。
- 类别 Tab 服务端筛选。
- 完成标准：Web 可完成完整目录管理流程。

### 阶段 4: 笔记附件选择器

- 选择器、引用保存、插入图片/PDF/普通文件和表格字段。
- 完成标准：同一附件可被多篇笔记引用，不重复上传。

### 阶段 5: 在线文本编辑

- 20 MiB 限制、文本识别、带按需语言支持的 CodeMirror 编辑器、ETag 保存和冲突处理。
- 完成标准：常见代码文件可打开、编辑、保存，空文件和并发冲突被拒绝。

### 阶段 6: 分享和 Token ACL

- 文件/文件夹分享。
- 原始内容访问。
- Token 目录 ACL。
- 完成标准：密码、过期、撤销和后代目录权限测试通过。

## 测试计划

- 旧库迁移后资源数量、ID、对象键和笔记引用不变。
- 同目录文件重名自动编号。
- 不同目录允许同名。
- 文件与文件夹同名冲突。
- 文件夹不能移动到自身或后代。
- 批量移动权限失败时整批不生效。
- 空文件上传、新建保存和内容替换全部失败。
- 20 MiB 文本可编辑，超过 20 MiB 返回明确错误。
- 并发内容更新返回 `409`。
- 多笔记引用同一附件，改名后显示一致。
- 被引用资源不能直接删除，包括引用笔记位于回收站的情况。
- 备份和 Markdown 导出不会遗漏来源笔记已进入回收站、但仍有效的资源。
- 文件夹分享只能访问子树中的资源。
- 公开分享分页只在首次访问时计一次浏览量。
- 公开文件夹分享的后续游标页不会重复读取后代目录列表。
- 删除附件或文件夹时同步清理站内共享授权。
- “共享给我”的附件页按页批量读取目录路径，不按条目逐条递归查询。
- 并发跨表重名会返回 `409` 和可用的建议名称。
- Token 目录 ACL 同时约束列表、读取、上传、改名和移动。
- 类别查询不会遍历文件夹。
- 分页游标稳定且不会重复返回。

## 风险和回滚

最高风险是资源表迁移和权限判断。

回滚策略：

- 所有新增表和字段保持向后兼容。
- 资源 ID、对象键和原 blob URL 不变。
- 不保留尚未启用的旧附件分享 URL 契约，最终契约从 `/share/asset/{code}` 开始。
- 迁移、路由和 UI 一起发布；应用回滚依赖向后兼容的表结构和保留的旧接口。
- 迁移期间不删除旧资源。
- 应用回滚时旧接口仍能读取已迁移资源。
- 资源表重建前必须通过真实旧库副本测试，失败时恢复数据库快照。

未验证项：

- 代表性数据量下 D1 的目录树和类别查询计划。
- 单个资源被大量笔记引用时的改名成本和读取预算。
