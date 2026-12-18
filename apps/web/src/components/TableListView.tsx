import { FileText, Loader2, Plus } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { TableField, TableRecord, TableViewColumn } from "@edgeever/shared";
import { Button } from "@/components/ui/button";
import { TableRecordCardFields } from "./TableRecordCardFields";
import {
  formatCardFieldValue,
  resolveCardSummaryFields,
  resolveCardTitleField,
} from "@/lib/table-card-fields";

export function TableListView({
  fields,
  viewColumns,
  records,
  readOnly,
  onActivity,
  onEnableRowPages,
  onOpenRecord,
  onOpenPage,
  onAddRecord,
  openingRecordId,
}: {
  fields: TableField[];
  viewColumns?: TableViewColumn[];
  records: TableRecord[];
  readOnly: boolean;
  onActivity: (id: string) => void;
  onEnableRowPages?: () => void;
  onOpenRecord?: (recordId: string) => void;
  onOpenPage?: (recordId: string) => void;
  onAddRecord?: () => void;
  openingRecordId?: string | null;
}) {
  const { t } = useTranslation();
  const titleField = resolveCardTitleField(fields, viewColumns);
  const canEnablePages = !readOnly && !titleField?.page && Boolean(onEnableRowPages) && fields.some((field) => field.type === "text");
  const summaryFields = resolveCardSummaryFields(
    fields,
    viewColumns,
    titleField ? [titleField.id] : [],
  );
  const formatLabels = {
    checked: t("structuredTable.views.checked"),
    unchecked: t("structuredTable.views.unchecked"),
    attachmentCount: (count: number) => t("structuredTable.views.attachmentCount", { count }),
  };

  return (
    <div className="flex flex-col">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 bg-muted/20 px-4 py-2">
        <span className="text-xs text-muted-foreground">
          {t(titleField?.page ? "structuredTable.views.listHintWithPages" : "structuredTable.views.listHintNoPages")}
        </span>
        {canEnablePages && (
          <Button type="button" size="sm" variant="outline" className="h-7 gap-1.5 px-2.5 text-xs" onClick={onEnableRowPages}>
            <FileText className="size-3.5" aria-hidden="true" />
            {t("structuredTable.views.enableRowPages")}
          </Button>
        )}
      </div>
      {(records.length > 0 || (!readOnly && Boolean(onAddRecord))) && (
        <div className="mx-auto w-full max-w-5xl divide-y divide-border/70 px-4 py-2">
          {records.map((record) => {
            const rawTitle = titleField
              ? formatCardFieldValue(titleField, record.cells[titleField.id] ?? null, formatLabels)
              : "";
            const name = rawTitle || t("common.untitledMemo");
            const canOpenPage = Boolean(titleField?.page && onOpenPage && !readOnly);
            const isOpening = openingRecordId === record.id;

            return (
              <article
                key={record.id}
                onClick={() => onOpenRecord?.(record.id)}
                className={`group flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 rounded-md px-2 py-2.5 transition-colors hover:bg-muted/40 ${onOpenRecord ? "cursor-pointer" : ""}`}
              >
                <div className="min-w-0 flex-1">
                  {canOpenPage ? (
                    <button
                      type="button"
                      disabled={Boolean(openingRecordId)}
                      onClick={(event) => { event.stopPropagation(); onOpenPage?.(record.id); }}
                      className="inline-flex max-w-full items-center gap-2 rounded-sm text-left text-sm font-medium text-foreground underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50"
                    >
                      {isOpening ? (
                        <Loader2 aria-hidden="true" className="size-4 shrink-0 animate-spin text-muted-foreground" />
                      ) : (
                        <FileText aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                      )}
                      <span className="truncate">{name}</span>
                    </button>
                  ) : (
                    <div className="flex min-w-0 items-center gap-2 text-sm font-medium text-foreground">
                      <FileText aria-hidden="true" className="size-4 shrink-0 text-muted-foreground/70" />
                      <span className="truncate">{name}</span>
                    </div>
                  )}
                </div>
                <div className="flex max-w-full shrink-0 flex-wrap items-center justify-end gap-x-3 gap-y-1">
                  {summaryFields.length > 0 && (
                    <TableRecordCardFields variant="inline" fields={summaryFields} record={record} />
                  )}
                  <button
                    type="button"
                    className="shrink-0 rounded px-1.5 py-0.5 text-xs text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    onClick={(event) => { event.stopPropagation(); onActivity(record.id); }}
                  >
                    {t("calculations.activity")}
                  </button>
                </div>
              </article>
            );
          })}
          {!readOnly && onAddRecord && (
            <div className={records.length > 0 ? "pt-1" : undefined}>
              <button
                type="button"
                onClick={onAddRecord}
                className="flex w-full items-center gap-2 rounded-md px-2 py-2.5 text-left text-sm text-muted-foreground transition-colors hover:bg-muted/40 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Plus className="size-4 shrink-0" aria-hidden="true" />
                <span>{t("structuredTable.addRecord")}</span>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
