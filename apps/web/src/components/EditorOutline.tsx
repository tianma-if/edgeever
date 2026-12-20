import { useEffect, useMemo, useRef, type Ref, type RefObject } from "react";
import { createPortal } from "react-dom";
import type { Editor } from "@tiptap/react";
import { ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown, Pin } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { buildOutlineRailBars, normalizeWheelDelta, type OutlineItem, type OutlineTreeItem } from "@/lib/editor-outline";
import { cn } from "@/lib/utils";
import { EDITOR_OUTLINE_WIDTH } from "@/lib/workspace-ui";
import {
  OUTLINE_INDENT,
  scrollToOutlineHeading,
  stripLeadingEmoji,
  useOutlineDocumentState,
  useOutlineScrollTracking,
} from "@/components/editor/useEditorOutlineState";
import { useOutlineHoverPreview } from "@/components/editor/useOutlineHoverPreview";

export { EditorOutlineDrawer } from "@/components/editor/EditorOutlineDrawer";

type EditorOutlineProps = {
  editor: Editor | null;
  memoId: string;
  editingMemoIdRef: RefObject<string | null>;
  scrollContainer: HTMLDivElement | null;
  // Non-scrolling slot at the editor pane's top-right. The collapsed rail and
  // hover popover portal here so they stay put while the note scrolls.
  collapsedAnchor: HTMLElement | null;
  collapsed: boolean;
  shortcutLabel: string;
  onCollapsedChange: (collapsed: boolean) => void;
  contentRef?: Ref<HTMLElement>;
};

const RAIL_BAR_WIDTH_CLASSES = ["w-4", "w-3", "w-2"] as const;

export const EditorOutline = ({ editor, memoId, editingMemoIdRef, scrollContainer, collapsedAnchor, collapsed, shortcutLabel, onCollapsedChange, contentRef }: EditorOutlineProps) => {
  const { t } = useTranslation();
  const outlineRef = useRef<HTMLElement>(null);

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
    trackSelection: true,
  });

  const {
    hoverPreviewOpen,
    popoverMounted,
    popoverVisible,
    railFocused,
    setRailFocused,
    popoverRef,
    railRef,
    previewNavRef,
    clearPendingOpenGuard,
    closeHoverPreview,
    scheduleHoverOpen,
    scheduleHoverClose,
    handleRailPointerLeave,
  } = useOutlineHoverPreview({
    collapsed,
    hasItems: items.length > 0,
  });

  const railBars = useMemo(() => buildOutlineRailBars(tree, activePos), [tree, activePos]);

  useEffect(() => {
    if (activePos === null || (collapsed && !hoverPreviewOpen)) return;
    const outline = collapsed ? previewNavRef.current : outlineRef.current;
    const item = outline?.querySelector<HTMLElement>('[aria-current="location"]');
    if (!outline || !item) return;

    const outlineRect = outline.getBoundingClientRect();
    const itemRect = item.getBoundingClientRect();
    if (itemRect.top < outlineRect.top) outline.scrollTop -= outlineRect.top - itemRect.top;
    else if (itemRect.bottom > outlineRect.bottom) outline.scrollTop += itemRect.bottom - outlineRect.bottom;
  }, [activePos, collapsed, hoverPreviewOpen, items, previewNavRef]);

  const jumpToHeading = (item: OutlineItem) => {
    if (!editor || editor.isDestroyed) {
      return;
    }

    // Keep the clicked heading active while smooth scrolling. Without this
    // guard, intermediate scroll positions can briefly reactivate an earlier
    // heading and make two rows appear selected (active + hovered).
    pauseScrollTracking(800);
    setActivePos(item.pos);
    scrollToOutlineHeading(editor, item, { focus: true });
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
                "relative group flex min-h-8 items-center rounded-[6px] pr-2 text-[12px] leading-5 transition-colors duration-150",
                isActive
                  ? "bg-slate-100 text-slate-900"
                  : "text-slate-700 hover:bg-slate-50/70 hover:text-slate-900"
              )}
              style={{ paddingLeft: depth * OUTLINE_INDENT }}
            >
              {hasChildren ? (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      className="flex h-7 w-6 shrink-0 items-center justify-center rounded text-slate-400 transition-colors hover:bg-slate-200/70 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/20"
                      onClick={() => toggleItem(item.pos)}
                      aria-label={toggleLabel}
                      aria-expanded={!itemCollapsed}
                    >
                      {itemCollapsed ? (
                        <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="top">{toggleLabel}</TooltipContent>
                </Tooltip>
              ) : (
                <span className="h-7 w-6 shrink-0" aria-hidden="true" />
              )}

              <button
                type="button"
                className="min-w-0 flex-1 truncate py-1 text-left font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/20"
                onClick={() => jumpToHeading(item)}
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
                  style={{ left: `calc(${depth * OUTLINE_INDENT}px + 0.75rem)` }}
                />
                {renderItems(item.children, depth + 1)}
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );

  if (items.length === 0) {
    return null;
  }

  const outlineToggleLabel = `${t(collapsed ? "editor.showOutline" : "editor.hideOutline")} (${shortcutLabel})`;

  const handlePinOutline = () => {
    closeHoverPreview({ immediate: true });
    onCollapsedChange(false);
  };

  const renderBulkFoldControls = () => (
    parentPositions.length > 0 ? (
      <div className="flex shrink-0 items-center gap-0.5">
        {([
          ["editor.collapseAllOutline", ChevronsDownUp, true],
          ["editor.expandAllOutline", ChevronsUpDown, false],
        ] as const).map(([label, Icon, collapseAll]) => (
          <Tooltip key={label}>
            <TooltipTrigger asChild>
              <button
                type="button"
                className="flex h-7 w-7 items-center justify-center rounded text-slate-500 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/20 disabled:opacity-40"
                aria-label={t(label)}
                disabled={collapseAll ? parentPositions.every((pos) => collapsedPositions.has(pos)) : collapsedPositions.size === 0}
                onClick={() => changeCollapsedPositions(new Set(collapseAll ? parentPositions : []))}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </TooltipTrigger>
            <TooltipContent>{t(label)}</TooltipContent>
          </Tooltip>
        ))}
      </div>
    ) : null
  );

  const outline = (
    <TooltipProvider delayDuration={350} skipDelayDuration={100}>
      {collapsed ? (
        <aside
          className="pointer-events-none relative flex h-full max-h-full select-none flex-col items-end before:min-h-0 before:flex-1 before:content-[''] after:min-h-0 after:flex-[2.5] after:content-['']"
          aria-label={t("editor.outline")}
          data-editor-outline="collapsed"
          data-editor-outline-preview={hoverPreviewOpen ? "open" : "closed"}
        >
          <Tooltip open={railFocused && !hoverPreviewOpen}>
            <TooltipTrigger asChild>
              <button
                ref={railRef}
                type="button"
                className={cn(
                  "group flex max-h-full min-h-48 flex-col items-end justify-center gap-3 overflow-hidden rounded-xl py-4 pl-0.5 pr-2.5 transition-[opacity,transform] duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/20 motion-reduce:transition-none",
                  popoverVisible
                    ? "pointer-events-none translate-x-1 opacity-0"
                    : "pointer-events-auto translate-x-0 opacity-100"
                )}
                onPointerEnter={(event) => {
                  clearPendingOpenGuard();
                  scheduleHoverOpen(event.pointerType);
                }}
                onPointerMove={(event) => {
                  clearPendingOpenGuard();
                  scheduleHoverOpen(event.pointerType);
                }}
                onPointerLeave={handleRailPointerLeave}
                onFocus={(event) => setRailFocused(event.currentTarget.matches(":focus-visible"))}
                onBlur={() => setRailFocused(false)}
                onWheel={(event) => {
                  if (!scrollContainer || popoverVisible) return;
                  const deltaY = normalizeWheelDelta(event.deltaY, event.deltaMode, scrollContainer.clientHeight);
                  const deltaX = normalizeWheelDelta(event.deltaX, event.deltaMode, scrollContainer.clientWidth);
                  if (deltaY !== 0) scrollContainer.scrollTop += deltaY;
                  if (deltaX !== 0) scrollContainer.scrollLeft += deltaX;
                }}
                onClick={handlePinOutline}
                aria-expanded={false}
                aria-hidden={popoverVisible || undefined}
                tabIndex={popoverVisible ? -1 : undefined}
                aria-label={outlineToggleLabel}
                data-editor-outline-rail=""
              >
                {railBars.map((bar) => (
                  <span
                    key={bar.key}
                    aria-hidden="true"
                    data-active={bar.active ? "true" : undefined}
                    className={cn(
                      "block h-[2px] shrink-0 rounded-full transition-[background-color,transform] duration-150",
                      RAIL_BAR_WIDTH_CLASSES[bar.depth] ?? "w-2",
                      bar.active
                        ? "bg-slate-900"
                        : "bg-slate-300/85 group-hover:bg-slate-400"
                    )}
                  />
                ))}
              </button>
            </TooltipTrigger>
            <TooltipContent side="left">{outlineToggleLabel}</TooltipContent>
          </Tooltip>

          {popoverMounted && (
            <div className="pointer-events-none absolute inset-y-0 right-3 flex flex-col items-end before:min-h-0 before:flex-1 before:content-[''] after:min-h-0 after:flex-[2.5] after:content-['']">
              <div
                ref={popoverRef}
                className={cn(
                  "flex min-h-0 max-h-full flex-col overflow-hidden rounded-xl border border-border/90 bg-popover/95 p-3 shadow-[0_12px_36px_rgba(15,23,42,0.14),0_2px_8px_rgba(15,23,42,0.06)] backdrop-blur-md",
                  "origin-right transition-[opacity,transform] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-[opacity,transform] motion-reduce:transition-none motion-reduce:transform-none",
                  popoverVisible
                    ? "pointer-events-auto translate-x-0 scale-100 opacity-100"
                    : "pointer-events-none translate-x-2.5 scale-[0.97] opacity-0",
                )}
                style={{ width: EDITOR_OUTLINE_WIDTH }}
                data-editor-outline-popover=""
                data-state={popoverVisible ? "open" : "closed"}
                onPointerEnter={(event) => scheduleHoverOpen(event.pointerType)}
                onPointerMove={(event) => scheduleHoverOpen(event.pointerType)}
                onPointerLeave={(event) => scheduleHoverClose(event.pointerType)}
              >
                <div className="mb-2 flex items-center justify-between gap-2 px-1">
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <button
                        type="button"
                        className="group flex items-center gap-1.5 rounded-sm text-left text-xs font-bold uppercase tracking-wider text-slate-500 transition-colors hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/20"
                        onClick={handlePinOutline}
                        aria-expanded={false}
                        aria-label={outlineToggleLabel}
                      >
                        <span>{t("editor.outline")}</span>
                        <Pin className="h-3 w-3 text-slate-400 transition-colors group-hover:text-slate-600" aria-hidden="true" />
                      </button>
                    </TooltipTrigger>
                    <TooltipContent side="left">{outlineToggleLabel}</TooltipContent>
                  </Tooltip>
                  {renderBulkFoldControls()}
                </div>

                <nav
                  ref={previewNavRef}
                  className="min-h-0 flex-1 overflow-y-auto pr-1"
                  aria-label={t("editor.outline")}
                >
                  {renderItems(tree)}
                </nav>
              </div>
            </div>
          )}
        </aside>
      ) : (
        <aside
          ref={outlineRef}
          className="sticky top-6 h-fit max-h-[calc(100vh-8rem)] shrink-0 select-none overflow-x-hidden overflow-y-auto pt-2 pb-16"
          style={{ width: EDITOR_OUTLINE_WIDTH }}
          aria-label={t("editor.outline")}
          data-editor-outline="expanded"
        >
          <div className="mb-3 flex justify-between px-1">
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  className="group flex items-center gap-1.5 rounded-sm text-left text-xs font-bold uppercase tracking-wider text-slate-500 transition-colors hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/20"
                  onClick={() => onCollapsedChange(true)}
                  aria-expanded={true}
                  aria-label={outlineToggleLabel}
                >
                  <span>{t("editor.outline")}</span>
                  <ChevronDown className="h-3 w-3 text-slate-400 transition-transform duration-200 group-hover:text-slate-600" aria-hidden="true" />
                </button>
              </TooltipTrigger>
              <TooltipContent side="left">{outlineToggleLabel}</TooltipContent>
            </Tooltip>
            {renderBulkFoldControls()}
          </div>

          <nav ref={contentRef} className="pr-2" aria-label={t("editor.outline")}>
            {renderItems(tree)}
          </nav>
        </aside>
      )}
    </TooltipProvider>
  );

  // Absolute inside the note scroller is tied to the document top, so the
  // button scrolls away. The anchor sits on the pane and does not scroll.
  if (collapsed) {
    return collapsedAnchor ? createPortal(outline, collapsedAnchor) : null;
  }

  return outline;
};
