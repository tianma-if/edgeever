# EdgeEver 插件开发指南

[English](plugin-development.md)

EdgeEver 支持 **客户端插件（JavaScript）** 与 **无代码主题扩展（声明式 JSON）**，可通过官方市场、公开 GitHub 仓库或 Manifest 地址安装，并随工作区在 Web 与桌面端自动同步（Android / iOS 原生端暂不运行插件）。

> [!NOTE]
> **安全模型**：客户端插件采用受信任代码模型（类似 Obsidian），启用即授予在客户端 JS 环境执行的信任。`permissions` 与 `networkHosts` 仅用于安装/更新时向用户披露范围，不构成强制沙箱；桌面插件还可通过客户端桥访问本地数据与 Agent 能力。主题包为纯声明式 JSON，不执行任何 JavaScript。

---

## 目录

- [核心能力一览](#核心能力一览)
- [插件规范与 API 速查](#插件规范与-api-速查)
  - [1. 插件清单（`manifest.json`）与入口](#1-插件清单manifestjson与入口)
  - [2. API 命名空间速查](#2-api-命名空间速查)
  - [3. 宿主托管设置（`settings` Schema）约束](#3-宿主托管设置settings-schema约束)
  - [4. 首页工作台卡片（`ui.workbench`）](#4-首页工作台卡片uiworkbench)
  - [5. 桌面窗口材质（`ui.window`）](#5-桌面窗口材质uiwindow)
  - [6. 特殊笔记的读取与细项编辑](#6-特殊笔记的读取与细项编辑)
  - [7. 事件清单（`PluginEventMap`）](#7-事件清单plugineventmap)
  - [8. 标准错误码（`PLUGIN_API_ERROR_CODES`）](#8-标准错误码plugin_api_error_codes)
- [主题扩展（Theme Manifest）](#主题扩展theme-manifest)
  - [清单约束与模式匹配](#清单约束与模式匹配)
  - [支持的令牌（Tokens）](#支持的令牌tokens)
- [打包、分发与本地调试](#打包分发与本地调试)
  - [打包规范](#打包规范)
  - [GitHub 分发](#github-分发)
  - [本地调试](#本地调试)

---

## 核心能力一览

面向开发者与用户，EdgeEver 扩展体系开放六大类核心能力：

- **笔记与结构化内容**：检索/读写 Markdown 笔记、笔记本树、标签、模板、历史版本与附件资源；并针对**思维导图/流程图/架构图、多维表格、海报、信息图**提供带乐观并发校验的专用结构化编辑 API。
- **编辑器交互与自定义块**：读取/替换活动编辑器选区与实时文档（保留未保存草稿），注册自定义块级 `edgeever-plugin-embed` 渲染器。
- **宿主界面扩展**：注册全局/工具栏命令、通知提示、带关键词定位的笔记跳转、使用宿主标准 Shell 控件的对话框/全屏自定义面板，以及可自由编排的首页工作台卡片（Widget，支持声明式视图与自定义容器挂载）。
- **内置 AI 与网络**：直接调用当前工作区已配置的 AI 模型生成文本或转录音视频（凭据由宿主保管，插件不接触 API Key）；支持浏览器直连请求与免凭据公开只读跨域抓取。
- **本地持久化与桌面定时任务**：提供按插件与工作区隔离的键值存储、本地加密安全凭据、宿主自动渲染的统一设置表单，以及桌面端持久化 Cron 定时任务。
- **无代码主题定制与外观感知**：仅凭 `manifest.json` 即可定制亮/暗双模式工作区语义配色、细粒度表面、代码块/阅读样式与排版密度；插件也可实时读取当前外观与主题令牌，并在桌面端请求原生窗口材质与透明底色。

---

## 插件规范与 API 速查

完整 TypeScript 类型定义以 `@edgeever/plugin-api`（[packages/plugin-api/src/index.ts](../packages/plugin-api/src/index.ts)、[structured-notes.ts](../packages/plugin-api/src/structured-notes.ts) 与 [workbench.ts](../packages/plugin-api/src/workbench.ts)）为准，以下只列核心契约与项目特有边界。

### 1. 插件清单（`manifest.json`）与入口

```json
{
  "type": "plugin",
  "id": "com.example.recent-notes",
  "name": "Recent Notes",
  "version": "1.0.0",
  "apiVersion": "2",
  "settingsUi": "host",
  "entry": "./main.js",
  "platforms": ["web", "desktop"],
  "permissions": ["notes:read", "ui:commands", "ui:panels"],
  "locales": { "zh-CN": { "name": "最近笔记", "description": "查看最近更新的笔记。" } }
}
```

- **必填字段**：`type: "plugin"`、`id`（反向域名格式）、`name`、`version`（SemVer）、`apiVersion: "2"`、`settingsUi: "host"`、`entry`（GitHub 分发固定 `./main.js`）。
- **可选字段**：`description`、`author`、`locales`（BCP 47 键覆盖 `name`/`description`，最多 50 项）、`platforms`（`"web" | "desktop" | "android" | "ios"`）、`permissions`、`networkHosts`（纯主机名不含协议/端口/路径，支持 `*.example.com`）、`settings`（宿主渲染表单 Schema，最多 50 字段）。
- **可用权限标识（披露用）**：`notes:read` `notes:write` `notes:delete` `metadata:read` `metadata:write` `resources:read` `resources:write` `templates:read` `templates:write` `editor:read` `editor:write` `ui:commands` `ui:navigation` `ui:notices` `ui:panels` `ui:embeds` `ui:workbench` `storage` `secrets` `network` `network:public` `schedules` `ai:generate`。
- **入口生命周期**：`main.js` 默认导出 `{ activate(context), deactivate?() }`（TS 可用 `definePlugin(...)`）。`activate` 可返回清理函数；所有注册方法（命令、面板、工作台卡片、Embed、事件）均返回 dispose 函数，停用时宿主也会自动回收。

### 2. API 命名空间速查

| 命名空间 | 对应权限（披露用） | 核心方法 | 关键约束 / 说明 |
| :--- | :--- | :--- | :--- |
| **`context.notes`** | `notes:read/write/delete` | `query`, `queryContent`, `get`, `create`, `update`, `editMarkdown`, `delete`, `move`, `pin`, `restore`, `revisions.{list,restore}` | `query` 每页上限 200；`sort` 支持 `updated/created-desc/asc` 与 `title-asc/desc`；`editMarkdown` 用 UTF-16 半开区间 `[from, to)` + `expectedRevision` + `expectedContentHash` |
| **`context.diagrams`** | `notes:read/write` | `get`, `edit` | 专用结构化图表编辑（见下文） |
| **`context.tables`** | `notes:read/write` | `get`, `edit` | 专用多维表格编辑（见下文） |
| **`context.posters`** | `notes:read/write` | `capabilities`, `get`, `edit` | 专用海报编辑（见下文） |
| **`context.infographics`** | `notes:read/write` | `capabilities`, `get`, `edit` | 专用信息图编辑（见下文） |
| **`context.notebooks`** | `metadata:read/write` | `list`, `create`, `update`, `delete` | `update` 支持 `name`、`parentId`、`sortOrder` |
| **`context.tags`** | `metadata:read/write` | `list`, `rename`, `delete` | 全局标签统计、重命名与删除 |
| **`context.templates`** | `templates:read/write` | `list`, `create`, `update`, `delete`, `use` | `create` 可传正文或 `noteId`；`use(templateId, notebookId)` 创建笔记 |
| **`context.resources`** | `resources:read/write` | `list`, `read`, `upload`, `update`, `rename`, `delete` | 单文件上限 100 MiB；`update` 需 `expectedContentHash` 乐观锁校验 |
| **`context.editor`** | `editor:read/write`, `ui:embeds` | `getSelection`, `replaceSelection`, `insertAtCursor`, `getDocument`, `editMarkdown`, `insertEmbed`, `embeds.register` | 实时编辑不丢失未保存草稿；`insertEmbed` **必填 `resourceId`**，可选 `previewResourceId`，`data` 上限 64 KiB，持久化为 `edgeever-plugin-embed` 块 |
| **`context.ui`** | `ui:notices`, `ui:navigation`, `ui:panels`, `ui:workbench` | `showNotice`, `openNote`, `openNotebook`, `openTag`, `theme.get`, `window.{getCapabilities,setMaterial}`, `panels.{register,open}`, `workbench.{registerWidget,open}` | `openNote(id, { search? })` 支持关键词定位，`openNotebook(id)` / `openTag(tag)` 可直达指定笔记本或标签视图；`theme.get()` 只读无需权限；`window.{getCapabilities,setMaterial}` 无需额外权限，仅桌面端（macOS `vibrancy` 与 Windows 11 22H2+ `backgroundMaterial`）生效，支持 `"none" \| "glass" \| "mica" \| "sidebar" \| "hud"` 与可选 `transparentBackground`（非 `"none"` 默认 `true`），生效时在 `<html>` 写入 `data-edgeever-window-material` 与 `data-edgeever-window-transparent="true"` 并随明暗模式同步，插件停用/重载自动恢复不透明，Web/Linux/Windows 10 自动降级为 `supportsMaterial: false`；`panels` 须声明 `purpose`（不支持自定义设置页），通过 `mount(el, { shell, requestClose, state })` 的 `shell.set()` 使用宿主 header/toolbar/empty，`beforeClose()` 可返回 `boolean` 或确认弹窗对象；`workbench.registerWidget()` 注册首页工作台卡片（优先声明式 `render` 返回 `summary`/`stats`/`progress`/`items`/`actions`/`empty`，可选自定义 `mount(el, ctx)`，支持 `defaultSize`/`allowedSizes` 为 `compact \| wide \| full`、`chrome: "card" \| "frameless"` 无外框画布模式及 `refreshEvents` 可见时按需刷新） |
| **`context.commands`** | `ui:commands` | `register` | `listed?: boolean` 控制市场卡片展示，`menu?: boolean` 控制工具栏菜单展示（均默认 `true`） |
| **`context.settings`** | *(无)* | `get`, `set`, `remove` | 仅操作当前插件的宿主托管配置；`get(key)` **不接受泛型**，返回 `Promise<string \| number \| boolean \| null>`；仅存当前设备不跨端同步 |
| **`context.storage`** | `storage` | `get<T>`, `set`, `remove` | 按工作区 + 插件 ID 隔离的本机轻量 KV 存储 |
| **`context.secrets`** | `secrets` | `get`, `set`, `remove` | 按工作区 + 插件 ID 隔离的本机加密凭据存储 |
| **`context.network`** | `network`, `network:public` | `fetch(url, init)` | `transport: "direct"`（默认，受 CORS 约束）；`transport: "public"` 免凭据跨域只读，仅支持 443 端口 HTTPS `GET`/`HEAD` |
| **`context.schedules`** | `schedules` | `upsert`, `list`, `remove` | **仅桌面端**；按 `key` 幂等更新，应用开启期间运行，`missedRunPolicy`: `"run-once" \| "skip"` |
| **`context.events`** | *(无)* | `on(event, handler)` | 订阅工作区、设置与主题事件（见事件表） |
| **`context.ai`** | `ai:generate` | `status`, `generate`, `transcribeResource`, `transcribeMedia` | 凭据由宿主保管；`status`/`generate` 默认调用工作区默认 AI 模型，桌面端启用「本机 Agent (ACP)」模式时自动路由至所选本机 Agent（串行、单次无状态纯文本执行，禁用笔记 MCP 与工具权限审批，失败直接报错不静默回退内置模型）；`transcribeMedia` 支持直接传入独立音频/视频 `Blob`/`File` |

### 3. 宿主托管设置（`settings` Schema）约束

- 支持字段类型：`text`、`secret`（本地加密且不明文回显，禁止 `default`）、`number`（支持 `min`/`max`/`step`）、`boolean`、`select`（1–100 项）。
- 任意字段支持 `locales`（覆盖 `label`/`description`/`placeholder`/选项文案）与只读 `list: { title?, actionLabel?, items }`（1–100 项，宿主在字段旁弹窗展示）。
- 宿主全权控制布局与样式，会剥离任意自定义 HTML/CSS 属性。

### 4. 首页工作台卡片（`ui.workbench`）

插件声明 `ui:workbench` 后，可通过 `context.ui.workbench.registerWidget(widget)` 向宿主「首页工作台」（`/workbench`）注册卡片，也可通过 `context.ui.workbench.open()` 跳转至工作台；卡片由宿主统一管理排序、显隐、宽度、错误边界隔离与停用回收。

- **基本元数据**：`id`（`^[a-zA-Z][a-zA-Z0-9_-]{0,63}$`，插件内唯一）、`title`（≤ 80 字符）、可选 `description`（≤ 200 字符）、`icon`（内置白名单，默认 `"layout-grid"`）、`defaultSize` / `allowedSizes`（`"compact" | "wide" | "full"`，对应 12 列网格的 4 / 8 / 12 列）、`chrome`（`"card"` 默认宿主卡片框；`"frameless"` 无外框直铺画布，宿主操作菜单悬停/聚焦时浮现于右上角）、`defaultEnabled`（默认 `true`）。
- **声明式渲染（推荐，`render`）**：`render({ size, signal })` 返回 `PluginWorkbenchWidgetView`，宿主自动按当前亮/暗主题与炭灰规范渲染并做上限清洗：`summary`（≤ 320 字符）、`stats`（最多 6 项）、`progress`（最多 4 项，自动钳制在 `[0, max]`）、`items`（最多 20 项，支持填 `noteId` 点击直达笔记，或填 `actionId` 触发 `onAction(actionId, itemId)`）、`actions`（最多 4 项）、`empty`。
- **自定义容器挂载（`mount`）**：用于图表或整页门户画布（常配合 `defaultSize: "full"` 与 `chrome: "frameless"`）。`mount(container, { size, signal, setHeaderActions, requestRefresh })` 可返回清理函数；卡片卸载、切宽度、刷新或插件停用时宿主自动中止 `signal` 并执行清理。
- **可见时按需刷新**：配置 `refreshEvents`（如 `["note.created", "note.updated"]`）后，宿主仅在工作台处于打开且卡片可见时去抖刷新，避免后台无谓扫描。
- **联动导航**：搭配 `ui:navigation` 下的 `context.ui.openNote(noteId, { search? })`、`context.ui.openNotebook(notebookId)` 与 `context.ui.openTag(tag)`（自动剥离前导 `#`），卡片内点击可直接切入笔记、笔记本或标签筛选视图。

```ts
context.ui.workbench.registerWidget({
  id: "ops-overview",
  title: "运维概览",
  icon: "activity",
  defaultSize: "wide",
  chrome: "card",
  refreshEvents: ["note.updated"],
  async render() {
    const { notes } = await context.notes.query({ limit: 5, sort: "updated-desc" });
    return {
      stats: [{ label: "近期笔记", value: String(notes.length) }],
      items: notes.map((n) => ({ id: n.id, title: n.title || "无标题", noteId: n.id })),
    };
  },
});
```

### 5. 桌面窗口材质（`ui.window`）

客户端插件可通过 `context.ui.window`（无需额外权限）在桌面端主窗口动态启用系统原生窗口材质与可选透明底色，再配合插件自身的 `styles.css` 实现毛玻璃 / 液态玻璃风格外观：

- **能力探测与降级**：先调用 `await context.ui.window.getCapabilities()` 读取 `{ platform, supportsMaterial, materials }`。仅 macOS 与 Windows 11 22H2+（build ≥ 22621）支持；Web、Linux 与 Windows 10 自动返回 `supportsMaterial: false` 且 `setMaterial()` 返回 `{ applied: false, material: "none", transparentBackground: false }`，插件可据此回退到应用内纯 CSS 渐变/模糊。
- **语义材质映射**：支持 `"none"`、`"glass"`（macOS `under-window` / Windows `acrylic`）、`"mica"`（macOS `window` / Windows `mica`）、`"sidebar"`（macOS `sidebar` / Windows `tabbed`）、`"hud"`（macOS `hud` / Windows `acrylic`）。传 `null` 或 `"none"` 恢复默认不透明窗口。
- **透明底色与根属性联动**：非 `"none"` 材质默认 `transparentBackground: true`（桌面窗口底色设为 `#00000000`）。成功应用时，宿主在 `<html>` 上设置 `data-edgeever-window-material="<material>"`，并在透明底色开启时设置 `data-edgeever-window-transparent="true"`（同时将 `html`、`body` 背景设为 `transparent`），并自动同步系统明暗外观（`nativeTheme.themeSource`）。
- **生命周期与边界**：宿主按插件维度栈式托管所有权；插件停用、卸载、激活失败或页面重载/崩溃时自动回退到上一个插件的材质或恢复不透明窗口。当前仅作用于桌面端主窗口（不修改系统标题栏样式，独立笔记窗口不运行 JS 插件故保持不透明）。

```ts
const caps = await context.ui.window.getCapabilities();
if (caps.supportsMaterial) {
  await context.ui.window.setMaterial({ material: "glass", transparentBackground: true });
}
```

```css
/* styles.css：仅在桌面原生透明材质生效时让工作区面板透底 */
html[data-edgeever-window-transparent="true"] {
  --workspace-sidebar: rgb(255 255 255 / 0.45);
  --workspace-memo-list: rgb(255 255 255 / 0.58);
  --workspace-editor: rgb(255 255 255 / 0.72);
}
```

### 6. 特殊笔记的读取与细项编辑

`notes.query()` / `queryContent()` / `get()` 返回 `kind`（`text`、`mind-map`、`flowchart`、`architecture`、`table`、`poster`、`infographic`、`video`）；完整笔记附带只读副本 `contentJson`，持久化载荷保留在 `contentMarkdown`。

- **读取-编辑基线**：图表、表格、海报和信息图须先调用专用 `get()`，再用返回的 `note.revision`、`note.contentHash` 和 `editToken`（可检测未同步的本地变化）调用 `edit()`。每批操作全量校验后原子写入一次；`dryRun: true` 仅返回预览，不保存也不触发事件。
- **图表（`diagrams`）**：支持 `add/update/remove_node` 与 `add/update/remove_edge`（每批 1–100 项）；删含子节点需 `cascade: true`；默认保留布局，`reflow: "all"` 重新布局且保持主题结构不变。
- **表格（`tables`）**：支持 `add/update/remove_field` 与 `add/update/remove_record`（每批 1–100 项）；单元格按字段 ID 索引，附件传当前笔记的资源 ID 数组。涉及已有非空数据的结构变更须先 `dryRun` 检查 `changedCellCount` / `removedAttachmentCount`，再显式传 `allowDataChanges: true`。
- **海报（`posters`）**：支持 `edits: [{ id, patch }]` 与 `operations`（`add`/`remove`/`duplicate`/`reorder`/`group`/`ungroup`/`align`/`lock`/`apply_template`），执行顺序为属性 patch → operations → 画布/平台尺寸。锁定元素须先解锁；`apply_template` 会替换全部元素；图片须属于当前笔记；修改会清除旧预览引用但不重渲染预览图。可用字段与限制见 `posters.capabilities()`。
- **信息图（`infographics`）**：支持 `set_data` / `remove_data` / `insert_data`（每批 1–100 项，路径为字段名与下标数组）及 `set_template` / `set_theme`（可用值见 `infographics.capabilities()`）。普通数据编辑保留模板、主题覆盖、画布和会话历史；经 AntV 解析器校验，不能无损回读的值直接抛 `INVALID_STRUCTURED_EDIT`。
- **事务与跨端保护**：插件写入在本地仓库事务内二次校验快照；未解决同步冲突会阻塞写入。桌面端须使用原生事务保存桥，旧宿主抛 `HOST_UPGRADE_REQUIRED` 不回退。云端历史沿用 5 分钟快照策略。维护者可用 `bun run test:plugin-sync`（含于 `test:desktop:sidecar`，支持 `EDGE_EVER_LEGACY_SIDECAR_PATH` / `EDGE_EVER_LEGACY_MIGRATIONS_PATH` 验证旧数据升级）验证隔离端到端同步。

### 7. 事件清单（`PluginEventMap`）

| 事件名 | Payload | 说明 |
| :--- | :--- | :--- |
| `settings.changed` | `{ key: string }` | 当前插件设置变更 |
| `note.created` | `{ note, origin?: { kind: "template", templateId: string } }` | 当前客户端新建笔记 |
| `note.updated` / `note.deleted` | `{ note }` / `{ noteId }` | 更新或删除笔记 |
| `tag.changed` | `{ previousName?, name?, deleted? }` | 标签重命名或删除 |
| `template.created` / `template.updated` / `template.deleted` | `{ template }` / `{ templateId }` | 模板增改删 |
| `resource.created` / `resource.updated` / `resource.deleted` | `{ resource }` / `{ resourceId }` | 附件增改删 |
| `workspace.sync-queue-changed` / `workspace.synced` | `{}` / `{ bootstrapped, changed }` | 同步队列与同步完成 |
| `theme.changed` | `{ appearance, activeThemeId, applied, tokens }` | 宿主明暗外观或激活扩展主题变更 |

当前客户端从模板新建笔记时，`note.created` 会携带 `origin`，包括调用 `context.templates.use` 的情况。现有处理器可以继续读取 `{ note }`。普通新建、复制和合并时省略 `origin`。经同步拉取的笔记不会触发携带模板来源的本地 `note.created` 事件，包括由外部 MCP 或 API 调用创建的笔记。

### 8. 标准错误码（`PLUGIN_API_ERROR_CODES`）

所有结构化 API 错误均挂载于 `error.code`：

- `NOTE_CONFLICT`：快照过期或编辑器有未保存修改
- `RESOURCE_CONFLICT`：资源哈希不匹配
- `INVALID_MARKDOWN_EDIT`：`editMarkdown` 区间非法或重叠
- `STRUCTURED_NOTE_REQUIRED`：对特殊笔记调用通用 Markdown/Embed 写入（仅改标题/标签用 `notes.update()` 允许）
- `NOTE_TYPE_MISMATCH`：特殊笔记类型与调用的专用接口不匹配
- `INVALID_STRUCTURED_EDIT`：结构化批次非法或无法无损回读
- `TABLE_DATA_CHANGES_REQUIRED`：表格结构变更会影响已有非空数据，缺 `allowDataChanges: true`
- `HOST_UPGRADE_REQUIRED`：旧版桌面宿主缺少事务保存桥

---

## 主题扩展（Theme Manifest）

纯声明式 `manifest.json`，负责**工作区外壳与默认阅读基线**，通过驱动宿主语义 CSS 变量生效，并自动同步到主窗口、多标签页和桌面独立笔记窗口。若用户同时启用非默认编辑器排版主题，正文排版由编辑器主题控制，显式代码块令牌以扩展主题优先。

```json
{
  "type": "theme",
  "id": "com.example.theme",
  "name": "Nord Emerald",
  "version": "1.0.0",
  "themeApiVersion": "1",
  "platforms": ["web", "desktop"],
  "modes": ["light", "dark"],
  "common": { "font.body": "Inter, \"PingFang SC\", sans-serif", "radius.medium": "0.625rem", "editor.contentWidth": "840px" },
  "light": { "color.background": "#eceff4", "color.surface": "#ffffff", "color.text": "#2e3440", "color.accent": "#168f6a" },
  "dark": { "color.background": "#242933", "color.surface": "#2e3440", "color.text": "#eceff4", "color.accent": "#5ec49a" }
}
```

### 清单约束与模式匹配

- **必填**：`type: "theme"`、`id`、`name`、`version`、`themeApiVersion: "1"`、`modes`（`["light"]`、`["dark"]` 或 `["light", "dark"]`）。
- **条件必填**：`modes` 包含 `"light"` 时必须提供 `light`，包含 `"dark"` 时必须提供 `dark`（纯暗色主题可省略 `light`）。切换到主题未声明的模式时，宿主回退默认外观而不强套错色。
- **可选**：`common`（跨模式共享令牌，`light`/`dark` 同名覆盖）、`platforms`、`locales`、`description`、`author`。未声明的令牌沿用当前明暗模式的宿主默认值。
- **兼容与校验**：运行时 `parseExtensionManifest` 默认忽略未知可选令牌保证向前兼容；社区提审与 CI 自检传 `{ strictThemeTokens: true }` 严格拦截拼写错误。`@edgeever/plugin-api` 导出 `defineTheme`、`resolveThemeTokens(theme, appearance)`、`getThemeContrastWarnings(tokens)`（WCAG AA 对比度检测）。用户也可在「设置 → 自定义编辑器主题」一键导出标准 `ThemeManifest`。

### 支持的令牌（Tokens）

- **基础与语义色**（`#RRGGBB` / `#RRGGBBAA`）：`color.background`, `color.surface`, `color.surfaceMuted`, `color.text`, `color.textMuted`, `color.border`, `color.accent`, `color.accentForeground`, `color.success`, `color.warning`, `color.danger`
- **工作区细粒度表面**（可选，默认回退 `surface`/`surfaceMuted`）：`color.sidebar`, `color.memoList`, `color.editorBackground`, `color.selection`, `color.hover`
- **阅读与代码块**（富文本编辑器 + 只读 Markdown）：`color.link`, `color.codeBlockBackground`, `color.codeBlockText`, `color.codeBlockBorder`, `editor.codeBlockHighlight`（`"light" | "dark"`，联动复制按钮样式）, `color.inlineCodeBackground`, `color.inlineCodeText`, `color.blockquoteBackground`, `color.blockquoteText`
- **排版与布局（强制安全范围）**：
  - `font.body`, `font.mono`：支持 Unicode/CJK 字体名，≤ 200 字符，禁 CSS 语法字符
  - `font.size`：`11–24px` / `0.75–1.5rem|em` / `75–150%`
  - `lineHeight.body`：`1.1–2.4`（无单位或 `rem`/`em`）/ `14–48px` / `110–240%`
  - `radius.medium`：`0–24px` / `0–1.5rem|em`
  - `editor.contentWidth`：`480–1600px` / `30–100rem|em` / `50–100%`
  - `density.scale`：`0.75–1.35`

---

## 打包、分发与本地调试

### 打包规范

免相对依赖的单文件产物，将 `@edgeever/plugin-api` 内联打入 `main.js`：
- `manifest.json`：扩展清单
- `main.js`：打包后的单文件入口脚本（≤ 5 MB）
- `styles.css`：可选样式表（≤ 1 MB）

### GitHub 分发

1. 在公开仓库根目录放置 `manifest.json`。
2. 创建与 Manifest 版本匹配的 GitHub Release Tag（如 `1.0.0` 或 `v1.0.0`），并上传对应 Release 资产。
3. 用户在插件市场输入 `https://github.com/owner/repo` 即可安装。提交至官方已验证市场请参阅 [官方插件市场上架政策](plugin-marketplace-policy.zh-CN.md)。

### 本地调试

在插件市场输入本地 Manifest 地址即可加载官方示例：
- `/extensions/recent-notes/manifest.json`（示例插件）
- `/extensions/nord-emerald/manifest.json`（示例主题）
