import { useMemo, useRef, useState, type ChangeEvent } from "react";
import { FileSpreadsheet, Upload } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  isCsvImportableField,
  prepareCsvTableImport,
  suggestCsvColumnMappings,
  TABLE_CSV_IMPORT_ROW_CAP,
  type PreparedCsvImport,
  type TableCellValue,
  type TableDocument,
} from "@edgeever/shared";
import { TableOption, TableSelect } from "@/components/TableSelect";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { parseCsvFileRows } from "@/lib/note-import/csv";

const SKIP_MAPPING = "__skip__";

function formatPreviewValue(value: TableCellValue | undefined): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "boolean") return value ? "true" : "false";
  if (Array.isArray(value)) {
    return value.map((item) => (typeof item === "string" ? item : item.filename)).join(", ");
  }
  return String(value);
}

export function TableImportCsvDialog({
  document,
  open,
  onOpenChange,
  onImport,
}: {
  document: TableDocument;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onImport: (prepared: PreparedCsvImport) => boolean;
}) {
  const { t } = useTranslation();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [fileName, setFileName] = useState("");
  const [rows, setRows] = useState<string[][]>([]);
  const [hasHeader, setHasHeader] = useState(true);
  const [createMissingOptions, setCreateMissingOptions] = useState(false);
  const [columnMappings, setColumnMappings] = useState<(string | null)[]>([]);
  const [parseError, setParseError] = useState<string | null>(null);
  const [parsing, setParsing] = useState(false);

  const importableFields = useMemo(
    () => document.fields.filter((field) => isCsvImportableField(document, field)),
    [document],
  );
  const hasNonImportableFields = importableFields.length < document.fields.length;

  const columnCount = useMemo(
    () => rows.reduce((max, row) => Math.max(max, row.length), 0),
    [rows],
  );

  const columnHeaders = useMemo(() => {
    const firstRow = rows[0] ?? [];
    return Array.from({ length: columnCount }, (_, index) => {
      const raw = hasHeader ? (firstRow[index] ?? "").replace(/\s+/g, " ").trim() : "";
      return raw || `Column ${index + 1}`;
    });
  }, [columnCount, hasHeader, rows]);

  const sampleValues = useMemo(() => {
    const start = hasHeader ? 1 : 0;
    const dataRows = rows.slice(start).filter((row) => row.some((cell) => cell.trim() !== ""));
    return Array.from({ length: columnCount }, (_, colIndex) =>
      dataRows
        .slice(0, 3)
        .map((row) => (row[colIndex] ?? "").trim())
        .filter(Boolean)
        .slice(0, 2)
        .join(" / "),
    );
  }, [columnCount, hasHeader, rows]);

  const prepared = useMemo(() => {
    if (!rows.length) return null;
    return prepareCsvTableImport({
      document,
      rows,
      hasHeader,
      columnMappings,
      createMissingOptions,
    });
  }, [columnMappings, createMissingOptions, document, hasHeader, rows]);

  const mappedFields = useMemo(() => {
    const byId = new Map(importableFields.map((field) => [field.id, field]));
    const seen = new Set<string>();
    const list = [];
    for (const fieldId of columnMappings) {
      if (!fieldId || seen.has(fieldId)) continue;
      const field = byId.get(fieldId);
      if (field) {
        seen.add(fieldId);
        list.push(field);
      }
    }
    return list;
  }, [columnMappings, importableFields]);

  const resetState = () => {
    setFileName("");
    setRows([]);
    setHasHeader(true);
    setCreateMissingOptions(false);
    setColumnMappings([]);
    setParseError(null);
    setParsing(false);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) resetState();
    onOpenChange(nextOpen);
  };

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setParsing(true);
    setParseError(null);
    try {
      const parsedRows = await parseCsvFileRows(file);
      const nonEmptyRows = parsedRows.filter((row) => row.some((cell) => cell.trim() !== ""));
      if (!nonEmptyRows.length) {
        setFileName(file.name);
        setRows([]);
        setColumnMappings([]);
        setParseError(t("structuredTable.csvImport.emptyFile"));
        return;
      }
      const nextHasHeader = true;
      const headers = parsedRows[0] ?? [];
      setFileName(file.name);
      setRows(parsedRows);
      setHasHeader(nextHasHeader);
      setColumnMappings(suggestCsvColumnMappings(headers, document));
    } catch (error) {
      setFileName(file.name);
      setRows([]);
      setColumnMappings([]);
      setParseError(
        error instanceof Error && error.message === "csvEncoding"
          ? t("structuredTable.csvImport.encodingError")
          : t("structuredTable.csvImport.parseFailed"),
      );
    } finally {
      setParsing(false);
    }
  };

  const handleToggleHeader = (checked: boolean) => {
    setHasHeader(checked);
    if (checked && rows.length) {
      setColumnMappings(suggestCsvColumnMappings(rows[0] ?? [], document));
    }
  };

  const handleMappingChange = (columnIndex: number, nextValue: string) => {
    const nextFieldId = nextValue === SKIP_MAPPING ? null : nextValue;
    setColumnMappings((prev) => {
      const next = Array.from({ length: columnCount }, (_, i) => prev[i] ?? null);
      if (nextFieldId) {
        for (let i = 0; i < next.length; i++) {
          if (i !== columnIndex && next[i] === nextFieldId) next[i] = null;
        }
      }
      next[columnIndex] = nextFieldId;
      return next;
    });
  };

  const addedOptionFieldNames = useMemo(() => {
    if (!prepared) return "";
    const byId = new Map(document.fields.map((field) => [field.id, field.name]));
    return Object.keys(prepared.addedOptionsByField)
      .map((fieldId) => byId.get(fieldId) ?? fieldId)
      .join("、");
  }, [document.fields, prepared]);

  const canSubmit = Boolean(
    prepared
    && prepared.totalRows > 0
    && prepared.mappedFieldCount > 0
    && prepared.totalErrorCount === 0
    && !prepared.recordLimitExceeded
    && !prepared.rowCapExceeded
    && !parsing,
  );

  const handleConfirm = () => {
    if (!prepared || !canSubmit) return;
    if (onImport(prepared)) {
      handleOpenChange(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="flex max-h-[85vh] max-w-3xl flex-col gap-4 overflow-hidden">
        <DialogHeader>
          <DialogTitle>{t("structuredTable.csvImport.title")}</DialogTitle>
          <DialogDescription>{t("structuredTable.csvImport.description")}</DialogDescription>
        </DialogHeader>

        <input
          ref={fileInputRef}
          type="file"
          accept=".csv,text/csv"
          className="hidden"
          onChange={(event) => { void handleFileChange(event); }}
        />

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto pr-1">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-dashed border-[var(--workspace-divider)] bg-[var(--workspace-memo-list)]/40 px-4 py-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <FileSpreadsheet className="size-4 shrink-0 text-slate-500" />
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-slate-900">
                  {fileName || t("structuredTable.csvImport.chooseFile")}
                </p>
                <p className="text-xs text-slate-500">
                  {t("structuredTable.csvImport.fileHint")}
                </p>
              </div>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={parsing}
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload className="size-3.5" />
              {fileName ? t("structuredTable.csvImport.replaceFile") : t("structuredTable.csvImport.chooseFile")}
            </Button>
          </div>

          {parseError && (
            <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
              {parseError}
            </p>
          )}

          {prepared && (
            <>
              <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-slate-700">
                <label className="flex cursor-pointer items-center gap-2">
                  <Checkbox
                    checked={hasHeader}
                    onCheckedChange={(value) => handleToggleHeader(value === true)}
                  />
                  <span>{t("structuredTable.csvImport.hasHeader")}</span>
                </label>
                <label className="flex cursor-pointer items-center gap-2">
                  <Switch
                    checked={createMissingOptions}
                    onCheckedChange={setCreateMissingOptions}
                  />
                  <span>{t("structuredTable.csvImport.createMissingOptions")}</span>
                </label>
              </div>

              <div className="space-y-1.5">
                <p className="text-xs text-slate-500">
                  {hasNonImportableFields
                    ? t("structuredTable.csvImport.columnMappingHint")
                    : t("structuredTable.csvImport.summary", {
                      rows: prepared.totalRows,
                      mapped: prepared.mappedFieldCount,
                      remaining: prepared.remainingCapacity,
                      limit: prepared.capacityLimit,
                    })}
                </p>
                {hasNonImportableFields && (
                  <p className="text-xs text-slate-600">
                    {t("structuredTable.csvImport.summary", {
                      rows: prepared.totalRows,
                      mapped: prepared.mappedFieldCount,
                      remaining: prepared.remainingCapacity,
                      limit: prepared.capacityLimit,
                    })}
                  </p>
                )}
                {prepared.skippedEmptyRows > 0 && (
                  <p className="text-xs text-slate-500">
                    {t("structuredTable.csvImport.skippedEmpty", { count: prepared.skippedEmptyRows })}
                  </p>
                )}
                {addedOptionFieldNames && (
                  <p className="text-xs text-slate-600">
                    {t("structuredTable.csvImport.newOptionsHint", { fields: addedOptionFieldNames })}
                  </p>
                )}
              </div>

              <div className="overflow-x-auto rounded-md border border-[var(--workspace-divider)]">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[var(--workspace-memo-list)]/60 text-slate-600">
                    <tr>
                      <th className="px-3 py-2 font-medium">{t("structuredTable.csvImport.columnHeader")}</th>
                      <th className="px-3 py-2 font-medium">{t("structuredTable.csvImport.sampleValues")}</th>
                      <th className="w-56 px-3 py-2 font-medium">{t("structuredTable.csvImport.targetField")}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--workspace-divider)]">
                    {columnHeaders.map((header, index) => (
                      <tr key={index}>
                        <td className="max-w-44 break-words px-3 py-2 font-medium text-slate-800">{header}</td>
                        <td className="max-w-56 truncate px-3 py-2 text-slate-500">{sampleValues[index] || "—"}</td>
                        <td className="px-3 py-1.5">
                          <TableSelect
                            aria-label={header}
                            value={columnMappings[index] ?? SKIP_MAPPING}
                            onValueChange={(value) => handleMappingChange(index, value)}
                            className="h-8 w-full text-xs"
                          >
                            <TableOption value={SKIP_MAPPING}>{t("structuredTable.csvImport.skipColumn")}</TableOption>
                            {importableFields.map((field) => (
                              <TableOption key={field.id} value={field.id}>
                                {field.name} ({t(`structuredTable.types.${field.type}`)})
                              </TableOption>
                            ))}
                          </TableSelect>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {prepared.mappedFieldCount === 0 && (
                <p role="alert" className="text-xs text-destructive">
                  {t("structuredTable.csvImport.noMappedField")}
                </p>
              )}

              {prepared.rowCapExceeded && (
                <p role="alert" className="text-xs text-destructive">
                  {t("structuredTable.csvImport.rowCapExceeded", { cap: TABLE_CSV_IMPORT_ROW_CAP })}
                </p>
              )}

              {prepared.recordLimitExceeded && (
                <p role="alert" className="text-xs text-destructive">
                  {t("structuredTable.csvImport.recordLimitExceeded", {
                    rows: prepared.totalRows,
                    remaining: prepared.remainingCapacity,
                    limit: prepared.capacityLimit,
                  })}
                </p>
              )}

              {prepared.totalErrorCount > 0 && (
                <div role="alert" className="space-y-1 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
                  <p className="font-medium">
                    {t("structuredTable.csvImport.validationTitle", { count: prepared.totalErrorCount })}
                  </p>
                  <ul className="list-disc space-y-0.5 pl-4">
                    {prepared.errors.slice(0, 5).map((item, idx) => (
                      <li key={idx}>
                        {t("structuredTable.csvImport.validationItem", {
                          row: item.rowNumber,
                          column: item.columnName,
                          field: item.fieldName,
                          reason: t(`structuredTable.csvImport.errorReasons.${item.code}`),
                        })}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {prepared.previewRows.length > 0 && mappedFields.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-xs font-medium text-slate-700">
                    {t("structuredTable.csvImport.previewTitle", { count: prepared.previewRows.length })}
                  </p>
                  <div className="overflow-x-auto rounded-md border border-[var(--workspace-divider)]">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-[var(--workspace-memo-list)]/60 text-slate-600">
                        <tr>
                          {mappedFields.map((field) => (
                            <th key={field.id} className="max-w-44 truncate border-r border-[var(--workspace-divider)] px-2.5 py-1.5 font-medium last:border-r-0">
                              {field.name}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--workspace-divider)]">
                        {prepared.previewRows.map((row, rowIndex) => (
                          <tr key={rowIndex}>
                            {mappedFields.map((field) => (
                              <td key={field.id} className="max-w-44 truncate border-r border-[var(--workspace-divider)] px-2.5 py-1.5 text-slate-700 last:border-r-0">
                                {formatPreviewValue(row[field.id]) || "—"}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              <p className="text-xs text-slate-500">
                {t("structuredTable.csvImport.undoNotice")}
              </p>
            </>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-[var(--workspace-divider)] pt-3">
          <Button type="button" variant="ghost" onClick={() => handleOpenChange(false)}>
            {t("structuredTable.csvImport.cancel")}
          </Button>
          <Button type="button" disabled={!canSubmit} onClick={handleConfirm}>
            {t("structuredTable.csvImport.confirm", { count: prepared?.totalRows ?? 0 })}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
