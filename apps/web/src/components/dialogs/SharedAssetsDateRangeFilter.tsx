import { CalendarDays } from "lucide-react";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

type SharedAssetsDateRangeFilterProps = {
  sharedFrom: string;
  sharedTo: string;
  timeRangeLabel: string;
  startDateLabel: string;
  endDateLabel: string;
  clearLabel: string;
  allLabel: string;
  doneLabel: string;
  onChangeFrom: (value: string) => void;
  onChangeTo: (value: string) => void;
  onClear: () => void;
};

export const SharedAssetsDateRangeFilter = ({
  sharedFrom,
  sharedTo,
  timeRangeLabel,
  startDateLabel,
  endDateLabel,
  clearLabel,
  allLabel,
  doneLabel,
  onChangeFrom,
  onChangeTo,
  onClear,
}: SharedAssetsDateRangeFilterProps) => {
  const panelId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const startInputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null);
  const hasRange = Boolean(sharedFrom || sharedTo);
  const summary = sharedFrom && sharedTo
    ? `${sharedFrom} - ${sharedTo}`
    : sharedFrom
      ? `${sharedFrom} -`
      : sharedTo
        ? `- ${sharedTo}`
        : allLabel;

  const close = useCallback((restoreFocus = true) => {
    setOpen(false);
    if (restoreFocus) requestAnimationFrame(() => triggerRef.current?.focus());
  }, []);

  useLayoutEffect(() => {
    if (!open) {
      setPosition(null);
      return;
    }

    const updatePosition = () => {
      const trigger = triggerRef.current;
      if (!trigger) return;
      const rect = trigger.getBoundingClientRect();
      const width = Math.min(300, Math.max(240, window.innerWidth - 24));
      const panelHeight = panelRef.current?.offsetHeight ?? 232;
      const left = Math.max(12, Math.min(rect.right - width, window.innerWidth - width - 12));
      const fitsBelow = rect.bottom + 6 + panelHeight <= window.innerHeight - 12;
      const top = fitsBelow
        ? rect.bottom + 6
        : Math.max(12, rect.top - panelHeight - 6);
      setPosition({ top, left });
    };

    updatePosition();
    requestAnimationFrame(updatePosition);
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (triggerRef.current?.contains(target) || panelRef.current?.contains(target)) return;
      close(false);
    };
    document.addEventListener("pointerdown", handlePointerDown);
    requestAnimationFrame(() => startInputRef.current?.focus());
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
    };
  }, [close, open]);

  return (
    <>
      <Button
        ref={triggerRef}
        type="button"
        variant="outline"
        className="h-9 w-full justify-start gap-2 px-3 text-xs font-normal sm:w-[240px]"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => setOpen((current) => !current)}
      >
        <CalendarDays className="h-4 w-4 shrink-0 text-slate-400" />
        <span className="shrink-0 font-medium text-slate-600">{timeRangeLabel}</span>
        <span className={cn("truncate text-slate-500", !hasRange && "text-slate-400")}>{summary}</span>
      </Button>
      {open && typeof document !== "undefined" ? createPortal(
        <div
          ref={panelRef}
          id={panelId}
          role="dialog"
          aria-label={timeRangeLabel}
          onKeyDown={(event) => {
            if (event.key !== "Escape") return;
            event.preventDefault();
            event.stopPropagation();
            close();
          }}
          className="pointer-events-auto fixed z-[70] w-[300px] max-w-[calc(100vw-24px)] rounded-md border border-slate-200 bg-white p-3 text-slate-900 shadow-xl outline-none"
          style={position ? { top: position.top, left: position.left } : { top: 0, left: 0, visibility: "hidden" }}
        >
          <div className="grid gap-3">
            <label className="grid gap-1.5 text-xs font-medium text-slate-600">
              {startDateLabel}
              <Input
                ref={startInputRef}
                type="date"
                value={sharedFrom}
                max={sharedTo || undefined}
                aria-label={startDateLabel}
                onChange={(event) => onChangeFrom(event.target.value)}
                className="h-9 w-full px-2 text-xs"
              />
            </label>
            <label className="grid gap-1.5 text-xs font-medium text-slate-600">
              {endDateLabel}
              <Input
                type="date"
                value={sharedTo}
                min={sharedFrom || undefined}
                aria-label={endDateLabel}
                onChange={(event) => onChangeTo(event.target.value)}
                className="h-9 w-full px-2 text-xs"
              />
            </label>
            <div className="flex items-center justify-between border-t border-slate-100 pt-3">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={!hasRange}
                onClick={onClear}
              >
                {clearLabel}
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={() => close()}>
                {doneLabel}
              </Button>
            </div>
          </div>
        </div>,
        document.body,
      ) : null}
    </>
  );
};
