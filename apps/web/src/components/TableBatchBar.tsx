import { useState } from "react";
import { Copy, Pencil, Trash2, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { TableCellValue, TableField } from "@edgeever/shared";
import { Button } from "./ui/button";
import { Checkbox } from "./ui/checkbox";
import { DatePicker } from "./ui/date-picker";
import { Input } from "./ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";
import { TableSelect, TableOption } from "./TableSelect";
import { TableMultiSelect } from "./TableMultiSelect";
import { SelectOptionBadge } from "./SelectOptionBadge";

const emptyBatchValue = (field: TableField): TableCellValue => {
  if (field.type === "checkbox") return false;
  if (field.type === "number") return null;
  if (field.type === "multiSelect") return [];
  return "";
};

export function TableBatchBar({
  selectedCount,
  writableFields,
  canDuplicate,
  onBatchEdit,
  onBatchDuplicate,
  onBatchDelete,
  onClearSelection,
  onExitSelectionMode,
}: {
  selectedCount: number;
  writableFields: readonly TableField[];
  canDuplicate: boolean;
  onBatchEdit: (fieldId: string, value: TableCellValue) => void;
  onBatchDuplicate: () => void;
  onBatchDelete: () => void;
  onClearSelection: () => void;
  onExitSelectionMode: () => void;
}) {
  const { t } = useTranslation();
  const [editOpen, setEditOpen] = useState(false);
  const editable = writableFields.filter((field) => field.type !== "attachment");
  const [fieldId, setFieldId] = useState<string>(() => editable[0]?.id ?? "");
  const activeField = editable.find((field) => field.id === fieldId) ?? editable[0];
  const [value, setValue] = useState<TableCellValue>(() => (activeField ? emptyBatchValue(activeField) : ""));
  const hasSelection = selectedCount > 0;

  const handleFieldChange = (nextId: string) => {
    setFieldId(nextId);
    const nextField = editable.find((field) => field.id === nextId);
    setValue(nextField ? emptyBatchValue(nextField) : "");
  };

  const applyBatchEdit = () => {
    if (!activeField || !hasSelection) return;
    let payload: TableCellValue = value;
    if (activeField.type === "number") {
      if (value === "" || value === null) payload = null;
      else {
        const parsed = Number(value);
        payload = Number.isFinite(parsed) ? parsed : null;
      }
    }
    onBatchEdit(activeField.id, payload);
    setEditOpen(false);
  };

  return (
    <div
      role="region"
      aria-label={t("structuredTable.batch.selectedCount", { count: selectedCount })}
      className="flex flex-wrap items-center gap-2 border-b border-border bg-muted/45 px-3 py-1.5 text-xs"
    >
      <span className="font-medium tabular-nums text-foreground">
        {t("structuredTable.batch.selectedCount", { count: selectedCount })}
      </span>
      {editable.length > 0 && (
        <Popover
          open={editOpen && hasSelection}
          onOpenChange={(open) => {
            if (open && !hasSelection) return;
            setEditOpen(open);
            if (open && activeField) setValue(emptyBatchValue(activeField));
          }}
        >
          <PopoverTrigger asChild>
            <Button type="button" variant="outline" size="sm" disabled={!hasSelection} className="h-7 gap-1 px-2 text-xs">
              <Pencil className="size-3.5" />
              {t("structuredTable.batch.editField")}
            </Button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-72 space-y-2.5 p-3">
            <label className="grid gap-1 text-xs text-muted-foreground">
              <span>{t("structuredTable.fieldName")}</span>
              <TableSelect
                aria-label={t("structuredTable.fieldName")}
                className="h-8 w-full rounded-md border border-border bg-card px-2 text-xs"
                value={activeField?.id ?? ""}
                onValueChange={handleFieldChange}
              >
                {editable.map((field) => (
                  <TableOption key={field.id} value={field.id}>{field.name}</TableOption>
                ))}
              </TableSelect>
            </label>
            {activeField && (
              <div className="grid gap-1 text-xs text-muted-foreground">
                <span>{t("structuredTable.batch.newValue")}</span>
                {activeField.type === "checkbox" ? (
                  <label className="flex items-center gap-2 py-1 text-sm text-foreground">
                    <Checkbox
                      checked={value === true}
                      onCheckedChange={(checked) => setValue(checked === true)}
                    />
                    <span>{value === true ? t("structuredTable.views.checked") : t("structuredTable.views.unchecked")}</span>
                  </label>
                ) : activeField.type === "select" ? (
                  <TableSelect
                    aria-label={activeField.name}
                    className="h-8 w-full rounded-md border border-border bg-card px-2 text-xs"
                    value={typeof value === "string" ? value : ""}
                    onValueChange={(next) => setValue(next)}
                  >
                    <TableOption value=""><span className="text-muted-foreground">—</span></TableOption>
                    {(activeField.options ?? []).map((option) => (
                      <TableOption key={option} value={option}><SelectOptionBadge value={option} field={activeField} /></TableOption>
                    ))}
                  </TableSelect>
                ) : activeField.type === "multiSelect" ? (
                  <TableMultiSelect
                    field={activeField}
                    values={Array.isArray(value) ? (value as string[]) : []}
                    className="border-border bg-card"
                    onChange={(next) => setValue(next)}
                  />
                ) : activeField.type === "date" || activeField.type === "datetime" ? (
                  <DatePicker
                    label={activeField.name}
                    className="h-8 w-full text-xs"
                    withTime={activeField.type === "datetime"}
                    value={typeof value === "string" ? value : ""}
                    onChange={(next) => setValue(next)}
                  />
                ) : (
                  <Input
                    type={activeField.type === "number" ? "number" : activeField.type === "url" ? "url" : "text"}
                    step={activeField.type === "number" ? "any" : undefined}
                    value={value === null || value === undefined ? "" : String(value)}
                    onChange={(event) => setValue(event.target.value)}
                    className="h-8 text-xs"
                  />
                )}
              </div>
            )}
            <div className="flex justify-end gap-1.5 pt-1">
              <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => setEditOpen(false)}>
                {t("structuredTable.views.cancel")}
              </Button>
              <Button type="button" variant="solid" size="sm" className="h-7 px-2.5 text-xs" onClick={applyBatchEdit}>
                {t("structuredTable.views.apply")}
              </Button>
            </div>
          </PopoverContent>
        </Popover>
      )}
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="h-7 gap-1 px-2 text-xs"
        disabled={!hasSelection || !canDuplicate}
        onClick={onBatchDuplicate}
      >
        <Copy className="size-3.5" />
        {t("structuredTable.batch.duplicate")}
      </Button>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="h-7 gap-1 px-2 text-xs text-destructive hover:text-destructive"
        disabled={!hasSelection}
        onClick={onBatchDelete}
      >
        <Trash2 className="size-3.5" />
        {t("structuredTable.batch.delete")}
      </Button>
      <div className="ml-auto flex items-center gap-1">
        {hasSelection && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 px-2 text-xs text-muted-foreground"
            onClick={onClearSelection}
          >
            {t("structuredTable.batch.clear")}
          </Button>
        )}
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-7 gap-1 px-2 text-xs text-muted-foreground hover:text-foreground"
          onClick={onExitSelectionMode}
        >
          <X className="size-3.5" />
          {t("structuredTable.batch.exitMode")}
        </Button>
      </div>
    </div>
  );
}
