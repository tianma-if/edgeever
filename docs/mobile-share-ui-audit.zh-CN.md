# 移动端与桌面窄窗口分享体验：问题与最终实现

- 更新日期：2026-12-19
- 范围：Web 端（`apps/web`、`apps/api`、`packages/client`、`packages/shared`）；不含 Android Expo 客户端与 iOS SwiftUI 客户端
- 验证：`bun run typecheck`、`bun run build:web` 通过；分享管理与分享路由相关测试通过

## 结论摘要

初版审计的核心判断成立：问题不是单纯的窄屏样式偏移，而是桌面信息架构直接压缩到移动端后，触屏入口、操作层级和内容容器同时失效；同时 `1024/768` 下存在容器断点与视口断点错配，跨 `1024px` 还会卸载分享管理组件并丢失弹窗状态。

最终实现覆盖了 11 个问题域，并额外落地了初版审计范围之外的若干改动（海报只读渲染、暗色主题、撤销二次确认、预览与附件读取的记录 scope、转存前置校验、新建子文件夹）。与初版方案的主要差异有一处：

1. 笔记本抽屉最终采用行内 `…` 菜单承载完整管理动作，初版审计只要求行尾 `Share2`（第 3 节）。

## 逐项问题与最终实现

### 1. 笔记列表：卡片没有可触达的分享入口

问题：

- 行级操作在 `lg` 以下隐藏，并依赖 `group-hover` / `group-focus-within`，触屏没有稳定入口。
- 单条菜单包含打开、选择、置顶、复制 ID、移动、复制、分享、笔记本站点、微信复制、多种导出、模板和删除等动态动作；分享状态查询、本地未同步笔记禁用和移动子菜单都无法用静态数组表达。
- 桌面 `768px` 精细指针环境被 viewport-only 规则判为移动布局，卡片完全没有行级操作。

最终实现：

- `MemoCard.tsx`：`…` 触发器常驻行内并保留在 flex 行中（不再为隐藏操作预留宽槽），通过 `edgeever-touch-hit` 扩大命中区；`lg` 下仍按 hover/focus 显现；置顶、删除等快捷按钮只在 `lg` 显示。
- `MemoListPane.tsx`：抽出 `buildMemoActionGroups(memo)` 作为唯一动作来源，包含分组、禁用、危险标记、子菜单（移动到笔记本）、tooltip 与笔记本站点；桌面 `DropdownMenu` 与移动面板都由它渲染，替换掉原先约 200 行重复 JSX。
- `MemoListMobileSheets.tsx`：新增 `MobileMemoActionsSheet`（Drawer + 子菜单 + 笔记本站点 sheet 呈现）。
- 分享状态查询改用共享 `memoShareQueryKey`。

与初版方案的差异：最终实现按 `lg` 视口门禁切换 `…` 与快捷按钮，窄桌面窗格（视口 ≥1024）下 `…` 由 hover/focus 显现。

### 2. 笔记详情与移动编辑页：分享入口缺失

问题：

- 详情页直接分享按钮受 `editorColumnWidth >= 960` 控制，移动端不可见。
- 移动编辑页没有同一分享入口，进入编辑后路径不闭环。
- 桌面 `768px` 下标题栏没有分享或更多入口。

最终实现：

- `EditorPane.tsx`：新增 `editorHeaderRef` 测量标题栏容器宽度，`showDirectShareButton = !readOnly && !mobileEditingActive && editorHeaderWidth >= 760`；"更多"按钮改为常显；直接分享按钮可见时，更多菜单不再重复显示分享项。
- `MobileStandaloneTiptapEditor.tsx` + `MobileStandaloneEditorParts.tsx`：移动编辑页顶部新增分享按钮（未分享 `Share2`、已分享 `Globe`），复用 `ShareMemoDialog` 与 `memoShareQueryKey`，本地未同步笔记禁用。
- `mobile-edit.tsx`：补 `TooltipProvider` 与全局样式引入。

### 3. 笔记本选择抽屉：导航行没有分享入口且初始滚动异常

问题：

- 打开抽屉时调用 `scrollIntoView({ block: "center" })`，会滚动所有可滚动祖先，把固定标题和关闭按钮顶出屏幕。
- 每行只有展开和切换热区，没有分享入口。

最终实现：

- `WorkspaceMobileChrome.tsx`：打开抽屉时改为在列表容器内计算 `scrollTop`，不再调用会滚动祖先的 `scrollIntoView`。
- 每行新增 `…` 菜单：新建子笔记本、导入 Markdown、重命名、复制 ID、外观、全部笔记显隐、分享、删除（收件箱禁用并给出说明）；分享项复用 `ShareNotebookDialog`，并按祖先共享状态计算 `inherited`。
- 桌面右键菜单、桌面行内 `…` 菜单与移动抽屉共用 `apps/web/src/lib/notebook-actions.ts` 的 `buildNotebookActions`，动作项、禁用条件与危险标记只维护一份，三个 surface 只负责渲染。
- 已公开的笔记本行显示 Globe 标识；复制 ID 复用 `ClipboardCopyNotice`。

与初版方案的差异：初版审计只要求行尾 `Share2` 按钮，最终实现改为行内 `…` 菜单承载完整管理动作。

### 4. 附件管理：工具栏混排、隐藏操作区与网格裁切

问题：

- 顶部分类、搜索、路径和操作混排；移动端需要横向滚动才能理解当前位置。
- 列表行预留隐藏操作宽度，文件名被压缩；网格卡片默认没有入口。
- 网格操作层平铺 6 个 28px 按钮，在约 168–175px 的卡片上越界并被 `overflow-hidden` 裁切。
- 多选模式中缩略图和标题区域存在两个都切换选择的 button，形成嵌套交互热区。

最终实现：

- 新增 `apps/web/src/components/assets/assets-pane.css`：工具栏与网格改为容器查询（`@container`）。窄容器下分类、路径、搜索分行，工具动作收进搜索行内的开关按钮；网格列数 2/3/4/5 由容器宽度决定。
- 布局默认值按视口（`<1024` 列表、`≥1024` 网格），用户显式选择后写入 localStorage 并锁定，跨断点不再覆盖。
- `AssetsPane.tsx` 抽出 `buildAssetEntryActions`，配合 `EntryActionPanel`（移动/触屏底部面板）、`EntryDesktopActions`（桌面 hover）与 `useEntryActionsPanel`（外部点击收起）；列表与网格共用同一动作数据。
- 多选模式改为单一选择热区（列表与网格各一个 `role="checkbox"` 按钮），不再嵌套。
- 新增单条移动入口；移动对话框与转存对话框的内联新建子文件夹共用 `apps/web/src/lib/use-create-subfolder.ts`。

与初版方案的差异：条目动作面板与桌面 hover 动作改为按「精细指针 + 容器宽度 ≥40rem」门禁切换，不再使用 `lg` 视口门禁；工具栏与 `assets-grid` 同样使用容器查询。

### 5. 创建分享弹窗：链接级操作与取消分享混在 footer

问题：

- 移动端 footer 中"取消分享"与"查看原始内容 / 打开分享页"被挤成两行。
- 链接行已有独立结构，打开动作却脱离链接行，语义归属不清。
- 桌面端复制按钮仍是 hover-only，URL 文本本身会打开链接。
- `AssetShareDialog` 只在 `textResource` 时显示原始链接，而 `/share/asset/:code/raw` 支持任意单文件资源。

最终实现：

- `ShareDialogFrame.tsx` 的 `ShareDialogCurrentLink` 扩展 `onOpen` / `openLabel` / `emphasis`：URL 改为可选择文本，行尾常显低强调的复制与打开图标，复制成功在行内提示。
- 三个创建弹窗（笔记、笔记本、附件）的 footer 只保留"取消分享"，并接入 `ShareRevokeConfirmDialog` 二次确认。
- 原始链接入口保留在分享者视角：附件创建弹窗对单文件资源始终显示原始内容入口；笔记创建弹窗沿用上游默认行为，密码保护时保留原始文本链接行，但复制禁用、不提供打开入口；密码保护与过期由原始链接路由自行校验（403 / 410）。
- 附件原始链接覆盖任意单文件资源，按类型显示"查看原始文本 / 查看原始文件"。
- `ShareDialogFrame` 改用 `useInRouterContext`，在无路由上下文时"查看全部"退化为普通锚点。

### 6. 分享记录：筛选占首屏、卡片信息冗杂、动作断点错配

问题：

- 每个分组重复整套四行筛选器，移动端把第一条记录推到首屏以下；空分组也渲染筛选器和大型空态。
- 卡片展开"未设置密码、未启用、未统计、未记录"等默认空状态。
- 卡片切换用容器查询，按钮放大却用 `@media (max-width: 720px)`，`1024/768` 下出现卡片布局配桌面小图标。

最终实现：

- 筛选状态提升到 `ShareManagementCard.tsx`：搜索（280ms 防抖）+ 类型范围 + 筛选面板（分享方式或权限、状态、起止日期），按方向分别保存，显示已选数量与"清除筛选"；分组内只保留排序与多选。
- `ShareManagementSection.tsx` 抽出 `buildRecordActions`，桌面行操作与卡片操作栏共用同一数组；卡片模式由容器查询驱动，按钮尺寸与布局同源。
- 卡片支持点击与键盘展开等宽操作栏，外部点击收起；多选模式隐藏单卡操作栏。
- 行级展开交互只在卡片模式生效：卡片模式由 `use-share-block-card-mode.ts` 统一判定，非卡片模式不参与点击展开，也不进入键盘焦点序列。
- 未筛选且无记录时渲染空态说明（`emptyUnfiltered`），筛选态与错误态各自渲染对应提示，不再混用同一块空态。
- 单条与批量取消分享都走 `ShareRevokeConfirmDialog`。
- 移除页面级标题区。

### 7. 接收记录：信息重复、禁用动作难理解、删除语义易混淆

问题：

- 分享人、权限、来源路径、时间和有效期按不均衡两列展开，卡片过长。
- 下载、转存禁用时没有文字，五个小图标与卡片布局不匹配。
- 内容权限与删除记录是不同概念，容易被误读为"仅查看就不能删除记录"。

最终实现：

- 接收记录与分享记录共用同一 `ShareManagementSection`（`is-incoming`）、同一卡片骨架与操作栏，字段与动作各自保留。
- 权限徽章只说明下载/转存；删除记录独立呈现，按 `canDeleteRecord` 显示，固定在最右侧并使用危险色。
- 动作顺序为预览、下载、转存、分享详情、删除记录。

### 8. 笔记和表格预览：控件过小、内容裁切、footer 可能丢失返回

问题：

- 头部三个 30px 图标没有文本标签，移动端仍显示价值较低的"加宽正文"。
- 只读状态和内容类型拆成两行，压缩正文可视区。
- 720px 表格放入窄正文区后第三列被裁切，没有横向滚动提示。
- footer 在窄屏拆行，若只保留一个主操作会丢失文件夹或笔记本钻取后的"返回目录"。

最终实现：

- `ShareManagementPreviewDialog.tsx`：头部合并为标题 + 副标题（状态 · 来源 · 限制说明），复制内容移到头部；移除原工具栏行；"加宽正文"在对话框已展开或无效时隐藏。
- `AssetTextEditor.tsx`：按预览区宽度判断"加宽正文"是否有效，无效时不显示开关。
- `AssetMarkdownPreview.tsx`：新增 `tableScrollHint`，检测到可横向滚动的表格时显示"左右滑动查看表格"提示。
- footer 仅在文件夹/笔记本钻取（返回目录）或接收记录（下载/转存）时出现；关闭统一由头部按钮承担。
- 预览主体不再因过期锁定：过期只约束接收方，由 API 返回 410 表达。
- 导图预览传入 `diagramControls`。
- 预览与附件读取按 `method` + `shareId` 定位具体分享记录；存储对象缺失时返回 409 `shared_resource_missing`，界面显示"共享文件已被删除"。

### 9. 思维导图预览：固定画布裁切且没有可见控制

问题：

- `ReadOnlyX6Diagram` 在分享预览中收到 `controls={site}`（`site=false`），因此没有可见控制。
- 首次打开的"适读优先"逻辑是有意设计，不能改成强制适应宽度。
- 普通宽度变化只平移画布，不重新 fit/focus，`1440/1024` 下右侧分支仍被裁切。

最终实现：

- `packages/shared/src/diagram-reader.ts`：新增 `fit` / `read` / `manual` 三种模式、`subscribe` / `getState` / `setMode` / `zoomBy`、`clipped` 判定；容器尺寸显著变化（≥72px 或 12%）时按当前模式重新 fit / read / 保持中心，不再只做平移。
- `ReadOnlyX6Diagram.tsx`：新增工具栏（适读/全图分段切换、缩小、放大、缩放百分比、全屏）与"内容超出画布"平移提示；控件尺寸随容器查询与 coarse pointer 调整；主题改为跟随 `resolvedTheme`。
- 预览对话框通过 `diagramControls` 启用控件；导图全屏时预览对话框跟随全屏（`:has(.edgeever-x6-fullscreen)`）。
- 导图与信息图笔记不再提供"加宽正文"。

### 10. 公开链接管理：操作 hover-only，原始链接与当前链接等权

问题：

- 桌面端在 fine pointer + `min-width: 721px` 下把复制/打开设为 hover/focus-only；URL 文本本身又是打开按钮。
- 移动端两个大按钮比 URL 更突出；原始链接重复同一套按钮行。

最终实现：

- `ShareManagementDetailDialog.tsx` 的 `LinkRow`：常显复制与打开、复制成功态、`secondary` 强调；URL 文本可选择且不再跳转；原始链接按类型显示"查看原始文本 / 原始文件"。
- API：公开分享的 `rawLink` 始终返回，密码保护与过期由原始链接路由校验；预览与附件读取支持 `method` + `shareId` scope，同一内容存在多条分享时不再取错记录；过期只约束接收方；存储对象缺失返回 409 `shared_resource_missing`。
- `packages/client`：新增 `ShareManagementRecordScope` 与统一的 scope query 构造。

### 11. 跨 1024px：分享管理组件被卸载，弹窗和表单状态丢失

问题：

- `SettingsPane.tsx` 的 `renderTabContent` 在布局不匹配时返回 `null`，窗口从 `1440/1024` 缩到 `768` 时整棵 `ShareManagementCard` 被卸载，已打开的管理/预览弹窗与未保存表单状态丢失。
- 同一根因也影响思维导图预览与平板旋转。

最终实现：

- `SettingsPane.tsx`：分享页改为单一 `<main>` 分支，不再按桌面/移动布局分别渲染，组件树跨断点保持挂载。
- `ShareDialogFrame.tsx`：改用 `useInRouterContext`，独立上下文下不再因缺少路由而崩溃。
- `WorkspaceApp.tsx`：安全模式提示在窄屏提供"返回笔记列表"，并用 `recoveryNoticeDismissed` 避免离开编辑器后再次遮挡；工具页关闭后在窄屏回到列表。

## 超出初版审计范围的改动

- 海报只读渲染：`public-share-body.ts` 识别 poster marker 并剥离标记文本，新增 `ReadOnlyPoster` 优先显示已保存预览图（复用 `api.getResourceBlob` 与 `toDesktopResourceUrl`），缺失时在浏览器端渲染，失败回退 Markdown。
- 暗色主题：`theme-tokens.css` 调整开关 token；`button.tsx` 导出暗色品牌类名供多处复用；分享管理控件尺寸与对话框动画同步调整，主题变量统一由 `theme-tokens.css` 提供；`ui-palette.test.mjs` 同步。
- 分享管理界面统一读取共享主题 token：深色下次要链接框与禁用按钮不再比面板更突出，禁用与悬停态填充使用 `--card` / `--muted` 语义面；`ui-palette.test.mjs` 增加对应断言。
- 撤销二次确认：新增 `ShareRevokeConfirmDialog`，5 个入口共用 `useRevokeConfirm`，确认弹窗与请求状态只维护一份。
- 转存前置校验：`share-management-transfer-service.ts` 在转存前校验源对象是否存在，覆盖笔记、笔记本、附件、文件夹与单资源；文件夹按 `MAX_SHARE_TRANSFER_RESOURCES + 1` 取行以判定超限，源对象存在性按固定并发分批检查，缺失时返回 409 `shared_resource_missing`。
- 新建子文件夹：附件移动对话框与转存对话框均支持内联创建，并共用 `useCreateSubfolder`。
- 共享交互 hook：复制反馈统一为 `useCopyFeedback`，撤销确认统一为 `useRevokeConfirm`，新建子文件夹统一为 `useCreateSubfolder`，各自只有一份实现。
- 文案国际化：分享管理相关文案全部迁移到 `packages/shared/src/i18n/share-management/*`（9 种语言），组件内不再硬编码中文。
- 样式归位：表格横向滚动提示样式独立为 `asset-markdown-preview.css`，导图控件样式独立为 `styles/globals/diagram-reader.css`。

## 最终落地的交互规则

### 输入能力与容器

- coarse pointer：关键控件命中区不小于 44×44px（`edgeever-coarse-target` / `edgeever-touch-hit`），操作常显。
- fine pointer：保持紧凑视觉尺寸，但 hover 不再是唯一入口。
- 容器宽度决定形态：附件工具栏与网格、分享记录表格/卡片、导图控件均由容器查询驱动。
- 视口仍决定页面级导航与笔记卡片行级动作的桌面/移动切换；附件条目动作改由精细指针能力与容器宽度共同决定。

### 动作模型

- 笔记、笔记本、附件、分享记录各有一份动作定义（`buildMemoActionGroups` / `buildNotebookActions` / `buildAssetEntryActions` / `buildRecordActions`），桌面菜单、移动面板、卡片操作栏与表格行操作只是 surface adapter。
- 动作模型包含 handler、禁用条件、危险标记与子菜单，不复制文案与权限判断。
- 以打开/导航为主的列表使用"主热区 + `…` + 底部面板"；记录列表使用"选中卡片 + 底部等宽操作栏"；批量选择使用独立复选框模式。

### 链接行

- URL 文本可选择，不默认打开。
- 复制/打开图标在桌面和移动端都常显，hover 只做视觉增强。
- 当前链接为主；原始链接同构但低一级；分享详情弹窗与附件创建弹窗对分享者始终显示，访问是否成功由服务端校验；笔记创建弹窗在密码保护时保留该行，但禁用复制并隐藏打开入口。
- footer 只承载对话框级动作，不承载链接级打开动作。

### 预览

- 头部统一为标题、副标题（状态 · 来源 · 限制）与工具按钮；关闭由头部承担。
- footer 只在有上下文返回或接收方导出动作时出现。
- 表格提供横向滚动提示；导图提供适读/全图、缩放、缩放百分比、全屏与平移提示。

## 主要涉及文件

- 笔记列表：`apps/web/src/components/MemoCard.tsx`、`MemoListPane.tsx`、`MemoListMobileSheets.tsx`、`MemoNotebookSites.tsx`
- 笔记详情与移动编辑：`apps/web/src/components/EditorPane.tsx`、`MobileStandaloneTiptapEditor.tsx`、`MobileStandaloneEditorParts.tsx`、`apps/web/src/mobile-edit.tsx`
- 笔记本抽屉与工作区外壳：`apps/web/src/components/WorkspaceMobileChrome.tsx`、`NotebookTreeItem.tsx`、`WorkspaceApp.tsx`、`SettingsPane.tsx`、`EditorPaneErrorBoundary.tsx`、`apps/web/src/lib/notebook-actions.ts`
- 附件：`apps/web/src/components/AssetsPane.tsx`、`assets/assets-pane.css`、`assets/AssetFolderTreeSelect.tsx`、`assets/AssetPickerDialog.tsx`、`apps/web/src/lib/use-create-subfolder.ts`
- 分享弹窗：`apps/web/src/components/dialogs/ShareDialogFrame.tsx`、`ShareMemoDialog.tsx`、`ShareNotebookDialog.tsx`、`AssetShareDialog.tsx`、`ConfirmDialogs.tsx`、`share-dialog-layout.ts`
- 分享管理与预览：`apps/web/src/components/settings/ShareManagementCard.tsx`、`ShareManagementSection.tsx`、`ShareManagementDetailDialog.tsx`、`ShareManagementPreviewDialog.tsx`、`ShareManagementTransferDialog.tsx`、`use-share-block-card-mode.ts`、`share-management-actions.ts`、`share-management-utils.ts`
- 只读渲染：`apps/web/src/components/ReadOnlyNoteBody.tsx`、`ReadOnlyX6Diagram.tsx`、`ReadOnlyPoster.tsx`、`AssetMarkdownPreview.tsx`、`AssetTextPreview.tsx`、`AssetTextEditor.tsx`、`asset-markdown-preview.css`、`apps/web/src/lib/public-share-body.ts`
- 服务端与契约：`apps/api/src/share-management-routes.ts`、`share-management-service.ts`、`share-management-transfer-service.ts`、`packages/client/src/index.ts`、`packages/shared/src/diagram-reader.ts`
- 主题与 i18n：`apps/web/src/styles/globals/theme-tokens.css`、`apps/web/src/styles/globals/diagram-reader.css`、`apps/web/src/components/ui/button.tsx`、`apps/web/src/lib/ui-palette.test.mjs`、`packages/shared/src/i18n/*`、`packages/shared/src/i18n/share-management/*`
