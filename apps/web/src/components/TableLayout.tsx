import { TableMatch } from "./TableSearch";
import { TableSelect, TableOption } from "./TableSelect";
import { SelectOptionBadge } from "./SelectOptionBadge";
import { DatePicker } from "./ui/date-picker";
import { useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useTranslation } from "react-i18next";
import { isCalendarDate, type NamedTableView, type TableField, type TableRecord } from "@edgeever/shared";
import { Button } from "@/components/ui/button";

const dayKey = (date: Date) => [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");

export function TableLayout({ onActivity, layout, fields, records, readOnly, onMove }: {
  layout: NonNullable<NamedTableView["layout"]>;
  fields: TableField[];
  records: TableRecord[];
  readOnly: boolean;
  onActivity: (id: string) => void;
  onMove: (id: string, value: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const [month, setMonth] = useState(() => new Date());
  const [dragging, setDragging] = useState<TableRecord | null>(null);
  const [target, setTarget] = useState<string | null>(null);
  const field = fields.find(item => item.id === layout.fieldId)!;
  const title = fields.find(item => item.type === "text") ?? fields[0]!;
  const board = layout.type === "board";
  const groups = new Map<string, TableRecord[]>();
  for (const record of records) {
    const raw = String(record.cells[field.id] ?? "");
    // Legacy cells may contain non-calendar text. Keep them visible without changing the stored value.
    const key = board || isCalendarDate(raw) ? raw : "";
    const group = groups.get(key);
    if (group) group.push(record);
    else groups.set(key, [record]);
  }
  const options = [...new Set([...(field.options ?? []), ...groups.keys(), ""])];
  const empty = t(board ? "structuredTable.views.unassigned" : "structuredTable.views.unscheduled");
  const lane = (value: string, label: string, style: string) => {
    const items = groups.get(value) ?? [];
    return <section key={value} aria-label={board ? label : value || empty} className={`${style} ${target === value ? "bg-accent ring-2 ring-inset ring-ring" : ""}`}
      onDragOver={event => {
        if (!dragging || readOnly) return;
        event.preventDefault();
        setTarget(value);
      }}
      onDrop={event => {
        if (!dragging || readOnly) return;
        event.preventDefault();
        const source = String(dragging.cells[field.id] ?? "");
        if (source !== value && (board || value || isCalendarDate(source))) onMove(dragging.id, value);
        setTarget(null);
        setDragging(null);
      }}>
      <h3 className="flex items-center justify-between gap-2 p-2 text-xs font-medium">
        {board && value ? <SelectOptionBadge value={value} field={field} /> : <span className="break-all text-muted-foreground">{label}</span>}
        {board && <span className="text-muted-foreground">{items.length}</span>}
      </h3>
      {items.map(record => {
        const name = String(record.cells[title.id] || record.id);
        return <article key={record.id} draggable={!readOnly}
          onDragStart={event => { event.dataTransfer.effectAllowed = "move"; setDragging(record); }}
          onDragEnd={() => { setDragging(null); setTarget(null); }}
          className={`mb-1.5 grid gap-2 rounded-md border bg-card p-2 text-card-foreground ${readOnly ? "" : "cursor-grab active:cursor-grabbing"}`}>
          <div className="flex items-start justify-between gap-1">
            <span className="min-w-0 break-words text-sm font-medium"><TableMatch text={name} /></span>
            <button type="button" className="shrink-0 text-xs text-muted-foreground hover:text-foreground" onClick={() => onActivity(record.id)}>{t("calculations.activity")}</button>
          </div>
          {!board && !value && record.cells[field.id] && <span className="break-all text-xs text-muted-foreground">{String(record.cells[field.id])}</span>}
          {!readOnly && (board ? <TableSelect aria-label={`${name} · ${field.name}`} className="w-full min-w-0 bg-transparent text-xs text-muted-foreground"
            value={value} onValueChange={next => onMove(record.id, next)}>
            {options.map(option => (
              <TableOption key={option} value={option}>
                {option ? <SelectOptionBadge value={option} field={field} /> : <span className="text-muted-foreground">{empty}</span>}
              </TableOption>
            ))}
          </TableSelect> : <DatePicker label={`${name} · ${field.name}`} className="h-7 w-full border-transparent bg-transparent px-1 text-xs shadow-none" value={value}
            onChange={next => onMove(record.id, next)} />)}
        </article>;
      })}
    </section>;
  };
  if (board) return <div className="flex min-h-full gap-3 p-3">
    {options.map(value => lane(value, value || empty, "w-64 shrink-0 rounded-lg bg-muted/50 px-2 pb-3"))}
  </div>;

  const year = month.getFullYear();
  const index = month.getMonth();
  const offset = (new Date(year, index, 1).getDay() + 6) % 7;
  const weeks = Math.ceil((offset + new Date(year, index + 1, 0).getDate()) / 7);
  const today = dayKey(new Date());
  return <div className="p-3">
    <div className="mb-2 flex items-center gap-2">
      <strong className="mr-auto text-sm">{month.toLocaleDateString(i18n.language, { year: "numeric", month: "long" })}</strong>
      <Button size="icon" variant="ghost" aria-label={t("structuredTable.views.previousMonth")} onClick={() => setMonth(new Date(year, index - 1, 1))}><ChevronLeft /></Button>
      <Button size="sm" variant="outline" onClick={() => setMonth(new Date())}>{t("structuredTable.views.today")}</Button>
      <Button size="icon" variant="ghost" aria-label={t("structuredTable.views.nextMonth")} onClick={() => setMonth(new Date(year, index + 1, 1))}><ChevronRight /></Button>
    </div>
    <div className="overflow-x-auto" role="region" aria-label={t("structuredTable.views.calendar")}>
    <div className="grid min-w-[980px] grid-cols-7 border-l border-t">
      {Array.from({ length: 7 }, (_, i) => <div key={i} className="border-b border-r py-2 text-center text-xs text-muted-foreground">
        {new Date(year, index, 1 - offset + i).toLocaleDateString(i18n.language, { weekday: "short" })}
      </div>)}
      {Array.from({ length: weeks * 7 }, (_, i) => {
        const date = new Date(year, index, 1 - offset + i);
        const key = dayKey(date);
        return lane(key, String(date.getDate()), `min-h-28 border-b border-r px-1 ${key === today ? "bg-primary/10" : date.getMonth() !== index ? "bg-muted/50 text-muted-foreground" : ""}`);
      })}
    </div>
    </div>
    {lane("", empty, "mt-3 min-h-16 rounded-md border border-dashed px-2")}
  </div>;
}
