import { IconTooltip } from "./editor/EditorPaneChrome";
import { TableSelect, TableOption } from "./TableSelect";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, MoreHorizontal, Plus, Table2, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { TableField, TableViewSort } from "@edgeever/shared";
import { Button } from "./ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "./ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "./ui/tooltip";
const selectClass = "h-9 min-w-0 rounded-md border border-border bg-card px-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
function IconAction({ label, children, onClick, disabled }: {
  label: string; children: ReactNode; onClick: () => void; disabled?: boolean;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button type="button" variant="ghost" size="icon" aria-label={label} onClick={onClick} disabled={disabled}>
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

export function TableViewTabs<T extends { id: string }>({ items, active, label, icon, onSelect, onMove, fixed, onRename,
  addLabel, onAdd, menuLabel, menu, visible = true }: {
  items: T[];
  active: T;
  label: (item: T) => string;
  icon: (item: T) => typeof Table2;
  onSelect: (item: T) => void;
  onMove?: (item: T, target: T) => void;
  fixed?: string;
  onRename?: (item: T) => void;
  addLabel: string;
  onAdd?: (button: HTMLButtonElement) => void;
  menuLabel: string;
  menu: (item: T, button: HTMLButtonElement | null) => ReactNode;
  visible?: boolean;
}) {
  const { t } = useTranslation();
  const selected = useRef<HTMLButtonElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const [target, setTarget] = useState<T>();
  const [drag, setDrag] = useState<T>();
  useLayoutEffect(() => {
    if (visible) selected.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [active.id, visible]);
  return (
    <div className="flex min-w-0 flex-1 items-center gap-1">
      <div className="flex min-w-0 items-center gap-1 overflow-x-auto [scrollbar-width:none]" role="group" aria-label={t("structuredTable.views.label")}>
        {items.map(item => {
          const Icon = icon(item);
          const current = item.id === active.id;
          const movable = Boolean(onMove && item.id !== fixed);
          return (
            <Button key={item.id} ref={current ? selected : undefined} type="button" variant="ghost" size="sm"
              aria-pressed={current} draggable={movable}
              onClick={() => onSelect(item)} onDoubleClick={() => onRename?.(item)}
              onContextMenu={event => {
                if (!onAdd) return;
                event.preventDefault();
                setTarget(item);
              }}
              onDragStart={event => { event.dataTransfer.setData("text/plain", label(item)); setDrag(item); }}
              onDragEnd={() => setDrag(undefined)}
              onDragOver={event => { if (movable && drag) event.preventDefault(); }}
              onDrop={event => {
                if (!movable || !drag || drag.id === item.id) return;
                event.preventDefault();
                onMove?.(drag, item);
              }}
              className="relative flex h-10 shrink-0 items-center gap-1.5 px-2.5 text-sm text-muted-foreground hover:text-foreground focus-visible:ring-inset aria-pressed:font-medium aria-pressed:text-foreground">
              <Icon aria-hidden="true" className="size-3.5" />
              <span className="max-w-44 truncate">{label(item)}</span>
              {current && <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-0.5 bg-foreground" />}
            </Button>
          );
        })}
      </div>
      {onAdd && <>
        <IconTooltip label={addLabel}>
          <Button type="button" variant="ghost" size="icon" aria-label={addLabel} onClick={event => onAdd(event.currentTarget)}>
            <Plus className="size-4" />
          </Button>
        </IconTooltip>
        <DropdownMenu open={Boolean(target)} onOpenChange={open => setTarget(open ? active : undefined)}>
          <IconTooltip label={menuLabel}>
            <DropdownMenuTrigger asChild>
              <Button ref={menuButton} type="button" variant="ghost" size="icon" aria-label={menuLabel}>
                <MoreHorizontal className="size-4" />
              </Button>
            </DropdownMenuTrigger>
          </IconTooltip>
          <DropdownMenuContent align="end">{target && menu(target, menuButton.current)}</DropdownMenuContent>
        </DropdownMenu>
      </>}
    </div>
  );
}

export function TableSortRules({ fields, sorts, setSorts, readOnly }: {
  fields: Pick<TableField, "id" | "name" | "type">[];
  sorts: TableViewSort[];
  setSorts: (rules: TableViewSort[]) => void;
  readOnly: boolean;
}) {
  const { t } = useTranslation();
  const byId = new Map(fields.map(field => [field.id, field]));
  const setSort = (index: number, rule: TableViewSort) => setSorts(sorts.map((item, position) => position === index ? rule : item));
  const moveSort = (index: number, delta: number) => {
    const next = [...sorts];
    const target = index + delta;
    [next[index], next[target]] = [next[target]!, next[index]!];
    setSorts(next);
  };
  const unusedSortField = fields.find((field) => !sorts.some((sort) => sort.fieldId === field.id));
  return (
    <fieldset className="grid min-w-0 gap-2" disabled={readOnly}>
      <div className="grid max-h-[45vh] gap-2 overflow-y-auto pr-1">
        {sorts.map((rule, index) => {
          const optionOrder = byId.get(rule.fieldId)?.type === "select" && !rule.legacy;
          return (
            <div key={rule.fieldId} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-center gap-2">
              <TableSelect className={selectClass} aria-label={t("structuredTable.fieldName")} value={rule.fieldId}
                onValueChange={next => setSort(index, { fieldId: next, direction: rule.direction })}>
                {fields.filter((field) => field.id === rule.fieldId || !sorts.some((sort) => sort.fieldId === field.id))
                  .map((field) => <TableOption key={field.id} value={field.id}>{field.name}</TableOption>)}
              </TableSelect>
              <TableSelect className={selectClass} aria-label={t("structuredTable.views.direction")} value={rule.direction}
                onValueChange={next => setSort(index, { ...rule, direction: next === "desc" ? "desc" : "asc" })}>
                <TableOption value="asc">{t(optionOrder ? "structuredTable.views.optionOrder" : "structuredTable.ascending")}</TableOption>
                <TableOption value="desc">{t(optionOrder ? "structuredTable.views.reverseOptionOrder" : "structuredTable.descending")}</TableOption>
              </TableSelect>
              <div className="flex">
                <IconAction label={t("structuredTable.views.moveUp")} disabled={index === 0} onClick={() => moveSort(index, -1)}><ArrowUp className="size-4" /></IconAction>
                <IconAction label={t("structuredTable.views.moveDown")} disabled={index === sorts.length - 1} onClick={() => moveSort(index, 1)}><ArrowDown className="size-4" /></IconAction>
                <IconAction label={t("structuredTable.views.removeRule")} onClick={() => setSorts(sorts.filter((item) => item.fieldId !== rule.fieldId))}><X className="size-4" /></IconAction>
              </div>
            </div>
          );
        })}
      </div>
      <Button type="button" variant="ghost" size="sm" className="w-fit" disabled={!unusedSortField}
        onClick={() => { if (unusedSortField) setSorts([...sorts, { fieldId: unusedSortField.id, direction: "asc" }]); }}>
        <Plus className="size-4" /> {t("structuredTable.views.addSort")}
      </Button>
    </fieldset>
  );
}
