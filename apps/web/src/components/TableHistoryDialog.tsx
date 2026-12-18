import { useMemo, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  Code2,
  Download,
  History,
  MoreHorizontal,
  Trash2,
  User,
  Workflow,
  X,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  clearTableDocumentHistory,
  formulaReferencesHistoryField,
  tableFieldHistory,
  type TableCellValue,
  type TableDocument,
  type TableField,
  type TableHistoryEvent,
} from "@edgeever/shared";
import { SelectOptionBadge } from "./SelectOptionBadge";
import { TableOption, TableSelect } from "./TableSelect";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "./ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "./ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "./ui/tooltip";

const displayText = (value: TableCellValue, field?: TableField) => {
  if (Array.isArray(value)) {
    return value.map(item => typeof item === "string" ? item : item.filename).join(", ");
  }
  if (field?.type === "datetime" && typeof value === "string" && value.trim()) {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed)) return new Date(parsed).toLocaleString();
  }
  return String(value ?? "");
};

const SOURCE_ICONS: Record<TableHistoryEvent["source"], typeof User> = {
  user: User,
  automation: Workflow,
  import: Download,
  api: Code2,
};

function SourceBadge({ source }: { source: TableHistoryEvent["source"] }) {
  const { t } = useTranslation();
  const Icon = SOURCE_ICONS[source] ?? User;
  return (
    <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-slate-200/80 bg-slate-50 px-2 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-slate-200/30">
      <Icon className="size-3 text-slate-500" aria-hidden="true" />
      <span>{t("calculations.source." + source)}</span>
    </span>
  );
}

function HistoryValueChip({
  value,
  field,
  muted = false,
}: {
  value: TableCellValue;
  field?: TableField;
  muted?: boolean;
}) {
  const { t } = useTranslation();
  const text = displayText(value, field);
  if (!text) {
    return (
      <span className="inline-flex items-center rounded bg-slate-100/80 px-1.5 py-0.5 text-[11px] text-slate-400 dark:bg-slate-200/25">
        {t("calculations.emptyValue")}
      </span>
    );
  }
  if (field?.type === "select" && typeof value === "string") {
    return (
      <span className={muted ? "opacity-75" : undefined}>
        <SelectOptionBadge field={field} value={value} className="max-w-[14rem]" />
      </span>
    );
  }
  if (field?.type === "multiSelect" && Array.isArray(value)) {
    const items = value.filter((item): item is string => typeof item === "string");
    if (items.length > 0) {
      return (
        <span className={`inline-flex flex-wrap items-center gap-1 ${muted ? "opacity-75" : ""}`}>
          {items.map(item => <SelectOptionBadge key={item} field={field} value={item} className="max-w-[12rem]" />)}
        </span>
      );
    }
  }
  return (
    <span
      className={
        muted
          ? "inline-flex max-w-full items-center break-words rounded bg-slate-100/85 px-1.5 py-0.5 text-[11px] text-slate-500 line-through decoration-slate-300 dark:bg-slate-200/30"
          : "inline-flex max-w-full items-center break-words rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-800 dark:bg-slate-200/45"
      }
    >
      {text}
    </span>
  );
}

export function TableHistoryDialog({ document, recordId, close, readOnly, commit }: {
  document: TableDocument;
  recordId: string;
  close: () => void;
  readOnly: boolean;
  commit: (next: TableDocument) => Promise<boolean>;
}) {
  const { t } = useTranslation();
  const [selected, setSelected] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const titleField = document.fields.find(field => field.type === "text");
  const row = document.records.find(item => item.id === recordId);
  const recordTitle = (titleField && row?.cells[titleField.id] ? displayText(row.cells[titleField.id]!) : "") || recordId;
  const historyMissing = document.historyRef !== undefined && !document.history;
  const history = document.history ?? { events: [], deleted: [] };

  const fieldObjects = useMemo(() => new Map(document.fields.map(field => [field.id, field])), [document.fields]);
  const fields = new Map(
    document.fields
      .filter(field => !Object.hasOwn(document.computed ?? {}, field.id))
      .map(field => [field.id, field.name]),
  );
  for (const event of history.events) {
    if (event.recordId === recordId && !fields.has(event.fieldId)) fields.set(event.fieldId, event.fieldName);
  }

  const events = (selected ? [selected] : [...fields.keys()]).flatMap(id => tableFieldHistory(history, recordId, id));
  const groups = new Map<string, TableHistoryEvent[]>();
  for (const event of events) {
    const group = groups.get(event.operationId) ?? [];
    group.push(event);
    groups.set(event.operationId, group);
  }
  const operations = [...groups.values()].sort((a, b) => Date.parse(b[0]!.occurredAt) - Date.parse(a[0]!.occurredAt));

  const clear = async () => {
    const clearedFields = new Set(events.map(e => e.fieldId));
    const affected = document.fields.filter(f => {
      const expression = document.computed?.[f.id];
      return expression !== undefined && formulaReferencesHistoryField(expression, clearedFields);
    });
    const warning = affected.length ? "\n" + t("calculations.affected", { names: affected.map(f => f.name).join(", ") }) : "";
    if (!window.confirm(t("calculations.confirmClear") + warning)) return;
    setBusy(true);
    setError("");
    try {
      await commit(clearTableDocumentHistory(document, events.map(e => e.id)));
    } catch (failure) {
      setError(String(failure));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={open => { if (!open && !busy) close(); }}>
      <DialogContent
        showCloseButton={false}
        tabIndex={-1}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.currentTarget as HTMLElement).focus();
        }}
        onEscapeKeyDown={(event) => { if (busy) event.preventDefault(); }}
        onPointerDownOutside={(event) => { if (busy) event.preventDefault(); }}
        className="flex max-h-[85vh] w-[calc(100vw-2rem)] max-w-[580px] flex-col gap-0 overflow-hidden p-0 focus:outline-none"
      >
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-[var(--workspace-divider)] bg-card px-5 py-3.5">
          <div className="flex min-w-0 items-start gap-3">
            <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg border border-slate-200/80 bg-slate-50 text-slate-700 dark:bg-slate-200/30">
              <History className="size-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <DialogTitle className="truncate text-sm font-semibold leading-snug text-slate-950">
                {t("calculations.activity")} · {recordTitle}
              </DialogTitle>
              <DialogDescription className="mt-0.5 text-xs leading-relaxed text-slate-500">
                {t("calculations.activityHelp")}
              </DialogDescription>
            </div>
          </div>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                disabled={busy}
                aria-label={t("common.close")}
                className="shrink-0 text-slate-400 hover:bg-slate-100 hover:text-slate-900"
                onClick={close}
              >
                <X className="size-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{t("common.close")}</TooltipContent>
          </Tooltip>
        </div>

        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/60 px-5 py-2.5 dark:border-slate-200/40 dark:bg-slate-50/35">
          <TableSelect
            aria-label={t("calculations.field")}
            className="h-8 w-auto min-w-[9.5rem] max-w-[16rem] rounded-md border-slate-200 bg-card px-2.5 text-xs text-slate-800 shadow-none"
            value={selected}
            onValueChange={setSelected}
          >
            <TableOption value="">{t("calculations.allFields")}</TableOption>
            {[...fields].map(([id, name]) => <TableOption key={id} value={id}>{name}</TableOption>)}
          </TableSelect>
          {!historyMissing && events.length > 0 && (
            <span className="text-[11px] tabular-nums text-slate-500">
              {t("calculations.activityEventsCount", { count: events.length })}
            </span>
          )}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto bg-slate-50/45 px-5 py-4 dark:bg-slate-50/25">
          {historyMissing ? (
            <div role="alert" className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-3 text-xs text-rose-700">
              <AlertCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
              <span>{t("calculations.activityMissing")}</span>
            </div>
          ) : !events.length ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-card/85 px-6 py-10 text-center">
              <span className="flex size-10 items-center justify-center rounded-xl border border-slate-200/80 bg-slate-50 text-slate-400 dark:bg-slate-200/30">
                <History className="size-5 stroke-[1.6]" aria-hidden="true" />
              </span>
              <p className="mt-3 text-sm font-medium text-slate-800">{t("calculations.noEvents")}</p>
            </div>
          ) : (
            <ol className="relative space-y-4 before:absolute before:bottom-2 before:left-[7px] before:top-2 before:w-px before:bg-slate-200">
              {operations.map(group => {
                const first = group[0]!;
                const uniqueSources = new Set(group.map(event => event.source));
                const sharedSource = uniqueSources.size === 1 ? first.source : null;
                return (
                  <li key={first.operationId} className="relative pl-6">
                    <span
                      aria-hidden="true"
                      className="absolute left-[3px] top-1.5 size-2.5 rounded-full border-2 border-card bg-slate-400 ring-1 ring-slate-200"
                    />
                    <div className="flex flex-wrap items-center gap-2">
                      <time className="text-[11px] font-medium tabular-nums text-slate-500" dateTime={first.occurredAt}>
                        {new Date(first.occurredAt).toLocaleString()}
                      </time>
                      {sharedSource && <SourceBadge source={sharedSource} />}
                    </div>
                    <div className="mt-1.5 divide-y divide-slate-100 overflow-hidden rounded-lg border border-slate-200/85 bg-card dark:divide-slate-200/40">
                      {group.map(event => {
                        const fieldObj = fieldObjects.get(event.fieldId);
                        return (
                          <div key={event.id} className="flex flex-wrap items-center gap-x-2 gap-y-1.5 px-3 py-2 text-xs">
                            {!sharedSource && <SourceBadge source={event.source} />}
                            <span className="font-medium text-slate-800">{fields.get(event.fieldId) ?? event.fieldName}</span>
                            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                              <HistoryValueChip value={event.oldValue} field={fieldObj} muted />
                              <ArrowRight className="size-3 shrink-0 text-slate-400" aria-hidden="true" />
                              <HistoryValueChip value={event.newValue} field={fieldObj} />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </div>

        {error && (
          <div role="alert" className="flex shrink-0 items-start gap-2 border-t border-rose-200 bg-rose-50 px-5 py-2.5 text-xs text-rose-700">
            <AlertCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            <span className="break-words">{error}</span>
          </div>
        )}

        <div className="flex shrink-0 items-center justify-between gap-2 border-t border-[var(--workspace-divider)] bg-card px-5 py-3">
          <div>
            {!readOnly && events.length > 0 && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={busy}
                    className="h-8 gap-1.5 px-2.5 text-xs text-slate-600 hover:text-slate-900"
                  >
                    <MoreHorizontal className="size-3.5" aria-hidden="true" />
                    {t("calculations.more")}
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start">
                  <DropdownMenuItem
                    disabled={busy}
                    className="gap-2 text-rose-600 focus:bg-rose-50 focus:text-rose-700"
                    onSelect={() => { void clear(); }}
                  >
                    <Trash2 className="size-3.5" aria-hidden="true" />
                    {t("calculations.clearHistory")} ({events.length})
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
          <Button type="button" variant="outline" size="sm" className="h-8 px-3 text-xs" disabled={busy} onClick={close}>
            {t("common.close")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
