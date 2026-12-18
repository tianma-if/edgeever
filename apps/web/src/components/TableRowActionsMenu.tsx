import {
  ArrowDownToLine,
  ArrowUpToLine,
  Copy,
  Expand,
  GripVertical,
  History,
  MoreHorizontal,
  Trash2,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "./ui/button";
import { Checkbox } from "./ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "./ui/tooltip";

export function TableRowLeadCell({
  rowIndex,
  selected,
  readOnly,
  draggable,
  onToggleSelect,
  onDragStart,
  onDragEnd,
}: {
  rowIndex: number;
  selected: boolean;
  readOnly: boolean;
  draggable: boolean;
  onToggleSelect: (checked: boolean) => void;
  onDragStart: () => void;
  onDragEnd: () => void;
}) {
  const { t } = useTranslation();

  return (
    <div className="flex h-8 items-center justify-center gap-1">
      {!readOnly && draggable && (
        <span
          draggable
          onDragStart={(event) => {
            event.dataTransfer.effectAllowed = "move";
            onDragStart();
          }}
          onDragEnd={onDragEnd}
          aria-label={t("structuredTable.rowMenu.dragReorder")}
          className="inline-flex size-5 cursor-grab items-center justify-center rounded text-muted-foreground/60 opacity-0 transition-opacity hover:text-foreground group-hover/row:opacity-100 active:cursor-grabbing"
        >
          <GripVertical className="size-3.5" aria-hidden="true" />
        </span>
      )}
      {!readOnly ? (
        <Checkbox
          checked={selected}
          aria-label={t("structuredTable.batch.selectRow", { index: rowIndex + 1 })}
          onCheckedChange={(checked) => onToggleSelect(checked === true)}
          className={selected ? "opacity-100" : "opacity-60 transition-opacity group-hover/row:opacity-100 focus-visible:opacity-100"}
        />
      ) : (
        <span className="text-[11px] tabular-nums text-muted-foreground">{rowIndex + 1}</span>
      )}
    </div>
  );
}

export function TableRowActionsCell({
  readOnly,
  recordLimitReached,
  canInsertAdjacent,
  onOpenDetail,
  onInsertAbove,
  onInsertBelow,
  onDuplicate,
  onActivity,
  onDelete,
}: {
  readOnly: boolean;
  recordLimitReached: boolean;
  canInsertAdjacent: boolean;
  onOpenDetail: () => void;
  onInsertAbove: () => void;
  onInsertBelow: () => void;
  onDuplicate: () => void;
  onActivity: () => void;
  onDelete: () => void;
}) {
  const { t } = useTranslation();

  return (
    <div className="flex items-center gap-0.5">
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-7 text-muted-foreground hover:text-foreground"
            aria-label={t("structuredTable.detail.open")}
            onClick={onOpenDetail}
          >
            <Expand className="size-3.5" />
          </Button>
        </TooltipTrigger>
        <TooltipContent>{t("structuredTable.detail.open")}</TooltipContent>
      </Tooltip>
      <DropdownMenu>
        <Tooltip>
          <TooltipTrigger asChild>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-7 text-muted-foreground hover:text-foreground"
                aria-label={t("structuredTable.rowMenu.more")}
              >
                <MoreHorizontal className="size-4" />
              </Button>
            </DropdownMenuTrigger>
          </TooltipTrigger>
          <TooltipContent>{t("structuredTable.rowMenu.more")}</TooltipContent>
        </Tooltip>
        <DropdownMenuContent align="end" className="w-44">
          <DropdownMenuItem onSelect={onOpenDetail} className="gap-2">
            <Expand className="size-3.5" />
            {t("structuredTable.detail.open")}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={onActivity} className="gap-2">
            <History className="size-3.5" />
            {t("calculations.activity")}
          </DropdownMenuItem>
          {!readOnly && (
            <>
              <DropdownMenuSeparator />
              {canInsertAdjacent && (
                <>
                  <DropdownMenuItem disabled={recordLimitReached} onSelect={onInsertAbove} className="gap-2">
                    <ArrowUpToLine className="size-3.5" />
                    {t("structuredTable.rowMenu.insertAbove")}
                  </DropdownMenuItem>
                  <DropdownMenuItem disabled={recordLimitReached} onSelect={onInsertBelow} className="gap-2">
                    <ArrowDownToLine className="size-3.5" />
                    {t("structuredTable.rowMenu.insertBelow")}
                  </DropdownMenuItem>
                </>
              )}
              <DropdownMenuItem disabled={recordLimitReached} onSelect={onDuplicate} className="gap-2">
                <Copy className="size-3.5" />
                {t("structuredTable.detail.duplicateRecord")}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={onDelete} className="gap-2 text-destructive focus:text-destructive">
                <Trash2 className="size-3.5" />
                {t("structuredTable.deleteRecord")}
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
