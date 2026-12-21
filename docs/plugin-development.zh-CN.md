# EdgeEver 插件开发指南

[English](plugin-development.md)

EdgeEver 支持 **客户端插件（JavaScript）** 与 **无代码主题扩展（声明式 JSON）**，可通过官方/社区市场、公开 GitHub 仓库或 Manifest 地址安装，并随工作区在 Web 与桌面端自动同步（Android / iOS 原生端暂不运行插件）。

> [!NOTE]
> **安全模型**：客户端插件采用受信任代码模型（类似 Obsidian），启用即在客户端 JS 环境运行；`permissions` 与 `networkHosts` 仅用于安装/更新披露，不构成强制沙箱；桌面插件可通过宿主桥访问本地数据、定时任务、窗口材质与本机 Agent。主题包为纯声明式 JSON，不执行任何 JS。

---

## 目录

- [插件规范与 API 速查](#插件规范与-api-速查)
  - [1. 插件清单（`manifest.json`）与入口](#1-插件清单manifestjson与入口)
  - [2. 核心 API 速查（笔记、编辑器、存储、网络、定时任务、AI）](#2-核心-api-速查笔记编辑器存储网络定时任务ai)
  - [3. 宿主托管设置（`settings` Schema）](#3-宿主托管设置settings-schema)
  - [4. 自定义工作台与仪表盘（`ui.sidebar` + `ui.panels`）](#4-自定义工作台与仪表盘uisidebar--uipanels)
  - [5. 桌面窗口材质（`ui.window`）](#5-桌面窗口材质uiwindow)
  - [6. 结构化笔记（图表、多维表格、海报、信息图）](#6-结构化笔记图表多维表格海报信息图)
  - [7. 事件清单（`PluginEventMap`）](#7-事件清单plugineventmap)
  - [8. 标准错误码（`PLUGIN_API_ERROR_CODES`）](#8-标准错误码plugin_api_error_codes)
- [无代码主题扩展（Theme Manifest）](#无代码主题扩展theme-manifest)
- [打包、分发与本地调试](#打包分发与本地调试)

---

## 插件规范与 API 速查

完整 TypeScript 类型以 `@edgeever/plugin-api`（[packages/plugin-api/src/index.ts](../packages/plugin-api/src/index.ts)、[structured-notes.ts](../packages/plugin-api/src/structured-notes.ts)）为准，以下只列项目特有契约与边界。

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

- **必填**：`type: "plugin"`、`id`（反向域名）、`name`、`version`（SemVer）、`apiVersion: "2"`、`settingsUi: "host"`、`entry`（GitHub 分发固定 `./main.js`）。
- **可选**：`description`、`author`、`locales`（BCP 47 键覆盖 `name`/`description`，≤ 50 项）、`platforms`（`"web" | "desktop" | "android" | "ios"`）、`permissions`、`networkHosts`（纯主机名不含协议/端口/路径，支持 `*.example.com`）、`settings`（宿主表单 Schema，≤ 50 字段）。
- **可用权限标识（披露用）**：`notes:read` `notes:write` `notes:delete` `metadata:read` `metadata:write` `resources:read` `resources:write` `templates:read` `templates:write` `editor:read` `editor:write` `ui:commands` `ui:navigation` `ui:notices` `ui:panels` `ui:embeds` `storage` `secrets` `network` `network:public` `schedules` `ai:generate`。
- **入口生命周期**：`main.js` 默认导出 `{ activate(context), deactivate?() }`（TS 可用 `definePlugin(...)`）。`activate` 可返回清理函数；所有注册方法均返回 dispose 函数，停用时宿主自动回收。

### 2. 核心 API 速查（笔记、编辑器、存储、网络、定时任务、AI）

| 命名空间 | 对应权限（披露用） | 核心方法 | 项目特有约束 / 说明 |
| :--- | :--- | :--- | :--- |
| **`context.notes`** | `notes:read/write/delete` | `query`, `queryContent`, `get`, `create`, `update`, `editMarkdown`, `delete`, `move`, `pin`, `restore`, `revisions.{list,restore}` | `query` 每页上限 200；`sort` 支持 `updated/created-desc/asc` 与 `title-asc/desc`；`editMarkdown` 用 UTF-16 半开区间 `[from, to)` + `expectedRevision` + `expectedContentHash` |
| **`context.diagrams`** | `notes:read/write` | `get`, `edit` | 结构化图表编辑（见第 6 节） |
| **`context.tables`** | `notes:read/write` | `get`, `edit` | 结构化多维表格编辑（见第 6 节） |
| **`context.posters`** | `notes:read/write` | `capabilities`, `get`, `edit` | 结构化海报编辑（见第 6 节） |
| **`context.infographics`** | `notes:read/write` | `capabilities`, `get`, `edit` | 结构化信息图编辑（见第 6 节） |
| **`context.notebooks`** | `metadata:read/write` | `list`, `create`, `update`, `delete` | `update` 支持 `name`、`parentId`、`sortOrder` |
| **`context.tags`** | `metadata:read/write` | `list`, `rename`, `delete` | 全局标签统计、重命名与删除 |
| **`context.templates`** | `templates:read/write` | `list`, `create`, `update`, `delete`, `use` | `create` 可传正文或 `noteId`；`use(templateId, notebookId)` 创建笔记 |
| **`context.resources`** | `resources:read/write` | `list`, `read`, `upload`, `update`, `rename`, `delete` | 单文件上限 100 MiB；`update` 需 `expectedContentHash` 乐观锁校验 |
| **`context.editor`** | `editor:read/write`, `ui:embeds` | `getSelection`, `replaceSelection`, `insertAtCursor`, `getDocument`, `editMarkdown`, `insertEmbed`, `embeds.register` | 实时编辑保留未保存草稿；`insertEmbed` **必填 `resourceId`**，可选 `previewResourceId`，`data` ≤ 64 KiB，序列化为 `edgeever-plugin-embed` 块 |
| **`context.ui`** | `ui:notices`, `ui:navigation`, `ui:panels` | `showNotice`, `openNote`, `openNotebook`, `openTag`, `sidebar.registerItem`, `notifications`, `theme.get`, `window.{getCapabilities,setMaterial}`, `panels.{register,open}` | `openNote(id, { search? })` 关键词定位，`openNotebook(id)` / `openTag(tag)`（自动剥离 `#`）直达视图；`sidebar.registerItem` + `panels` 支持按需搭建自定义工作台/仪表盘（见第 4 节，`panels` **必填 `purpose`**：`"workflow" \| "dashboard" \| "preview" \| "onboarding"`，禁止自定义设置页，`presentation`: `"dialog" \| "fullscreen" \| "workspace"`）；`shell.set()` 复用宿主 header/toolbar/empty，`beforeClose()` 返回 `boolean` 或确认弹窗对象；`theme.get()` 只读无需权限；`window` 见第 5 节 |
| **`context.commands`** | `ui:commands` | `register` | `listed?: boolean`（市场卡片）与 `menu?: boolean`（工具栏菜单）均默认 `true` |
| **`context.settings`** | *(无)* | `get`, `set`, `remove` | 当前插件的宿主托管配置；`get(key)` **不接受泛型**，返回 `Promise<string \| number \| boolean \| string[] \| null>`；仅存本机不同步 |
| **`context.storage`** | `storage` | `get<T>`, `set`, `remove` | 按工作区 + 插件 ID 隔离的本机 KV 存储 |
| **`context.secrets`** | `secrets` | `get`, `set`, `remove` | 按工作区 + 插件 ID 隔离的本机加密凭据存储 |
| **`context.network`** | `network`, `network:public` | `fetch(url, init)` | `transport: "direct"`（默认，受 CORS 约束）；`transport: "public"` 免凭据跨域只读，仅 443 端口 HTTPS `GET`/`HEAD` |
| **`context.schedules`** | `schedules` | `upsert`, `list`, `remove` | **仅桌面端**；按 `key` 幂等更新，应用开启期间运行，`missedRunPolicy`: `"run-once" \| "skip"` |
| **`context.events`** | *(无)* | `on(event, handler)` | 订阅工作区、设置与主题事件（见第 7 节） |
| **`context.ai`** | `ai:generate` | `status`, `generate`, `transcribeResource`, `transcribeMedia` | 凭据由宿主保管；桌面端启用「本机 Agent (ACP)」时自动路由至所选本机 Agent（串行、单次无状态纯文本，禁用笔记 MCP 与工具权限审批，失败直接报错不回退内置模型）；`transcribeMedia` 接受独立音频/视频 `Blob`/`File` |

### 3. 宿主托管设置（`settings` Schema）

- 字段类型：`text`、`secret`（本地加密不明文回显，禁止 `default`）、`number`（`min`/`max`/`step`）、`boolean`、`select`（1–100 项）。
- 任意字段支持 `locales`（覆盖文案）与只读 `list: { title?, actionLabel?, items }`（1–100 项，弹窗展示）。
- 宿主全权控制布局与样式，剥离任意自定义 HTML/CSS 属性。

从「个人中心 → 插件设置」搜索已安装插件或字段。插件市场的详情页和这里共用表单。普通设置按工作区、账号和插件 ID 保存在当前设备，修改时触发 `settings.changed`。安装清单单独同步。入口显隐、替代「全部笔记」、启动面板和停靠位置属于宿主偏好。插件设置文件不包含这些偏好、分类规则、访问记录或密钥。

- 用 `group` 为连续字段分组，通过 `locales[语言].group` 翻译组名。`visibleWhen` 和 `disabledWhen` 使用 `{ key, equals }`，只能引用之前声明的非密钥标量字段。
- `number` 支持 `control: "slider"`，需提供默认值、上下限。`text` 支持 `color` 与 `hotkey` 控件。颜色格式为 `#RRGGBB`，快捷键控件只负责记录组合键。
- `multi` 的选项与 `select` 一致，值为无重复的字符串数组。开启 `sortable` 后支持拖拽与上下按钮，设置 `required` 时必须至少选择一项。
- `settings.commands` 是插件已注册的命令 ID 数组。只在用户点击时运行，可以打开插件的工作区面板处理复杂交互。工作区仪表盘与侧栏入口共用 ID 时，可由用户设为启动面板，直接笔记链接优先。
- `settings.version` 是独立的正整数版本号，默认 1。升级时，声明 `previousKey` 可以把兼容的旧值复制到尚未配置的新字段。导入 JSON 时校验插件 ID、版本、所有键和值，拒绝未知或密钥字段。旧文件按 `previousKey` 迁移，新版本文件会被拒绝。恢复默认仅删除普通字段的用户值。

### 4. 自定义工作台与仪表盘（`ui.sidebar` + `ui.panels`）

EdgeEver 不强制内置默认工作台；有需求的用户可安装插件，通过 **`context.ui.sidebar.registerItem()`** + **`context.ui.panels.register({ purpose: "dashboard", presentation: "workspace" })`** 按需构建专属工作台、运维门户或仪表盘（未安装插件时零入口、零干扰）：

- **嵌入式全宽画布（`presentation: "workspace"`）**：打开后保留左侧笔记本边栏、收起中间笔记列表，将右侧整块全宽区域交给 `mount(container, ctx)`。桌面端不调用 `shell.set()` 时为**无外框透明画布**，可直接承接 `ui.window.setMaterial` 毛玻璃效果并自由排版卡片、图表与监控面板；移动端保留宿主返回栏。
- **弹窗叠加**：在 `workspace` 面板打开期间，插件仍可调用 `panels.open()` 弹出 `"dialog"` 表单/详情弹窗，不会卸载底层工作台。
- **侧边栏入口与选中态**：`sidebar.registerItem` 支持 `layout-grid` 等内置图标、`badge` 与 `active`。在 `mount()` 中 `update({ active: true })` 并在返回的清理函数中 `update({ active: false })`——用户点击任意笔记本/笔记或停用插件时，宿主自动卸载画布并触发清理。
- **数据与直达导航**：结合 `notes.query` / `notebooks.list` / `tables.get` / `network.fetch` 汇总工作区或外部数据，点击卡片通过 `ui.openNote()` / `ui.openNotebook()` / `ui.openTag()` 直达对应内容。

```ts
const nav = context.ui.sidebar.registerItem({
  id: "ops-dashboard",
  label: "Dashboard",
  icon: "layout-grid",
  onClick: () => context.ui.panels.open("ops-portal"),
});

context.ui.panels.register({
  id: "ops-portal",
  title: "运维工作台",
  purpose: "dashboard",
  presentation: "workspace",
  async mount(container) {
    nav.update({ active: true });
    const { notes } = await context.notes.query({ limit: 8, sort: "updated-desc" });
    container.innerHTML = `<div class="ops-grid"></div>`;
    // 自由挂载卡片、图表、实时状态；点击条目调用 context.ui.openNote / openNotebook / openTag
    return () => nav.update({ active: false });
  },
});
```

#### 可停靠视图与布局预设

在「个人中心 → 侧边栏 → 自定义 → 工作区布局」启用已注册的目录树。替换列表的目录树仅在选中具体笔记本时生效，搜索作用于已展开的笔记本。「全部笔记」、标签和回收站使用原生列表。

**目录树节点 API**。先检查 `ui.sidebar.registerTree` 是否可用。它和 `registerView`、`registerItem` 共用每插件两个入口的限额。声明 `ui:navigation`、`ui:panels` 和 `metadata:read`，使用笔记摘要时再声明 `notes:read`，修改笔记时声明 `notes:write`。沿用宿主的受信任代码模型。

- 注册参数包含 `id`、`label` 和可选的 `icon`，另需提供以下至少一个回调。注册项仅在布局设置中出现。
- `mapNote(note)` 同步将单条笔记摘要映射为节点，宿主负责加载、分页及更新。只显示笔记本直接拥有的笔记。设置 `replaceMemoList: true` 时必须提供该回调。默认保留原生中栏。
- `getChildren(notebook, signal)` 可同步或异步返回额外节点数组。收起目录、刷新或停用时宿主中止信号并丢弃迟到结果。注册句柄的 `refresh()` 使已展开目录重新获取节点，`dispose()` 注销该提供者。
- 节点需提供同一父级内稳定唯一的 `id`、文本 `label` 和 `onClick`。图标可选侧栏图标、笔记类型或 `star`。操作数组 `actions` 中每项包含 `label` 和 `run`，右键菜单与悬停菜单共享。指定 `noteId` 后支持选中高亮，配合 `draggable: true` 可拖入笔记本。自定义目标可通过 `onDropNotes(ids)` 接收笔记 ID，具体操作由插件决定。

在「个人中心 → 侧边栏 → 自定义」调整入口顺序、显隐、停靠位置和尺寸。同一区域的多个视图以标签切换。布局和命名预设按账号保存在本机。导出文件只包含当前布局，导入不会安装插件、执行脚本或覆盖命名预设。停用插件或隐藏入口时，宿主保留配置并移除对应视图。窄屏和专注模式会暂时收起停靠视图。

- API v2 的 `ui.sidebar.registerView` 是可选能力，注册前检查宿主支持情况。它与 `registerItem` 共用每个插件两个入口的限制。声明 `ui:navigation` 和 `ui:panels`，读取导航时再声明 `notes:read`。
- 视图声明 `id`、`label`、可选的 `icon` 和默认 `placement`（`sidebar`、`right`、`bottom`、`top`、`status`、`activity`）。宿主在选中标签时调用 `mount(container, signal)`。切换、关闭或移动视图会中止 signal 并调用返回的清理函数。只需要复用列表时可设置 `memoList: "inline"` 并省略 mount。
- 通过 `ui.getNavigation?.()` 读取初始导航，通过 `workspace.navigation-changed` 订阅变化。笔记标题可能晚于 ID 到达。插件停用时宿主释放订阅。
- Web 本地镜像就绪时，`notes.localSnapshot?.()` 最多返回 2,000 条「全部笔记」范围内的摘要。其他情况返回 null 或不提供该方法。使用 `notes.query({ scope: "all-notes", offset, limit: 200 })` 按需继续加载。

### 5. 桌面窗口材质（`ui.window`）

通过 `context.ui.window`（无需额外权限）在桌面端主窗口动态启用原生窗口材质与透明底色：

- **能力探测与降级**：`await context.ui.window.getCapabilities()` 返回 `{ platform, supportsMaterial, materials }`。仅 macOS 与 Windows 11 22H2+（build ≥ 22621）支持；Web、Linux 与 Windows 10 返回 `supportsMaterial: false`，`setMaterial()` 返回 `{ applied: false, material: "none", transparentBackground: false }`。
- **语义材质映射**：`"none"`、`"glass"`（macOS `under-window` / Windows `acrylic`）、`"mica"`（macOS `window` / Windows `mica`）、`"sidebar"`（macOS `sidebar` / Windows `tabbed`）、`"hud"`（macOS `hud` / Windows `acrylic`）；传 `null` 或 `"none"` 恢复不透明。
- **透明底色、根属性与样式变量**：非 `"none"` 默认 `transparentBackground: true`（桌面底色 `#00000000`）。生效时宿主在 `<html>` 写入 `data-edgeever-window-material="<material>"` 与 `data-edgeever-window-transparent="true"`（自动将 `html, body` 设为 `transparent`），并同步 Electron `nativeTheme.themeSource` 匹配当前明暗模式。插件 `styles.css` 可直接覆写工作区核心 CSS 变量：`--workspace-canvas`、`--workspace-sidebar`、`--workspace-memo-list`、`--workspace-editor`、`--workspace-divider`、`--workspace-memo-divider`、`--workspace-selection`、`--workspace-hover`。
- **生命周期与边界**：宿主按插件栈式托管所有权；插件停用、卸载、激活失败或页面重载/崩溃时自动回退或恢复不透明。仅作用于桌面端主窗口（不改系统标题栏；独立笔记窗口不运行 JS 插件，保持不透明）。

```ts
if ((await context.ui.window.getCapabilities()).supportsMaterial) {
  await context.ui.window.setMaterial({ material: "glass", transparentBackground: true });
}
```

### 6. 结构化笔记（图表、多维表格、海报、信息图）

`notes.query()` / `queryContent()` / `get()` 返回 `kind`（`text`、`mind-map`、`flowchart`、`architecture`、`table`、`poster`、`infographic`、`video`）；完整笔记附带只读 `contentJson`，持久化载荷在 `contentMarkdown`。

- **读取-编辑基线**：须先调用专用 `get()`，再用返回的 `note.revision`、`note.contentHash` 和 `editToken` 调用 `edit()`。每批全量校验后原子写入；`dryRun: true` 仅返回预览，不保存不发事件。
- **图表（`diagrams`）**：`add/update/remove_node`、`add/update/remove_edge`（1–100 项/批）；删含子节点需 `cascade: true`；默认保留布局，`reflow: "all"` 重排且保持主题结构不变。
- **表格（`tables`）**：`add/update/remove_field`、`add/update/remove_record`（1–100 项/批）；单元格按字段 ID 索引，附件传当前笔记的资源 ID 数组。涉及非空数据的结构变更须先 `dryRun` 检查 `changedCellCount` / `removedAttachmentCount`，再显式传 `allowDataChanges: true`。
- **海报（`posters`）**：`edits: [{ id, patch }]` + `operations`（`add`/`remove`/`duplicate`/`reorder`/`group`/`ungroup`/`align`/`lock`/`apply_template`），顺序为 patch → operations → 画布/平台尺寸。锁定元素须先解锁；`apply_template` 替换全部元素；图片须属于当前笔记；修改清除旧预览但不重渲染。能力上限见 `posters.capabilities()`。
- **信息图（`infographics`）**：`set_data` / `remove_data` / `insert_data`（1–100 项/批，路径为字段名与下标数组）及 `set_template` / `set_theme`（可用值见 `infographics.capabilities()`）。普通数据编辑保留模板、主题覆盖、画布和会话历史；经 AntV 解析器校验，不能无损回读的值抛 `INVALID_STRUCTURED_EDIT`。
- **事务与跨端保护**：写入在本地事务内二次校验快照；未解决同步冲突阻塞写入。桌面端走原生事务保存桥，旧宿主抛 `HOST_UPGRADE_REQUIRED` 不回退。云端历史沿用 5 分钟快照策略。

### 7. 事件清单（`PluginEventMap`）

| 事件名 | Payload | 说明 |
| :--- | :--- | :--- |
| `settings.changed` | `{ key: string }` | 当前插件设置变更 |
| `note.created` | `{ note, origin?: { kind: "template", templateId: string } }` | 当前客户端新建笔记；从模板新建（含 `templates.use`）时带 `origin`，普通新建/复制/合并及远端同步（含 MCP/API）不带 |
| `note.updated` / `note.deleted` | `{ note }` / `{ noteId }` | 更新或删除笔记 |
| `tag.changed` | `{ previousName?, name?, deleted? }` | 标签重命名或删除 |
| `template.created` / `template.updated` / `template.deleted` | `{ template }` / `{ templateId }` | 模板增改删 |
| `resource.created` / `resource.updated` / `resource.deleted` | `{ resource }` / `{ resourceId }` | 附件增改删 |
| `workspace.sync-queue-changed` / `workspace.synced` | `{}` / `{ bootstrapped, changed }` | 同步队列与同步完成 |
| `theme.changed` | `{ appearance, activeThemeId, applied, tokens }` | 明暗外观或激活扩展主题变更 |

### 8. 标准错误码（`PLUGIN_API_ERROR_CODES`）

均挂载于 `error.code`：

- `NOTE_CONFLICT`：快照过期或编辑器有未保存修改
- `RESOURCE_CONFLICT`：资源哈希不匹配
- `INVALID_MARKDOWN_EDIT`：`editMarkdown` 区间非法或重叠
- `STRUCTURED_NOTE_REQUIRED`：对特殊笔记调用通用 Markdown/Embed 写入（仅改标题/标签用 `notes.update()` 允许）
- `NOTE_TYPE_MISMATCH`：特殊笔记类型与专用接口不匹配
- `INVALID_STRUCTURED_EDIT`：结构化批次非法或无法无损回读
- `TABLE_DATA_CHANGES_REQUIRED`：表格结构变更影响已有非空数据，缺 `allowDataChanges: true`
- `HOST_UPGRADE_REQUIRED`：旧版桌面宿主缺少事务保存桥

---

## 无代码主题扩展（Theme Manifest）

纯声明式 `manifest.json`，驱动宿主语义 CSS 变量，自动同步到主窗口、多标签页与桌面独立笔记窗口。若同时启用非默认编辑器排版主题，正文排版由编辑器主题控制，显式代码块令牌以扩展主题优先。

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

- **清单约束与模式匹配**：必填 `type: "theme"`、`id`、`name`、`version`、`themeApiVersion: "1"`、`modes`（`["light"]` / `["dark"]` / `["light", "dark"]`）；`modes` 含 `"light"` 必有 `light`，含 `"dark"` 必有 `dark`（未声明模式时回退默认外观）；可选 `common`（跨模式共享，`light`/`dark` 覆盖）、`platforms`、`locales`、`description`、`author`。运行时 `parseExtensionManifest` 默认忽略未知令牌保证向前兼容，提审与 CI 传 `{ strictThemeTokens: true }` 严格校验。`@edgeever/plugin-api` 导出 `defineTheme`、`resolveThemeTokens(theme, appearance)`、`getThemeContrastWarnings(tokens)`；亦可在「设置 → 自定义编辑器主题」一键导出标准 `ThemeManifest`。
- **基础与语义色**（`#RRGGBB` / `#RRGGBBAA`）：`color.background`, `color.surface`, `color.surfaceMuted`, `color.text`, `color.textMuted`, `color.border`, `color.accent`, `color.accentForeground`, `color.createMemoButton`, `color.createMemoButtonForeground`, `color.success`, `color.warning`, `color.danger`（`color.createMemoButton*` 仅作用于左上角「新建笔记」圆形 `+` 按钮底色与图标前景色，未设置时默认跟随 `color.accent` / `color.accentForeground`）
- **工作区细粒度表面**（可选，默认回退 `surface`/`surfaceMuted`）：`color.sidebar`, `color.memoList`, `color.editorBackground`, `color.selection`, `color.hover`
- **阅读与代码块**：`color.link`, `color.codeBlockBackground`, `color.codeBlockText`, `color.codeBlockBorder`, `editor.codeBlockHighlight`（`"light" | "dark"`）, `color.inlineCodeBackground`, `color.inlineCodeText`, `color.blockquoteBackground`, `color.blockquoteText`
- **排版与布局（强制安全范围）**：
  - `font.body`, `font.mono`：支持 Unicode/CJK 字体名，≤ 200 字符，禁 CSS 语法字符
  - `font.size`：`11–24px` / `0.75–1.5rem|em` / `75–150%`
  - `lineHeight.body`：`1.1–2.4`（无单位或 `rem`/`em`）/ `14–48px` / `110–240%`
  - `radius.medium`：`0–24px` / `0–1.5rem|em`
  - `editor.contentWidth`：`480–1600px` / `30–100rem|em` / `50–100%`
  - `density.scale`：`0.75–1.35`

---

## 打包、分发与本地调试

- **打包规范**：单文件无相对依赖产物，将 `@edgeever/plugin-api` 内联打入 `main.js`：
  - `manifest.json`：扩展清单
  - `main.js`：单文件入口脚本（≤ 5 MB）
  - `styles.css`：可选样式表（≤ 1 MB，启用时注入 `<head>`，停用时移除）
- **GitHub 分发**：在公开仓库根目录放 `manifest.json` → 创建与 `version` 匹配的 Release Tag（如 `1.0.0` 或 `v1.0.0`）并上传上述资产 → 在插件市场输入 `https://github.com/owner/repo` 安装。提交官方市场见 [官方插件市场上架政策](plugin-marketplace-policy.zh-CN.md)。
- **本地调试**：在插件市场输入本地 Manifest 地址即可加载官方示例：`/extensions/recent-notes/manifest.json`（插件）、`/extensions/nord-emerald/manifest.json`（主题）。
