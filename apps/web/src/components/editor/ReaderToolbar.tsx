import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, ArrowUp, BookOpen } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { readingProgress } from "@/lib/reader-preferences";
import { cn } from "@/lib/utils";
import { IconTooltip } from "./EditorPaneChrome";

type Props = {
  container: HTMLDivElement | null;
  title: string;
  pinned: boolean;
  children: ReactNode;
  onClose: () => void;
};

export function ReaderToolbar({ container, title, pinned, children, onClose }: Props) {
  const { t } = useTranslation();
  const toolbar = useRef<HTMLElement>(null);
  const [percent, setPercent] = useState<number | null>(null);
  const [retracted, setRetracted] = useState(false);
  const [pastTitle, setPastTitle] = useState(false);
  const hidden = retracted && !pinned;

  useEffect(() => {
    if (!container) return;
    // Accumulate small trackpad deltas. A direction change needs intent before
    // moving the controls, and the article never changes height with the bar.
    let previous = container.scrollTop;
    const reveal = () => setRetracted(false);
    const update = () => {
      const top = container.scrollTop;
      setPercent(readingProgress(container));
      setPastTitle(top > 120);
      if (top < 120 || top + container.clientHeight >= container.scrollHeight - 2) {
        reveal();
      } else if (Math.abs(top - previous) < 36) {
        return;
      } else {
        const focused = toolbar.current?.querySelector(":focus-visible");
        setRetracted(top > previous && !focused && !pinned);
      }
      previous = top;
    };
    const onPointerMove = (event: PointerEvent) => {
      if (event.pointerType === "mouse" && event.clientY < 48) reveal();
    };
    const resize = new ResizeObserver(update);
    resize.observe(container);
    if (container.firstElementChild) resize.observe(container.firstElementChild);
    container.addEventListener("scroll", update, { passive: true });
    container.addEventListener("pointermove", onPointerMove);
    container.addEventListener("click", reveal);
    update();
    return () => {
      resize.disconnect();
      container.removeEventListener("scroll", update);
      container.removeEventListener("pointermove", onPointerMove);
      container.removeEventListener("click", reveal);
    };
  }, [container, pinned]);

  return (
    <>
      <header
        ref={toolbar}
        onFocusCapture={() => setRetracted(false)}
        data-retracted={hidden}
        className={cn(
          "absolute inset-x-0 top-0 z-10 flex h-14 items-center gap-1 px-3 text-muted-foreground sm:gap-2 sm:px-6",
          "before:absolute before:inset-0 before:-z-10 before:bg-card/90 before:backdrop-blur-md",
          "motion-safe:transition-[translate,opacity] motion-safe:duration-200 motion-safe:ease-out",
          hidden && "pointer-events-none -translate-y-full opacity-0",
        )}
      >
        <IconTooltip label={`${t("editor.exitReaderMode")} (Esc)`}>
          <Button variant="ghost" size="sm" aria-label={t("editor.exitReaderMode")} onClick={onClose}>
            <ArrowLeft className="size-4" />
            <span className="hidden sm:inline">{t("editor.exitReaderMode")}</span>
          </Button>
        </IconTooltip>
        <span className="min-w-0 flex-1 truncate px-2 text-center text-sm sm:absolute sm:left-1/2 sm:max-w-[40%] sm:-translate-x-1/2">
          {pastTitle ? title : (
            <span className="inline-flex items-center gap-2 align-middle">
              <BookOpen className="size-4" />{t("editor.readerMode")}
            </span>
          )}
        </span>
        <div className="ml-auto flex shrink-0 items-center gap-1">
          {percent !== null && (
            <IconTooltip label={t("editor.readerBackToTop")}>
              <Button variant="ghost" size="sm" className="gap-1 tabular-nums"
                aria-label={t("editor.readerBackToTop")} onClick={() => container?.scrollTo({
                  top: 0,
                  behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
                })}>
                <ArrowUp className="hidden size-3.5 sm:block" />{percent}%
              </Button>
            </IconTooltip>
          )}
          {children}
        </div>
      </header>
      {percent !== null && (
        <div role="progressbar" aria-label={t("editor.readerProgress")} aria-valuenow={percent}
          className={cn("pointer-events-none absolute inset-x-0 top-0 z-10 h-0.5 motion-safe:transition-transform motion-safe:duration-200",
            !hidden && "translate-y-[54px] bg-border/40")}>
          <div className="h-full origin-left bg-foreground/50" style={{ transform: `scaleX(${percent / 100})` }} />
        </div>
      )}
    </>
  );
}
