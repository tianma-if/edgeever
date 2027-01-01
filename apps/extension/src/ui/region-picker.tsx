import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { Check, Copy, MousePointer2, Save, X, ZoomIn, ZoomOut } from "lucide-react";
import { Button, Status } from "./primitives";
import { t } from "../i18n";
import { isFeishuDocument } from "../feishu-document-url";
import { readFeishuDocument } from "../feishu-clip";
import { regionMarkdown, regionWrapper, RegionSelection, selectableRegion, smallestSelectableRegion } from "../region-selection";

declare const __CLIP_REGION_CSS__: string;
type PickerService = { dispose: () => void; busy: () => boolean };
const scope = globalThis as typeof globalThis & { __edgeeverRegionPicker?: PickerService };

export function startRegionPicker() {
  // A second activation must not unlock confirmation of an in-flight save.
  if (scope.__edgeeverRegionPicker?.busy()) return;
  scope.__edgeeverRegionPicker?.dispose();
  const pageUrl = location.href;
  const previousFocus = document.activeElement;
  const host = document.createElement("div");
  host.id = "edgeever-region-picker";
  host.style.cssText = "all:initial!important;position:fixed!important;inset:0!important;z-index:2147483646!important;pointer-events:none!important;color-scheme:light dark!important";
  const shadow = host.attachShadow({ mode: "open" });
  const style = document.createElement("style");
  style.textContent = __CLIP_REGION_CSS__;
  const outline = document.createElement("div");
  outline.setAttribute("aria-hidden", "true");
  outline.style.cssText = "position:fixed;pointer-events:none;box-sizing:border-box;border:2px dashed #07130b;background:#07130b0a;box-shadow:0 0 0 2px #ffffffe6, inset 0 0 0 2px #ffffffe6;display:none";
  const mount = document.createElement("div");
  shadow.append(style, outline, mount);
  document.documentElement.appendChild(host);
  const root = createRoot(mount);
  let hovered: HTMLElement | null = null;
  let selection: RegionSelection | null = null;
  let busyAction: "save" | "copy" | null = null;
  let error = "";
  let notice = "";
  let disposed = false;
  const abort = new AbortController();
  const isBusy = () => busyAction !== null;

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    abort.abort();
    root.unmount();
    host.remove();
    if (scope.__edgeeverRegionPicker === service) delete scope.__edgeeverRegionPicker;
    if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus({ preventScroll: true });
  };
  const service: PickerService = { dispose, busy: isBusy };
  scope.__edgeeverRegionPicker = service;
  const target = () => selection?.element ?? hovered;
  const draw = () => {
    const element = target();
    if (!element?.isConnected) { outline.style.display = "none"; return; }
    const box = element.getBoundingClientRect();
    Object.assign(outline.style, {
      display: "block", left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px`,
      borderStyle: selection ? "solid" : "dashed",
      // The white liner keeps the edge visible on dark pages; the outer mask
      // dims everything outside the selection. Earlier shadows paint on top.
      boxShadow: `0 0 0 2px #ffffffe6, inset 0 0 0 2px #ffffffe6${selection ? ", 0 0 0 9999px #07130b2e" : ""}`,
    });
  };
  const focusSave = () => shadow.querySelector<HTMLButtonElement>("#region-save")?.focus({ preventScroll: true });
  const adjust = (direction: "parent" | "child" | "previousElementSibling" | "nextElementSibling") => {
    if (!selection || isBusy()) return;
    if (direction === "parent" || direction === "child") selection[direction]();
    else selection.sibling(direction);
    error = ""; notice = "";
    draw(); render();
  };
  const reselect = () => { selection = null; hovered = null; error = ""; notice = ""; draw(); render(); };
  const extractMarkdown = async () => {
    if (!selection || disposed) return "";
    if (location.href !== pageUrl) throw new Error(t("platformPageChanged"));
    const adapted = isFeishuDocument(pageUrl)
      ? await readFeishuDocument(document, pageUrl, t("feishuEmbeddedMedia"), selection.element)
        .catch(() => { throw new Error(t("platformUnreadable")); })
      : null;
    if (disposed || location.href !== pageUrl) throw new Error(t("platformPageChanged"));
    const markdown = adapted ?? regionMarkdown(selection.element, pageUrl);
    if (!markdown) throw new Error(t("regionEmpty"));
    return markdown;
  };
  const copyToClipboard = async (text: string) => {
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard API unavailable");
      await navigator.clipboard.writeText(text);
    } catch {
      const textarea = document.createElement("textarea");
      textarea.value = text;
      textarea.setAttribute("readonly", "");
      textarea.style.cssText = "position:fixed;top:-9999px;left:-9999px;opacity:0";
      shadow.appendChild(textarea);
      textarea.select();
      const copied = document.execCommand("copy");
      textarea.remove();
      if (!copied) throw new Error(t("regionCopyFailed"));
    }
  };
  const copyMarkdown = async () => {
    if (!selection || isBusy() || disposed) return;
    busyAction = "copy"; error = ""; notice = ""; render();
    try {
      const markdown = await extractMarkdown();
      await copyToClipboard(markdown);
      if (!disposed) notice = t("regionMarkdownCopied");
    } catch (failure) {
      error = failure instanceof Error ? failure.message : t("regionCopyFailed");
    } finally {
      busyAction = null;
      if (!disposed) render();
    }
  };
  const save = async () => {
    if (!selection || isBusy() || disposed) return;
    busyAction = "save"; error = ""; notice = ""; render();
    try {
      const markdown = await extractMarkdown();
      const response = await chrome.runtime.sendMessage({ type: "saveRegionClip", page: {
        title: document.title.trim() || location.hostname, url: pageUrl, markdown, kind: "region",
      } });
      if (!response?.ok) throw new Error(response?.message || t("saveFailed"));
      dispose();
    } catch (failure) {
      error = failure instanceof Error ? failure.message : t("saveFailed");
    } finally {
      busyAction = null;
      if (!disposed) render();
    }
  };
  function render() {
    const busy = isBusy();
    const busyMessage = busyAction === "copy" ? t("readingAndCopying") : t("readingAndSaving");
    flushSync(() => root.render(<section role="region" aria-label={t("regionPickerTitle")} lang={(chrome.i18n.getMessage("@@ui_locale") || "en").replace("_", "-")}
      onClick={event => event.stopPropagation()}
      className="fixed bottom-5 left-1/2 rounded-xl border border-border bg-card p-4 font-sans text-foreground"
      style={{ pointerEvents: "auto", width: "min(580px, calc(100% - 24px))", transform: "translateX(-50%)", boxShadow: "0 8px 32px #07130b24", zIndex: 1 }}>
      <div className="flex items-center gap-2 text-sm font-semibold"><MousePointer2 className="size-4" aria-hidden="true" />{t(selection ? "regionSelected" : "regionPickerTitle")}</div>
      <p className="mt-1.5 text-xs leading-5 text-muted-foreground">{t(selection ? "regionAdjustHint" : "regionPickHint")}</p>
      <div className="mt-3 flex flex-wrap items-center gap-2" role="toolbar" aria-label={t("regionPickerTitle")}>
        {selection && <>
          <Button id="region-expand" size="icon" disabled={busy || !selection.canExpand} aria-label={t("regionExpand")} onClick={() => adjust("parent")}><ZoomIn className="size-3.5" aria-hidden="true" /></Button>
          <Button id="region-shrink" size="icon" disabled={busy || !selection.canShrink} aria-label={t("regionShrink")} onClick={() => adjust("child")}><ZoomOut className="size-3.5" aria-hidden="true" /></Button>
          <Button size="sm" variant="ghost" disabled={busy} onClick={reselect}>{t("regionReselect")}</Button>
          <Button id="region-copy-markdown" size="sm" variant="outline" disabled={busy} onClick={() => void copyMarkdown()}>
            {notice ? <Check className="size-3.5" aria-hidden="true" /> : <Copy className="size-3.5" aria-hidden="true" />}
            {t("regionCopyMarkdown")}
          </Button>
        </>}
        <Button id="region-save" size="sm" className="ms-auto" disabled={!selection || busy} onClick={() => void save()}><Save className="size-3.5" aria-hidden="true" />{t("regionSave")}</Button>
        <Button size="sm" variant="ghost" disabled={busy} onClick={dispose}><X className="size-3.5" aria-hidden="true" />{t("regionCancel")}</Button>
      </div>
      <Status message={busy ? busyMessage : error || notice} busy={busy} kind={error ? "error" : notice ? "success" : "normal"} />
    </section>));
  }
  const ours = (event: Event) => event.composedPath().includes(host);
  const regionAt = (event: Event) => {
    const matched = event.composedPath().find((node): node is HTMLElement => node instanceof HTMLElement);
    const element: HTMLElement | undefined = matched;
    const selectable = element ? selectableRegion(element) : false;
    if (selectable) return regionWrapper(element!);
    // Control-only overlays (for example another extension's toolbar above an
    // article) are not readable content. Fall back to the page content stacked
    // at the same point so the user can still select the article underneath.
    if (!("clientX" in event) || !("clientY" in event)) return null;
    const x = event.clientX, y = event.clientY;
    if (typeof x !== "number" || typeof y !== "number") return null;
    const fallback = smallestSelectableRegion(element?.ownerDocument ?? document, x, y);
    return fallback ? regionWrapper(fallback) : null;
  };
  window.addEventListener("pointermove", event => {
    if (ours(event) || selection || isBusy()) return;
    hovered = regionAt(event);
    draw();
  }, { capture: true, signal: abort.signal });
  const intercept = (event: Event) => {
    if (ours(event)) return;
    event.preventDefault(); event.stopImmediatePropagation();
    if (event.type === "click" && !selection && !isBusy()) {
      hovered = regionAt(event);
      if (hovered?.isConnected) { selection = new RegionSelection(hovered); draw(); render(); focusSave(); }
    }
  };
  for (const name of ["pointerdown", "pointerup", "mousedown", "mouseup", "click", "dblclick", "contextmenu"]) {
    window.addEventListener(name, intercept, { capture: true, signal: abort.signal });
  }
  window.addEventListener("keydown", event => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === "Escape") { event.preventDefault(); event.stopImmediatePropagation(); if (!isBusy()) dispose(); return; }
    if (!selection || isBusy()) return;
    const directions = { ArrowLeft: "parent", ArrowRight: "child", ArrowUp: "previousElementSibling", ArrowDown: "nextElementSibling" } as const;
    if (event.key in directions) {
      event.preventDefault(); event.stopImmediatePropagation(); adjust(directions[event.key as keyof typeof directions]);
    } else if (event.key === "Enter" && (!ours(event) || shadow.activeElement?.id === "region-save")) {
      event.preventDefault(); event.stopImmediatePropagation(); void save();
    }
  }, { capture: true, signal: abort.signal });
  window.addEventListener("scroll", draw, { capture: true, passive: true, signal: abort.signal });
  window.addEventListener("resize", draw, { signal: abort.signal });
  for (const name of ["pagehide", "hashchange", "popstate"]) window.addEventListener(name, dispose, { signal: abort.signal });
  render();
  shadow.querySelector<HTMLElement>("section")?.setAttribute("tabindex", "-1");
  shadow.querySelector<HTMLElement>("section")?.focus({ preventScroll: true });
}
