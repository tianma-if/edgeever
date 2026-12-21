import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { CanvasRecordMenu, type RecordMenuTarget } from "./CanvasRecordMenu";
import { attachmentItems } from "./TableAttachmentCell";
import { toDesktopResourceUrl } from "@/lib/desktop-resources";
import { canvasFilter, canvasFill, moveCanvasRows } from "@/lib/table-canvas-actions";
import { drawMultiLineText } from "./teable-grid/vendor/grid/renderers/base-renderer/baseRenderer";
import { useRelations } from "./TableRelations";
import { useTranslation } from "react-i18next";
import {
  tableAttachmentUrl, type TableViewFilter, addTableRecord, computeTableColumnSummary, groupTableRecords, resolveTableSelectOptionColor,
  TABLE_FIELD_LIMIT, TABLE_VIEW_FILTER_LIMIT, TABLE_RECORD_LIMIT, updateTableCells, type TableCellValue, type TableDocument,
  type NamedTableView, type TableViewColumn, type TableSummaryType,
  type TableField, type TableRecordGroup, type TableViewGroup, type TableFieldType, type TableRecord,
} from "@edgeever/shared";
import { emptySelection, CellType, DraggableType, Grid, LinearRowType, RegionType, RowControlType, SelectableType, type ICell, type ICellItem,
  type IEditorProps, type IEditorRef, type IGridRef, type IGroupPoint, type IGroupCollection, type ISpriteMap,
  type IGridColumn, type IColumnStatistics, type IInnerCell, type CombinedSelection,
} from "./teable-grid";
import { buildTeableGridTheme, parseCellEditValue, coercePastedText, parseTsvMatrix, selectionIndices, serializeMatrixToTsv } from "@/lib/teable-grid-adapter";
import { SELECT_OPTION_THEME } from "@/lib/select-option-theme";
import { resolveSafeTableUrl } from "@/lib/table-url";
import { displayTableCell, type TableFieldEditorProps } from "./TableFieldEditor";
import type { ColumnAction } from "./TableColumnMenu";
import type { MoveColumn } from "./TableColumnOrder";
import { useIsTouchDevice } from "./teable-grid/shims/teable-hooks";
import { DatePicker } from "./ui/date-picker";
import { TableFieldPopover, type FieldAnchor } from "./TableFieldPopover";


const FIELD_SVG_PATHS: Record<TableFieldType | "formula", string> = {
  text: '<path d="M4 7V4h16v3M9 20h6M12 4v16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
  number: '<path d="M4 9h16M4 15h16M10 3L8 21M16 3l-2 18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
  checkbox: '<rect x="3" y="3" width="18" height="18" rx="3" fill="none" stroke="currentColor" stroke-width="2"/><path d="M9 12l2 2 4-4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
  date: '<rect x="3" y="4" width="18" height="18" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M16 2v4M8 2v4M3 10h18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  datetime: '<rect x="3" y="4" width="18" height="18" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M16 2v4M8 2v4M3 10h18M12 14v3l2 1" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
  select: '<circle cx="8" cy="12" r="2.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M13 12h7M4 6h16M4 18h16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  multiSelect: '<path d="M4 6h7M4 12h16M4 18h11" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="16" cy="6" r="2" fill="currentColor"/><circle cx="19" cy="18" r="2" fill="currentColor"/>',
  url: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
  attachment: '<path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
  link: '<path d="M4 8h16M4 16h16" stroke="currentColor" stroke-width="2"/>',
  lookup: '<circle cx="10" cy="10" r="7" stroke="currentColor" fill="none"/><path d="M15 15l6 6" stroke="currentColor"/>',
  formula: '<path d="M9 20c1.5 0 2.5-1 3-3l2-10c.4-2 1.3-3 3-3M8 11h8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
};

const FIELD_SPRITE_ICONS: ISpriteMap = Object.fromEntries(
  (Object.entries(FIELD_SVG_PATHS) as [TableFieldType, string][]).map(([type, body]) => [
    `field-${type}`,
    ({ fgColor }) =>
      `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" style="color:${fgColor}">${body}</svg>`,
  ]),
);

function useGridTheme() {
  const [theme, setTheme] = useState<ReturnType<typeof buildTeableGridTheme>>();
  useLayoutEffect(() => {
    const root = document.documentElement;
    const sync = () => {
      const next = buildTeableGridTheme(root.classList.contains("dark"), getComputedStyle(root));
      setTheme(current => current && (Object.keys(next) as (keyof typeof next)[]).every(key => current[key] === next[key])
        ? current : next);
    };
    sync();
    // Theme plugins can replace workspace tokens without changing light/dark mode.
    const observer = new MutationObserver(sync);
    observer.observe(root, { attributes: true, attributeFilter: ["class", "style"] });
    return () => observer.disconnect();
  }, []);
  return theme;
}

const formatDateTimeDisplay = (value: string, withTime: boolean): string => {
  if (!value) return "";
  if (!withTime) return value;
  const parsed = new Date(value);
  if (!Number.isFinite(parsed.getTime())) return value;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${String(parsed.getFullYear()).padStart(4, "0")}-${pad(parsed.getMonth() + 1)}-${pad(parsed.getDate())} ${pad(parsed.getHours())}:${pad(parsed.getMinutes())}`;
};

type DateCellEditorProps = IEditorProps & {
  mode: "date" | "datetime";
  label: string;
};

const DateCellEditor = forwardRef<IEditorRef, DateCellEditorProps>(
  ({ cell, isEditing, style, mode, label, onChange, setEditing }, ref) => {
    const initial = typeof cell.data === "string" ? cell.data : "";
    const [value, setValue] = useState(initial);

    useEffect(() => {
      setValue(typeof cell.data === "string" ? cell.data : "");
    }, [cell.data]);

    useImperativeHandle(ref, () => ({
      focus: () => {},
      setValue: (next) => {
        setValue(typeof next === "string" ? next : "");
      },
      // Calendar commits only on an explicit choice. Blurring or Escape cancels.
      saveValue: () => {},
    }));

    if (!isEditing) return null;

    return (
      <div
        className="flex items-center rounded-sm bg-card shadow-md"
        style={style}
      >
        <DatePicker
          label={label}
          withTime={mode === "datetime"}
          value={value}
          defaultOpen
          className="h-full w-full rounded-sm border-primary text-xs"
          onChange={(next) => {
            setValue(next);
            onChange?.(next || null);
            setEditing?.(false);
          }}
          onOpenChange={(open) => {
            if (!open) setEditing?.(false);
          }}
        />
      </div>
    );
  },
);
DateCellEditor.displayName = "DateCellEditor";

type Props = {
  document: TableDocument;
  activeView: NamedTableView;
  rows: TableRecord[];
  columns: TableViewColumn[];
  gridFields: TableField[];
  boundFields: ReadonlySet<string>;
  readOnly: boolean;
  recordLimitReached: boolean;
  onMoveColumn: MoveColumn;
  onResizeColumn: (fieldId: string, width: number) => void;
  onColumnAction: (action: ColumnAction, field: TableField, index: number, anchor: FieldAnchor) => void;
  onChangeSummary: (fieldId: string, summary: TableSummaryType) => void;
  onOpenDetail: (recordId: string) => void;
  onAddInGroup: (fieldId: string, seedValue: TableCellValue | undefined) => void;
  renderCell: (field: TableField, record: TableRecord) => ReactNode;
  onInsertAbove: (recordId: string) => void;
  onInsertBelow: (recordId: string) => void;
  onDuplicate: (recordId: string) => void;
  onDelete: (recordId: string) => void;
  onActivity: (recordId: string) => void;
  selectedIds: ReadonlySet<string>;
  selectRows: (ids: Set<string>) => void;
  onBatchDuplicate: () => void;
  onBatchDelete: () => void;
  onFilter: (filter: TableViewFilter) => void;
  editRecord: (apply: (table: TableDocument) => TableDocument) => void;
  commit: TableFieldEditorProps["commit"];
  onAddRecord: () => void;
  onAddField: (anchor: FieldAnchor) => void;
  onGroupBy: (groupBy: TableViewGroup | undefined) => void;
  onFreeze: (count: number) => void;
};

function menuIndices(items: readonly { id: string }[], ids?: string[]) {
  if (!ids?.length) return [];
  if (ids.length === 1) return [items.findIndex(item => item.id === ids[0])];
  const positions = new Map(items.map((item, index) => [item.id, index]));
  return ids.map(id => positions.get(id) ?? -1);
}

const rowControls = [{ type: RowControlType.Expand }, { type: RowControlType.Checkbox }];
const dragControls = [{ type: RowControlType.Drag }, ...rowControls];
const heights = { low: 36, medium: 64, high: 88, extraHigh: 136, auto: 40 };

export function TeableCanvasTableGrid(props: Props) {
  const { t } = useTranslation();
  const { document, rows, columns, gridFields: fields, activeView, readOnly, editRecord } = props;
  const grid = useRef<IGridRef>(null);
  const theme = useGridTheme();
  const dark = theme?.themeKey === "dark";
  const container = useRef<HTMLDivElement>(null);
  const pointer = useRef({ x: 0, y: 0 });
  const touch = useIsTouchDevice();
  const [popup, setPopup] = useState<{ ids: string[]; anchor: FieldAnchor; summary: boolean }>();
  const [target, setTarget] = useState<RecordMenuTarget>();
  const [collapsed, setCollapsed] = useState(new Set<string>());
  const groupField = document.fields.find(f => f.id === activeView.groupBy?.fieldId);
  const groups = useMemo(() => {
    if (!groupField || !rows.length) return;
    const records: TableRecord[] = [];
    const points: IGroupPoint[] = [];
    const byRow = new Map<string, TableRecordGroup>();
    for (const group of groupTableRecords(groupField, rows, activeView.groupBy?.direction ?? "asc")) {
      const id = JSON.stringify([groupField.id, group.key]);
      const isCollapsed = collapsed.has(id);
      const label = group.empty ? t("structuredTable.group.empty") : groupField.type === "checkbox"
        ? t(group.label === "true" ? "structuredTable.views.checked" : "structuredTable.views.unchecked") : group.label;
      points.push({ type: LinearRowType.Group, id, depth: 0, value: label + " · " + group.records.length, isCollapsed });
      if (!isCollapsed) {
        points.push({ type: LinearRowType.Row, count: group.records.length });
        for (const row of group.records) byRow.set(row.id, group);
        records.push(...group.records);
      }
    }
    const collection: IGroupCollection = {
      groupColumns: [{ name: groupField.name }],
      getGroupCell: value => ({ type: CellType.Text, data: String(value), displayData: String(value) }),
    };
    return { records, points, collection, byRow };
  }, [activeView.groupBy, collapsed, groupField, rows, t]);
  const records = groups?.records ?? rows;
  const canDrag = !readOnly && !activeView.sorts.length;
  const [dragHint, setDragHint] = useState<"sorted" | "computed">();
  // Teable selects positions. Never let a reordered or hidden row redirect a batch action.
  const selectedRows = useRef<number[]>([]);
  const { selectedIds, selectRows } = props;
  useEffect(() => {
    const positions = selectedRows.current;
    if (positions.length === selectedIds.size &&
        positions.every(index => records[index] && selectedIds.has(records[index]!.id))) return;
    selectedRows.current = [];
    grid.current?.setSelection(emptySelection);
    if (selectedIds.size) selectRows(new Set());
  }, [records, selectedIds, selectRows]);
  const frozen = columns.findIndex(col => col.freezeEnd);
  const computed = useCallback((field: TableField) => field.type === "lookup" || Object.hasOwn(document.computed ?? {}, field.id), [document.computed]);
  const gridColumns = useMemo<IGridColumn[]>(() => fields.map((field, index) => {
    const col = columns[index];
    const sort = activeView.sorts.find(item => item.fieldId === field.id);
    return {
      id: field.id, name: field.name + (sort ? sort.direction === "asc" ? " ↑" : " ↓" : ""),
      icon: "field-" + (Object.hasOwn(document.computed ?? {}, field.id) ? "formula" : field.type),
      width: col?.width ?? (field.type === "attachment" ? 240 : field.type === "checkbox" ? 110 : 180),
      readonly: readOnly || computed(field), hasMenu: !readOnly,
      statisticLabel: { showAlways: !!col?.summary && col.summary !== "none", label: t("structuredTable.summary.calculate") },
    };
  }), [fields, columns, activeView.sorts, computed, document.computed, readOnly, t]);
  const rowHeights = useMemo(() => {
    if (!theme || activeView.rowHeight !== "auto") return;
    const ctx = window.document.createElement("canvas").getContext("2d");
    if (!ctx) return;
    ctx.font = "13px " + theme.fontFamily;
    return records.map(row => fields.reduce((height, field, c) => {
      const value = row.cells[field.id];
      if (!value) return height;
      if (field.type === "attachment") return Array.isArray(value) && value.length ? Math.max(height, 72) : height;
      const text = displayTableCell(field, value);
      const lines = drawMultiLineText(ctx, { text, maxLines: 12, lineHeight: 22,
        maxWidth: (gridColumns[c]?.width ?? 180) - 16, needRender: false });
      return Math.max(height, 14 + 22 * lines.length);
    }, 36));
  }, [activeView.rowHeight, fields, gridColumns, records, theme]);
  const stats = useMemo<IColumnStatistics>(() => Object.fromEntries(fields.map((field, index) => {
    const kind = columns[index]?.summary;
    if (!kind || kind === "none") return [field.id, null];
    const result = computeTableColumnSummary(field, rows, kind);
    if (!result) return [field.id, null];
    return [field.id, { total: t(`structuredTable.summary.${kind}`) + " " + result.formatted }];
  })), [fields, columns, rows, t]);

  const { targets } = useRelations();
  const choices = useMemo(() => fields.map(field => {
    if (field.link) {
      const target = targets.get(field.link.targetMemoId);
      const display = target?.fields.find(f => f.id === field.link?.displayFieldId) ?? target?.fields.find(f => !f.link && !f.lookup) ?? target?.fields[0];
      if (!target || !display) return;
      const secondary = target.fields.find(f => f.id !== display.id && !f.link && !f.lookup && f.type !== "attachment");
      const choiceSorted = [...target.rows].map(([id, row]) => {
        const name = displayTableCell(display, row.cells[display.id] ?? null) || id;
        const description = secondary && displayTableCell(secondary, row.cells[secondary.id] ?? null);
        return { id, name, description: description || id };
      });
      return { choiceSorted, choiceMap: Object.fromEntries(choiceSorted.map(item => [item.id, item])) };
    }
    if (!field.options) return;
    const choiceSorted = field.options.map(name => ({ id: name, name }));
    const choiceMap = Object.fromEntries(choiceSorted.map(option => {
      const color = SELECT_OPTION_THEME[resolveTableSelectOptionColor(field, option.name)];
      return [option.name, { ...option, backgroundColor: dark ? color.darkBg : color.lightBg, color: dark ? color.darkText : color.lightText }];
    }));
    return { choiceSorted, choiceMap };
  }), [fields, dark, targets]);
  const getCellContent = useCallback(([c, r]: ICellItem): ICell => {
    const field = fields[c];
    const row = records[r];
    if (!field || !row) return { type: CellType.Text, data: "", displayData: "", readonly: true };
    const value = row.cells[field.id] ?? null;
    const common = { id: row.id + "-" + field.id, readonly: readOnly || computed(field) };
    const text = displayTableCell(field, value);
    switch (field.type) {
      case "attachment": {
        const items = attachmentItems(value);
        const data = items.filter(item => item.mimeType.startsWith("image/")).map(item => ({
          id: item.resourceId, url: toDesktopResourceUrl(tableAttachmentUrl(item.resourceId)),
        }));
        if (!data.length) return { ...common, type: CellType.Text, data: text,
          displayData: text || (readOnly ? "" : "+ " + t("structuredTable.addAttachment")), readonly: true };
        return { ...common, type: CellType.Image, data, displayData: items.map(item => item.filename), readonly: true,
          onPreview: () => setTarget({ mode: "attachment", rows: [row.id], cols: [field.id],
            anchor: { ...pointer.current, width: 0, height: 0 } }) };
      }
      case "checkbox": return { ...common, type: CellType.Boolean, data: value === true };
      case "number": return { ...common, type: CellType.Number, data: typeof value === "number" ? value : null, displayData: text };
      case "link": {
        const data = Array.isArray(value) ? value.flatMap(id => typeof id === "string" ? [{ id, title: choices[c]?.choiceMap[id]?.name ?? t("structuredTable.editorHints.unavailable") }] : []) : [];
        return { ...common, type: CellType.Select, data, displayData: data.map(v => v.title), ...choices[c], searchPlaceholder: t("structuredTable.editorHints.search"), isMultiple: true, showAddButton: true, readonly: common.readonly || !choices[c] };
      }
      case "lookup": {
        const items = Array.isArray(value) ? value.map(v => typeof v === "string" ? v : v.filename) : text ? [text] : [];
        return { ...common, type: CellType.Select, data: items, displayData: items, readonly: true };
      }
      case "select":
      case "multiSelect": {
        const items = Array.isArray(value) ? value.filter(v => typeof v === "string") : text ? [text] : [];
        return { ...common, type: CellType.Select, data: items, displayData: items, ...choices[c], isMultiple: field.type === "multiSelect" };
      }
      case "date":
      case "datetime": {
        const mode = field.type;
        return { ...common, type: CellType.Text, data: text, displayData: formatDateTimeDisplay(text, mode === "datetime"),
          customEditor: (editor, ref) => <DateCellEditor {...editor} ref={ref} mode={mode} label={field.name} /> };
      }
      case "url": {
        const url = resolveSafeTableUrl(text);
        return { ...common, type: CellType.Link, data: text ? [text] : [], displayData: text,
          onClick: url ? () => window.open(url, "_blank", "noopener,noreferrer") : undefined };
      }
      default: return { ...common, type: CellType.Text, data: text, displayData: text };
    }
  }, [fields, records, computed, readOnly, choices, t]);

  // Resolve the displayed row order once, before a rule or a sort can move a row.
  const write = (rowIndices: number[], colIndices: number[], cell: (field: TableField, r: number, c: number) => TableCellValue | undefined) => {
    if (readOnly) return;
    editRecord(table => {
      let next = table;
      rowIndices.forEach((rowIndex, r) => {
        const record = records[rowIndex];
        const values: Record<string, TableCellValue> = Object.create(null);
        colIndices.forEach((colIndex, c) => {
          const field = fields[colIndex];
          if (!field || computed(field) || field.type === "attachment") return;
          const value = cell(field, r, c);
          if (value !== undefined) values[field.id] = value;
        });
        if (!Object.keys(values).length) return;
        if (record) next = updateTableCells(next, record.id, values);
        else if (next.records.length < TABLE_RECORD_LIMIT) next = addTableRecord(next, undefined, values);
        else throw new Error(t("structuredTable.recordLimit"));
      });
      return next;
    });
  };
  const onEdit = ([c, r]: ICellItem, cell: IInnerCell) => {
    if (records[r]) write([r], [c], field => parseCellEditValue(field, cell));
  };
  const indices = (selection: CombinedSelection) => selectionIndices(selection, fields.length, records.length);
  const copyText = (rows: number[], cols: number[]) => serializeMatrixToTsv(rows.map(r => cols.map(c => {
    const field = fields[c]!;
    const value = records[r]!.cells[field.id] ?? null;
    if (field.link && Array.isArray(value)) return value.map(id => typeof id === "string" ? choices[c]?.choiceMap[id]?.name ?? id : "").join(", ");
    return displayTableCell(field, value);
  })));
  const paste = (row: number, col: number, text: string) => {
    const matrix = parseTsvMatrix(text);
    if (!matrix.length || col < 0 || row < 0) return;
    const width = Math.min(fields.length - col, matrix.reduce((max, line) => Math.max(max, line.length), 0));
    write(matrix.map((_, r) => row + r), Array.from({ length: width }, (_, c) => col + c),
      (field, r, c) => matrix[r]?.[c] === undefined ? undefined : coercePastedText(field, matrix[r]![c]!));
  };
  const clear = (rows: number[], cols: number[]) => write(rows, cols, field =>
    field.type === "checkbox" ? false : field.type === "multiSelect" || field.type === "link" ? [] : null);
  const menuRows = menuIndices(records, target?.rows);
  const menuCols = menuIndices(fields, target?.cols);
  const menuRow = records[menuRows[0] ?? -1];
  const menuField = fields[menuCols[0] ?? -1];
  const show = (cols: number[], bounds: FieldAnchor, summary = false) => {
    const rect = container.current?.getBoundingClientRect();
    if (!rect || readOnly || !cols.length) return;
    const ids = cols.flatMap(c => fields[c] ? [fields[c].id] : []);
    setPopup({ ids, summary, anchor: { ...bounds, x: rect.x + bounds.x, y: rect.y + bounds.y } });
  };
  const header = (c: number, bounds: FieldAnchor) => show([c], bounds);
  const close = () => setPopup(undefined);
  const index = fields.findIndex(f => f.id === popup?.ids[0]);
  const field = fields[index];
  const full = document.fields.length >= TABLE_FIELD_LIMIT;
  const disabled: Partial<Record<ColumnAction, boolean>> = {
    copy: full, insertLeft: full, insertRight: full, left: !index, right: index === fields.length - 1,
    reset: !columns[index]?.width, hide: fields.length === 1, freeze: index === frozen, unfreeze: frozen < 0,
    unsort: !activeView.sorts.some(rule => rule.fieldId === field?.id),
    filter: activeView.filters.length >= TABLE_VIEW_FILTER_LIMIT,
    remove: document.fields.length <= 1 || !!field && (props.boundFields.has(field.id) || document.fields.some(f => f.lookup?.relationFieldId === field.id)),
  };

  return <div ref={container} onPointerLeave={() => setDragHint(undefined)} onPointerDownCapture={e => { pointer.current = { x: e.clientX, y: e.clientY }; }}
    className="relative h-full min-h-48 w-full overflow-hidden bg-workspace-editor" data-testid="teable-canvas-grid-container">
    <Grid ref={grid} isTouchDevice={touch} style={{ width: "100%", height: "100%" }} theme={theme}
      columns={gridColumns} rowCount={records.length} rowHeight={heights[activeView.rowHeight ?? "low"]} rowHeights={rowHeights}
      columnHeaderHeight={34} freezeColumnCount={frozen + 1} rowIndexVisible rowControls={readOnly ? rowControls : dragControls}
      groupPoints={groups?.points} groupCollection={groups?.collection} collapsedGroupIds={collapsed}
      onCollapsedGroupChanged={ids => { grid.current?.resetState(); setCollapsed(ids); }}
      customIcons={FIELD_SPRITE_ICONS} selectable={SelectableType.All} isMultiSelectionEnable
      draggable={readOnly ? DraggableType.None : canDrag ? DraggableType.All : DraggableType.Column}
      onItemHovered={type => setDragHint(type === RegionType.RowHeaderDragHandler && !canDrag ? "sorted" : undefined)}
      onRowOrdered={!canDrag ? undefined : (indices, drop, anchor) => {
        const row = records[anchor];
        if (!row) return;
        const target = groups?.byRow.get(row.id);
        if (groupField && !target) return;
        if (target && groupField && computed(groupField) && indices.some(i => groups?.byRow.get(records[i]!.id) !== target)) {
          setDragHint("computed");
          return;
        }
        editRecord(table => moveCanvasRows(table, records, indices, drop,
          groupField && target ? { field: groupField, target } : undefined));
        grid.current?.setSelection(emptySelection);
      }}
      getCellContent={getCellContent} columnStatistics={stats}
      onCellEdited={readOnly ? undefined : onEdit}
      onCellDblClick={([c, r]) => {
        const row = records[r];
        const field = fields[c];
        if (!row || !field) return;
        if (field.type === "attachment") {
          setTarget({ mode: "attachment", rows: [row.id], cols: [field.id], anchor: { ...pointer.current, width: 0, height: 0 } });
        } else if (field.page || readOnly) props.onOpenDetail(row.id);
      }}
      onCopy={(selection, event) => {
        const { rows, cols } = indices(selection);
        if (!rows.length || !cols.length) return;
        event.preventDefault();
        event.clipboardData.setData("text/plain", copyText(rows, cols));
      }}
      onPaste={readOnly ? undefined : (selection, event) => {
        const { cols, rows } = indices(selection);
        if (!cols.length) return;
        event.preventDefault();
        paste(rows[0] ?? 0, cols[0]!, event.clipboardData.getData("text/plain"));
      }}
      onDelete={readOnly ? undefined : selection => {
        const { rows, cols } = indices(selection);
        clear(rows, cols);
      }}
      onFillSelection={readOnly ? undefined : ([[a, b], [c, d]], end) => {
        const top = Math.min(b, d);
        const bottom = Math.max(b, d);
        const from = end < top ? Math.max(0, end) : bottom + 1;
        const until = end < top ? top : Math.min(end + 1, records.length);
        const source = records.slice(top, bottom + 1);
        const cols = Array.from({ length: Math.abs(c - a) + 1 }, (_, i) => Math.min(c, a) + i);
        const series = cols.map(col => canvasFill(fields[col]!, source));
        write(Array.from({ length: until - from }, (_, i) => from + i), cols,
          (_, r, col) => series[col]!(from + r - top));
      }}
      onColumnResize={readOnly ? undefined : (col, size) => { if (col.id) props.onResizeColumn(col.id, Math.max(80, Math.min(1200, Math.round(size)))); }}
      onColumnOrdered={readOnly ? undefined : (from, drop) => {
        const source = from[0];
        if (source === undefined || from.length !== 1) return;
        const after = source < drop;
        const target = fields[drop - Number(after)];
        if (fields[source] && target) props.onMoveColumn(fields[source].id, target.id, after);
      }}
      onColumnFreeze={readOnly ? undefined : props.onFreeze}
      onColumnHeaderClick={touch ? header : undefined}
      onColumnHeaderDblClick={readOnly ? undefined : (c, bounds) => {
        grid.current?.setSelection(emptySelection);
        header(c, bounds);
      }}
      onColumnHeaderMenuClick={readOnly ? undefined : header}
      onContextMenu={(selection, position) => {
        const { cols, rows } = indices(selection);
        if (selection.isColumnSelection) return show(cols, { ...position, width: 0, height: 0 });
        if (!rows.length || !cols.length) return;
        setTarget({ mode: selection.isRowSelection ? "rows" : "cells",
          rows: rows.map(r => records[r]!.id), cols: cols.map(c => fields[c]!.id),
          anchor: { ...pointer.current, width: 0, height: 0 } });
      }}
      onColumnStatisticClick={(c, bounds) => show([c], bounds, true)}
      onColumnAppend={readOnly || full ? undefined : () => props.onAddField({ ...pointer.current, width: 0, height: 0 })}
      onRowAppend={readOnly || props.recordLimitReached ? undefined : index => {
        const row = index === undefined ? undefined : records[index];
        if (groupField && row && !computed(groupField)) props.onAddInGroup(groupField.id, row.cells[groupField.id]);
        else props.onAddRecord();
      }}
      onRowExpand={r => { if (records[r]) props.onOpenDetail(records[r].id); }}
      onSelectionChanged={readOnly ? undefined : selection => {
        if (!selection.isRowSelection && !selectedRows.current.length) return;
        selectedRows.current = selection.isRowSelection ? indices(selection).rows : [];
        selectRows(new Set(selectedRows.current.map(r => records[r]!.id)));
      }}
    />
    {dragHint && (dragHint !== "sorted" || !canDrag) && <div role="status"
      className="pointer-events-none absolute left-3 top-2 z-20 max-w-[90%] rounded-md bg-foreground px-3 py-1.5 text-xs text-background shadow-md">
      {t(dragHint === "sorted" ? "structuredTable.dragSorted" : "structuredTable.dragComputed")}
    </div>}
    {target && menuRow && menuField && !menuRows.includes(-1) && !menuCols.includes(-1) && <CanvasRecordMenu
      target={target} close={() => setTarget(undefined)} readOnly={readOnly}
      full={document.records.length + menuRows.length > TABLE_RECORD_LIMIT} sorted={!!activeView.sorts.length}
      writable={menuCols.some(c => !computed(fields[c]!) && fields[c]!.type !== "attachment")}
      attachment={menuField.type === "attachment" && menuCols.length === 1 && menuRows.length === 1
        ? <div className="group/cell">{props.renderCell(menuField, menuRow)}</div> : undefined}
      openAttachment={() => setTarget({ ...target, mode: "attachment" })}
      copy={() => copyText(menuRows, menuCols)}
      paste={text => paste(menuRows[0]!, menuCols[0]!, text)}
      clear={() => clear(menuRows, menuCols)}
      filter={menuRows.length === 1 && menuCols.length === 1 && activeView.filters.length < TABLE_VIEW_FILTER_LIMIT &&
        !["lookup", "link", "attachment"].includes(menuField.type)
        ? () => props.onFilter(canvasFilter(menuField, menuRow.cells[menuField.id] ?? null)) : undefined}
      detail={() => props.onOpenDetail(menuRow.id)}
      activity={() => props.onActivity(menuRow.id)}
      insert={after => (after ? props.onInsertBelow : props.onInsertAbove)(menuRow.id)}
      duplicate={() => menuRows.length > 1 ? props.onBatchDuplicate() : props.onDuplicate(menuRow.id)}
      remove={() => {
        if (menuRows.length > 1) props.onBatchDelete();
        else if (window.confirm(t("structuredTable.batch.confirmDelete", { count: 1 }))) props.onDelete(menuRow.id);
      }} />}
    {field && popup && !readOnly && <TableFieldPopover
      key={JSON.stringify(popup)} document={document} commit={props.commit} close={close} anchor={popup.anchor}
      title={popup.summary ? t("structuredTable.summary.selectForField", { name: field.name }) : t("structuredTable.editField", { name: field.name })}
      menu={{
        fields: fields.filter(f => popup.ids.includes(f.id)), view: activeView, disabled, summary: popup.summary,
        summarize: kind => { close(); props.onChangeSummary(field.id, kind); },
        group: group => { close(); props.onGroupBy(group); },
        run: action => {
          close();
          props.onColumnAction(action, field, index, popup.anchor);
        },
      }}
    />}
  </div>;
}
