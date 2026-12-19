import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentType,
  type FocusEvent,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { autoUpdate, useFloating } from "@floating-ui/react-dom";
import { Check, Copy, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { CELL_TEXT_LIMIT, type TableField } from "@edgeever/shared";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { copyTextToClipboard } from "@/lib/clipboard";
import {
  clampTableCellEditorHeight,
  isSingleLineExpandedField,
  normalizeExpandedCellInput,
  resolveTableCellTextareaKeyAction,
  tableCellEditorPosition,
  tableCellPopoverPosition,
} from "@/lib/table-cell-popover";

const CELL_CHAR_COUNT_THRESHOLD = 1500;

type TableCellPopoverProps = {
  field: TableField;
  icon: ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  mode: "edit" | "view";
  value: string;
  onChange?: (value: string) => void;
  onCommit?: (value: string) => void;
  onClose: () => void;
  children: ReactNode;
};

export const TableCellPopover = ({
  field,
  icon: Icon,
  mode,
  value,
  onChange,
  onCommit,
  onClose,
  children,
}: TableCellPopoverProps) => {
  const { t } = useTranslation();
  const singleLine = isSingleLineExpandedField(field);
  const referenceNodeRef = useRef<HTMLElement | null>(null);
  const floatingNodeRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const copyButtonRef = useRef<HTMLButtonElement | null>(null);
  const copyingRef = useRef(false);
  const lastMeasuredWidthRef = useRef(0);
  const lastMeasuredHeightRef = useRef(0);
  const valueRef = useRef(value);
  const onCommitRef = useRef(onCommit);
  const onCloseRef = useRef(onClose);
  const copyTimerRef = useRef<number | null>(null);
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);

  valueRef.current = value;
  onCommitRef.current = onCommit;
  onCloseRef.current = onClose;

  const positionConfig = mode === "edit" ? tableCellEditorPosition : tableCellPopoverPosition;
  const { refs, floatingStyles, isPositioned, update } = useFloating({
    open: true,
    placement: positionConfig.placement,
    strategy: positionConfig.strategy,
    middleware: positionConfig.middleware,
    whileElementsMounted: autoUpdate,
  });

  const setReferenceNode = useCallback((node: HTMLDivElement | null) => {
    const anchor = mode === "edit" ? (node?.closest("td") ?? node) : node;
    referenceNodeRef.current = anchor;
    refs.setReference(anchor);
  }, [mode, refs]);

  const setFloatingNode = useCallback((node: HTMLDivElement | null) => {
    floatingNodeRef.current = node;
    refs.setFloating(node);
  }, [refs]);

  const finishPopover = useCallback(() => {
    if (mode === "edit") onCommitRef.current?.(valueRef.current);
    else onCloseRef.current();
  }, [mode]);

  const syncTextareaHeight = useCallback(() => {
    if (mode !== "edit") return;
    const textarea = textareaRef.current;
    if (!textarea) return;
    const cellHeight = referenceNodeRef.current?.getBoundingClientRect().height ?? 0;
    const prevScrollTop = textarea.scrollTop;
    textarea.style.height = "0px";
    const { height, overflows, expanded: nextExpanded } = clampTableCellEditorHeight(
      textarea.scrollHeight,
      cellHeight,
      window.innerHeight,
    );
    textarea.style.height = `${height}px`;
    textarea.style.overflowY = overflows ? "auto" : "hidden";
    if (overflows) textarea.scrollTop = prevScrollTop;
    setExpanded((current) => (current === nextExpanded ? current : nextExpanded));
    if (lastMeasuredHeightRef.current !== height) {
      lastMeasuredHeightRef.current = height;
      update();
    }
  }, [mode, update]);

  useEffect(() => () => {
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
  }, []);

  useEffect(() => {
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (floatingNodeRef.current?.contains(target)) return;
      finishPopover();
    };
    window.document.addEventListener("pointerdown", handlePointerDown, true);
    return () => window.document.removeEventListener("pointerdown", handlePointerDown, true);
  }, [finishPopover]);

  useEffect(() => {
    if (mode === "edit") {
      const textarea = textareaRef.current;
      if (!textarea) return;
      textarea.focus({ preventScroll: true });
      const end = textarea.value.length;
      textarea.setSelectionRange(end, end);
      return;
    }
    floatingNodeRef.current?.focus({ preventScroll: true });
  }, [mode]);

  useLayoutEffect(() => {
    if (mode !== "edit") return;
    syncTextareaHeight();
  }, [mode, value, isPositioned, syncTextareaHeight]);

  useEffect(() => {
    if (mode !== "edit" || typeof ResizeObserver === "undefined") return;
    const floating = floatingNodeRef.current;
    if (!floating) return;
    lastMeasuredWidthRef.current = Math.round(floating.getBoundingClientRect().width);
    const observer = new ResizeObserver((entries) => {
      const nextWidth = Math.round(entries[0]?.contentRect.width ?? 0);
      if (nextWidth > 0 && nextWidth !== lastMeasuredWidthRef.current) {
        lastMeasuredWidthRef.current = nextWidth;
        syncTextareaHeight();
      }
    });
    observer.observe(floating);
    return () => observer.disconnect();
  }, [mode, syncTextareaHeight]);

  const handleCopy = async () => {
    if (!valueRef.current) return;
    setCopyError(null);
    copyingRef.current = true;
    let ok = false;
    try {
      ok = await copyTextToClipboard(valueRef.current);
    } finally {
      if (floatingNodeRef.current && !floatingNodeRef.current.contains(window.document.activeElement)) {
        const restoreTarget = copyButtonRef.current ?? floatingNodeRef.current;
        restoreTarget.focus({ preventScroll: true });
      }
      copyingRef.current = false;
    }
    if (!ok) {
      setCopied(false);
      setCopyError(t("structuredTable.copyCellFailed"));
      return;
    }
    setCopied(true);
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => setCopied(false), 2000);
  };

  const handleContainerBlur = (event: FocusEvent<HTMLDivElement>) => {
    if (copyingRef.current) return;
    const related = event.relatedTarget;
    if (!related) return;
    if (floatingNodeRef.current?.contains(related)) return;
    finishPopover();
  };

  const handleContainerKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onClose();
    }
  };

  const handleTextareaKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    const action = resolveTableCellTextareaKeyAction({
      key: event.key,
      shiftKey: event.shiftKey,
      altKey: event.altKey,
      ctrlKey: event.ctrlKey,
      metaKey: event.metaKey,
      isComposing: event.nativeEvent.isComposing,
      keyCode: event.keyCode,
    }, singleLine);
    if (action === "commit") {
      event.preventDefault();
      const nextValue = normalizeExpandedCellInput(event.currentTarget.value, singleLine);
      valueRef.current = nextValue;
      onCommit?.(nextValue);
      return;
    }
    if (action === "cancel") {
      event.preventDefault();
      event.stopPropagation();
      onClose();
      return;
    }
    if (action === "prevent-newline") {
      event.preventDefault();
    }
  };

  const showCharCount = value.length >= CELL_CHAR_COUNT_THRESHOLD;
  const copyLabel = copied ? t("common.copied") : t("structuredTable.copyCell");

  return (
    <div ref={setReferenceNode} className="w-full">
      {children}
      {/* Escape the cell stacking context, including frozen columns. */}
      {createPortal(
        mode === "edit" ? (
          <div
            ref={setFloatingNode}
            data-table-cell-editor=""
            data-field-id={field.id}
            data-expanded={expanded ? "true" : undefined}
            style={floatingStyles}
            onBlur={handleContainerBlur}
            onKeyDown={handleContainerKeyDown}
            className={`z-30 flex flex-col overflow-hidden rounded-md border border-slate-400 bg-card text-slate-900 ring-2 ring-slate-900/10 outline-none dark:border-slate-500 ${
              expanded ? "shadow-md" : "shadow-sm"
            } ${isPositioned ? "opacity-100" : "opacity-0"}`}
          >
            <Textarea
              ref={textareaRef}
              rows={1}
              value={value}
              aria-label={field.name}
              aria-description={t(singleLine ? "structuredTable.cellEditorSingleLineHint" : "structuredTable.cellEditorHint")}
              maxLength={CELL_TEXT_LIMIT}
              className={`block min-h-0 w-full resize-none rounded-none border-0 bg-transparent px-[15px] py-2 text-[13px] leading-5 text-slate-800 shadow-none whitespace-pre-wrap break-words [overflow-wrap:anywhere] focus-visible:outline-none focus-visible:ring-0 md:text-[13px] ${
                showCharCount ? "pb-6" : ""
              }`}
              onChange={(event) => {
                const nextValue = normalizeExpandedCellInput(event.target.value, singleLine);
                valueRef.current = nextValue;
                onChange?.(nextValue);
              }}
              onKeyDown={handleTextareaKeyDown}
            />
            {showCharCount ? (
              <span
                aria-live="polite"
                className="pointer-events-none absolute right-2 bottom-1 select-none rounded bg-card/90 px-1 text-[10px] tabular-nums text-slate-400"
              >
                {value.length}/{CELL_TEXT_LIMIT}
              </span>
            ) : null}
          </div>
        ) : (
          <div
            ref={setFloatingNode}
            role="dialog"
            aria-label={field.name}
            tabIndex={-1}
            style={floatingStyles}
            onBlur={handleContainerBlur}
            onKeyDown={handleContainerKeyDown}
            className={`z-30 flex w-[min(26rem,calc(100vw-1.5rem))] flex-col overflow-hidden rounded-lg border border-slate-200 bg-card text-slate-900 shadow-lg outline-none ${isPositioned ? "opacity-100" : "opacity-0"}`}
          >
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/70 px-3 py-1.5 dark:border-slate-200/70 dark:bg-slate-200/30">
              <div className="flex min-w-0 items-center gap-1.5 text-xs font-medium text-slate-500">
                <Icon className="size-3.5 shrink-0 text-slate-400" aria-hidden={true} />
                <span className="truncate">{field.name}</span>
              </div>
              <div className="flex shrink-0 items-center gap-0.5">
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      ref={copyButtonRef}
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7"
                      disabled={!value}
                      aria-label={copyLabel}
                      onClick={() => { void handleCopy(); }}
                    >
                      {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>{copyLabel}</TooltipContent>
                </Tooltip>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7"
                      aria-label={t("common.close")}
                      onClick={onClose}
                    >
                      <X className="h-3.5 w-3.5" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>{t("common.close")}</TooltipContent>
                </Tooltip>
              </div>
            </div>
            <div className="p-2.5">
              <div className="max-h-72 overflow-y-auto whitespace-pre-wrap break-words px-1 py-0.5 text-sm leading-relaxed text-foreground select-text">
                {value}
              </div>
              {copyError ? <p className="mt-1.5 text-xs text-rose-600" role="alert">{copyError}</p> : null}
            </div>
          </div>
        ),
        document.body,
      )}
    </div>
  );
};
