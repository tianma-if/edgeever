import { useRef, useState, type ReactElement } from "react";
import {
  ArrowDownToLine,
  ArrowUpToLine,
  Copy,
  GripVertical,
  History,
  MoreHorizontal,
  PanelRightOpen,
  Trash2,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "./ui/button";
import { Checkbox } from "./ui/checkbox";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "./ui/context-menu";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "./ui/tooltip";

export type TableRowActionHandlers = {
  readOnly: boolean;
  recordLimitReached: boolean;
  canInsertAdjacent: boolean;
  onOpenDetail: () => void;
  onInsertAbove: () => void;
  onInsertBelow: () => void;
  onDuplicate: () => void;
  onActivity: () => void;
  onDelete: () => void;
};

const ROW_REVEAL_CLASS =
  "transition-opacity md:opacity-0 md:group-hover/row:opacity-100 md:group-focus-within/row:opacity-100 focus-visible:opacity-100";

function TableRowMenuItems({
  mode,
  readOnly,
  recordLimitReached,
  canInsertAdjacent,
  onOpenDetail,
  onInsertAbove,
  onInsertBelow,
  onDuplicate,
  onActivity,
  onDelete,
}: TableRowActionHandlers & { mode: "dropdown" | "context" }) {
  const { t } = useTranslation();
  const Item = mode === "context" ? ContextMenuItem : DropdownMenuItem;
  const Separator = mode === "context" ? ContextMenuSeparator : DropdownMenuSeparator;

  return (
    <>
      <Item onSelect={onOpenDetail} className="gap-2">
        <PanelRightOpen className="size-3.5" aria-hidden="true" />
        {t("structuredTable.detail.open")}
      </Item>
      <Item onSelect={onActivity} className="gap-2">
        <History className="size-3.5" aria-hidden="true" />
        {t("calculations.activity")}
      </Item>
      {!readOnly && (
        <>
          <Separator />
          {canInsertAdjacent && (
            <>
              <Item disabled={recordLimitReached} onSelect={onInsertAbove} className="gap-2">
                <ArrowUpToLine className="size-3.5" aria-hidden="true" />
                {t("structuredTable.rowMenu.insertAbove")}
              </Item>
              <Item disabled={recordLimitReached} onSelect={onInsertBelow} className="gap-2">
                <ArrowDownToLine className="size-3.5" aria-hidden="true" />
                {t("structuredTable.rowMenu.insertBelow")}
              </Item>
            </>
          )}
          <Item disabled={recordLimitReached} onSelect={onDuplicate} className="gap-2">
            <Copy className="size-3.5" aria-hidden="true" />
            {t("structuredTable.detail.duplicateRecord")}
          </Item>
          <Separator />
          <Item onSelect={onDelete} className="gap-2 text-destructive focus:text-destructive">
            <Trash2 className="size-3.5" aria-hidden="true" />
            {t("structuredTable.deleteRecord")}
          </Item>
        </>
      )}
    </>
  );
}

export function TableRowLeadCell({
  rowIndex,
  selected,
  hasSelection = false,
  readOnly,
  draggable,
  onToggleSelect,
  onDragStart,
  onDragEnd,
}: {
  rowIndex: number;
  selected: boolean;
  hasSelection?: boolean;
  readOnly: boolean;
  draggable: boolean;
  onToggleSelect: (checked: boolean, options?: { shiftKey?: boolean }) => void;
  onDragStart: () => void;
  onDragEnd: () => void;
}) {
  const { t } = useTranslation();
  const shiftKeyRef = useRef(false);
  const showCheckboxAlways = selected || hasSelection;

  if (readOnly) {
    return (
      <div className="flex h-8 w-full select-none items-center justify-center">
        <span data-row-index="" className="text-[11px] tabular-nums text-slate-400">
          {rowIndex + 1}
        </span>
      </div>
    );
  }

  return (
    <div className="relative flex h-8 w-full select-none items-center justify-center">
      {draggable && (
        <span
          draggable
          onDragStart={(event) => {
            event.dataTransfer.effectAllowed = "move";
            onDragStart();
          }}
          onDragEnd={onDragEnd}
          aria-label={t("structuredTable.rowMenu.dragReorder")}
          className="absolute left-1 z-[1] inline-flex h-6 w-4 cursor-grab items-center justify-center rounded text-slate-400 opacity-0 transition-opacity hover:text-slate-800 group-hover/row:opacity-100 group-focus-within/row:opacity-100 active:cursor-grabbing"
        >
          <GripVertical className="size-3.5" aria-hidden="true" />
        </span>
      )}
      <span
        data-row-index=""
        aria-hidden="true"
        className={`pointer-events-none text-[11px] tabular-nums text-slate-400 transition-opacity ${
          showCheckboxAlways
            ? "opacity-0"
            : "opacity-100 group-hover/row:opacity-0 group-focus-within/row:opacity-0"
        }`}
      >
        {rowIndex + 1}
      </span>
      <Checkbox
        checked={selected}
        aria-label={t("structuredTable.batch.selectRow", { index: rowIndex + 1 })}
        onClick={(event) => {
          shiftKeyRef.current = event.shiftKey;
        }}
        onCheckedChange={(checked) => {
          const shiftKey = shiftKeyRef.current;
          shiftKeyRef.current = false;
          onToggleSelect(checked === true, { shiftKey });
        }}
        className={`absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 before:absolute before:-inset-1.5 before:content-[''] ${
          showCheckboxAlways
            ? "opacity-100"
            : "opacity-0 transition-opacity group-hover/row:opacity-100 group-focus-within/row:opacity-100 focus-visible:opacity-100"
        }`}
      />
    </div>
  );
}

export function TableRowDetailTrigger({ onOpenDetail }: { onOpenDetail: () => void }) {
  const { t } = useTranslation();

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          data-row-detail-trigger=""
          aria-label={t("structuredTable.detail.open")}
          onClick={(event) => {
            event.stopPropagation();
            onOpenDetail();
          }}
          className="pointer-events-none absolute right-1.5 top-[7px] z-[2] size-6 rounded border border-[var(--workspace-divider)] bg-card/95 text-slate-500 opacity-0 shadow-xs transition-opacity hover:bg-workspace-selection hover:text-slate-900 group-hover/row:pointer-events-auto group-hover/row:opacity-100 group-focus-within/row:pointer-events-auto group-focus-within/row:opacity-100 focus-visible:pointer-events-auto focus-visible:opacity-100"
        >
          <PanelRightOpen className="size-3.5" aria-hidden="true" />
        </Button>
      </TooltipTrigger>
      <TooltipContent>{t("structuredTable.detail.open")}</TooltipContent>
    </Tooltip>
  );
}

export function TableRowContextMenu({
  disabled,
  children,
  ...actions
}: TableRowActionHandlers & {
  disabled?: boolean;
  children: ReactElement;
}) {
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild disabled={disabled}>
        {children}
      </ContextMenuTrigger>
      <ContextMenuContent className="w-44">
        <TableRowMenuItems mode="context" {...actions} />
      </ContextMenuContent>
    </ContextMenu>
  );
}

export function TableRowActionsCell(actions: TableRowActionHandlers) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [tooltipOpen, setTooltipOpen] = useState(false);

  return (
    <div className="flex h-8 items-center justify-center">
      <DropdownMenu open={open} onOpenChange={setOpen}>
        <Tooltip open={!open && tooltipOpen} onOpenChange={setTooltipOpen}>
          <TooltipTrigger asChild>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className={`size-7 text-slate-400 hover:text-slate-900 ${open ? "opacity-100" : ROW_REVEAL_CLASS}`}
                aria-label={t("structuredTable.rowMenu.more")}
              >
                <MoreHorizontal className="size-4" aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
          </TooltipTrigger>
          <TooltipContent>{t("structuredTable.rowMenu.more")}</TooltipContent>
        </Tooltip>
        <DropdownMenuContent align="end" className="w-44">
          <TableRowMenuItems mode="dropdown" {...actions} />
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
