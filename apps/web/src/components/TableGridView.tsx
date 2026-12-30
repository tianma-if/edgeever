import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { defaultRangeExtractor, useVirtualizer, type Range } from "@tanstack/react-virtual";
import { useTranslation } from "react-i18next";
import {
  groupTableRecords,
  TABLE_FIELD_LIMIT,
  TABLE_VIEW_FILTER_LIMIT,
  type NamedTableView,
  type TableCellValue,
  type TableDocument,
  type TableField,
  type TableRecord,
  type TableRecordGroup,
  type TableSummaryType,
  type TableViewColumn,
} from "@edgeever/shared";
import { TableColumnMenu, type ColumnAction } from "./TableColumnMenu";
import { useColumnDrag, type MoveColumn } from "./TableColumnOrder";
import { TableGroupHeaderRow } from "./TableGroupHeaderRow";
import { TableRowActionsCell, TableRowContextMenu, TableRowDetailTrigger, TableRowLeadCell } from "./TableRowActionsMenu";
import { TableSummaryRow } from "./TableSummaryRow";
import { Checkbox } from "./ui/checkbox";
import { GHOST_ROW_RECORD_ID } from "@/lib/table-ghost-row";
import type { ToggleSelectRecordOptions } from "./useTableSelectionMode";

const ROW_HEIGHT = { low: 40, medium: 64, high: 88, extraHigh: 136, auto: 40 };
const GROUP_HEADER_HEIGHT = 38;
const TABLE_ROW_OVERSCAN = 6;
const TABLE_LEAD_WIDTH = 60;
const TABLE_FIELD_WIDTH = 160;
const TABLE_ATTACHMENT_WIDTH = 240;
const TABLE_ACTION_WIDTH = 40;

type FlatGridItem =
  | { kind: "group"; key: string; group: TableRecordGroup }
  | { kind: "row"; key: string; row: TableRecord; rowIndex: number };

const VirtualRowGap = ({ height, columns }: { height: number; columns: number }) =>
  height > 0 ? <tr aria-hidden="true"><td colSpan={columns} style={{ height }} /></tr> : null;

export function TableGridView({
  memoId: _memoId,
  document,
  activeView,
  rows,
  columns,
  gridFields,
  boundFields,
  readOnly,
  recordLimitReached,
  scrollRef,
  editingRecordId,
  editingFieldId,
  inspectingRecordId,
  selectedIds,
  onToggleSelect,
  onToggleSelectAll,
  onMoveColumn,
  onResizeColumn,
  onColumnAction,
  onChangeSummary,
  onReorderRow,
  onOpenDetail,
  onInsertAbove,
  onInsertBelow,
  onAddInGroup,
  onDuplicate,
  onActivity,
  onDelete,
  onCellKeyDown,
  renderHeader,
  renderAddFieldHeader,
  renderResizeHandle,
  renderCell,
  renderGhostRow,
  pendingFocusCell,
  onClearPendingFocus,
  onReachBottom,
}: {
  memoId: string;
  document: TableDocument;
  activeView: NamedTableView;
  rows: TableRecord[];
  columns: TableViewColumn[];
  gridFields: TableField[];
  boundFields: ReadonlySet<string>;
  readOnly: boolean;
  recordLimitReached: boolean;
  scrollRef: React.RefObject<HTMLDivElement | null>;
  editingRecordId?: string;
  editingFieldId?: string;
  inspectingRecordId?: string;
  selectedIds: ReadonlySet<string>;
  onToggleSelect: (recordId: string, checked: boolean, options?: ToggleSelectRecordOptions) => void;
  onToggleSelectAll: (checked: boolean) => void;
  onMoveColumn: MoveColumn;
  onResizeColumn: (fieldId: string, width: number) => void;
  onColumnAction: (action: ColumnAction, field: TableField, index: number) => void;
  onChangeSummary: (fieldId: string, summary: TableSummaryType) => void;
  onReorderRow: (sourceId: string, targetId: string, after: boolean) => void;
  onOpenDetail: (recordId: string) => void;
  onInsertAbove: (recordId: string) => void;
  onInsertBelow: (recordId: string) => void;
  onAddInGroup: (fieldId: string, seedValue: TableCellValue | undefined) => void;
  onDuplicate: (recordId: string) => void;
  onActivity: (recordId: string) => void;
  onDelete: (recordId: string) => void;
  onCellKeyDown: (event: React.KeyboardEvent<HTMLTableCellElement>) => void;
  renderHeader: (field: TableField) => ReactNode;
  renderAddFieldHeader?: () => ReactNode;
  renderResizeHandle: (field: TableField, width: number, preview: (width: number | null) => void, commit: (width: number) => void) => ReactNode;
  renderCell: (field: TableField, record: TableRecord) => ReactNode;
  renderGhostRow?: (layout: {
    showLeadColumn: boolean;
    leadSticky: CSSProperties;
    sticky: readonly (CSSProperties | undefined)[];
  }) => ReactNode;
  pendingFocusCell?: { recordId: string; fieldId: string } | null;
  onClearPendingFocus?: () => void;
  onReachBottom?: () => void;
}) {
  const { t } = useTranslation();
  const drag = useColumnDrag(false);
  const [previewWidth, setPreviewWidth] = useState<{ fieldId: string; width: number } | null>(null);
  const [focusedRecordId, setFocusedRecordId] = useState<string | null>(null);
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(() => new Set());
  const [draggingRowId, setDraggingRowId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{ id: string; after: boolean } | null>(null);
  const tableRef = useRef<HTMLTableElement | null>(null);

  const groupField = useMemo(
    () => (activeView.groupBy ? document.fields.find((f) => f.id === activeView.groupBy!.fieldId) ?? null : null),
    [activeView.groupBy, document.fields],
  );
  const showLeadColumn = true;
  const canDragRows = !readOnly && !groupField && activeView.sorts.length === 0;
  const canInsertAdjacent = !groupField && activeView.sorts.length === 0;

  useEffect(() => {
    if (!canDragRows) {
      setDraggingRowId(null);
      setDropTarget(null);
    }
  }, [canDragRows]);

  const flatItems = useMemo<FlatGridItem[]>(() => {
    if (!groupField) {
      return rows.map((row, rowIndex) => ({ kind: "row", key: row.id, row, rowIndex }));
    }
    const groups = groupTableRecords(groupField, rows, activeView.groupBy?.direction ?? "asc");
    const items: FlatGridItem[] = [];
    let rowCounter = 0;
    for (const group of groups) {
      const groupKey = `grp:${group.key}`;
      items.push({ kind: "group", key: groupKey, group });
      if (!collapsedGroups.has(group.key)) {
        for (const row of group.records) {
          items.push({ kind: "row", key: row.id, row, rowIndex: rowCounter++ });
        }
      } else {
        rowCounter += group.records.length;
      }
    }
    return items;
  }, [activeView.groupBy?.direction, collapsedGroups, groupField, rows]);

  const rowItemIndices = useMemo(() => {
    const map = new Map<string, number>();
    flatItems.forEach((item, index) => {
      if (item.kind === "row") map.set(item.row.id, index);
    });
    return map;
  }, [flatItems]);
  const orderedRowIds = useMemo(
    () => flatItems.filter((item): item is Extract<FlatGridItem, { kind: "row" }> => item.kind === "row").map((item) => item.row.id),
    [flatItems],
  );

  const editingIndex = editingRecordId ? rowItemIndices.get(editingRecordId) : undefined;
  const inspectingIndex = inspectingRecordId ? rowItemIndices.get(inspectingRecordId) : undefined;
  const focusedIndex = focusedRecordId ? rowItemIndices.get(focusedRecordId) : undefined;

  const rangeExtractor = useCallback((range: Range) => {
    const indices = new Set(defaultRangeExtractor(range));
    if (editingIndex !== undefined) indices.add(editingIndex);
    if (inspectingIndex !== undefined) indices.add(inspectingIndex);
    if (focusedIndex !== undefined) indices.add(focusedIndex);
    return [...indices].sort((left, right) => left - right);
  }, [editingIndex, focusedIndex, inspectingIndex]);

  const rowHeight = activeView.rowHeight ?? "low";
  const rowVirtualizer = useVirtualizer({
    count: flatItems.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (index) => (flatItems[index]?.kind === "group" ? GROUP_HEADER_HEIGHT : ROW_HEIGHT[rowHeight]),
    overscan: TABLE_ROW_OVERSCAN,
    getItemKey: (index) => flatItems[index]!.key,
    rangeExtractor,
    useAnimationFrameWithResizeObserver: true,
  });

  const previousHeight = useRef(rowHeight);
  useLayoutEffect(() => {
    if (previousHeight.current === rowHeight) return;
    previousHeight.current = rowHeight;
    const offset = scrollRef.current?.scrollTop ?? 0;
    const anchor = rowVirtualizer.getVirtualItemForOffset(offset);
    rowVirtualizer.measure();
    if (offset && anchor) rowVirtualizer.scrollToIndex(anchor.index, { align: "start" });
  }, [rowHeight, rowVirtualizer, scrollRef]);

  useEffect(() => {
    if (!pendingFocusCell) return;
    let cancelled = false;
    let frameId: number | null = null;

    const focusCell = (remainingAttempts: number) => {
      if (cancelled) return;
      const table = tableRef.current;
      if (!table) {
        onClearPendingFocus?.();
        return;
      }
      const fieldSelector = `td[data-field-id="${CSS.escape(pendingFocusCell.fieldId)}"]`;
      const selector = pendingFocusCell.recordId === GHOST_ROW_RECORD_ID
        ? `tr[data-ghost-row] ${fieldSelector}`
        : `tr[data-record-id="${CSS.escape(pendingFocusCell.recordId)}"] ${fieldSelector}`;
      const cell = table.querySelector<HTMLTableCellElement>(selector);
      const trigger = cell?.querySelector<HTMLButtonElement>("button.grid-hit:enabled");
      if (trigger) {
        trigger.focus();
        if (trigger.hasAttribute("data-edit-cell")) trigger.click();
        onClearPendingFocus?.();
        return;
      }
      if (pendingFocusCell.recordId !== GHOST_ROW_RECORD_ID) {
        const index = rowItemIndices.get(pendingFocusCell.recordId);
        if (index === undefined) {
          onClearPendingFocus?.();
          return;
        }
        if (remainingAttempts > 0) {
          rowVirtualizer.scrollToIndex(index, { align: "auto" });
          frameId = window.requestAnimationFrame(() => focusCell(remainingAttempts - 1));
          return;
        }
      } else if (remainingAttempts > 0) {
        frameId = window.requestAnimationFrame(() => focusCell(remainingAttempts - 1));
        return;
      }
      onClearPendingFocus?.();
    };

    frameId = window.requestAnimationFrame(() => focusCell(4));
    return () => {
      cancelled = true;
      if (frameId !== null) window.cancelAnimationFrame(frameId);
    };
  }, [onClearPendingFocus, pendingFocusCell, rowItemIndices, rowVirtualizer]);

  const virtualRows = rowVirtualizer.getVirtualItems();
  const lastVirtualIndex = virtualRows.at(-1)?.index ?? -1;
  useEffect(() => {
    if (onReachBottom && lastVirtualIndex >= 0 && lastVirtualIndex >= flatItems.length - 12) {
      onReachBottom();
    }
  }, [flatItems.length, lastVirtualIndex, onReachBottom]);
  const fieldWidths = columns.map((column, index) =>
    previewWidth?.fieldId === column.fieldId
      ? previewWidth.width
      : column.width ?? (gridFields[index]!.type === "attachment" ? TABLE_ATTACHMENT_WIDTH : TABLE_FIELD_WIDTH),
  );
  const frozenEnd = columns.findIndex((column) => column.freezeEnd);
  const leadWidth = TABLE_LEAD_WIDTH;
  const headerSurfaceBg = "color-mix(in srgb, var(--workspace-memo-list) 72%, var(--workspace-editor))";
  const selectedStickyBg = "color-mix(in srgb, var(--workspace-selection) 65%, var(--workspace-editor))";
  let left = leadWidth;
  const sticky = fieldWidths.map((width, index) => {
    const offset = left;
    left += width;
    return index > frozenEnd ? undefined : {
      position: "sticky" as const,
      left: offset,
      zIndex: 2,
      backgroundColor: "var(--workspace-editor)",
      boxShadow: index === frozenEnd
        ? "inset -1px 0 rgb(var(--slate-400-rgb) / 0.35), 2px 0 6px -2px rgb(var(--slate-900-rgb) / 0.1)"
        : undefined,
    };
  });
  const selectedSticky = sticky.map((style) => (style ? { ...style, backgroundColor: selectedStickyBg } : undefined));
  const headerSticky = sticky.map((style) => (style ? { ...style, backgroundColor: headerSurfaceBg } : undefined));
  const leadSticky = {
    position: "sticky" as const,
    left: 0,
    zIndex: 3,
    backgroundColor: "var(--workspace-editor)",
  };
  const selectedLeadSticky = {
    ...leadSticky,
    backgroundColor: selectedStickyBg,
  };
  const headerLeadSticky = {
    ...leadSticky,
    backgroundColor: headerSurfaceBg,
  };
  const totalColSpan = fieldWidths.length + 2;
  const hasSelection = selectedIds.size > 0;
  const allVisibleSelected = rows.length > 0 && rows.every((row) => selectedIds.has(row.id));
  const someVisibleSelected = rows.some((row) => selectedIds.has(row.id));

  const toggleGroup = (key: string) => {
    setCollapsedGroups((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const ghostRow = renderGhostRow?.({ showLeadColumn, leadSticky, sticky });

  const contentWidth = fieldWidths.reduce((sum, width) => sum + width, leadWidth + TABLE_ACTION_WIDTH);

  return (
    <table
      ref={tableRef}
      className="min-w-full table-fixed border-separate border-spacing-0"
      style={{ width: contentWidth }}
      data-row-height={rowHeight}
      aria-rowcount={rows.length + 1 + (ghostRow ? 1 : 0)}
    >
      <colgroup>
        <col style={{ width: TABLE_LEAD_WIDTH }} />
        {gridFields.map((field, index) => <col key={field.id} style={{ width: fieldWidths[index] }} />)}
        <col data-table-trailing-col="" />
      </colgroup>
      <thead
        data-reordering={drag.marker ? "" : undefined}
        style={{ backgroundColor: headerSurfaceBg }}
        className="group/headers sticky top-0 z-10"
      >
        <tr>
          <th scope="col" data-lead-col="" style={headerLeadSticky} className="border-b border-r border-[var(--workspace-divider)] px-0 py-1 text-center">
            {!readOnly && rows.length > 0 && (
              <div className="flex items-center justify-center">
                <Checkbox
                  checked={allVisibleSelected ? true : someVisibleSelected ? "indeterminate" : false}
                  aria-label={t("structuredTable.batch.selectAll")}
                  onCheckedChange={(checked) => onToggleSelectAll(checked === true)}
                />
              </div>
            )}
          </th>
          {gridFields.map((field, index) => (
            <TableColumnMenu
              key={field.id}
              name={field.name}
              readOnly={readOnly}
              disabled={{
                copy: document.fields.length >= TABLE_FIELD_LIMIT,
                insertLeft: document.fields.length >= TABLE_FIELD_LIMIT,
                insertRight: document.fields.length >= TABLE_FIELD_LIMIT,
                left: !index,
                right: index === columns.length - 1,
                reset: !columns[index]?.width,
                hide: columns.length === 1,
                freeze: index === frozenEnd,
                unfreeze: frozenEnd < 0,
                unsort: !activeView.sorts.some((rule) => rule.fieldId === field.id),
                filter: activeView.filters.length >= TABLE_VIEW_FILTER_LIMIT,
                remove: document.fields.length <= 1 || boundFields.has(field.id),
              }}
              run={(action) => onColumnAction(action, field, index)}
            >
              <th
                data-field-id={field.id}
                style={headerSticky[index]}
                {...(readOnly ? {} : drag.targetProps(field.id, onMoveColumn))}
                scope="col"
                className="relative border-b border-r border-[var(--workspace-divider)] px-2 py-1 text-left font-medium"
              >
                <div {...(readOnly ? {} : drag.sourceProps(field.id))}>
                  {renderHeader(field)}
                </div>
                {drag.marker?.id === field.id && (
                  <span className={`pointer-events-none absolute inset-y-0 z-20 w-[2px] bg-slate-500 ${drag.marker.after ? "right-0" : "left-0"}`} />
                )}
                {!readOnly && renderResizeHandle(
                  field,
                  fieldWidths[index]!,
                  (width) => setPreviewWidth(width === null ? null : { fieldId: field.id, width }),
                  (width) => onResizeColumn(field.id, width),
                )}
              </th>
            </TableColumnMenu>
          ))}
          <th scope="col" className="border-b border-[var(--workspace-divider)] px-0 py-1 text-left">
            {renderAddFieldHeader && (
              <div className="flex w-10 items-center justify-center">
                {renderAddFieldHeader()}
              </div>
            )}
          </th>
        </tr>
      </thead>
      <tbody
        onFocus={(event) => {
          setFocusedRecordId(event.target.closest<HTMLTableRowElement>("tr[data-record-id]")?.dataset.recordId ?? null);
        }}
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) setFocusedRecordId(null);
        }}
      >
        {virtualRows.map((item, index) => {
          const entry = flatItems[item.index]!;
          const gapHeight = item.start - (virtualRows[index - 1]?.end ?? 0);
          if (entry.kind === "group") {
            if (!groupField) return null;
            return (
              <Fragment key={item.key}>
                <VirtualRowGap height={gapHeight} columns={totalColSpan} />
                <TableGroupHeaderRow
                  group={entry.group}
                  groupField={groupField}
                  fields={gridFields}
                  columns={columns}
                  colSpan={totalColSpan}
                  collapsed={collapsedGroups.has(entry.group.key)}
                  readOnly={readOnly}
                  recordLimitReached={recordLimitReached}
                  onToggle={() => toggleGroup(entry.group.key)}
                  onAddInGroup={
                    !Object.hasOwn(document.computed ?? {}, groupField.id)
                      ? () => onAddInGroup(groupField.id, entry.group.seedValue)
                      : undefined
                  }
                />
              </Fragment>
            );
          }
          const row = entry.row;
          const isSelected = selectedIds.has(row.id);
          const isDropAbove = dropTarget !== null && dropTarget.id === row.id && !dropTarget.after;
          const isDropBelow = dropTarget !== null && dropTarget.id === row.id && dropTarget.after;
          const rowActions = {
            readOnly,
            recordLimitReached,
            canInsertAdjacent,
            onOpenDetail: () => onOpenDetail(row.id),
            onInsertAbove: () => onInsertAbove(row.id),
            onInsertBelow: () => onInsertBelow(row.id),
            onDuplicate: () => onDuplicate(row.id),
            onActivity: () => onActivity(row.id),
            onDelete: () => onDelete(row.id),
          };
          return (
            <Fragment key={item.key}>
              <VirtualRowGap height={gapHeight} columns={totalColSpan} />
              <TableRowContextMenu disabled={editingRecordId === row.id} {...rowActions}>
                <tr
                  ref={rowVirtualizer.measureElement}
                  data-index={item.index}
                  style={{ height: ROW_HEIGHT[rowHeight] }}
                  data-record-id={row.id}
                  aria-rowindex={entry.rowIndex + 2}
                  aria-selected={isSelected || undefined}
                  onDragOver={(event) => {
                    if (!canDragRows || !draggingRowId || draggingRowId === row.id) return;
                    event.preventDefault();
                    const rect = event.currentTarget.getBoundingClientRect();
                    const after = event.clientY > rect.top + rect.height / 2;
                    setDropTarget((current) => (current?.id === row.id && current.after === after ? current : { id: row.id, after }));
                  }}
                  onDrop={(event) => {
                    if (!canDragRows || !draggingRowId || draggingRowId === row.id) return;
                    event.preventDefault();
                    const rect = event.currentTarget.getBoundingClientRect();
                    onReorderRow(draggingRowId, row.id, event.clientY > rect.top + rect.height / 2);
                    setDraggingRowId(null);
                    setDropTarget(null);
                  }}
                  className={`group/row transition-colors hover:bg-workspace-selection/35 ${isSelected ? "bg-workspace-selection/65" : ""} ${
                    isDropAbove ? "shadow-[inset_0_2px_0_0_rgb(var(--slate-600-rgb))]" : isDropBelow ? "shadow-[inset_0_-2px_0_0_rgb(var(--slate-600-rgb))]" : ""
                  }`}
                >
                  <td data-lead-col="" style={isSelected ? selectedLeadSticky : leadSticky} className="border-b border-r border-[var(--workspace-divider)] px-0 py-1 align-top">
                    <TableRowLeadCell
                      rowIndex={entry.rowIndex}
                      selected={isSelected}
                      hasSelection={hasSelection}
                      readOnly={readOnly}
                      draggable={canDragRows}
                      onToggleSelect={(checked, options) => onToggleSelect(row.id, checked, { ...options, orderedIds: orderedRowIds })}
                      onDragStart={() => setDraggingRowId(row.id)}
                      onDragEnd={() => { setDraggingRowId(null); setDropTarget(null); }}
                    />
                  </td>
                  {gridFields.map((field, fieldIndex) => (
                    <td
                      key={field.id}
                      data-field-id={field.id}
                      style={isSelected ? selectedSticky[fieldIndex] : sticky[fieldIndex]}
                      onKeyDown={onCellKeyDown}
                      className="grid-data-cell group/cell relative overflow-hidden border-b border-r border-[var(--workspace-divider)] px-2 py-1 align-top"
                    >
                      {renderCell(field, row)}
                      {fieldIndex === 0 && !(editingRecordId === row.id && editingFieldId === field.id) && (
                        <TableRowDetailTrigger onOpenDetail={rowActions.onOpenDetail} />
                      )}
                    </td>
                  ))}
                  <td className="border-b border-[var(--workspace-divider)] px-0 py-1 align-top">
                    <div className="w-10">
                      <TableRowActionsCell {...rowActions} />
                    </div>
                  </td>
                </tr>
              </TableRowContextMenu>
            </Fragment>
          );
        })}
        <VirtualRowGap
          height={rowVirtualizer.getTotalSize() - (virtualRows.at(-1)?.end ?? 0)}
          columns={totalColSpan}
        />
        {ghostRow}
      </tbody>
      {rows.length > 0 && (
        <TableSummaryRow
          fields={gridFields}
          columns={columns}
          records={rows}
          sticky={sticky}
          readOnly={readOnly}
          hasLeadColumn={showLeadColumn}
          onChangeSummary={onChangeSummary}
        />
      )}
    </table>
  );
}
