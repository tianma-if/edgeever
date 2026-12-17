import { Fragment, type ReactElement } from "react";
import { useTranslation } from "react-i18next";
import {
  ArrowLeft, ArrowRight, ArrowLeftToLine, ArrowRightToLine, ArrowDownAZ, ArrowUpZA,
  Copy, EyeOff, Filter, MoveHorizontal, Pin, PinOff, RotateCcw, Trash2, X,
} from "lucide-react";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from "./ui/context-menu";

const actions = {
  copy: Copy, insertLeft: ArrowLeftToLine, insertRight: ArrowRightToLine, left: ArrowLeft, right: ArrowRight,
  fit: MoveHorizontal, reset: RotateCcw, hide: EyeOff, freeze: Pin, unfreeze: PinOff,
  asc: ArrowDownAZ, desc: ArrowUpZA, unsort: X, filter: Filter, remove: Trash2,
};
export type ColumnAction = keyof typeof actions;

export function TableColumnMenu({ name, disabled, run, children, readOnly }: {
  name: string;
  disabled: Partial<Record<ColumnAction, boolean>>;
  run: (action: ColumnAction) => void;
  children: ReactElement;
  readOnly: boolean;
}) {
  const { t } = useTranslation();
  if (readOnly) return children;
  return <ContextMenu>
    <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
    <ContextMenuContent className="max-h-[var(--radix-context-menu-content-available-height)] w-52 overflow-y-auto">
      {(Object.keys(actions) as ColumnAction[]).map(action => {
        const Icon = actions[action];
        return <Fragment key={action}>
          {["insertLeft", "fit", "asc", "remove"].includes(action) && <ContextMenuSeparator />}
          <ContextMenuItem disabled={disabled[action]} onSelect={() => run(action)}
            className={action === "remove" ? "gap-2 text-destructive focus:text-destructive" : "gap-2"}>
            <Icon className="size-4 shrink-0" />
            <span className="truncate">{t(`structuredTable.columnMenu.${action}`, { name })}</span>
          </ContextMenuItem>
        </Fragment>;
      })}
    </ContextMenuContent>
  </ContextMenu>;
}
