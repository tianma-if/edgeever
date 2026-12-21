import { Fragment, useRef, type ReactElement } from "react";
import { useTranslation } from "react-i18next";
import {
  ArrowLeft, ArrowRight, ArrowLeftToLine, ArrowRightToLine, ArrowDownAZ, ArrowUpZA,
  Copy, EyeOff, Filter, MoveHorizontal, Pin, PinOff, RotateCcw, Trash2, X,
} from "lucide-react";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from "./ui/context-menu";

export const columnActions = {
  copy: Copy, insertLeft: ArrowLeftToLine, insertRight: ArrowRightToLine, left: ArrowLeft, right: ArrowRight,
  fit: MoveHorizontal, reset: RotateCcw, hide: EyeOff, freeze: Pin, unfreeze: PinOff,
  asc: ArrowDownAZ, desc: ArrowUpZA, unsort: X, filter: Filter, remove: Trash2,
};
export type ColumnAction = keyof typeof columnActions;

export function TableColumnMenu({ name, disabled, run, children, readOnly }: {
  name: string;
  disabled: Partial<Record<ColumnAction, boolean>>;
  run: (action: ColumnAction, anchor: DOMRect) => void;
  children: ReactElement;
  readOnly: boolean;
}) {
  const { t } = useTranslation();
  const pendingInsert = useRef<{ action: ColumnAction; anchor: DOMRect } | null>(null);
  if (readOnly) return children;
  return <ContextMenu>
    <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
    <ContextMenuContent onCloseAutoFocus={event => {
      // Transfer focus only after the context menu has released its focus trap.
      const pending = pendingInsert.current;
      if (!pending) return;
      event.preventDefault();
      pendingInsert.current = null;
      run(pending.action, pending.anchor);
    }} className="max-h-[var(--radix-context-menu-content-available-height)] w-52 overflow-y-auto">
      {(Object.keys(columnActions) as ColumnAction[]).map(action => {
        const Icon = columnActions[action];
        return <Fragment key={action}>
          {["insertLeft", "fit", "asc", "remove"].includes(action) && <ContextMenuSeparator />}
          <ContextMenuItem disabled={disabled[action]} onSelect={event => {
            const anchor = (event.currentTarget as HTMLElement).getBoundingClientRect();
            if (action === "insertLeft" || action === "insertRight") pendingInsert.current = { action, anchor };
            else run(action, anchor);
          }}
            className={action === "remove" ? "gap-2 text-destructive focus:text-destructive" : "gap-2"}>
            <Icon className="size-4 shrink-0" />
            <span className="truncate">{t(`structuredTable.columnMenu.${action}`, { name })}</span>
          </ContextMenuItem>
        </Fragment>;
      })}
    </ContextMenuContent>
  </ContextMenu>;
}
