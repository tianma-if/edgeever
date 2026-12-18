import type { CSSProperties } from "react";
import { ChevronDown } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  computeTableColumnSummary,
  eligibleSummaryTypesForField,
  type TableField,
  type TableRecord,
  type TableSummaryType,
  type TableViewColumn,
} from "@edgeever/shared";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";

export function TableSummaryRow({
  fields,
  columns,
  records,
  sticky,
  readOnly,
  hasLeadColumn,
  onChangeSummary,
}: {
  fields: readonly TableField[];
  columns: readonly TableViewColumn[];
  records: readonly TableRecord[];
  sticky: readonly (CSSProperties | undefined)[];
  readOnly: boolean;
  hasLeadColumn: boolean;
  onChangeSummary: (fieldId: string, summary: TableSummaryType) => void;
}) {
  const { t } = useTranslation();

  return (
    <tfoot className="sticky bottom-0 z-10 bg-card/95 backdrop-blur-xs">
      <tr>
        {hasLeadColumn && (
          <td
            style={{ position: "sticky", left: 0, zIndex: 3, backgroundColor: "hsl(var(--card))" }}
            className="border-t border-border bg-muted/30 px-2 py-1.5 text-center text-[11px] tabular-nums text-muted-foreground"
          >
            {records.length}
          </td>
        )}
        {fields.map((field, index) => {
          const current: TableSummaryType = columns[index]?.summary ?? "none";
          const computed = current !== "none" ? computeTableColumnSummary(field, records, current) : null;
          const options = eligibleSummaryTypesForField(field);
          return (
            <td
              key={field.id}
              style={sticky[index]}
              className="border-t border-border bg-muted/30 px-1.5 py-1 text-xs"
            >
              {readOnly ? (
                computed ? (
                  <div className="flex items-center justify-between gap-1 px-1.5 py-0.5 text-xs">
                    <span className="truncate text-[11px] text-muted-foreground">
                      {t(`structuredTable.summary.${computed.type}`)}
                    </span>
                    <span className="shrink-0 font-medium tabular-nums text-foreground">{computed.formatted}</span>
                  </div>
                ) : null
              ) : (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      aria-label={t("structuredTable.summary.selectForField", { name: field.name })}
                      className={`group/sum flex h-7 w-full min-w-0 items-center justify-between gap-1 rounded px-1.5 text-xs transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                        computed ? "text-foreground" : "text-muted-foreground/70"
                      }`}
                    >
                      {computed ? (
                        <>
                          <span className="truncate text-[11px] text-muted-foreground">
                            {t(`structuredTable.summary.${computed.type}`)}
                          </span>
                          <span className="shrink-0 font-medium tabular-nums">{computed.formatted}</span>
                        </>
                      ) : (
                        <>
                          <span className="truncate opacity-0 transition-opacity group-hover/sum:opacity-100 group-focus-visible/sum:opacity-100">
                            {t("structuredTable.summary.calculate")}
                          </span>
                          <ChevronDown className="size-3 shrink-0 opacity-0 transition-opacity group-hover/sum:opacity-100 group-focus-visible/sum:opacity-100" aria-hidden="true" />
                        </>
                      )}
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="w-44">
                    <DropdownMenuRadioGroup
                      value={current}
                      onValueChange={(next) => onChangeSummary(field.id, next as TableSummaryType)}
                    >
                      {options.map((option) => (
                        <DropdownMenuRadioItem key={option} value={option} className="text-xs">
                          {t(`structuredTable.summary.${option}`)}
                        </DropdownMenuRadioItem>
                      ))}
                    </DropdownMenuRadioGroup>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </td>
          );
        })}
        <td className="border-t border-border bg-muted/30" />
      </tr>
    </tfoot>
  );
}
