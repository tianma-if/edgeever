import { TableMatch } from "./TableMatch";
import { TableSingleSelect } from "./TableOptionPicker";
import { SelectOptionBadge } from "./SelectOptionBadge";
import { RowNoteOpenButton, TableRecordCardFields } from "./TableRecordCardFields";
import { DatePicker } from "./ui/date-picker";
import { useState } from "react";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  isCalendarDate,
  type TableField,
  type TableRecord,
  type TableViewColumn,
  type TableViewLayout,
} from "@edgeever/shared";
import { Button } from "@/components/ui/button";
import {
  formatCardFieldValue,
  resolveCardSummaryFields,
  resolveCardTitleField,
} from "@/lib/table-card-fields";

const dayKey = (date: Date) => [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");

export function TableLayout({
  onActivity,
  layout,
  fields,
  viewColumns,
  records,
  readOnly,
  onMove,
  onCreateOption,
  onAddRecordInLane,
  onOpenRecord,
  onOpenPage,
  openingRecordId,
}: {
  layout: Extract<TableViewLayout, { type: "board" | "calendar" }>;
  fields: TableField[];
  viewColumns?: TableViewColumn[];
  records: TableRecord[];
  readOnly: boolean;
  onActivity: (id: string) => void;
  onMove: (id: string, value: string) => void;
  onCreateOption?: (fieldId: string, option: string) => void;
  onAddRecordInLane?: (value: string) => void;
  onOpenRecord?: (recordId: string) => void;
  onOpenPage?: (recordId: string) => void;
  openingRecordId?: string | null;
}) {
  const { t, i18n } = useTranslation();
  const [month, setMonth] = useState(() => {
    const now = new Date();
    if (layout.type !== "calendar") return now;
    const currentYm = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
    const validDates = records
      .map((record) => String(record.cells[layout.fieldId] ?? ""))
      .filter((value) => isCalendarDate(value))
      .sort();
    if (validDates.some((value) => value.startsWith(currentYm))) return now;
    const latest = validDates.at(-1);
    if (latest) {
      const [y, m] = latest.split("-").map(Number);
      return new Date(y!, m! - 1, 1);
    }
    return now;
  });
  const [dragging, setDragging] = useState<TableRecord | null>(null);
  const [target, setTarget] = useState<string | null>(null);
  const field = fields.find(item => item.id === layout.fieldId);
  if (!field) return null;
  const title = resolveCardTitleField(fields, viewColumns);
  const summaryFields = resolveCardSummaryFields(
    fields,
    viewColumns,
    [title?.id, field.id].filter((id): id is string => Boolean(id)),
  );
  const formatLabels = {
    checked: t("structuredTable.views.checked"),
    unchecked: t("structuredTable.views.unchecked"),
    attachmentCount: (count: number) => t("structuredTable.views.attachmentCount", { count }),
  };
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
    return <section key={value} aria-label={board ? label : value || empty} className={`${style} ${target === value ? "bg-workspace-selection/70 ring-1 ring-inset ring-slate-400" : ""}`}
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
      <h3 className="group/lane flex items-center justify-between gap-2 p-2 text-xs font-medium">
        {board && value ? <SelectOptionBadge value={value} field={field} /> : <span className="break-all text-muted-foreground">{label}</span>}
        <div className="flex items-center gap-1">
          {!board && value && !readOnly && onAddRecordInLane && (
            <button
              type="button"
              aria-label={t("structuredTable.views.boardAddInLane")}
              onClick={() => onAddRecordInLane(value)}
              className="inline-flex size-5 items-center justify-center rounded text-muted-foreground opacity-60 transition-opacity hover:bg-muted hover:text-foreground md:opacity-0 md:group-hover/lane:opacity-100 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Plus className="size-3.5" aria-hidden="true" />
            </button>
          )}
          {board && <span className="text-muted-foreground">{items.length}</span>}
        </div>
      </h3>
      {items.map(record => {
        const rawName = title ? formatCardFieldValue(title, record.cells[title.id] ?? null, formatLabels) : "";
        const name = rawName || t("common.untitledMemo");
        return <article key={record.id} draggable={!readOnly}
          onDragStart={event => { event.dataTransfer.effectAllowed = "move"; setDragging(record); }}
          onDragEnd={() => { setDragging(null); setTarget(null); }}
          onClick={() => onOpenRecord?.(record.id)}
          className={`mb-1.5 grid gap-2 rounded-md border border-slate-200 bg-card p-2.5 text-card-foreground transition-colors hover:border-slate-300 ${onOpenRecord ? "cursor-pointer" : ""} ${readOnly ? "" : "active:cursor-grabbing"}`}>
          <div className="flex items-start justify-between gap-1">
            <span className="min-w-0 flex-1 break-words text-sm font-medium"><TableMatch text={name} /></span>
            <div className="flex shrink-0 items-center gap-0.5" onClick={(event) => event.stopPropagation()}>
              {title?.page && onOpenPage && !readOnly && (
                <RowNoteOpenButton
                  disabled={Boolean(openingRecordId)}
                  loading={openingRecordId === record.id}
                  onClick={() => onOpenPage(record.id)}
                />
              )}
              <button type="button" className="shrink-0 rounded px-1 py-0.5 text-xs text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={() => onActivity(record.id)}>{t("calculations.activity")}</button>
            </div>
          </div>
          {!board && !value && record.cells[field.id] && <span className="break-all text-xs text-muted-foreground">{String(record.cells[field.id])}</span>}
          {summaryFields.length > 0 && (
            <TableRecordCardFields variant="card" fields={summaryFields} record={record} />
          )}
          {!readOnly && <div onClick={(event) => event.stopPropagation()}>
            {board ? (
              <TableSingleSelect
                field={field}
                value={value}
                ariaLabel={`${name} · ${field.name}`}
                placeholder={empty}
                chevron="always"
                extraOptions={options.filter(Boolean)}
                className="min-h-7 w-full min-w-0 border-border/70 bg-transparent px-2 py-0.5 text-xs text-muted-foreground hover:bg-muted/40"
                onChange={(next) => onMove(record.id, next)}
                onCreateOption={onCreateOption ? (option) => onCreateOption(field.id, option) : undefined}
              />
            ) : <DatePicker label={`${name} · ${field.name}`} className="h-7 w-full border-transparent bg-transparent px-1 text-xs shadow-none" value={value}
              onChange={next => onMove(record.id, next)} />}
          </div>}
        </article>;
      })}
      {board && !readOnly && onAddRecordInLane && (
        <button
          type="button"
          onClick={() => onAddRecordInLane(value)}
          className="mt-1 flex w-full items-center gap-1 rounded-md px-2 py-1.5 text-xs text-slate-500 transition-colors hover:bg-slate-200/60 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/15 dark:hover:bg-slate-200/40"
        >
          <Plus className="size-3.5" aria-hidden="true" />
          <span>{t("structuredTable.views.boardAddInLane")}</span>
        </button>
      )}
    </section>;
  };
  if (board) return <div className="flex min-h-full flex-col">
    {!readOnly && (
      <div className="border-b border-[var(--workspace-memo-divider)] bg-transparent px-4 py-1.5 text-xs text-slate-500">
        {t("structuredTable.views.boardHint", { field: field.name })}
      </div>
    )}
    <div className="flex min-h-full flex-1 gap-3 p-3 sm:px-4">
      {options.map(value => lane(value, value || empty, "w-64 shrink-0 rounded-lg border border-[var(--workspace-divider)] bg-[var(--workspace-memo-list)]/85 px-2 pb-2.5"))}
    </div>
  </div>;

  const year = month.getFullYear();
  const index = month.getMonth();
  const offset = (new Date(year, index, 1).getDay() + 6) % 7;
  const weeks = Math.ceil((offset + new Date(year, index + 1, 0).getDate()) / 7);
  const today = dayKey(new Date());
  return <div className="p-3 sm:px-4">
    <div className="mb-2 flex flex-wrap items-center gap-2">
      <strong className="text-sm font-semibold text-slate-900">{month.toLocaleDateString(i18n.language, { year: "numeric", month: "long" })}</strong>
      {!readOnly && (
        <span className="mr-auto text-xs text-slate-500">
          {t("structuredTable.views.calendarHint", { field: field.name })}
        </span>
      )}
      {readOnly && <span className="mr-auto" />}
      <Button size="icon-sm" variant="ghost" aria-label={t("structuredTable.views.previousMonth")} onClick={() => setMonth(new Date(year, index - 1, 1))}><ChevronLeft className="size-4" /></Button>
      <Button size="sm" variant="outline" className="h-7 px-2.5 text-xs" onClick={() => setMonth(new Date())}>{t("structuredTable.views.today")}</Button>
      <Button size="icon-sm" variant="ghost" aria-label={t("structuredTable.views.nextMonth")} onClick={() => setMonth(new Date(year, index + 1, 1))}><ChevronRight className="size-4" /></Button>
    </div>
    <div className="overflow-x-auto rounded-lg border border-[var(--workspace-divider)]" role="region" aria-label={t("structuredTable.views.calendar")}>
    <div className="grid min-w-[980px] grid-cols-7">
      {Array.from({ length: 7 }, (_, i) => <div key={i} className="border-b border-r border-[var(--workspace-divider)] bg-[var(--workspace-memo-list)]/85 py-1.5 text-center text-xs font-medium text-slate-500 last:border-r-0">
        {new Date(year, index, 1 - offset + i).toLocaleDateString(i18n.language, { weekday: "short" })}
      </div>)}
      {Array.from({ length: weeks * 7 }, (_, i) => {
        const date = new Date(year, index, 1 - offset + i);
        const key = dayKey(date);
        const isLastCol = i % 7 === 6;
        return lane(
          key,
          String(date.getDate()),
          `min-h-28 border-b border-[var(--workspace-memo-divider)] px-1 ${isLastCol ? "" : "border-r border-r-[var(--workspace-memo-divider)]"} ${key === today ? "bg-workspace-selection/55" : date.getMonth() !== index ? "bg-[var(--workspace-memo-list)]/55 text-slate-400" : ""}`,
        );
      })}
    </div>
    </div>
    {lane("", empty, "mt-3 min-h-16 rounded-lg border border-dashed border-[var(--workspace-divider)] bg-[var(--workspace-memo-list)]/50 px-2")}
  </div>;
}
