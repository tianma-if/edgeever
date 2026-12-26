import { Fragment } from "react";
import { createPortal } from "react-dom";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { MemoContextMenuState } from "@/lib/app-helpers";
import { cn } from "@/lib/utils";
import { IconTooltip } from "../editor/EditorPaneChrome";
import { MemoNotebookSites } from "../MemoNotebookSites";
import type { MemoActionGroup } from "./memo-action-groups";

export type MemoListContextMenuProps = {
  memoContextMenu: MemoContextMenuState | null;
  groups: MemoActionGroup[];
  onClose: () => void;
};

export function MemoListContextMenu({
  memoContextMenu,
  groups,
  onClose,
}: MemoListContextMenuProps) {
  if (!memoContextMenu || typeof document === "undefined") {
    return null;
  }

  return createPortal(
    <div
      style={{
        position: "fixed",
        left: memoContextMenu.x,
        top: memoContextMenu.y,
        zIndex: 100,
      }}
    >
      <DropdownMenu modal={false} open={true} onOpenChange={(open) => { if (!open) onClose(); }}>
        <DropdownMenuTrigger asChild>
          <span className="block h-0 w-0" />
        </DropdownMenuTrigger>
        <DropdownMenuContent
          // A side anchor lets Radix shift the full menu vertically using
          // its measured height, even when neither side of the click fits.
          side="right"
          sideOffset={0}
          align="start"
          sticky="always"
          collisionPadding={12}
          onCloseAutoFocus={(event) => event.preventDefault()}
          className="max-h-[min(calc(100dvh-1.5rem),var(--radix-dropdown-menu-content-available-height))] w-56 max-w-[calc(100vw-1.5rem)] overflow-y-auto rounded-md border border-slate-200 bg-card py-1 shadow-md duration-0 data-[state=closed]:animate-none data-[state=open]:animate-none"
          data-memo-actions-menu
        >
          {groups.map((group, groupIndex) => (
            <Fragment key={group.id}>
              {groupIndex > 0 ? <DropdownMenuSeparator className="my-1 h-px bg-slate-100" /> : null}
              {group.items.map((item) => (
                <Fragment key={item.id}>
                  {item.submenu ? (
                    <DropdownMenuSub>
                      <DropdownMenuSubTrigger
                        className="flex h-9 w-full cursor-pointer items-center gap-2 px-3 text-left text-xs text-slate-700 outline-none hover:bg-slate-50"
                        disabled={item.disabled}
                      >
                        {item.icon}
                        <span className="min-w-0 flex-1 truncate">{item.label}</span>
                      </DropdownMenuSubTrigger>
                      <DropdownMenuSubContent
                        collisionPadding={12}
                        sticky="always"
                        className="max-h-[min(16rem,var(--radix-dropdown-menu-content-available-height))] w-56 overflow-y-auto"
                      >
                        {item.submenu.items.map((submenuItem) => (
                          <DropdownMenuItem
                            key={submenuItem.id}
                            className={cn(
                              "flex h-9 items-center gap-2 px-3 text-xs",
                              submenuItem.selected ? "font-semibold text-slate-950" : "text-slate-700",
                            )}
                            style={submenuItem.depth ? { paddingLeft: `${12 + submenuItem.depth * 14}px` } : undefined}
                            disabled={submenuItem.disabled}
                            onSelect={() => {
                              submenuItem.onSelect();
                              onClose();
                            }}
                          >
                            {submenuItem.icon}
                            <span className="min-w-0 flex-1 truncate">{submenuItem.label}</span>
                          </DropdownMenuItem>
                        ))}
                      </DropdownMenuSubContent>
                    </DropdownMenuSub>
                  ) : item.id === "share" && item.notebookSitesMemoId ? (
                    <DropdownMenuSub>
                      <DropdownMenuSubTrigger
                        className="flex h-9 w-full cursor-pointer items-center gap-2 px-3 text-left text-xs text-slate-700 outline-none hover:bg-slate-50"
                        disabled={item.disabled}
                      >
                        {item.icon}
                        <span className="min-w-0 flex-1 truncate">{item.label}</span>
                      </DropdownMenuSubTrigger>
                      <DropdownMenuSubContent
                        collisionPadding={12}
                        sticky="always"
                        className="max-h-[min(16rem,var(--radix-dropdown-menu-content-available-height))] w-56 overflow-y-auto"
                      >
                        <DropdownMenuItem
                          onSelect={() => {
                            item.onSelect?.();
                            onClose();
                          }}
                        >
                          {item.icon}
                          <span>{item.label}</span>
                        </DropdownMenuItem>
                        <MemoNotebookSites
                          key={`${item.notebookSitesMemoId}-sites`}
                          memoId={item.notebookSitesMemoId}
                          presentation="menu"
                        />
                      </DropdownMenuSubContent>
                    </DropdownMenuSub>
                  ) : (() => {
                    const menuItem = (
                      <DropdownMenuItem
                        className={cn(
                          "flex h-9 w-full cursor-pointer items-center gap-2 px-3 text-left text-xs outline-none",
                          item.danger ? "text-rose-700 hover:bg-rose-50" : "text-slate-700 hover:bg-slate-50",
                        )}
                        disabled={item.disabled}
                        onSelect={() => {
                          item.onSelect?.();
                          onClose();
                        }}
                      >
                        {item.icon}
                        {item.label}
                      </DropdownMenuItem>
                    );
                    return item.tooltip ? (
                      <IconTooltip
                        side="right"
                        contentClassName="z-[110] max-w-xs whitespace-normal"
                        label={item.tooltip}
                      >
                        {menuItem}
                      </IconTooltip>
                    ) : menuItem;
                  })()}
                </Fragment>
              ))}
            </Fragment>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>,
    document.body,
  );
}
