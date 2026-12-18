import {
  HTML_DOCUMENT_DEFAULT_HEIGHT,
  HTML_DOCUMENT_MAX_HEIGHT,
  HTML_DOCUMENT_MIN_HEIGHT,
} from "@edgeever/shared";

/** No same-origin: document scripts run in an opaque origin and cannot reach EdgeEver.
 *  Do not add allow-same-origin, top-navigation, popups, or forms. */
export const HTML_PREVIEW_IFRAME_SANDBOX = "allow-scripts";

export const HTML_PREVIEW_CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  "img-src data: blob:",
  "font-src data:",
  "connect-src 'none'",
  "frame-src 'none'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ");

/** Finite ceiling for auto-reported content heights so a page cannot size the host without bound. */
export const HTML_PREVIEW_MAX_AUTO_HEIGHT = 100_000;

export const HTML_PREVIEW_HEIGHT_MESSAGE_TYPE = "edgeever:html-preview-height";
export const HTML_PREVIEW_HEIGHT_REQUEST_TYPE = "edgeever:html-preview-height-request";

const CSP_META = `<meta http-equiv="Content-Security-Policy" content="${HTML_PREVIEW_CSP}">`;

/** Reports the complete content height from inside the opaque-origin frame; never touches the host DOM. */
const HEIGHT_SCRIPT = `<script>(function(){
  "use strict";
  var TYPE = "${HTML_PREVIEW_HEIGHT_MESSAGE_TYPE}";
  var REQUEST = "${HTML_PREVIEW_HEIGHT_REQUEST_TYPE}";
  var MAX = ${HTML_PREVIEW_MAX_AUTO_HEIGHT};
  var lastHeight = -1;
  var framePending = false;
  var observersStarted = false;

  function clampHeight(value) {
    if (typeof value !== "number" || !isFinite(value) || value <= 0) return 0;
    return Math.min(MAX, Math.max(1, Math.ceil(value)));
  }

  function measure() {
    var body = document.body;
    var root = document.documentElement;
    if (!body || !root) return 0;
    if ((window.innerWidth || 0) <= 0) return 0;
    var viewport = window.innerHeight || 0;
    var scrollHeight = Math.max(root.scrollHeight || 0, body.scrollHeight || 0);
    var view = (root.ownerDocument && root.ownerDocument.defaultView) || window;
    var bodyStyle = view.getComputedStyle(body);
    var rootStyle = view.getComputedStyle(root);
    var scrollY = window.scrollY || window.pageYOffset || 0;
    var bodyRect = body.getBoundingClientRect();
    var marginBottom = parseFloat(bodyStyle.marginBottom) || 0;
    var rootPaddingBottom = parseFloat(rootStyle.paddingBottom) || 0;
    var bottom = bodyRect.bottom + scrollY + marginBottom + rootPaddingBottom;
    if (scrollHeight > viewport + 1) return clampHeight(Math.max(scrollHeight, bottom));
    return clampHeight(bottom);
  }

  function send(force) {
    var height = measure();
    if (height <= 0) return;
    if (!force && height === lastHeight) return;
    lastHeight = height;
    if (window.parent && window.parent !== window) {
      window.parent.postMessage({ type: TYPE, height: height }, "*");
    }
  }

  function schedule() {
    if (framePending) return;
    framePending = true;
    var run = function () {
      framePending = false;
      send(false);
    };
    if (typeof window.requestAnimationFrame === "function") window.requestAnimationFrame(run);
    else window.setTimeout(run, 16);
  }

  window.addEventListener("message", function (event) {
    if (event.source !== window.parent) return;
    var data = event.data;
    if (!data || typeof data !== "object" || data.type !== REQUEST) return;
    send(true);
  });

  function observe() {
    if (observersStarted || !document.body || !document.documentElement) return;
    observersStarted = true;
    if (typeof window.ResizeObserver === "function") {
      var resizeObserver = new window.ResizeObserver(schedule);
      resizeObserver.observe(document.documentElement);
      resizeObserver.observe(document.body);
    }
    if (typeof window.MutationObserver === "function") {
      var mutationObserver = new window.MutationObserver(schedule);
      mutationObserver.observe(document.documentElement, {
        subtree: true,
        childList: true,
        characterData: true,
        attributes: true,
      });
    }
    if (document.fonts && document.fonts.ready && typeof document.fonts.ready.then === "function") {
      document.fonts.ready.then(schedule);
    }
    send(false);
  }

  function start() {
    observe();
    schedule();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start, { once: true });
  } else {
    start();
  }
  window.addEventListener("load", start);
  window.addEventListener("resize", schedule);
})();</script>`;

/** Put our policy before all author markup so later meta tags cannot loosen it. */
export const buildHtmlPreviewSrcdoc = (html: string) => {
  const doctype = /^\s*<!doctype[^>]*>/i.exec(html)?.[0] ?? "";
  return `${doctype}${CSP_META}${HEIGHT_SCRIPT}${html.slice(doctype.length)}`;
};

/** Stored height is a minimum / fallback: 240–2400, default 720, rounded to whole CSS pixels. */
export const normalizeHtmlPreviewMinHeight = (height: unknown): number => {
  const numeric = typeof height === "number" && Number.isFinite(height) ? height : HTML_DOCUMENT_DEFAULT_HEIGHT;
  return Math.max(
    HTML_DOCUMENT_MIN_HEIGHT,
    Math.min(HTML_DOCUMENT_MAX_HEIGHT, Math.round(numeric)),
  );
};

/** Accept only finite positive numbers reported by the frame and bound them to the auto-height ceiling. */
export const clampHtmlPreviewReportedHeight = (value: unknown): number | null => {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return null;
  return Math.min(HTML_PREVIEW_MAX_AUTO_HEIGHT, Math.max(1, Math.ceil(value)));
};

/** Validate the fixed postMessage shape before trusting the height; other messages are ignored. */
export const parseHtmlPreviewHeightMessage = (data: unknown): number | null => {
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  const message = data as { type?: unknown; height?: unknown };
  if (message.type !== HTML_PREVIEW_HEIGHT_MESSAGE_TYPE) return null;
  return clampHtmlPreviewReportedHeight(message.height);
};

/** Auto-grown frame height = max(stored minimum, measured content height). */
export const resolveHtmlPreviewFrameHeight = (height: unknown, reportedHeight: unknown): number =>
  Math.max(
    normalizeHtmlPreviewMinHeight(height),
    clampHtmlPreviewReportedHeight(reportedHeight) ?? 0,
  );
