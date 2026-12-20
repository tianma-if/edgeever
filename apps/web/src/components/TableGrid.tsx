import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Columns3 } from "lucide-react";
import type { TableViewSort } from "@edgeever/shared";
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuTrigger } from "./ui/dropdown-menu";
import { IconTooltip } from "./editor/EditorPaneChrome";

type Column = { id: string; name: string; type: string };
type Layout = { order: string[]; hidden: string[]; widths: Record<string, number> };

export const gridCell = "border-b border-border/70 px-2 py-1 align-middle break-words";
export const VirtualRowGap = ({ height, columns }: { height: number; columns: number }) =>
  height > 0 ? <tr aria-hidden="true"><td colSpan={columns} style={{ height }} /></tr> : null;

export function TableGrid<F extends Column>({ storageKey, fields, defaultHidden = [], sorts, onSort, renderField, selection, rowCount, children }: {
  storageKey: string;
  fields: F[];
  sorts: TableViewSort[];
  onSort?: (sorts: TableViewSort[]) => void;
  renderField?: (field: F) => ReactNode;
  selection?: ReactNode;
  defaultHidden?: string[];
  rowCount: number;
  children: (visible: F[]) => ReactNode;
}) {
  const { t } = useTranslation();
  const [layout, setLayout] = useState<Layout>(() => {
    // An incompatible browser preference must not block opening the note.
    const initial = { order: [], hidden: defaultHidden, widths: {} };
    try {
      const stored = localStorage.getItem(storageKey);
      if (stored === null) return initial;
      const layout = JSON.parse(stored);
      if (Array.isArray(layout?.order) && Array.isArray(layout.hidden) && layout.widths) return layout;
      console.warn("Invalid table column preferences", storageKey);
    } catch (error) {
      console.warn("Cannot read table column preferences", error);
    }
    return initial;
  });
  const [drag, setDrag] = useState<string>();
  const [target, setTarget] = useState<string>();
  const [resize, setResize] = useState<{ id: string; width: number; start: number; min: number; initial: Record<string, number> }>();
  const save = (next: Layout) => {
    setLayout(next);
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch (error) {
      // Restricted browser storage can reject writes. Keep the current layout usable.
      console.warn("Cannot persist table column preferences", error);
    }
  };
  const remaining = new Map(fields.map(field => [field.id, field]));
  const ordered: F[] = [];
  for (const id of layout.order) {
    const field = remaining.get(id);
    if (field) ordered.push(field);
    remaining.delete(id);
  }
  ordered.push(...remaining.values());
  const locked = (field: F) => Boolean(selection) && field.id === "title";
  const visible = ordered.filter(field => locked(field) || !layout.hidden.includes(field.id));
  // A schema change may remove the only visible field. Keep the remaining fields accessible.
  const columns = visible.length ? visible : ordered;
  const width = (field: F) => layout.widths[field.id] ?? (field.type === "attachment" ? 240 : 160);
  const move = (id: string, to: string) => {
    const order = ordered.map(field => field.id);
    const index = order.indexOf(to);
    order.splice(order.indexOf(id), 1);
    order.splice(index, 0, id);
    save({ ...layout, order });
  };
  const cycle = (id: string) => {
    const current = sorts.find(rule => rule.fieldId === id);
    if (!current) onSort?.([{ fieldId: id, direction: "asc" }]);
    else if (current.direction === "asc") onSort?.(sorts.map(rule => rule === current ? { ...rule, direction: "desc" } : rule));
    else onSort?.(sorts.filter(rule => rule !== current));
  };
  const head = "relative border-b border-slate-200 bg-muted/40 px-2 py-1 text-left font-medium";
  return <table className="table-fixed border-separate border-spacing-0 text-sm"
    style={{ width: columns.reduce((sum, field) => sum + width(field), selection ? 88 : 48), minWidth: Object.keys(layout.widths).length ? undefined : "100%" }}
    aria-rowcount={rowCount + 1}>
    <colgroup>
      {selection && <col style={{ width: 40 }} />}
      {columns.map(field => <col key={field.id} style={{ width: width(field) }} />)}
      <col style={{ width: 48 }} />
    </colgroup>
    <thead className="sticky top-0 z-10 bg-card">
      <tr>
        {selection && <th className={head}>{selection}</th>}
        {columns.map(field => {
          const index = sorts.findIndex(rule => rule.fieldId === field.id);
          const direction = sorts[index]?.direction;
          return <th key={field.id} data-column={field.id} scope="col" draggable
            aria-sort={direction === "asc" ? "ascending" : direction === "desc" ? "descending" : "none"}
            className={head + (target === field.id && drag && drag !== field.id
              ? (ordered.findIndex(item => item.id === drag) < ordered.indexOf(field) ? " border-r-2 border-r-primary" : " border-l-2 border-l-primary") : "")}
            onDragStart={event => {
              event.dataTransfer.setData("application/x-edgeever-column", field.id);
              setDrag(field.id);
            }}
            onDragOver={event => { if (drag) { event.preventDefault(); setTarget(field.id); } }}
            onDrop={event => { if (drag) { event.preventDefault(); move(drag, field.id); } }}
            onDragEnd={() => { setDrag(undefined); setTarget(undefined); }}>
            <div className="flex items-center">
              {renderField?.(field)}
              <button type="button" disabled={!onSort} onClick={() => cycle(field.id)}
                className="flex h-8 min-w-0 flex-1 items-center gap-1 rounded-md px-1 text-xs text-slate-600 hover:bg-slate-50">
                <span className="truncate">{field.name}</span>
                {direction && <span aria-hidden>{direction === "asc" ? "↑" : "↓"}{sorts.length > 1 && index + 1}</span>}
              </button>
            </div>
            <div role="separator" aria-orientation="vertical" aria-label={t("webTree.resize", { name: field.name })}
              className="absolute inset-y-0 right-0 w-1.5 cursor-col-resize touch-none border-r border-border hover:bg-primary/40"
              draggable onDragStart={event => { event.preventDefault(); event.stopPropagation(); }}
              onPointerDown={event => {
                const cells = event.currentTarget.closest("tr")!.cells;
                const initial = Object.fromEntries(columns.map((column, i) => [column.id, cells[i + (selection ? 1 : 0)].getBoundingClientRect().width]));
                event.currentTarget.setPointerCapture(event.pointerId);
                // Preserve the field editor and resize grip plus the header padding.
                const header = event.currentTarget.parentElement!;
                const label = header.querySelector("button:last-child")!;
                const min = header.offsetWidth - label.clientWidth + event.currentTarget.offsetWidth;
                setResize({ id: field.id, min, width: initial[field.id], start: event.clientX, initial });
              }}
              onPointerMove={event => {
                if (resize?.id !== field.id) return;
                const next = Math.max(resize.min, resize.width + event.clientX - resize.start);
                setLayout({ ...layout, widths: { ...layout.widths, ...resize.initial, [field.id]: next } });
              }}
              onLostPointerCapture={() => { if (resize) { save(layout); setResize(undefined); } }}
            />
          </th>;
        })}
        <th scope="col" className={head}>
          <DropdownMenu>
            <IconTooltip label={t("webTree.columns")}><DropdownMenuTrigger aria-label={t("webTree.columns")} className="flex size-8 items-center justify-center"><Columns3 className="size-4" /></DropdownMenuTrigger></IconTooltip>
            <DropdownMenuContent align="end" className="max-h-[var(--radix-dropdown-menu-content-available-height)] overflow-auto">
              {ordered.map(field => {
                const checked = columns.includes(field);
                return <DropdownMenuCheckboxItem key={field.id} checked={checked} disabled={locked(field) || (checked && columns.length === 1)}
                  onSelect={event => event.preventDefault()} onCheckedChange={() => save({ ...layout,
                    hidden: ordered.filter(item => item === field ? checked : !columns.includes(item)).map(item => item.id),
                  })}>{field.name}</DropdownMenuCheckboxItem>;
              })}
            </DropdownMenuContent>
          </DropdownMenu>
        </th>
      </tr>
    </thead>
    {children(columns)}
  </table>;
}
