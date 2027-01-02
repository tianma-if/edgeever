import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, ArrowUp } from "lucide-react";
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
  const progress = useRef<HTMLDivElement>(null);
  const [percent, setPercent] = useState<number | null>(null);
  const [retracted, setRetracted] = useState(false);
  const [pastTitle, setPastTitle] = useState(false);
  const hidden = retracted && !pinned;

  useEffect(() => {
    if (!container) return;
    const heading = container.querySelector("article > header h1");
    // Accumulate small trackpad deltas. The article never changes height with the bar.
    let previous = container.scrollTop;
    let lastDistance = container.scrollHeight - container.clientHeight;
    let settling: number | undefined;
    const reveal = () => {
      window.clearTimeout(settling);
      setRetracted(false);
    };
    let idle: number | undefined;
    const update = () => {
      const top = container.scrollTop;
      const distance = container.scrollHeight - container.clientHeight;
      const value = readingProgress(container);
      setPercent(value);
      // Keep the hairline continuous even on a document many screens long.
      const ratio = distance > 0 ? Math.max(0, Math.min(1, top / distance)) : 0;
      setPastTitle(heading ? heading.getBoundingClientRect().bottom <= 56 : top > 120);
      if (progress.current) progress.current.style.transform = `scaleX(${ratio})`;
      // Late images, code blocks and type changes shift the scroll anchor without user input.
      if (distance !== lastDistance) {
        previous = top;
        lastDistance = distance;
      }
      if (top < 100 || value === 100 || pinned) {
        reveal();
        // Offer the way back at the end, then uncover the last page.
        if (value === 100 && top >= 100 && !pinned) {
          settling = window.setTimeout(() => {
            if (readingProgress(container) === 100 && !toolbar.current?.matches(":hover, :focus-within")) {
              setRetracted(true);
            }
          }, 2400);
        }
      } else if (Math.abs(top - previous) < 36) {
        return;
      } else {
        setRetracted(top > previous && !toolbar.current?.querySelector(":focus-visible"));
      }
      previous = top;
    };
    const onScroll = () => {
      const distance = lastDistance;
      update();
      if (pinned || distance !== lastDistance) return;
      progress.current?.toggleAttribute("data-scrolling", true);
      window.clearTimeout(idle);
      idle = window.setTimeout(() => progress.current?.removeAttribute("data-scrolling"), 600);
    };
    let dismissing = false;
    const onPress = () => {
      dismissing = !!container.parentElement?.querySelector("[data-reader-selection]");
    };
    const onTap = (event: MouseEvent) => {
      if (dismissing || pinned || container.scrollTop < 100 || window.getSelection()?.isCollapsed === false) return;
      if (event.target instanceof Element && event.target.closest("a, button, input, img, video, summary, [role=button], [data-reader-highlight]")) return;
      window.clearTimeout(settling);
      setRetracted((current) => !current);
    };
    const onPointerMove = (event: PointerEvent) => {
      if (event.pointerType === "mouse" && event.clientY < 48) reveal();
    };
    const resize = new ResizeObserver(update);
    resize.observe(container);
    if (container.firstElementChild) resize.observe(container.firstElementChild);
    container.addEventListener("scroll", onScroll, { passive: true });
    container.addEventListener("pointermove", onPointerMove);
    container.addEventListener("pointerdown", onPress, true);
    container.addEventListener("click", onTap);
    update();
    return () => {
      resize.disconnect();
      window.clearTimeout(settling);
      container.removeEventListener("pointerdown", onPress, true);
      window.clearTimeout(idle);
      progress.current?.removeAttribute("data-scrolling");
      container.removeEventListener("scroll", onScroll);
      container.removeEventListener("pointermove", onPointerMove);
      container.removeEventListener("click", onTap);
    };
  }, [container, pinned]);

  const backToTop = () => {
    container?.focus({ preventScroll: true });
    container?.scrollTo({
      top: 0,
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
    });
  };

  return (
    <>
      <header ref={toolbar} data-retracted={hidden} onFocusCapture={() => setRetracted(false)}
        className={cn(
          "reader-toolbar absolute inset-x-0 top-0 z-10 flex h-14 items-center justify-between gap-2 px-2.5 sm:px-6",
          "motion-safe:transition-[translate,opacity] motion-safe:duration-200 motion-safe:ease-out",
          hidden && "pointer-events-none -translate-y-full opacity-0",
        )}>
        <IconTooltip label={`${t("editor.exitReaderMode")} (Esc)`}>
          <Button variant="ghost" size="sm" aria-label={t("editor.exitReaderMode")} onClick={onClose}>
            <ArrowLeft className="size-[18px]" />
            <span className="hidden sm:inline">{t("editor.exitReaderMode")}</span>
          </Button>
        </IconTooltip>
        <span aria-hidden="true" className={cn(
          "min-w-0 flex-1 truncate text-sm font-medium sm:absolute sm:left-1/2 sm:max-w-[40%] sm:-translate-x-1/2",
          "motion-safe:transition-[translate,opacity] motion-safe:duration-200",
          !pastTitle && "translate-y-1 opacity-0",
        )}>{title}</span>
        <div className="flex shrink-0 items-center gap-1">
          {percent !== null && percent > 0 && (
            <IconTooltip label={t("editor.readerBackToTop")}>
              <Button variant="ghost" size="sm" className="group gap-1.5 tabular-nums"
                aria-label={t("editor.readerBackToTop")} onClick={backToTop}>
                <ArrowUp className="size-3.5 motion-safe:transition-transform group-hover:-translate-y-0.5" />
                <span className="min-w-[4.5ch] text-start">{percent}%</span>
              </Button>
            </IconTooltip>
          )}
          {children}
        </div>
      </header>
      <div ref={progress} role="progressbar" aria-label={t("editor.readerProgress")} aria-valuenow={percent ?? undefined}
        hidden={percent === null}
        className="reader-progress pointer-events-none absolute inset-x-0 top-0 z-10 h-px origin-left" />
    </>
  );
}
