import { ChevronDown, ChevronRight, Plus } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  computeTableColumnSummary,
  type TableField,
  type TableRecordGroup,
  type TableViewColumn,
} from "@edgeever/shared";
import { Button } from "./ui/button";
import { SelectOptionBadge } from "./SelectOptionBadge";

export function TableGroupHeaderRow({
  group,
  groupField,
  fields,
  columns,
  colSpan,
  collapsed,
  readOnly,
  recordLimitReached,
  onToggle,
  onAddInGroup,
}: {
  group: TableRecordGroup;
  groupField: TableField;
  fields: readonly TableField[];
  columns: readonly TableViewColumn[];
  colSpan: number;
  collapsed: boolean;
  readOnly: boolean;
  recordLimitReached: boolean;
  onToggle: () => void;
  onAddInGroup?: () => void;
}) {
  const { t } = useTranslation();

  const summaries = columns
    .map((col, index) => {
      if (!col.summary || col.summary === "none") return null;
      const field = fields[index];
      if (!field) return null;
      const res = computeTableColumnSummary(field, group.records, col.summary);
      return res ? { fieldName: field.name, label: t(`structuredTable.summary.${res.type}`), formatted: res.formatted } : null;
    })
    .filter((item): item is NonNullable<typeof item> => Boolean(item))
    .slice(0, 3);

  const renderLabel = () => {
    if (group.empty) {
      return <span className="text-xs font-medium text-muted-foreground">{t("structuredTable.group.empty")}</span>;
    }
    if (groupField.type === "select") {
      return <SelectOptionBadge value={group.label} field={groupField} />;
    }
    if (groupField.type === "multiSelect" && group.tags?.length) {
      return (
        <span className="flex flex-wrap items-center gap-1">
          {group.tags.map((tag) => (
            <SelectOptionBadge key={tag} value={tag} field={groupField} />
          ))}
        </span>
      );
    }
    if (groupField.type === "checkbox") {
      return (
        <span className="text-xs font-medium text-foreground">
          {group.label === "true" ? t("structuredTable.views.checked") : t("structuredTable.views.unchecked")}
        </span>
      );
    }
    return <span className="truncate text-xs font-medium text-foreground">{group.label}</span>;
  };

  return (
    <tr className="bg-[color-mix(in_srgb,var(--workspace-memo-list)_72%,var(--workspace-editor))]">
      <td colSpan={colSpan} className="border-b border-[var(--workspace-divider)] px-2 py-1.5">
        <div className="sticky left-2 flex w-fit max-w-[calc(100vw-4rem)] flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onToggle}
            aria-expanded={!collapsed}
            className="inline-flex items-center gap-1.5 rounded-md px-1.5 py-0.5 text-left transition-colors hover:bg-workspace-selection/65 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/15"
          >
            {collapsed
              ? <ChevronRight className="size-3.5 shrink-0 text-slate-400" aria-hidden="true" />
              : <ChevronDown className="size-3.5 shrink-0 text-slate-400" aria-hidden="true" />}
            {renderLabel()}
            <span className="rounded-full bg-workspace-selection px-1.5 py-0.5 text-[11px] tabular-nums text-slate-600">
              {group.records.length}
            </span>
          </button>
          {summaries.map((item) => (
            <span key={`${item.fieldName}:${item.label}`} className="text-[11px] tabular-nums text-slate-500">
              {item.fieldName} · {item.label}: <strong className="font-medium text-slate-800">{item.formatted}</strong>
            </span>
          ))}
          {!readOnly && !recordLimitReached && onAddInGroup && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-6 gap-1 px-1.5 text-[11px] font-normal text-slate-500 hover:bg-workspace-selection/65 hover:text-slate-900"
              onClick={onAddInGroup}
            >
              <Plus className="size-3" aria-hidden="true" />
              {t("structuredTable.addRecord")}
            </Button>
          )}
        </div>
      </td>
    </tr>
  );
}
