import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  buildHtmlPreviewSrcdoc,
  HTML_PREVIEW_HEIGHT_REQUEST_TYPE,
  HTML_PREVIEW_IFRAME_SANDBOX,
  parseHtmlPreviewHeightMessage,
  resolveHtmlPreviewFrameHeight,
} from "@/lib/html-preview";
import { cn } from "@/lib/utils";

const useIsomorphicLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;
/** Width drop larger than a classic outer scrollbar so scrollbar appearance cannot ping-pong resets. */
const WIDTH_SHRINK_RESET_THRESHOLD_PX = 18;

export type HtmlDocumentFit = "content" | "fill";

export type HtmlDocumentFrameProps = {
  html: string;
  height: number;
  title: string;
  className?: string;
  /** "content" grows to the full document height; "fill" fills its container for focus-mode preview. */
  fit?: HtmlDocumentFit;
  /** Changing this value forces a fresh content-height measurement for a new preview viewport layout. */
  measurementKey?: string | number;
};

/** Renders untrusted HTML only in an opaque-origin sandboxed iframe with an embedded network-denying CSP. */
export const HtmlDocumentFrame = ({
  html,
  height,
  title,
  className,
  fit = "content",
  measurementKey,
}: HtmlDocumentFrameProps) => {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const srcDoc = useMemo(() => buildHtmlPreviewSrcdoc(html), [html]);
  const htmlRef = useRef(html);
  htmlRef.current = html;
  const lastWidthRef = useRef<number | null>(null);
  const widthResetPendingRef = useRef(false);
  const [measurement, setMeasurement] = useState<{ html: string; height: number }>({ html, height: 0 });

  const requestMeasuredHeight = useCallback(() => {
    if (fit !== "content") return;
    iframeRef.current?.contentWindow?.postMessage({ type: HTML_PREVIEW_HEIGHT_REQUEST_TYPE }, "*");
  }, [fit]);

  useIsomorphicLayoutEffect(() => {
    if (fit !== "content") return undefined;
    const handleMessage = (event: MessageEvent) => {
      const frame = iframeRef.current;
      const frameWindow = frame?.contentWindow;
      if (!frameWindow || event.source !== frameWindow) return;
      if (widthResetPendingRef.current || frame.clientWidth <= 0) return;
      const nextHeight = parseHtmlPreviewHeightMessage(event.data);
      if (nextHeight === null) return;
      const currentHtml = htmlRef.current;
      setMeasurement((previous) =>
        previous.html === currentHtml && previous.height === nextHeight
          ? previous
          : { html: currentHtml, height: nextHeight },
      );
    };
    window.addEventListener("message", handleMessage);
    return () => window.removeEventListener("message", handleMessage);
  }, [fit]);

  useEffect(() => {
    setMeasurement({ html, height: 0 });
  }, [html]);

  useIsomorphicLayoutEffect(() => {
    if (fit !== "content" || measurementKey === undefined) return undefined;
    // A layout switch can change the width by less than the ResizeObserver scrollbar threshold.
    widthResetPendingRef.current = true;
    setMeasurement((previous) =>
      previous.height === 0 ? previous : { html: htmlRef.current, height: 0 },
    );
    let rafId: number | null = window.requestAnimationFrame(() => {
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        widthResetPendingRef.current = false;
        requestMeasuredHeight();
      });
    });
    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, [fit, measurementKey, requestMeasuredHeight]);

  useEffect(() => {
    if (fit !== "content" || typeof ResizeObserver !== "function") return undefined;
    const frame = iframeRef.current;
    if (!frame) return undefined;
    let rafId: number | null = null;
    const initialWidth = frame.getBoundingClientRect().width;
    lastWidthRef.current = initialWidth > 0 ? initialWidth : null;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[entries.length - 1];
      if (!entry) return;
      const nextWidth = entry.contentRect.width;
      if (nextWidth <= 0) return;
      const prevWidth = lastWidthRef.current;
      if (prevWidth === null) {
        lastWidthRef.current = nextWidth;
        return;
      }
      const widened = nextWidth > prevWidth + 1;
      const shrunkSignificantly = nextWidth < prevWidth - WIDTH_SHRINK_RESET_THRESHOLD_PX;
      const stillShrinking = widthResetPendingRef.current && nextWidth < prevWidth - 1;
      if (widened || shrunkSignificantly || stillShrinking) {
        lastWidthRef.current = nextWidth;
        // Reset height before re-measuring when the frame width changes so pages using
        // min-height: 100vh can settle to their shorter reflowed height (whether widened
        // or narrowed past a taller intermediate responsive width), while ignoring small
        // shrinks caused by an outer scrollbar appearing after auto-growth.
        widthResetPendingRef.current = true;
        setMeasurement((previous) =>
          previous.height === 0 ? previous : { html: htmlRef.current, height: 0 },
        );
        if (rafId !== null) window.cancelAnimationFrame(rafId);
        rafId = window.requestAnimationFrame(() => {
          rafId = window.requestAnimationFrame(() => {
            rafId = null;
            widthResetPendingRef.current = false;
            requestMeasuredHeight();
          });
        });
      }
    });
    observer.observe(frame);
    return () => {
      observer.disconnect();
      widthResetPendingRef.current = false;
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, [fit, requestMeasuredHeight]);

  const reportedHeight = measurement.html === html ? measurement.height : 0;

  return (
    <iframe
      ref={iframeRef}
      data-html-preview-iframe="true"
      data-html-preview-fit={fit}
      title={title}
      sandbox={HTML_PREVIEW_IFRAME_SANDBOX}
      srcDoc={srcDoc}
      referrerPolicy="no-referrer"
      scrolling={fit === "content" ? "no" : undefined}
      onLoad={requestMeasuredHeight}
      className={cn(
        "block w-full bg-white",
        fit === "fill" ? "h-full rounded-none ring-0" : "rounded-lg ring-1 ring-slate-200",
        className,
      )}
      style={{ height: fit === "fill" ? "100%" : resolveHtmlPreviewFrameHeight(height, reportedHeight) }}
    />
  );
};
