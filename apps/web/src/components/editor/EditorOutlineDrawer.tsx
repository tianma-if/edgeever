import { useEffect, useRef, useState, type RefObject } from "react";
import type { Editor } from "@tiptap/react";
import { ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown, ListTree } from "lucide-react";
import { useTranslation } from "react-i18next";
import { IconTooltip } from "@/components/editor/EditorPaneChrome";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerContent, DrawerHeader, DrawerTitle, DrawerTrigger } from "@/components/ui/drawer";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import type { OutlineItem, OutlineTreeItem } from "@/lib/editor-outline";
import { cn } from "@/lib/utils";
import {
  OUTLINE_INDENT,
  scrollToOutlineHeading,
  stripLeadingEmoji,
  useOutlineDocumentState,
  useOutlineScrollTracking,
} from "./useEditorOutlineState";

export type EditorOutlineDrawerProps = {
  editor: Editor | null;
  memoId: string;
  editingMemoIdRef: RefObject<string | null>;
  scrollContainer: HTMLDivElement | null;
};

export const EditorOutlineDrawer = ({
  editor,
  memoId,
  editingMemoIdRef,
  scrollContainer,
}: EditorOutlineDrawerProps) => {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const drawerNavRef = useRef<HTMLElement | null>(null);
  const pendingJumpRef = useRef<OutlineItem | null>(null);

  const {
    items,
    tree,
    collapsedPositions,
    parentPositions,
    changeCollapsedPositions,
    toggleItem,
  } = useOutlineDocumentState({ editor, memoId, editingMemoIdRef });

  const {
    activePos,
    setActivePos,
    pauseScrollTracking,
  } = useOutlineScrollTracking({
    editor,
    items,
    scrollContainer,
    fallbackToFirstOnScroll: true,
  });

  useEffect(() => {
    if (!open || activePos === null) return;
    const frameId = requestAnimationFrame(() => {
      const nav = drawerNavRef.current;
      const item = nav?.querySelector<HTMLElement>('[aria-current="location"]');
      if (!nav || !item) return;
      const navRect = nav.getBoundingClientRect();
      const itemRect = item.getBoundingClientRect();
      if (itemRect.top < navRect.top) nav.scrollTop -= navRect.top - itemRect.top;
      else if (itemRect.bottom > navRect.bottom) nav.scrollTop += itemRect.bottom - navRect.bottom;
    });
    return () => cancelAnimationFrame(frameId);
  }, [open, activePos]);

  if (items.length === 0) {
    return null;
  }

  const executePendingJump = (item: OutlineItem) => {
    if (!editor || editor.isDestroyed) return;
    pauseScrollTracking(800);
    setActivePos(item.pos);
    // Avoid grabbing focus in mobile read-only mode so the virtual keyboard stays closed.
    scrollToOutlineHeading(editor, item, { focus: editor.isEditable });
  };

  const renderItems = (treeItems: OutlineTreeItem[], depth = 0) => (
    <ol className={cn("space-y-0.5", depth > 0 && "py-0.5")}>
      {treeItems.map((item) => {
        const isActive = activePos === item.pos;
        const hasChildren = item.children.length > 0;
        const itemCollapsed = collapsedPositions.has(item.pos);
        const displayText = stripLeadingEmoji(item.text);
        const toggleLabel = t(itemCollapsed ? "editor.expandOutlineHeading" : "editor.collapseOutlineHeading", { name: item.text });

        return (
          <li key={item.pos}>
            <div
              className={cn(
                "relative flex min-h-9 items-center rounded-md pr-2 text-sm leading-5 transition-colors duration-150",
                isActive
                  ? "bg-slate-100 text-slate-950"
                  : "text-slate-700 hover:bg-slate-50 hover:text-slate-950",
              )}
              style={{ paddingLeft: depth * OUTLINE_INDENT }}
            >
              {hasChildren ? (
                <button
                  type="button"
                  className="flex h-8 w-7 shrink-0 items-center justify-center rounded text-slate-400 transition-colors hover:bg-slate-200/70 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/20"
                  onClick={() => toggleItem(item.pos)}
                  aria-label={toggleLabel}
                  aria-expanded={!itemCollapsed}
                >
                  {itemCollapsed ? (
                    <ChevronRight className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <ChevronDown className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              ) : (
                <span className="h-8 w-7 shrink-0" aria-hidden="true" />
              )}

              <button
                type="button"
                className="min-w-0 flex-1 py-1.5 text-left font-medium wrap-anywhere focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/20"
                onClick={() => {
                  pendingJumpRef.current = item;
                  setOpen(false);
                }}
                aria-current={isActive ? "location" : undefined}
              >
                {displayText}
              </button>
            </div>

            {hasChildren && !itemCollapsed && (
              <div className="relative">
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-0 border-l border-slate-200/90"
                  style={{ left: `calc(${depth * OUTLINE_INDENT}px + 0.875rem)` }}
                />
                {renderItems(item.children, depth + 1)}
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );

  return (
    <Drawer open={open} onOpenChange={setOpen} shouldScaleBackground={false}>
      <IconTooltip label={t("editor.outline")}>
        <DrawerTrigger asChild>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="h-8 w-8 text-slate-500 hover:text-slate-950"
            aria-label={t("editor.outline")}
            data-editor-outline-trigger="drawer"
          >
            <ListTree className="h-4 w-4" aria-hidden="true" />
          </Button>
        </DrawerTrigger>
      </IconTooltip>
      <DrawerContent
        data-editor-outline="drawer"
        onCloseAutoFocus={(event) => {
          const target = pendingJumpRef.current;
          pendingJumpRef.current = null;
          if (!target) return;
          event.preventDefault();
          // Mobile Safari restores the pre-drawer scroll position on close.
          requestAnimationFrame(() => executePendingJump(target));
        }}
      >
        <DrawerHeader className="flex flex-row items-center justify-between gap-2 pb-2 text-left">
          <DrawerTitle>{t("editor.outline")}</DrawerTitle>
          {parentPositions.length > 0 ? (
            <TooltipProvider delayDuration={350} skipDelayDuration={100}>
              <div className="flex shrink-0 items-center gap-0.5">
                {([
                  ["editor.collapseAllOutline", ChevronsDownUp, true],
                  ["editor.expandAllOutline", ChevronsUpDown, false],
                ] as const).map(([label, Icon, collapseAll]) => (
                  <Tooltip key={label}>
                    <TooltipTrigger asChild>
                      <button
                        type="button"
                        className="flex h-8 w-8 items-center justify-center rounded text-slate-500 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/20 disabled:opacity-40"
                        aria-label={t(label)}
                        disabled={collapseAll ? parentPositions.every((pos) => collapsedPositions.has(pos)) : collapsedPositions.size === 0}
                        onClick={() => changeCollapsedPositions(new Set(collapseAll ? parentPositions : []))}
                      >
                        <Icon className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </TooltipTrigger>
                    <TooltipContent>{t(label)}</TooltipContent>
                  </Tooltip>
                ))}
              </div>
            </TooltipProvider>
          ) : null}
        </DrawerHeader>
        <nav
          ref={drawerNavRef}
          className="max-h-[65dvh] overflow-y-auto px-4 pb-6 select-none"
          aria-label={t("editor.outline")}
        >
          {renderItems(tree)}
        </nav>
      </DrawerContent>
    </Drawer>
  );
};
