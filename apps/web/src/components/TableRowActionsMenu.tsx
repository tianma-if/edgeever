import { useState, type ReactElement } from "react";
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
  readOnly,
  draggable,
  onToggleSelect,
  onOpenDetail,
  onDragStart,
  onDragEnd,
}: {
  rowIndex: number;
  selected: boolean;
  readOnly: boolean;
  draggable: boolean;
  onToggleSelect: (checked: boolean) => void;
  onOpenDetail: () => void;
  onDragStart: () => void;
  onDragEnd: () => void;
}) {
  const { t } = useTranslation();

  return (
    <div className="grid h-8 grid-cols-[24px_24px_24px] items-center justify-center justify-items-center">
      {!readOnly && draggable ? (
        <span
          draggable
          onDragStart={(event) => {
            event.dataTransfer.effectAllowed = "move";
            onDragStart();
          }}
          onDragEnd={onDragEnd}
          aria-label={t("structuredTable.rowMenu.dragReorder")}
          className="inline-flex size-6 cursor-grab items-center justify-center rounded text-muted-foreground/60 opacity-45 transition-opacity hover:text-foreground group-hover/row:opacity-100 group-focus-within/row:opacity-100 active:cursor-grabbing"
        >
          <GripVertical className="size-3.5" aria-hidden="true" />
        </span>
      ) : (
        <span aria-hidden="true" />
      )}
      {!readOnly ? (
        <Checkbox
          checked={selected}
          aria-label={t("structuredTable.batch.selectRow", { index: rowIndex + 1 })}
          onCheckedChange={(checked) => onToggleSelect(checked === true)}
          className={
            selected
              ? "opacity-100"
              : "opacity-85 transition-opacity group-hover/row:opacity-100 group-focus-within/row:opacity-100 focus-visible:opacity-100"
          }
        />
      ) : (
        <span className="text-[11px] tabular-nums text-muted-foreground">{rowIndex + 1}</span>
      )}
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className={`size-6 text-muted-foreground hover:text-foreground ${ROW_REVEAL_CLASS}`}
            aria-label={t("structuredTable.detail.open")}
            onClick={onOpenDetail}
          >
            <PanelRightOpen className="size-3.5" aria-hidden="true" />
          </Button>
        </TooltipTrigger>
        <TooltipContent>{t("structuredTable.detail.open")}</TooltipContent>
      </Tooltip>
    </div>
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
                className={`size-7 text-muted-foreground hover:text-foreground ${open ? "opacity-100" : ROW_REVEAL_CLASS}`}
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
