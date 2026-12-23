import type { Editor } from "@tiptap/core";
import {
  isAttachmentMoreControlTap,
  isNativeVideoAttachment,
} from "@edgeever/shared";
import {
  VIEWER_TAP_MAX_MOVE_PX,
  isInteractiveViewerBodyTarget,
  isViewerTapWithinThreshold,
  resolveViewerBodyCursorTarget,
} from "@edgeever/shared/mobile-editor";
import type { PostBridgeMessage } from "./bridge-types";
import {
  buildAttachmentTargetJson,
  buildImageTargetJson,
  getResourceIdFromHref,
  isProtectedResource,
} from "./resource-helpers";

/**
 * Evernote-style viewer shortcut: a deliberate tap (when tapToEdit is enabled)
 * or double tap on ordinary note content enters edit mode at the tapped spot.
 * Resource controls and scroll gestures keep their existing behavior.
 */
export function installViewerTapToEdit(options: {
  editor: Editor;
  editorEl: HTMLElement;
  getMode: () => "viewer" | "editor";
  getTapToEdit: () => boolean;
  hasViewerDiagram: () => boolean;
  post: PostBridgeMessage;
}) {
  const { editor, editorEl, getMode, getTapToEdit, hasViewerDiagram, post } = options;

  let touchGesture: {
    startX: number;
    startY: number;
    startTime: number;
    moved: boolean;
    multiTouch: boolean;
  } | null = null;

  const dispatchViewerBodyEdit = (event: MouseEvent, messageType: "tapEdit" | "doubleTap") => {
    if (getMode() !== "viewer" || hasViewerDiagram() || event.defaultPrevented) return;
    if (isInteractiveViewerBodyTarget(event.target)) return;
    const selection = window.getSelection();
    if (selection && !selection.isCollapsed && selection.toString().length > 0) return;
    const target = resolveViewerBodyCursorTarget(editor, {
      clientX: event.clientX,
      clientY: event.clientY,
      scrollContainer: editorEl,
    });
    event.preventDefault();
    event.stopPropagation();
    post({ type: messageType, ...target });
  };

  editorEl.addEventListener(
    "touchstart",
    (event) => {
      if (getMode() !== "viewer") {
        touchGesture = null;
        return;
      }
      if (event.touches.length > 1) {
        touchGesture = { startX: 0, startY: 0, startTime: Date.now(), moved: true, multiTouch: true };
        return;
      }
      const touch = event.touches[0];
      if (!touch) return;
      touchGesture = {
        startX: touch.clientX,
        startY: touch.clientY,
        startTime: Date.now(),
        moved: false,
        multiTouch: false,
      };
    },
    { passive: true },
  );

  editorEl.addEventListener(
    "touchmove",
    (event) => {
      if (!touchGesture) return;
      if (event.touches.length > 1) {
        touchGesture.multiTouch = true;
        touchGesture.moved = true;
        return;
      }
      const touch = event.touches[0];
      if (!touch) return;
      if (Math.hypot(touch.clientX - touchGesture.startX, touch.clientY - touchGesture.startY) > VIEWER_TAP_MAX_MOVE_PX) {
        touchGesture.moved = true;
      }
    },
    { passive: true },
  );

  editorEl.addEventListener("touchcancel", () => {
    touchGesture = null;
  }, { passive: true });

  editorEl.addEventListener("click", (event) => {
    const gesture = touchGesture;
    touchGesture = null;
    if (getMode() !== "viewer" || !getTapToEdit() || hasViewerDiagram() || event.defaultPrevented) return;
    if (gesture) {
      const validTap = !gesture.moved
        && !gesture.multiTouch
        && isViewerTapWithinThreshold({
          startX: gesture.startX,
          startY: gesture.startY,
          endX: event.clientX,
          endY: event.clientY,
          durationMs: Date.now() - gesture.startTime,
        });
      if (!validTap) return;
    }
    dispatchViewerBodyEdit(event, "tapEdit");
  });

  editorEl.addEventListener("dblclick", (event) => {
    if (getMode() !== "viewer" || getTapToEdit() || hasViewerDiagram()) return;
    dispatchViewerBodyEdit(event, "doubleTap");
  });
}

/**
 * Android parity:
 * - attachment link → always resource action sheet
 * - viewer image click → fullscreen preview
 * - viewer image long-press / contextmenu → resource action sheet
 * - editor image click inside nodeView → select + width bar (owned by nodeView)
 * - editor image ⋯ → resource action sheet (owned by nodeView)
 */
export function createResourceInteractionHandlers(options: {
  editorEl: HTMLElement;
  getMode: () => "viewer" | "editor";
  post: PostBridgeMessage;
}) {
  const { editorEl, getMode, post } = options;
  let suppressAttachmentClickUntil = 0;

  const handleResourcePointer = (event: Event, kind: "click" | "contextmenu"): boolean => {
    const target = event.target as HTMLElement | null;
    if (!target) return false;

    // Size / ⋯ / video preview controls own their gestures — never intercept from PM handleClick.
    if (
      target.closest(".edgeever-image-size-controls") ||
      target.closest(".edgeever-image-actions") ||
      target.closest(".edgeever-image-size-button") ||
      target.closest(".edgeever-video-preview-card")
    ) {
      return true;
    }

    const link = target.closest("a");
    if (link instanceof HTMLAnchorElement) {
      const href = link.getAttribute("href") || "";
      if (isProtectedResource(href) || getResourceIdFromHref(href)) {
        if (kind === "click" && Date.now() < suppressAttachmentClickUntil) {
          event.preventDefault();
          event.stopPropagation();
          return true;
        }
        const mimeType = link.getAttribute("data-attachment-mime-type")?.trim() || undefined;
        const json = buildAttachmentTargetJson(href, link.textContent || "", mimeType);
        if (json) {
          event.preventDefault();
          event.stopPropagation();
          const isVideo = isNativeVideoAttachment(link.textContent || "", mimeType, link.className);
          const moreControlTap = event instanceof MouseEvent
            && isAttachmentMoreControlTap(event, link.getBoundingClientRect());
          if (getMode() === "viewer" && kind === "click" && isVideo && !moreControlTap) {
            post({ type: "videoPreview", targetJson: json });
          } else {
            post({ type: "resourcePress", targetJson: json });
          }
          return true;
        }
      }
    }

    const img = target.closest("img");
    if (img instanceof HTMLImageElement) {
      // Custom image nodeView owns image taps (select/preview/⋯).
      if (img.closest("figure.edgeever-image-node") && kind === "click") {
        return false;
      }

      const src = img.dataset.originalSrc || img.getAttribute("src") || "";
      const protectedSrc =
        img.dataset.originalSrc ||
        (isProtectedResource(src) || getResourceIdFromHref(src) ? src : "");
      if (!protectedSrc && !getResourceIdFromHref(src)) {
        // Non-protected image — still allow preview of data: display src in viewer.
        if (getMode() === "viewer" && kind === "click" && src) {
          event.preventDefault();
          post({
            type: "imagePreview",
            source: src,
            alt: img.getAttribute("alt") || "",
          });
          return true;
        }
        return false;
      }
      const hrefForMenu = protectedSrc || src;
      const filename = img.getAttribute("alt") || "image";

      // Long-press / context menu → resource actions (editor + viewer).
      if (kind === "contextmenu") {
        const json = buildImageTargetJson(hrefForMenu, filename);
        if (json) {
          event.preventDefault();
          event.stopPropagation();
          post({ type: "resourcePress", targetJson: json });
          return true;
        }
      }

      // Viewer plain tap on bare <img> (no nodeView) → preview.
      if (getMode() === "viewer" && kind === "click") {
        event.preventDefault();
        event.stopPropagation();
        post({
          type: "imagePreview",
          source: hrefForMenu,
          alt: filename,
        });
        return true;
      }
    }

    return false;
  };

  // Long-press on images and attachments (mobile WebView often does not fire contextmenu reliably).
  let timer: ReturnType<typeof setTimeout> | null = null;
  let startTarget: { kind: "image"; el: HTMLImageElement } | { kind: "attachment"; el: HTMLAnchorElement } | null = null;
  const clear = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    startTarget = null;
  };
  editorEl.addEventListener(
    "touchstart",
    (event) => {
      const el = event.target as HTMLElement | null;
      if (el?.closest(".edgeever-video-preview-card")) return;
      const link = el?.closest<HTMLAnchorElement>('a.edgeever-attachment-link, a[href*="/api/v1/resources/"]');
      if (link instanceof HTMLAnchorElement) {
        startTarget = { kind: "attachment", el: link };
      } else {
        const img = el?.closest("img");
        if (img instanceof HTMLImageElement) startTarget = { kind: "image", el: img };
      }
      if (!startTarget) return;
      timer = setTimeout(() => {
        if (!startTarget) return;
        if (startTarget.kind === "attachment") {
          const href = startTarget.el.getAttribute("href") || "";
          const mimeType = startTarget.el.getAttribute("data-attachment-mime-type")?.trim() || undefined;
          const json = buildAttachmentTargetJson(href, startTarget.el.textContent || "", mimeType);
          if (json) {
            suppressAttachmentClickUntil = Date.now() + 700;
            post({ type: "resourcePress", targetJson: json });
          }
        } else {
          const src = startTarget.el.dataset.originalSrc || startTarget.el.getAttribute("src") || "";
          const json = buildImageTargetJson(src, startTarget.el.getAttribute("alt") || "image");
          if (json) post({ type: "resourcePress", targetJson: json });
        }
        clear();
      }, 480);
    },
    { passive: true },
  );
  editorEl.addEventListener("touchend", clear, { passive: true });
  editorEl.addEventListener("touchmove", clear, { passive: true });
  editorEl.addEventListener("touchcancel", clear, { passive: true });

  return { handleResourcePointer };
}
