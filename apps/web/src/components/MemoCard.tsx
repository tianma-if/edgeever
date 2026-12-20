import { gridCell } from "./TableGrid";
import { noteKind } from "@/lib/web-categories";
import { useRef, useState, useEffect, type DragEvent, type MouseEvent, type PointerEvent as ReactPointerEvent, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import { Component, GitFork, Image as ImageIcon, PenTool, PieChart, Table2, Workflow, Star, Check, MoreHorizontal, RotateCcw, Trash2 } from "lucide-react";
import { getMemoDisplayTitle, getMemoDisplayTitleWithCreatedAt, getMemoListTimestamp, type MemoSummary } from "@edgeever/shared";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { TreeMemoIcon } from "./NotebookTreeMemos";
import { ConnectorProviderIcon, formatConnectorProviderShortName } from "@/components/settings/ConnectorProviderIcon";
import { cn } from "@/lib/utils";
import type { MemoListDensity, MemoSortMode } from "@/lib/app-helpers";
import { MEMO_DRAG_MIME, setMemoDragPreview } from "@/lib/app-helpers";

const MEMO_LONG_PRESS_DELAY_MS = 520;
const MEMO_LONG_PRESS_MOVE_TOLERANCE_PX = 14;

const isDesktopViewport = () => window.matchMedia("(min-width: 1024px)").matches;

const formatMemoPreviewDate = (value: string, locale: string, yesterdayLabel: string) => {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "";
  }

  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const memoDay = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();

  if (memoDay === today) {
    return new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit" }).format(date);
  }

  if (memoDay === today - 24 * 60 * 60 * 1000) {
    return yesterdayLabel;
  }

  return new Intl.DateTimeFormat(locale, {
    year: "numeric",
    month: "numeric",
    day: "numeric",
  }).format(date);
};

export const MemoCard = ({
  notebookPath,
  grid,
  memo,
  selected,
  checked,
  dragMemoIds,
  isLast = false,
  isTrashView,
  readOnlyShared = false,
  sharedOwnerLabel = null,
  selectionMode,
  listDensity,
  showCompactDescription,
  sortMode,
  multiSelectKeyDown,
  onOpen,
  onPrefetch,
  onRestore,
  onDelete,
  onOpenContextMenu,
  onOpenSelectionContextMenu,
  onOpenSelectionKeyboardContextMenu,
  onOpenKeyboardContextMenu,
  onToggle,
}: {
  notebookPath?: string;
  grid?: { fields: { id: string }[]; visitedAt?: number; index: number; measure: (node: HTMLTableRowElement | null) => void };
  memo: MemoSummary;
  selected: boolean;
  checked: boolean;
  dragMemoIds: string[];
  isLast?: boolean;
  isTrashView: boolean;
  readOnlyShared?: boolean;
  sharedOwnerLabel?: string | null;
  selectionMode: boolean;
  listDensity: MemoListDensity;
  showCompactDescription: boolean;
  sortMode: MemoSortMode;
  multiSelectKeyDown: boolean;
  onOpen: () => void;
  onPrefetch?: () => void;
  onRestore: () => void;
  onDelete: () => void;
  onOpenContextMenu: (event: MouseEvent<HTMLElement>) => void;
  onOpenSelectionContextMenu: (event: MouseEvent<HTMLElement>) => void;
  onOpenSelectionKeyboardContextMenu: (target: HTMLElement) => void;
  onOpenKeyboardContextMenu: (target: HTMLElement) => void;
  onToggle: (event?: MouseEvent<HTMLElement>) => void;
}) => {
  const { t, i18n } = useTranslation();
  const handledModifierPointerRef = useRef(false);
  const longPressTimerRef = useRef<number | null>(null);
  const longPressPointRef = useRef<{ x: number; y: number } | null>(null);
  const [modifierHoverActive, setModifierHoverActive] = useState(false);
  const sourceName = memo.rowSource && getMemoDisplayTitle(memo.rowSource.title, t("structuredTable.name"));
  const sourceBadge = sourceName && (
    <span className="flex max-w-[40%] items-center gap-1 text-xs font-normal text-muted-foreground"
      aria-label={t("structuredTable.linkedTableTooltip", { name: sourceName })}>
      <Table2 className="size-3 shrink-0" aria-hidden="true" />
      <span className="truncate">{sourceName}</span>
    </span>
  );
  const memoTitle = sourceName ? getMemoDisplayTitle(memo.title, t("common.untitledMemo")) : getMemoDisplayTitleWithCreatedAt(
    memo.title,
    memo.createdAt,
    t("common.untitledMemo"),
    i18n.resolvedLanguage ?? i18n.language,
  );
  const memoExcerpt = memo.excerpt.trim() || t("memoCard.emptyMemo");
  const diagramLabel = memo.diagramKind
    ? t(`diagram.${memo.diagramKind === "mind-map" ? "mindMap" : memo.diagramKind}`)
    : null;
  const tableLabel = !diagramLabel && memo.structuredTable ? t("structuredTable.name") : null;
  const DiagramIcon = memo.diagramKind === "mind-map" ? GitFork : memo.diagramKind === "architecture" ? Component : Workflow;
  const listTimestamp = getMemoListTimestamp(memo, sortMode);
  const listTimestampLabel = formatMemoPreviewDate(
    listTimestamp.value,
    i18n.resolvedLanguage ?? i18n.language,
    t("memoCard.yesterday"),
  );
  const showSelectionControl = selectionMode || checked || multiSelectKeyDown || modifierHoverActive;
  const selectionControlLabel = checked
    ? t("memoCard.unselect", { title: memoTitle })
    : t("memoCard.select", { title: memoTitle });

  const shouldToggleSelection = (event: MouseEvent<HTMLElement>) =>
    event.ctrlKey || event.metaKey || event.shiftKey;

  const clearLongPressTimer = () => {
    if (longPressTimerRef.current === null) {
      return;
    }

    window.clearTimeout(longPressTimerRef.current);
    longPressTimerRef.current = null;
  };

  const resetLongPress = () => {
    clearLongPressTimer();
    longPressPointRef.current = null;
  };

  useEffect(() => () => resetLongPress(), []);

  useEffect(() => {
    if (!modifierHoverActive) {
      return;
    }

    const handleModifierKeyUp = (event: KeyboardEvent) => {
      if (!event.ctrlKey && !event.metaKey && !event.shiftKey) {
        setModifierHoverActive(false);
      }
    };
    const handleWindowBlur = () => setModifierHoverActive(false);

    window.addEventListener("keyup", handleModifierKeyUp);
    window.addEventListener("blur", handleWindowBlur);

    return () => {
      window.removeEventListener("keyup", handleModifierKeyUp);
      window.removeEventListener("blur", handleWindowBlur);
    };
  }, [modifierHoverActive]);

  const markModifierPointerHandled = () => {
    handledModifierPointerRef.current = true;
    window.setTimeout(() => {
      handledModifierPointerRef.current = false;
    }, 450);
  };

  const handleModifierToggle = (event: MouseEvent<HTMLElement>) => {
    event.preventDefault();
    event.stopPropagation();
    markModifierPointerHandled();
    onToggle(event);
  };

  const handleLongPressSelection = () => {
    markModifierPointerHandled();

    if (typeof navigator !== "undefined" && "vibrate" in navigator) {
      navigator.vibrate(8);
    }

    onToggle();
  };

  const handleMouseDown = (event: MouseEvent<HTMLButtonElement>) => {
    if (shouldToggleSelection(event)) {
      handleModifierToggle(event);
    }
  };

  const handleMouseMove = (event: MouseEvent<HTMLButtonElement>) => {
    const modifierActive = event.ctrlKey || event.metaKey || event.shiftKey;

    setModifierHoverActive((current) => (current === modifierActive ? current : modifierActive));
  };

  const handleMouseLeave = () => {
    setModifierHoverActive(false);
  };

  const handlePointerDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.pointerType !== "touch") {
      onPrefetch?.();
      return;
    }

    if (selectionMode) {
      return;
    }

    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Some browsers may already release capture during gesture cancellation.
    }

    clearLongPressTimer();
    longPressPointRef.current = { x: event.clientX, y: event.clientY };
    longPressTimerRef.current = window.setTimeout(() => {
      longPressTimerRef.current = null;
      longPressPointRef.current = null;
      handleLongPressSelection();
    }, MEMO_LONG_PRESS_DELAY_MS);
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.pointerType !== "touch" || !longPressPointRef.current) {
      return;
    }

    const xDistance = Math.abs(event.clientX - longPressPointRef.current.x);
    const yDistance = Math.abs(event.clientY - longPressPointRef.current.y);

    if (xDistance > MEMO_LONG_PRESS_MOVE_TOLERANCE_PX || yDistance > MEMO_LONG_PRESS_MOVE_TOLERANCE_PX) {
      resetLongPress();
    }
  };

  const handlePointerEnd = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.pointerType === "touch") {
      try {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) {
          event.currentTarget.releasePointerCapture(event.pointerId);
        }
      } catch {
        // Gesture cancellation can race with pointer capture release.
      }

      resetLongPress();
    }
  };

  const handleDragStart = (event: DragEvent<HTMLElement>) => {
    if (isTrashView || readOnlyShared || !isDesktopViewport() || dragMemoIds.length === 0) {
      event.preventDefault();
      return;
    }

    const dragLabel = dragMemoIds.length > 1
      ? t("memoCard.dragMany", { count: dragMemoIds.length })
      : t("memoCard.dragOne", { title: memoTitle });

    resetLongPress();
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData(MEMO_DRAG_MIME, JSON.stringify(dragMemoIds));
    event.dataTransfer.setData("text/plain", dragLabel);
    setMemoDragPreview(event.dataTransfer, dragLabel);
  };

  const handleClick = (event: MouseEvent<HTMLButtonElement>) => {
    if (handledModifierPointerRef.current) {
      event.preventDefault();
      event.stopPropagation();
      handledModifierPointerRef.current = false;
      return;
    }

    if (!readOnlyShared && selectionMode) {
      event.preventDefault();
      event.stopPropagation();
      onToggle(event);
      return;
    }

    if (!readOnlyShared && shouldToggleSelection(event)) {
      handleModifierToggle(event);
      return;
    }

    onOpen();
  };

  const handleContextMenu = (event: MouseEvent<HTMLButtonElement>) => {
    if (readOnlyShared) return;
    if (longPressPointRef.current) {
      event.preventDefault();
      event.stopPropagation();
      resetLongPress();
      handleLongPressSelection();
      return;
    }

    if (selectionMode) {
      event.preventDefault();
      event.stopPropagation();
      onOpenSelectionContextMenu(event);
      return;
    }

    event.preventDefault();
    event.stopPropagation();

    if (handledModifierPointerRef.current) {
      return;
    }

    if (shouldToggleSelection(event)) {
      markModifierPointerHandled();
      onToggle(event);
      return;
    }

    if (isDesktopViewport()) {
      onOpenContextMenu(event);
    }
  };

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    const opensContextMenu = event.key === "ContextMenu" || (event.shiftKey && event.key === "F10");

    if (!opensContextMenu) {
      return;
    }

    if (selectionMode) {
      event.preventDefault();
      event.stopPropagation();
      onOpenSelectionKeyboardContextMenu(event.currentTarget);
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    onOpenKeyboardContextMenu(event.currentTarget);
  };

  const compact = listDensity === "compact";
  const listTime = (
    <time
      className={cn("text-xs font-normal text-slate-500", compact && "shrink-0 tabular-nums")}
      dateTime={listTimestamp.value}
    >
      {listTimestamp.field === "createdAt"
        ? t("memoCard.createdAt", { time: listTimestampLabel })
        : listTimestampLabel}
    </time>
  );
  const CompactTypeIcon = diagramLabel
    ? DiagramIcon
    : tableLabel
      ? Table2
      : memo.poster
        ? ImageIcon
        : memo.whiteboard
          ? PenTool
          : memo.infographic
            ? PieChart
            : null;
  const compactSummary = diagramLabel
    ? memo.diagramPreview
      ? t("diagram.listCounts", { nodes: memo.diagramPreview.nodeCount, edges: memo.diagramPreview.edgeCount })
      : diagramLabel
    : tableLabel
      ? memo.tablePreview
        ? t("structuredTable.listCounts", { records: memo.tablePreview.recordCount, fields: memo.tablePreview.fieldCount })
        : tableLabel
      : memo.poster
        ? t("poster.name")
        : memo.whiteboard
          ? t("whiteboard.name")
          : memo.infographic
            ? t("infographic.name")
            : memoExcerpt;
  const connectorProviders = memo.connectorProviders ?? [];
  const connectorBadges = connectorProviders.length > 0 ? (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          className="inline-flex shrink-0 items-center gap-1 rounded bg-slate-100/90 px-1 py-0.5 text-slate-600"
          aria-label={t("connectors.linkedBadge.cardTooltip", {
            providers: connectorProviders.map((id) => formatConnectorProviderShortName(id, t)).join(" / "),
          })}
        >
          {connectorProviders.slice(0, 3).map((providerId) => (
            <ConnectorProviderIcon
              key={providerId}
              providerId={providerId}
              className={compact ? "size-3" : "size-3.5"}
            />
          ))}
        </span>
      </TooltipTrigger>
      <TooltipContent>
        {t("connectors.linkedBadge.cardTooltip", {
          providers: connectorProviders.map((id) => formatConnectorProviderShortName(id, t)).join(" / "),
        })}
      </TooltipContent>
    </Tooltip>
  ) : null;
  const compactBody = (
    <>
      <div className="flex min-w-0 items-center gap-1.5 text-[13.5px] font-semibold leading-5 tracking-[-0.012em] text-slate-950">
        {memo.isPinned && <Star className="h-3.5 w-3.5 shrink-0 fill-amber-400 text-amber-500" />}
        {CompactTypeIcon && <CompactTypeIcon className="h-3.5 w-3.5 shrink-0 text-slate-500" aria-hidden="true" />}
        <span className="min-w-0 flex-1 truncate">{memoTitle}</span>
        {sourceBadge}
        {connectorBadges}
        {sharedOwnerLabel ? (
          <span className="max-w-[7rem] shrink-0 truncate rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
            {sharedOwnerLabel}
          </span>
        ) : null}
        {listTime}
      </div>
      {showCompactDescription && (
        <div className="mt-0.5 flex min-w-0 items-center gap-1.5 text-xs leading-5 text-slate-500">
          {/* The summary keeps at least half the line; long tags truncate instead. */}
          <span className="min-w-[50%] flex-1 truncate">{compactSummary}</span>
          {memo.tags.slice(0, 2).map((tag) => (
            <span key={tag} className="min-w-0 max-w-[8rem] truncate tracking-tight text-slate-400">
              #{tag}
            </span>
          ))}
        </div>
      )}
    </>
  );

  if (notebookPath !== undefined) {
    const checkbox = (
        <input type="checkbox" aria-label={selectionControlLabel} checked={checked} readOnly onClick={event => onToggle(event)}
          className={cn("ml-1 h-4 w-4 shrink-0 cursor-pointer", grid && "block", !selectionMode && "lg:opacity-0 lg:group-hover:opacity-100 lg:focus:opacity-100")} />
    );
    const actions = (
        <button type="button" data-memo-actions-trigger aria-label={t("memoCard.moreActions")} aria-haspopup="menu"
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded text-slate-500 hover:bg-workspace-selection lg:opacity-0 lg:group-hover:opacity-100 lg:focus:opacity-100"
          onClick={event => onOpenKeyboardContextMenu(event.currentTarget)}>
          <MoreHorizontal className="h-4 w-4" />
        </button>
    );
    const title = (
        <button type="button" className={grid ? "flex h-8 w-full items-center rounded-md px-2 text-left text-sm text-slate-800 hover:bg-slate-50" : "web-notes-columns flex-1 text-left"} onClick={handleClick} onKeyDown={handleKeyDown}
          onContextMenu={handleContextMenu} onPointerDown={handlePointerDown} onPointerMove={handlePointerMove}
          onPointerUp={handlePointerEnd} onPointerCancel={handlePointerEnd} onLostPointerCapture={resetLongPress}>
          <span className={cn("flex min-w-0 items-center gap-2", !grid && "text-[13px] font-medium text-slate-900")}>
            <TreeMemoIcon memo={memo} />
            <span className="truncate">{memoTitle}</span>
            {memo.isPinned && <Star className="h-3 w-3 shrink-0 fill-amber-400 text-amber-500" />}
          </span>
          {!grid && <>
          <span className="hidden truncate text-slate-500 sm:block">{notebookPath}</span>
          <span className="hidden min-w-0 flex-wrap gap-1 py-1.5 lg:flex">
            {memo.tags.map(tag => <span key={tag} className="max-w-full truncate rounded-md bg-workspace-hover px-1.5 py-0.5 text-slate-600">{tag}</span>)}
          </span>
          <time className="tabular-nums text-slate-500" dateTime={listTimestamp.value}>{listTimestampLabel}</time>
          </>}
        </button>
    );
    if (grid) {
      const cell = (id: string) => {
        switch (id) {
          case "title": return title;
          case "notebook": return notebookPath;
          case "tags": return memo.tags.join(", ");
          case "kind": return t(`webTree.${noteKind(memo)}`);
          case "pinned": return t(memo.isPinned ? "webTree.pinned" : "webTree.unpinned");
          case "excerpt": return memo.excerpt;
          case "updated":
          case "created":
          case "visited": {
            if (id === "visited" && grid.visitedAt === undefined) return null;
            const time = id === "visited" ? new Date(grid.visitedAt!).toISOString() : id === "updated" ? memo.updatedAt : memo.createdAt;
            return <time dateTime={time}>{formatMemoPreviewDate(time, i18n.resolvedLanguage ?? i18n.language, t("memoCard.yesterday"))}</time>;
          }
        }
      };
      return <tr ref={grid.measure} data-index={grid.index} data-memo-id={memo.id} draggable onDragStart={handleDragStart}
        className={cn("group hover:bg-muted/25", checked && "edgeever-workspace-selection")}>
        <td className={gridCell}>{checkbox}</td>
        {grid.fields.map(field => <td key={field.id} className={gridCell}><div className={cn("flex min-h-8 items-center", field.id !== "title" && "px-2 text-sm text-slate-800")}>{cell(field.id)}</div></td>)}
        <td className={gridCell}>{actions}</td>
      </tr>;
    }
    return (
      <article data-memo-id={memo.id} draggable onDragStart={handleDragStart}
        className={cn("group flex items-center gap-2 border-b border-[var(--workspace-divider)] text-xs hover:bg-workspace-hover", checked && "edgeever-workspace-selection")}>
        {checkbox}{title}{actions}
      </article>
    );
  }

  return (
    <article
      data-memo-id={memo.id}
      draggable={!isTrashView && !readOnlyShared}
      onDragStart={handleDragStart}
      className={cn(
        "edgeever-memo-divider group relative overflow-hidden border border-slate-100 bg-card transition lg:my-0.5 lg:rounded-lg lg:border lg:border-transparent lg:bg-transparent lg:shadow-none transition-all duration-200 select-none",
        isLast && "lg:border-b-transparent",
        listDensity === "compact" ? "rounded-md shadow-none" : "rounded-lg shadow-[0_4px_16px_rgba(15,23,42,0.045)] lg:shadow-none",
        !selectionMode && selected
          ? "edgeever-workspace-selection border-[var(--workspace-divider)] bg-workspace-selection lg:border-[var(--workspace-divider)] lg:bg-workspace-selection"
          : checked
            ? "bg-slate-50 ring-1 ring-slate-200 lg:border-[var(--workspace-divider)] lg:bg-[var(--workspace-selection)] lg:ring-0"
            : "active:bg-slate-50 lg:hover:bg-workspace-hover"
      )}
    >
      <div
        className={cn("flex min-h-[132px] items-center", compact && "min-h-[52px]", compact && !showCompactDescription && "min-h-11 lg:min-h-8")}
        data-memo-density={listDensity}
      >
        {showSelectionControl && (
          <Tooltip><TooltipTrigger asChild><button
            className="ml-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400/70 focus-visible:ring-offset-2 lg:ml-3 lg:h-6 lg:w-6"
            type="button"
            aria-label={selectionControlLabel}
            aria-pressed={checked}
            onClick={(event) => {
              event.stopPropagation();
              onToggle(event);
            }}
          >
            <span
              className={cn(
                "flex h-6 w-6 items-center justify-center rounded-full border transition-all duration-150 lg:h-4 lg:w-4",
                checked
                  ? "border-slate-700 bg-slate-700 text-white shadow-[0_4px_10px_rgba(15,23,42,0.16)]"
                  : "border-slate-300 bg-card text-transparent"
              )}
              aria-hidden="true"
            >
              <Check className="h-3.5 w-3.5 stroke-[3] lg:h-2.5 lg:w-2.5" />
            </span>
          </button></TooltipTrigger><TooltipContent>{selectionControlLabel}</TooltipContent></Tooltip>
        )}
        <button
          className={cn(
            "min-w-0 flex-1 px-4 py-3.5 text-left touch-pan-y focus-visible:bg-slate-50 focus-visible:shadow-[inset_3px_0_0_rgb(148,163,184)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-slate-400/60 [-webkit-touch-callout:none] lg:py-3.5 transition-all duration-200",
            compact && "py-2 lg:py-1.5",
            showSelectionControl && "pl-3 lg:pl-3",
            !isTrashView && !readOnlyShared && !multiSelectKeyDown && "lg:active:cursor-grabbing",
            multiSelectKeyDown && "cursor-copy"
          )}
          onMouseMove={handleMouseMove}
          onMouseLeave={handleMouseLeave}
          onPointerLeave={handleMouseLeave}
          onMouseDown={handleMouseDown}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerEnd}
          onPointerCancel={handlePointerEnd}
          onLostPointerCapture={resetLongPress}
          onClick={handleClick}
          onContextMenu={handleContextMenu}
          onKeyDown={handleKeyDown}
        >
          {compact ? compactBody : <>
          <div className="mb-1.5 flex min-w-0 items-center gap-1.5 text-[14px] font-semibold tracking-[-0.012em] leading-snug text-slate-950">
            {memo.isPinned && <Star className="h-4 w-4 shrink-0 fill-amber-400 text-amber-500" />}
            <span className="min-w-0 truncate">{memoTitle}</span>
            {sourceBadge}
          </div>
          {diagramLabel ? (
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                <Tooltip>
                  <TooltipTrigger asChild>
                    <span className="inline-flex shrink-0 items-center text-slate-500">
                      <DiagramIcon className="h-3.5 w-3.5" aria-hidden="true" />
                    </span>
                  </TooltipTrigger>
                  <TooltipContent>{diagramLabel}</TooltipContent>
                </Tooltip>
                {memo.diagramPreview ? (
                  <span>{t("diagram.listCounts", { nodes: memo.diagramPreview.nodeCount, edges: memo.diagramPreview.edgeCount })}</span>
                ) : (
                  <span>{diagramLabel}</span>
                )}
              </div>
              {memo.diagramPreview?.labels.length ? (
                <div className="line-clamp-2 text-xs leading-relaxed text-slate-600">{memo.diagramPreview.labels.join(" · ")}</div>
              ) : null}
            </div>
          ) : memo.poster ? (
            <div className="flex items-center gap-1.5 text-xs text-slate-500"><ImageIcon className="h-3.5 w-3.5" aria-hidden="true" /><span>{t("poster.name")}</span></div>
          ) : memo.whiteboard ? (
            <div className="flex items-center gap-1.5 text-xs text-slate-500"><PenTool className="h-3.5 w-3.5" aria-hidden="true" /><span>{t("whiteboard.name")}</span></div>
          ) : memo.infographic ? (
            <div className="flex items-center text-xs text-slate-500">
              <PieChart className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="sr-only">{t("infographic.name")}</span>
            </div>
          ) : tableLabel ? (
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                <Tooltip>
                  <TooltipTrigger asChild>
                    <span className="inline-flex shrink-0 items-center text-slate-500">
                      <Table2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </span>
                  </TooltipTrigger>
                  <TooltipContent>{tableLabel}</TooltipContent>
                </Tooltip>
                {memo.tablePreview ? (
                  <span>{t("structuredTable.listCounts", { records: memo.tablePreview.recordCount, fields: memo.tablePreview.fieldCount })}</span>
                ) : (
                  <span>{tableLabel}</span>
                )}
              </div>
              {memo.tablePreview?.fieldNames.length ? (
                <div className="line-clamp-2 text-xs leading-relaxed text-slate-600">{memo.tablePreview.fieldNames.join(" · ")}</div>
              ) : null}
            </div>
          ) : (
            <div className="line-clamp-2 min-h-10 text-xs leading-relaxed text-slate-500">
              {memoExcerpt}
            </div>
          )}
          <div className="mt-3.5 flex flex-wrap items-center gap-2">
            {listTime}
            {connectorBadges}
            {sharedOwnerLabel ? (
              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600">
                {t("sharing.sharedWithMeOwner", { owner: sharedOwnerLabel })}
              </span>
            ) : null}
            {memo.tags.slice(0, 3).map((tag) => (
              <span
                key={tag}
                className="text-xs tracking-tight text-slate-400"
              >
                #{tag}
              </span>
            ))}
          </div>
          </>}
        </button>
        {!selectionMode && !readOnlyShared && (
          <div
            className={cn(
              "hidden shrink-0 gap-1 opacity-0 transition-opacity duration-200 focus-within:opacity-100 group-hover:opacity-100 lg:flex",
              // Compact rows are too short for stacked buttons; float them over the date instead.
              compact
                ? "absolute right-1.5 top-1.5 flex-row rounded-md bg-card p-0.5 shadow-sm ring-1 ring-slate-200/70"
                : "mr-2 mt-3 flex-col",
              compact && !showCompactDescription && "top-1/2 -translate-y-1/2 [&_button:focus-visible]:ring-offset-0"
            )}
          >
            <Tooltip><TooltipTrigger asChild><button
              className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-slate-400 transition hover:bg-slate-100 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400/70 focus-visible:ring-offset-2", compact && "h-7 w-7")}
              type="button"
              aria-label={t("memoCard.moreActions")}
              aria-haspopup="menu"
              data-memo-actions-trigger
              onClick={(event) => {
                event.stopPropagation();
                onOpenKeyboardContextMenu(event.currentTarget);
              }}
            >
              <MoreHorizontal className="h-4 w-4" />
            </button></TooltipTrigger><TooltipContent>{t("memoCard.moreActions")}</TooltipContent></Tooltip>
            {isTrashView && (
              <Tooltip><TooltipTrigger asChild><button
                className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-slate-400 transition hover:bg-slate-100 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400/70 focus-visible:ring-offset-2", compact && "h-7 w-7")}
                type="button"
                aria-label={t("memoCard.restoreMemo")}
                onClick={(event) => {
                  event.stopPropagation();
                  onRestore();
                }}
              >
                <RotateCcw className="h-4 w-4" />
              </button></TooltipTrigger><TooltipContent>{t("memoCard.restoreMemo")}</TooltipContent></Tooltip>
            )}
            <Tooltip><TooltipTrigger asChild><button
              className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-slate-400 transition hover:bg-rose-50 hover:text-rose-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400/70 focus-visible:ring-offset-2", compact && "h-7 w-7")}
              type="button"
              aria-label={isTrashView ? t("memoCard.permanentDelete") : t("memoCard.deleteMemo")}
              onClick={(event) => {
                event.stopPropagation();
                onDelete();
              }}
            >
              <Trash2 className="h-4 w-4" />
            </button></TooltipTrigger><TooltipContent>{isTrashView ? t("memoCard.permanentDelete") : t("memoCard.deleteMemo")}</TooltipContent></Tooltip>
          </div>
        )}
      </div>
    </article>
  );
};
