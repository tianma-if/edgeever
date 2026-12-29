# Structured Table Architecture Map

Consult this index before modifying structured table features to jump directly to target files instead of broad searches.

## 1. Web Modules (`apps/web/src/components/`)

- **Top-level orchestrator & header**: `TableEditorPane.tsx` (title, status, AI sidebar, view/dialog wiring)
- **State & logic hooks**:
  - `useTablePersistence.ts`: draft/title state, Web/Desktop conflict subscriptions, auto-save, Undo/Redo, refresh, row-note opening, upload acknowledgement
  - `useTableViewState.ts`: view selection & URL/localStorage sync, filtered/searched `visibleRecords`, relative week/today midnight refresh, `commitDefinition` capability checks, visible columns & `boundFields`
  - `useTableColumnActions.ts`: column CRUD/copy/sort/freeze/hide/fit width, gallery cover upload, row-page enablement, chart number field helper, inline option creation, column summary, groupBy
  - `useTableSelectionMode.ts`: Feishu-style checkbox & Shift-range multi-select, batch edit/duplicate/delete
  - `useTableGhostRow.ts`: trailing ghost row input and promotion to record
- **Fields & cells**:
  - `TableFieldEditor.tsx`: `TableFieldHeader`, field config popover `TableFieldEditor` (including row-note entry switch), `fitTableColumn`, `TABLE_FIELD_ICONS`
  - `TableRecordCell.tsx`: grid cell renderer `TableRecordCell`, row-note title cell `TablePageTitleCell`, Tab navigation `handleTableCellTab`
  - `TableCellPopover.tsx`: seamless in-place floating editor and read-only inspect card for text/URL cells
  - `TableAttachmentCell.tsx`: attachment cell upload/preview/copy/download/delete, `ColumnResizeHandle`
- **Select & option controls (shared reuse surfaces)**:
  - `TableOptionPicker.tsx` (`TableSingleSelect`) & `TableMultiSelect.tsx` (Feishu-style search/create option): reused in `TableRecordCell.tsx` (grid), `TableGhostRow.tsx` (ghost row), `TableRecordDetailDialog.tsx` (detail dialog), `TableBatchBar.tsx` (batch bar), `TableLayout.tsx` (board lanes), `PublicTableFormPage.tsx` (public form)
  - `SelectOptionsEditor.tsx` / `SelectOptionBadge.tsx`: option list & palette management (color maps in `apps/web/src/lib/select-option-theme.ts` and `packages/shared/src/table-select-color.ts`)
  - `TableSelect.tsx`: generic select dropdown (field types, conditions, summaries, etc.)
- **Views & toolbar**:
  - `TableViewControls.tsx`: view tabs row, new-view preset popover, filter/sort/group/search/row-height toolbar
  - `TableGridView.tsx` + `TableGhostRow.tsx` + `TableGroupHeaderRow.tsx` + `TableSummaryRow.tsx` + `TableRowActionsMenu.tsx` + `TableBatchBar.tsx`: grid view body
  - `TableLayout.tsx`: board & calendar views
  - `TableGalleryView.tsx` / `TableListView.tsx` / `TableRecordCardFields.tsx`: gallery & list views
  - `TableChartView.tsx` + `table-chart/{chart-helpers.ts,TableChartCanvases.tsx}` (aggregation helpers in `apps/web/src/lib/table-chart.ts`): chart view
  - `TableColumnOrder.tsx` / `TableColumnMenu.tsx` / `TableHeaderMoreMenu.tsx` / `TableAutomationButton.tsx`: column visibility/order, column menu, top overflow menu (CSV import & CSV/XLSX export), automation trigger
- **Dialogs & public pages**:
  - `TableRecordDetailDialog.tsx`: record detail modal/drawer
  - `TableCalculations.tsx` + `TableExpressionEditor.tsx` + `TableConditionOptions.tsx`: formulas & automation rules
  - `TableHistoryDialog.tsx`: per-record property change history
  - `dialogs/TableFormDialog.tsx` + `PublicTableFormPage.tsx`: form collection config & public submission page
  - `TableImportCsvDialog.tsx`: CSV-to-current-table column mapping & preflight import dialog

## 2. Shared Domain Logic & Other Platforms

- **Shared (`packages/shared/src/`)**: `table.ts` (public barrel & field/record builders) + `table-model.ts` (constants/types/cell coercion) + `table-codec.ts` (parse/view projection/Markdown & CSV serialization/seeds), `table-view.ts` (views/filters/sorts), `table-operations.ts`, `table-formula.ts` + `table-formula-text.ts`, `table-group.ts`, `table-summary.ts`, `table-history.ts`, `table-row-ops.ts`, `table-import.ts`, `table-search.ts`, `table-capabilities.ts`, `table-sync.ts`
- **API (`apps/api/src/`)**: `table-memo-storage.ts`, `table-record-query.ts`, `table-storage-migration.ts`, `table-property-history.ts`, `table-row-pages.ts`, `table-form-routes.ts`, `table-form-service.ts`, `shared-table-store.ts`, `shared-table-routes.ts`, `mcp-table-tools.ts` + `mcp-table-tool-definitions.ts` + `mcp-table-tool-handlers.ts`
- **Mobile**: Android in `apps/mobile/src/components/MobileStructuredTableView.tsx` & `MobileTableRecordModal.tsx`; iOS in `apps/ios/EdgeEver/Features/Workspace/StructuredTableView.swift` & `StructuredTableDocument.swift`

## 3. Single Source of Truth for Table i18n

- **`structuredTable.*`**: lives exclusively in `packages/shared/src/i18n/structured-table/{zh-CN,zh-TW,en-US,ja,pl,ru,es,de,fr}.ts` (do not add `structuredTable` overrides under `apps/web/src/i18n/resources/`; maintain full keys in `zh-CN`/`zh-TW`/`en-US`, while the other 6 locales spread `structuredTableEnUS` with translated overrides).
- **`calculations.*`**: lives in `apps/web/src/i18n/resources/{zh-CN,zh-TW,en-US}.ts`.

## 4. Key Unit & Targeted E2E Tests

- **Source-contract & core unit tests** (run after table UI/style/control edits):
  - `apps/web/src/lib/table-card-fields.test.mjs` (views, cards, toolbar, multi-select, ink palette, automation dialog contracts)
  - `apps/web/src/lib/table-ghost-row.test.mjs`, `table-cell-popover.test.mjs`, `table-option-picker.test.mjs`, `table-url.test.mjs`, `table-view-presets.test.mjs`, `ui-palette.test.mjs`
  - `apps/web/src/i18n/index.test.mjs`, `packages/shared/src/i18n/catalog.test.mjs`
- **Targeted Playwright E2E (`tests/e2e/`)**:
  - Grid / views / layout: `table-layout.spec.ts`, `table-view-creation.spec.ts`, `table-view-columns.spec.ts`, `table-extended-views.spec.ts`
  - Ghost row / selection / summary / options: `table-ghost-row.spec.ts`, `table-column-menu.spec.ts`, `table-row-height.spec.ts`, `structured-table-cell-popover.spec.ts`
  - Row notes / automation / virtualization: `table-row-pages.spec.ts`, `table-automation.spec.ts`, `structured-table-virtual-grid.spec.ts`
