import type { CSSProperties } from "react";
import { ChevronDown, Sigma } from "lucide-react";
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
import { Tooltip, TooltipContent, TooltipTrigger } from "./ui/tooltip";

const SUMMARY_SURFACE_BG = "color-mix(in srgb, var(--workspace-memo-list) 72%, var(--workspace-editor))";
const TOP_SEAM_SHADOW = "0 -1px 0 0 var(--workspace-divider)";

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
  const hasSummary = fields.some((_, index) => (columns[index]?.summary ?? "none") !== "none");
  const showFooterFrame = hasSummary;

  if (readOnly && !showFooterFrame) return null;

  const cellStyle = (base?: CSSProperties): CSSProperties | undefined => {
    if (!showFooterFrame) {
      if (!base) return undefined;
      return {
        ...base,
        backgroundColor: "var(--workspace-editor)",
        boxShadow: undefined,
      };
    }
    return {
      ...base,
      backgroundColor: SUMMARY_SURFACE_BG,
      boxShadow: base?.boxShadow ? `${TOP_SEAM_SHADOW}, ${base.boxShadow}` : TOP_SEAM_SHADOW,
    };
  };

  const fieldCellClass = showFooterFrame
    ? "border-b border-r border-[var(--workspace-divider)] px-1.5 py-1 align-middle text-xs"
    : "px-1.5 py-1 align-middle text-xs";

  return (
    <tfoot className={showFooterFrame ? "sticky bottom-0 z-10" : "z-10"}>
      <tr className="group/summary">
        {hasLeadColumn && (
          <td
            style={cellStyle({ position: "sticky", left: 0, zIndex: 3 })}
            className={
              showFooterFrame
                ? "border-b border-r border-[var(--workspace-divider)] px-0.5 py-1 align-middle"
                : "px-0.5 py-1 align-middle"
            }
          >
            <div className="flex h-7 items-center justify-center">
              {readOnly ? (
                <span className="inline-flex max-w-full select-none items-center justify-center gap-0.5 px-1 text-[11px] font-medium text-slate-400">
                  <Sigma className="size-3 shrink-0" aria-hidden="true" />
                  <span className="truncate">{t("structuredTable.summary.rowLabel")}</span>
                </span>
              ) : (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <span
                      tabIndex={0}
                      className={`inline-flex max-w-full cursor-default select-none items-center justify-center gap-0.5 rounded px-1 py-0.5 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/15 ${
                        showFooterFrame
                          ? "text-slate-500"
                          : "text-slate-400/75 group-hover/summary:text-slate-500"
                      }`}
                    >
                      <Sigma className="size-3 shrink-0" aria-hidden="true" />
                      <span className="truncate">{t("structuredTable.summary.rowLabel")}</span>
                    </span>
                  </TooltipTrigger>
                  <TooltipContent>{t("structuredTable.summary.rowTooltip")}</TooltipContent>
                </Tooltip>
              )}
            </div>
          </td>
        )}
        {fields.map((field, index) => {
          const current: TableSummaryType = columns[index]?.summary ?? "none";
          const computed = current !== "none" ? computeTableColumnSummary(field, records, current) : null;
          const options = eligibleSummaryTypesForField(field);
          return (
            <td
              key={field.id}
              style={cellStyle(sticky[index])}
              className={fieldCellClass}
            >
              {readOnly ? (
                computed ? (
                  <div className="flex items-center justify-between gap-1 px-1.5 py-0.5 text-xs">
                    <span className="truncate text-[11px] text-slate-400">
                      {t(`structuredTable.summary.${computed.type}`)}
                    </span>
                    <span className="shrink-0 font-medium tabular-nums text-slate-800">{computed.formatted}</span>
                  </div>
                ) : null
              ) : (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      aria-label={t("structuredTable.summary.selectForField", { name: field.name })}
                      className={`group/sum flex h-7 w-full min-w-0 items-center justify-between gap-1 rounded-md px-1.5 text-xs transition-colors hover:bg-workspace-selection/55 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/15 ${
                        computed ? "text-slate-800" : "text-slate-400"
                      }`}
                    >
                      {computed ? (
                        <>
                          <span className="truncate text-[11px] text-slate-400">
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
        <td
          style={cellStyle()}
          className={showFooterFrame ? "border-b border-[var(--workspace-divider)]" : undefined}
        />
      </tr>
    </tfoot>
  );
}
