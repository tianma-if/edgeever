import { useTranslation } from "react-i18next";
import { TABLE_FIELD_LIMIT, TABLE_RECORD_LIMIT } from "@edgeever/shared";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { SheetChange, SpreadsheetSummary } from "@/lib/note-import/spreadsheet-session";

type Props = {
  preview: SpreadsheetSummary["spreadsheet"];
  pending?: boolean;
  onChange: (change: SheetChange) => void;
};

export function SpreadsheetPreview({ preview, pending, onChange }: Props) {
  const { t } = useTranslation();
  return <div className="min-w-0 space-y-4">
    {preview.sheets.map(sheet => <section key={sheet.key} className="space-y-3 rounded-lg border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="flex min-w-0 items-center gap-2 text-sm font-medium">
          <Checkbox checked={sheet.selected} disabled={pending} onCheckedChange={value => onChange({ key: sheet.key, selected: value === true })} />
          <span className="break-all">{sheet.path}</span>
        </label>
        <span className="text-xs tabular-nums text-muted-foreground">{t("spreadsheetImport.size", { rows: sheet.count, columns: sheet.width })}</span>
      </div>
      {sheet.selected && <>
        <label className="flex items-center gap-2 text-xs">
          {t("spreadsheetImport.header")}
          <Input type="number" disabled={pending} min={0} max={sheet.lastRow} defaultValue={sheet.header} className="h-8 w-20"
            onBlur={event => {
              const input = event.currentTarget;
              if (input.value !== "" && input.validity.valid && input.valueAsNumber !== sheet.header) onChange({ key: sheet.key, header: input.valueAsNumber });
              else input.value = String(sheet.header);
            }}
            onKeyDown={event => { if (event.key === "Enter") event.currentTarget.blur(); }} />
        </label>
        <div className="overflow-x-auto rounded-md border">
          <table className="w-full text-left text-xs">
            <thead className="bg-muted/50"><tr>{sheet.names.map((name, column) => <th key={column} className="min-w-24 border-r px-2 py-2 align-top last:border-r-0">
              <span className="block max-w-48 break-words">{name}</span>
              <Select
                disabled={pending}
                value={sheet.types[column]}
                onValueChange={value => onChange({ key: sheet.key, column, type: value === "number" ? "number" : "text" })}
              >
                <SelectTrigger aria-label={t("spreadsheetImport.type", { name })} className="mt-1.5 h-7 w-full min-w-20 px-2 py-1 text-xs font-normal">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="text">{t("structuredTable.types.text")}</SelectItem>
                  <SelectItem value="number">{t("structuredTable.types.number")}</SelectItem>
                </SelectContent>
              </Select>
            </th>)}</tr></thead>
            <tbody>{Array.from(sheet.sample, (row, r) => <tr key={r} className="border-t">{sheet.names.map((_, c) =>
              <td key={c} className="max-w-52 whitespace-pre-wrap break-words border-r px-2 py-1.5 align-top last:border-r-0">{row?.[c]}</td>)}</tr>)}</tbody>
          </table>
        </div>
        {sheet.normalizedHeader && <p className="text-xs text-muted-foreground">{t("spreadsheetImport.normalizedHeader")}</p>}
        {sheet.error && <p role="alert" className="text-xs text-destructive">{t(`spreadsheetImport.${sheet.error}`, { rows: TABLE_RECORD_LIMIT, columns: TABLE_FIELD_LIMIT })}</p>}
        {sheet.missingResults.length > 0 && <p className="text-xs text-amber-700">{t("spreadsheetImport.missing", { cells: sheet.missingResults.slice(0, 8).join(", "), total: sheet.missingResults.length })}</p>}
      </>}
    </section>)}
    {preview.skipped.length > 0 && <p className="break-words text-xs text-muted-foreground">{t("spreadsheetImport.skipped", { sheets: preview.skipped.join(", ") })}</p>}
    {preview.sheets.some(sheet => sheet.workbook) && <p className="text-xs text-muted-foreground">{t("spreadsheetImport.values")}</p>}
  </div>;
}
