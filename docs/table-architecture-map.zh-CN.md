# 多维表格架构速查索引

修改多维表格功能前先查本表直接定位文件，避免反复全仓搜索。

## 1. Web 核心模块（`apps/web/src/components/`）

- **顶层编排与顶部栏**：`TableEditorPane.tsx`（标题、状态、AI 侧边栏、各视图/弹窗挂载）
- **状态与逻辑 Hooks**：
  - `useTablePersistence.ts`：草稿/标题、Web/Desktop 冲突订阅、自动保存、Undo/Redo、刷新、打开行笔记、附件上传回收
  - `useTableViewState.ts`：视图切换与 URL/localStorage 同步、过滤/搜索后的 `visibleRecords`、相对周/今日定时刷新、`commitDefinition` 能力校验、可见列与 `boundFields`
  - `useTableColumnActions.ts`：列增删改/复制/排序/冻结/隐藏/自适应列宽、画廊封面上传、行笔记入口开启、图表数字列添加、动态新增选项、列统计、分组
  - `useTableSelectionMode.ts`：飞书风勾选/Shift 范围多选、批量编辑/复制/删除
  - `useTableGhostRow.ts`：表格尾行幽灵行录入与转正
- **字段与单元格**：
  - `TableFieldEditor.tsx`：`TableFieldHeader`、字段配置弹窗 `TableFieldEditor`（含行笔记入口开关）、列宽自适应 `fitTableColumn`、`TABLE_FIELD_ICONS`
  - `TableRecordCell.tsx`：网格单元格渲染 `TableRecordCell`、行笔记标题单元格 `TablePageTitleCell`、Tab 跨格跳转 `handleTableCellTab`
  - `TableCellPopover.tsx`：文本/链接无缝浮层编辑与只读查看卡片
  - `TableAttachmentCell.tsx`：附件格上传/预览/复制/下载/删除、列宽拖拽手柄 `ColumnResizeHandle`
- **选项与表单控件（复用入口清单）**：
  - `TableOptionPicker.tsx`（`TableSingleSelect`）与 `TableMultiSelect.tsx`（飞书风搜索/回车新建选项）：复用于 `TableRecordCell.tsx`（网格）、`TableGhostRow.tsx`（幽灵行）、`TableRecordDetailDialog.tsx`（详情弹窗）、`TableBatchBar.tsx`（批量栏）、`TableLayout.tsx`（看板泳道）、`PublicTableFormPage.tsx`（公开表单）
  - `SelectOptionsEditor.tsx` / `SelectOptionBadge.tsx`：字段选项管理与色卡标签（主题色表见 `apps/web/src/lib/select-option-theme.ts` 与 `packages/shared/src/table-select-color.ts`）
  - `TableSelect.tsx`：通用下拉选择器（字段类型、条件、统计方式等）
- **视图与工具栏**：
  - `TableViewControls.tsx`：视图 Tab 栏、新建视图浮层、筛选/排序/分组/搜索/行高工具栏
  - `TableGridView.tsx` + `TableGhostRow.tsx` + `TableGroupHeaderRow.tsx` + `TableSummaryRow.tsx` + `TableRowActionsMenu.tsx` + `TableBatchBar.tsx`：表格视图主体
  - `TableLayout.tsx`：看板与日历视图
  - `TableGalleryView.tsx` / `TableListView.tsx` / `TableRecordCardFields.tsx`：画廊与列表视图
  - `TableChartView.tsx` + `table-chart/{chart-helpers.ts,TableChartCanvases.tsx}`（聚合逻辑见 `apps/web/src/lib/table-chart.ts`）：图表视图
  - `TableColumnOrder.tsx` / `TableColumnMenu.tsx` / `TableHeaderMoreMenu.tsx` / `TableAutomationButton.tsx`：字段显隐排序、列菜单、顶部更多菜单（含 CSV 导入与 CSV/XLSX 导出）、自动化入口按钮
- **弹窗与扩展页**：
  - `TableRecordDetailDialog.tsx`：记录详情抽屉/弹窗
  - `TableCalculations.tsx` + `TableExpressionEditor.tsx` + `TableConditionOptions.tsx`：公式与自动化规则配置
  - `TableHistoryDialog.tsx`：单行属性变更历史
  - `dialogs/TableFormDialog.tsx` + `PublicTableFormPage.tsx`：表单收集配置与公开填写页
  - `TableImportCsvDialog.tsx`：从当前表格导入 CSV 映射与预检弹窗

## 2. 共享领域逻辑与多端代码

- **Shared（`packages/shared/src/`）**：`table.ts`（统一入口与字段/记录构建）+ `table-model.ts`（模型/常量/类型/单元格转换）+ `table-codec.ts`（解析/视图投影/Markdown 与 CSV 序列化/种子）、`table-view.ts`（视图/筛选/排序）、`table-operations.ts`、`table-formula.ts` + `table-formula-text.ts`、`table-group.ts`、`table-summary.ts`、`table-history.ts`、`table-row-ops.ts`、`table-import.ts`、`table-search.ts`、`table-capabilities.ts`、`table-sync.ts`
- **API（`apps/api/src/`）**：`table-memo-storage.ts`、`table-record-query.ts`、`table-storage-migration.ts`、`table-property-history.ts`、`table-row-pages.ts`、`table-form-routes.ts`、`table-form-service.ts`、`shared-table-store.ts`、`shared-table-routes.ts`、`mcp-table-tools.ts` + `mcp-table-tool-definitions.ts` + `mcp-table-tool-handlers.ts`
- **移动端**：Android 见 `apps/mobile/src/components/MobileStructuredTableView.tsx` 与 `MobileTableRecordModal.tsx`；iOS 见 `apps/ios/EdgeEver/Features/Workspace/StructuredTableView.swift` 与 `StructuredTableDocument.swift`

## 3. i18n 唯一落点

- **`structuredTable.*`**：统一位于 `packages/shared/src/i18n/structured-table/{zh-CN,zh-TW,en-US,ja,pl,ru,es,de,fr}.ts`（禁止在 `apps/web/src/i18n/resources/` 中再写 `structuredTable` 覆盖；`zh-CN`/`zh-TW`/`en-US` 维护全量键，其余 6 语种展开 `structuredTableEnUS` 并覆写已翻译键）。
- **`calculations.*`**：位于 `apps/web/src/i18n/resources/{zh-CN,zh-TW,en-US}.ts`。

## 4. 关键单测与定向 E2E 映射

- **源码契约与核心单测**（改 UI/样式/控件结构后必跑）：
  - `apps/web/src/lib/table-card-fields.test.mjs`（视图/卡片/工具栏/多选/配色/自动化弹窗契约）
  - `apps/web/src/lib/table-ghost-row.test.mjs`、`table-cell-popover.test.mjs`、`table-option-picker.test.mjs`、`table-url.test.mjs`、`table-view-presets.test.mjs`、`ui-palette.test.mjs`
  - `apps/web/src/i18n/index.test.mjs`、`packages/shared/src/i18n/catalog.test.mjs`
- **定向 Playwright E2E（`tests/e2e/`）**：
  - 网格/视图/基础交互：`table-layout.spec.ts`、`table-view-creation.spec.ts`、`table-view-columns.spec.ts`、`table-extended-views.spec.ts`
  - 幽灵行/多选/统计/选项：`table-ghost-row.spec.ts`、`table-column-menu.spec.ts`、`table-row-height.spec.ts`、`structured-table-cell-popover.spec.ts`
  - 行笔记 / 公式自动化 / 虚拟滚动：`table-row-pages.spec.ts`、`table-automation.spec.ts`、`structured-table-virtual-grid.spec.ts`
