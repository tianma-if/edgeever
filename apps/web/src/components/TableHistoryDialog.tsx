import { useState } from "react";
import { useTranslation } from "react-i18next";
import { clearTableDocumentHistory, formulaReferencesHistoryField, tableFieldHistory, type TableCellValue, type TableDocument, type TableHistoryEvent } from "@edgeever/shared";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogTitle } from "./ui/dialog";
import { TableOption, TableSelect } from "./TableSelect";

const display = (value: TableCellValue) => (Array.isArray(value) ? value.map(item => typeof item === "string" ? item : item.filename).join(", ") : String(value ?? "—")) || "—";

export function TableHistoryDialog({ document, recordId, close, readOnly, commit }: {
  document: TableDocument; recordId: string; close: () => void; readOnly: boolean; commit: (next: TableDocument) => Promise<boolean>;
}) {
  const { t } = useTranslation();
  const [selected, setSelected] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const title = document.fields.find(field => field.type === "text");
  const row = document.records.find(item => item.id === recordId);
  const historyMissing = document.historyRef !== undefined && !document.history;
  const history = document.history ?? { events: [], deleted: [] };
  const fields = new Map(document.fields.filter(field => !Object.hasOwn(document.computed ?? {}, field.id)).map(f => [f.id, f.name]));
  for (const event of history.events) if (event.recordId === recordId && !fields.has(event.fieldId)) fields.set(event.fieldId, event.fieldName);
  const events = (selected ? [selected] : [...fields.keys()]).flatMap(id => tableFieldHistory(history, recordId, id));
  const groups = new Map<string, TableHistoryEvent[]>();
  for (const event of events) {
    const group = groups.get(event.operationId) ?? [];
    group.push(event);
    groups.set(event.operationId, group);
  }
  const operations = [...groups.values()].sort((a, b) => Date.parse(b[0].occurredAt) - Date.parse(a[0].occurredAt));
  const clear = async () => {
    const clearedFields = new Set(events.map(e => e.fieldId));
    const affected = document.fields.filter(f => {
      const expression = document.computed?.[f.id];
      return expression !== undefined && formulaReferencesHistoryField(expression, clearedFields);
    });
    const warning = affected.length ? "\n" + t("calculations.affected", { names: affected.map(f => f.name).join(", ") }) : "";
    if (!window.confirm(t("calculations.confirmClear") + warning)) return;
    setBusy(true);
    try { await commit(clearTableDocumentHistory(document, events.map(e => e.id))); }
    catch (failure) { setError(String(failure)); }
    finally { setBusy(false); }
  };
  return <Dialog open onOpenChange={open => { if (!open) close(); }}>
    <DialogContent className="max-h-[85vh] overflow-auto">
      <DialogTitle>{t("calculations.activity")} · {title && row?.cells[title.id] ? display(row.cells[title.id]!) : recordId}</DialogTitle>
      <TableSelect aria-label={t("calculations.field")} value={selected} onValueChange={setSelected}>
        <TableOption value="">{t("calculations.allFields")}</TableOption>
        {[...fields].map(([id, name]) => <TableOption key={id} value={id}>{name}</TableOption>)}
      </TableSelect>
      <p className="text-xs text-muted-foreground">{t("calculations.activityHelp")}</p>
      {historyMissing ? <p role="alert" className="text-sm text-destructive">{t("calculations.activityMissing")}</p>
        : !events.length && <p className="text-sm text-muted-foreground">{t("calculations.noEvents")}</p>}
      <ol className="grid gap-4">{operations.map(group =>
        <li key={group[0].operationId} className="grid gap-2 border-l-2 pl-3 text-sm">
          <time className="text-xs text-muted-foreground" dateTime={group[0].occurredAt}>{new Date(group[0].occurredAt).toLocaleString()}</time>
          {group.map(event => <div key={event.id} className="break-words">
            <span className="mr-2 text-xs text-muted-foreground">{t("calculations.source." + event.source)}</span>
            <strong>{fields.get(event.fieldId)}</strong> · {display(event.oldValue)} → {display(event.newValue)}
          </div>)}
        </li>)}</ol>
      {error && <p role="alert" className="text-destructive">{error}</p>}
      {!readOnly && !!events.length && <details><summary className="cursor-pointer text-sm">{t("calculations.more")}</summary>
        <Button variant="outline" className="mt-2" disabled={busy} onClick={() => void clear()}>{t("calculations.clearHistory")} ({events.length})</Button>
      </details>}
    </DialogContent>
  </Dialog>;
}
