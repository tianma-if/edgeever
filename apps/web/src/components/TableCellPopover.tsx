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
  clampTableCellTextareaHeight,
  isSingleLineExpandedField,
  normalizeExpandedCellInput,
  resolveTableCellTextareaKeyAction,
  tableCellPopoverPosition,
} from "@/lib/table-cell-popover";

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
  const floatingNodeRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const copyButtonRef = useRef<HTMLButtonElement | null>(null);
  const copyingRef = useRef(false);
  const valueRef = useRef(value);
  const onCommitRef = useRef(onCommit);
  const onCloseRef = useRef(onClose);
  const copyTimerRef = useRef<number | null>(null);
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState<string | null>(null);

  valueRef.current = value;
  onCommitRef.current = onCommit;
  onCloseRef.current = onClose;

  const { refs, floatingStyles, isPositioned } = useFloating({
    open: true,
    placement: tableCellPopoverPosition.placement,
    strategy: tableCellPopoverPosition.strategy,
    middleware: tableCellPopoverPosition.middleware,
    whileElementsMounted: autoUpdate,
  });

  const setFloatingNode = useCallback((node: HTMLDivElement | null) => {
    floatingNodeRef.current = node;
    refs.setFloating(node);
  }, [refs]);

  const finishPopover = useCallback(() => {
    if (mode === "edit") onCommitRef.current?.(valueRef.current);
    else onCloseRef.current();
  }, [mode]);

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
    const textarea = textareaRef.current;
    if (!textarea) return;
    textarea.style.height = "auto";
    textarea.style.height = `${clampTableCellTextareaHeight(textarea.scrollHeight)}px`;
  }, [mode, value]);

  const handleCopy = async () => {
    if (!valueRef.current) return;
    setCopyError(null);
    copyingRef.current = true;
    let ok = false;
    try {
      ok = await copyTextToClipboard(valueRef.current);
    } finally {
      if (floatingNodeRef.current && !floatingNodeRef.current.contains(window.document.activeElement)) {
        const restoreTarget = mode === "edit"
          ? (textareaRef.current ?? copyButtonRef.current ?? floatingNodeRef.current)
          : (copyButtonRef.current ?? floatingNodeRef.current);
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

  const copyLabel = copied ? t("common.copied") : t("structuredTable.copyCell");

  return (
    <div ref={refs.setReference} className="w-full">
      {children}
      {/* Escape the cell stacking context, including frozen columns. */}
      {createPortal(
        <div
          ref={setFloatingNode}
          role="dialog"
          aria-label={field.name}
          tabIndex={-1}
          style={floatingStyles}
          onBlur={handleContainerBlur}
          onKeyDown={handleContainerKeyDown}
          className={`z-30 flex w-[min(26rem,calc(100vw-1.5rem))] flex-col overflow-hidden rounded-lg border border-border bg-card text-foreground shadow-lg outline-none ${isPositioned ? "opacity-100" : "opacity-0"}`}
        >
          <div className="flex items-center justify-between gap-2 border-b border-border/60 bg-muted/30 px-3 py-1.5">
            <div className="flex min-w-0 items-center gap-1.5 text-xs font-medium text-muted-foreground">
              <Icon className="size-3.5 shrink-0" aria-hidden={true} />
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
              {mode === "view" ? (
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
              ) : null}
            </div>
          </div>
          <div className="p-2.5">
            {mode === "edit" ? (
              <Textarea
                ref={textareaRef}
                value={value}
                aria-label={field.name}
                maxLength={CELL_TEXT_LIMIT}
                rows={3}
                className="min-h-[72px] max-h-[280px] resize-none overflow-y-auto border-border/80 bg-background px-2.5 py-2 text-sm leading-relaxed text-foreground shadow-none whitespace-pre-wrap break-words focus-visible:ring-2 focus-visible:ring-slate-900/20"
                onChange={(event) => {
                  const nextValue = normalizeExpandedCellInput(event.target.value, singleLine);
                  valueRef.current = nextValue;
                  onChange?.(nextValue);
                }}
                onKeyDown={handleTextareaKeyDown}
              />
            ) : (
              <div className="max-h-72 overflow-y-auto whitespace-pre-wrap break-words px-1 py-0.5 text-sm leading-relaxed text-foreground select-text">
                {value}
              </div>
            )}
            {copyError ? <p className="mt-1.5 text-xs text-rose-600" role="alert">{copyError}</p> : null}
          </div>
          {mode === "edit" ? (
            <div className="flex items-center justify-between gap-2 border-t border-border/60 bg-muted/20 px-3 py-1.5">
              <span className="truncate text-[11px] text-muted-foreground">
                {t(singleLine ? "structuredTable.cellEditorSingleLineHint" : "structuredTable.cellEditorHint")}
                {value.length >= 1500 ? ` · ${value.length}/${CELL_TEXT_LIMIT}` : ""}
              </span>
              <div className="flex shrink-0 items-center gap-1">
                <Button type="button" variant="ghost" size="sm" className="h-6 px-2 text-xs" onClick={onClose}>
                  {t("common.cancel")}
                </Button>
                <Button type="button" variant="solid" size="sm" className="h-6 px-2 text-xs" onClick={() => onCommit?.(valueRef.current)}>
                  {t("common.save")}
                </Button>
              </div>
            </div>
          ) : null}
        </div>,
        document.body,
      )}
    </div>
  );
};
