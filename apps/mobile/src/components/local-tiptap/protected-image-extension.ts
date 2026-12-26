import Image from "@tiptap/extension-image";
import { getImageReferrerPolicy } from "@edgeever/shared";
import {
  IMAGE_WIDTH_PRESETS,
  clampImageWidth,
  parseImageWidth,
} from "@edgeever/shared/image-display";
import {
  getMobileEditorCopy,
  getMobileEditorImageScaleLabel,
  getMobileEditorImageWidthPresetLabel,
  type MobileEditorLocale,
} from "@edgeever/shared/mobile-editor";
import { isMobileImageUploadPlaceholderSource } from "../../lib/mobile-image-upload-placeholder";
import {
  applyImageWidth,
  buildImageResourceTargetJson,
  buildMobileImagePreviewPayload,
  normalizeProtectedResourceSource,
  resolveUrl,
} from "./resource-helpers";

const createMobileImageSizeControls = (
  locale: MobileEditorLocale,
  updateWidth: (width: number) => void,
) => {
  const controls = document.createElement("div");
  controls.className = "edgeever-image-size-controls";
  controls.contentEditable = "false";
  controls.hidden = true;
  controls.setAttribute("role", "group");
  controls.setAttribute("aria-label", getMobileEditorImageScaleLabel(locale));

  const buttons = IMAGE_WIDTH_PRESETS.map((preset) => {
    const button = document.createElement("button");
    const label = getMobileEditorImageWidthPresetLabel(preset.id, locale);
    button.type = "button";
    button.className = "edgeever-image-size-button";
    button.setAttribute("aria-label", label);
    button.setAttribute("aria-pressed", "false");

    const labelNode = document.createElement("span");
    labelNode.textContent = label;
    button.append(labelNode);

    button.addEventListener("pointerdown", (event) => {
      event.preventDefault();
      event.stopPropagation();
    });
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      updateWidth(preset.width);
    });
    controls.append(button);
    return { button, width: preset.width };
  });

  return {
    dom: controls,
    setActiveWidth: (width: number) => {
      for (const item of buttons) {
        const active = item.width === width;
        item.button.classList.toggle("is-active", active);
        item.button.setAttribute("aria-pressed", String(active));
      }
    },
    setVisible: (visible: boolean) => {
      controls.hidden = !visible;
    },
  };
};

export const createProtectedImageExtension = (
  baseUrl: string,
  locale: MobileEditorLocale,
  loadResource: (source: string) => Promise<string | null>,
  options?: {
    readOnly?: boolean | (() => boolean);
    onResourcePress?: (targetJson: string) => void | Promise<void>;
    onImagePreview?: (payloadJson: string) => void | Promise<void>;
  },
) => Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      width: {
        default: null,
        parseHTML: (element) =>
          parseImageWidth(element.getAttribute("data-width") ?? element.getAttribute("width") ?? element.style.width),
        renderHTML: (attributes) => {
          const width = parseImageWidth(attributes.width);
          return width ? { "data-width": String(width), style: `width: ${width}%` } : {};
        },
      },
    };
  },
  addNodeView() {
    return ({ editor, getPos, node }) => {
      const isReadOnly = () => {
        const option = options?.readOnly;
        const fromOption = typeof option === "function" ? option() : Boolean(option);
        return fromOption || !editor.isEditable;
      };
      const readOnly = isReadOnly();
      const updateWidth = (width: number) => {
        if (isReadOnly()) {
          return;
        }
        const position = getPos();
        if (typeof position !== "number") {
          return;
        }
        editor
          .chain()
          .focus()
          .setNodeSelection(position)
          .updateAttributes("image", { width: clampImageWidth(width) })
          .run();
      };
      const sizeControls = createMobileImageSizeControls(locale, updateWidth);
      if (readOnly) {
        sizeControls.setVisible(false);
      }

      const emitImageResourcePress = (figure: HTMLElement) => {
        const targetJson = buildImageResourceTargetJson(figure);
        if (!targetJson || !options?.onResourcePress) return false;
        void options.onResourcePress(targetJson);
        return true;
      };

      const emitImagePreview = (figure: HTMLElement) => {
        if (!options?.onImagePreview) return false;
        const source = figure.dataset.resourceHref ?? "";
        if (!source) return false;
        void options.onImagePreview(buildMobileImagePreviewPayload(figure));
        return true;
      };

      const bindImageActionButton = (figure: HTMLElement, button: HTMLButtonElement) => {
        // Only stop bubbling so the editor doesn't steal focus/selection.
        // preventDefault on pointerdown suppresses click on Android WebView.
        button.addEventListener("pointerdown", (event) => {
          event.stopPropagation();
        });
        button.addEventListener("click", (event) => {
          event.preventDefault();
          event.stopPropagation();
          emitImageResourcePress(figure);
        });
      };

      if (isMobileImageUploadPlaceholderSource(node.attrs.src)) {
        const placeholder = document.createElement("div");
        placeholder.className = "edgeever-image-upload-placeholder";
        placeholder.contentEditable = "false";
        placeholder.setAttribute("role", "status");
        placeholder.setAttribute("aria-live", "polite");

        const preview = document.createElement("img");
        preview.className = "edgeever-image-upload-preview";
        preview.alt = "";
        const previewSource = String(node.attrs.title ?? "");
        if (previewSource) {
          const previewReferrerPolicy = getImageReferrerPolicy(previewSource);
          if (previewReferrerPolicy) {
            preview.referrerPolicy = previewReferrerPolicy;
          }
          preview.src = previewSource;
        }

        const overlay = document.createElement("div");
        overlay.className = "edgeever-image-upload-overlay";
        const spinner = document.createElement("span");
        spinner.className = "edgeever-image-upload-spinner";
        spinner.setAttribute("aria-hidden", "true");
        overlay.append(spinner, getMobileEditorCopy(locale).image.uploading);
        if (previewSource) {
          placeholder.append(preview);
        }
        placeholder.append(overlay, sizeControls.dom);
        sizeControls.setActiveWidth(applyImageWidth(placeholder, node.attrs));

        let requestId = 0;
        let renderedSource = String(node.attrs.src ?? "");
        let latestCompletedAttributes: Record<string, unknown> | null = null;
        let completed = false;
        let selected = false;

        const showCompletedLoadFailed = () => {
          overlay.replaceChildren();
          const retryButton = document.createElement("button");
          retryButton.type = "button";
          retryButton.className = "edgeever-image-retry-button edgeever-image-retry-button-overlay";
          retryButton.textContent = getMobileEditorCopy(locale).image.loadFailedRetry;
          retryButton.addEventListener("pointerdown", (event) => {
            event.stopPropagation();
          });
          retryButton.addEventListener("click", (event) => {
            event.preventDefault();
            event.stopPropagation();
            if (latestCompletedAttributes) {
              loadCompletedImage(latestCompletedAttributes);
            }
          });
          overlay.append(retryButton);
        };

        const applyImageAttributes = (attributes: Record<string, unknown>) => {
          preview.alt = String(attributes.alt ?? "");
          const title = String(attributes.title ?? "");
          if (title && !title.startsWith("data:")) {
            preview.title = title;
          } else {
            preview.removeAttribute("title");
          }
        };

        const revealLoadedImage = (
          displaySource: string,
          attributes: Record<string, unknown>,
          activeRequestId: number,
        ) => {
          const preload = document.createElement("img");
          const preloadReferrerPolicy = getImageReferrerPolicy(displaySource);
          if (preloadReferrerPolicy) {
            preload.referrerPolicy = preloadReferrerPolicy;
          }
          preload.onload = () => {
            if (activeRequestId !== requestId) {
              return;
            }
            applyImageAttributes(attributes);
            preview.src = displaySource;
            preview.className = "";
            overlay.remove();
            placeholder.className = "edgeever-image-upload-result";
            completed = true;
            if (selected) {
              placeholder.classList.add("is-selected");
              sizeControls.setVisible(true);
            }
            placeholder.removeAttribute("role");
            placeholder.removeAttribute("aria-live");
          };
          // Keep the upload preview until decode succeeds — never swap to a
          // 401-prone bare resource URL that flashes a broken icon.
          preload.onerror = () => {
            if (activeRequestId !== requestId) {
              return;
            }
            showCompletedLoadFailed();
          };
          preload.src = displaySource;
        };

        const loadCompletedImage = (attributes: Record<string, unknown>) => {
          requestId += 1;
          const activeRequestId = requestId;
          const source = String(attributes.src ?? "");
          renderedSource = source;
          latestCompletedAttributes = attributes;
          overlay.replaceChildren(spinner, getMobileEditorCopy(locale).image.uploading);
          const protectedSource = normalizeProtectedResourceSource(source, baseUrl);
          if (!protectedSource) {
            revealLoadedImage(resolveUrl(source, baseUrl), attributes, activeRequestId);
            return;
          }

          void loadResource(protectedSource)
            .then((dataUrl) => {
              if (activeRequestId !== requestId) {
                return;
              }
              if (dataUrl) {
                revealLoadedImage(dataUrl, attributes, activeRequestId);
                return;
              }
              showCompletedLoadFailed();
            })
            .catch(() => {
              if (activeRequestId === requestId) {
                showCompletedLoadFailed();
              }
            });
        };

        return {
          dom: placeholder,
          update: (updatedNode) => {
            if (updatedNode.type !== node.type) {
              return false;
            }
            const source = String(updatedNode.attrs.src ?? "");
            sizeControls.setActiveWidth(applyImageWidth(placeholder, updatedNode.attrs));
            if (isMobileImageUploadPlaceholderSource(source)) {
              return true;
            }
            if (source === renderedSource) {
              applyImageAttributes(updatedNode.attrs);
              return true;
            }
            loadCompletedImage(updatedNode.attrs);
            return true;
          },
          selectNode: () => {
            selected = true;
            if (completed) {
              placeholder.classList.add("is-selected");
              sizeControls.setVisible(true);
            }
          },
          deselectNode: () => {
            selected = false;
            placeholder.classList.remove("is-selected");
            sizeControls.setVisible(false);
          },
          destroy: () => {
            requestId += 1;
          },
        };
      }

      const wrapper = document.createElement("figure");
      wrapper.className = "edgeever-image-node is-loading";
      wrapper.contentEditable = "false";
      wrapper.setAttribute("role", "img");
      wrapper.setAttribute("aria-busy", "true");

      const loading = document.createElement("div");
      loading.className = "edgeever-image-loading";
      loading.setAttribute("aria-hidden", "true");
      const spinner = document.createElement("span");
      spinner.className = "edgeever-image-upload-spinner";
      loading.append(spinner);

      const image = document.createElement("img");
      // Never leave <img> without a successful src — empty/401 src paints the
      // browser broken-image glyph before the authenticated data URL arrives.
      image.hidden = true;

      const actionButton = document.createElement("button");
      actionButton.type = "button";
      actionButton.className = "edgeever-image-actions";
      actionButton.contentEditable = "false";
      actionButton.hidden = true;
      actionButton.setAttribute("aria-label", getMobileEditorCopy(locale).image.actions);
      actionButton.textContent = "⋯";
      bindImageActionButton(wrapper, actionButton);

      let longPressTimer: ReturnType<typeof setTimeout> | null = null;
      let longPressStart: { x: number; y: number } | null = null;
      let suppressNextImageClickUntil = 0;

      const clearLongPress = () => {
        if (longPressTimer !== null) {
          window.clearTimeout(longPressTimer);
          longPressTimer = null;
        }
        longPressStart = null;
      };

      image.addEventListener(
        "touchstart",
        (event) => {
          clearLongPress();
          if (event.touches.length !== 1) return;
          const touch = event.touches[0];
          if (!touch) return;
          longPressStart = { x: touch.clientX, y: touch.clientY };
          longPressTimer = window.setTimeout(() => {
            longPressTimer = null;
            longPressStart = null;
            suppressNextImageClickUntil = Date.now() + 500;
            emitImageResourcePress(wrapper);
          }, 480);
        },
        { passive: true },
      );
      image.addEventListener(
        "touchmove",
        (event) => {
          if (!longPressStart || event.touches.length !== 1) {
            clearLongPress();
            return;
          }
          const touch = event.touches[0];
          if (!touch || Math.hypot(touch.clientX - longPressStart.x, touch.clientY - longPressStart.y) > 10) {
            clearLongPress();
          }
        },
        { passive: true },
      );
      image.addEventListener("touchend", clearLongPress, { passive: true });
      image.addEventListener("touchcancel", clearLongPress, { passive: true });

      image.addEventListener("click", (event) => {
        if (Date.now() < suppressNextImageClickUntil) {
          event.preventDefault();
          event.stopPropagation();
          return;
        }
        if (!isReadOnly()) {
          return;
        }
        // Ignore taps that originated on the ⋯ control (event target would be button).
        if (event.target instanceof Element && event.target.closest(".edgeever-image-actions")) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        emitImagePreview(wrapper);
      });
      wrapper.append(loading, image, actionButton, sizeControls.dom);
      const imageType = node.type;
      let requestId = 0;
      let renderedSource = "";
      let latestAttributes: Record<string, unknown> = node.attrs;
      let displayReady = false;
      let selected = false;

      const syncOverlayControls = () => {
        const showEditorControls = !isReadOnly() && selected && displayReady;
        actionButton.hidden = !showEditorControls;
        sizeControls.setVisible(showEditorControls);
      };

      const clearRequest = () => {
        requestId += 1;
        clearLongPress();
      };

      const setImagePhase = (phase: "loading" | "ready" | "failed") => {
        wrapper.classList.toggle("is-loading", phase === "loading");
        wrapper.classList.toggle("is-failed", phase === "failed");
        wrapper.setAttribute("aria-busy", phase === "loading" ? "true" : "false");
        loading.hidden = phase === "ready";
        image.hidden = phase !== "ready";
        syncOverlayControls();
        if (phase === "failed") {
          loading.replaceChildren();
          const retryButton = document.createElement("button");
          retryButton.type = "button";
          retryButton.className = "edgeever-image-retry-button";
          retryButton.textContent = getMobileEditorCopy(locale).image.loadFailedRetry;
          retryButton.addEventListener("pointerdown", (event) => {
            event.stopPropagation();
          });
          retryButton.addEventListener("click", (event) => {
            event.preventDefault();
            event.stopPropagation();
            renderNode(latestAttributes, true);
          });
          loading.append(retryButton);
          loading.hidden = false;
        } else if (phase === "loading") {
          loading.replaceChildren(spinner);
        }
      };

      const applyImageMeta = (attributes: Record<string, unknown>) => {
        const alt = String(attributes.alt ?? "");
        const title = String(attributes.title ?? "");
        const source = String(attributes.src ?? "");
        wrapper.dataset.resourceHref = source;
        wrapper.dataset.resourceFilename = alt || title;
        image.alt = alt;
        if (alt) {
          wrapper.setAttribute("aria-label", alt);
        } else {
          wrapper.removeAttribute("aria-label");
        }
        const referrerPolicy = getImageReferrerPolicy(source);
        if (referrerPolicy) {
          image.referrerPolicy = referrerPolicy;
        } else {
          image.removeAttribute("referrerpolicy");
        }
        if (title) {
          image.title = title;
        } else {
          image.removeAttribute("title");
        }
      };

      /** Decode off-DOM first so the visible <img> never paints a broken glyph. */
      const revealDisplaySource = (displaySource: string, activeRequestId: number) => {
        const preload = document.createElement("img");
        const preloadReferrerPolicy = getImageReferrerPolicy(displaySource);
        if (preloadReferrerPolicy) {
          preload.referrerPolicy = preloadReferrerPolicy;
        }
        preload.onload = () => {
          if (activeRequestId !== requestId) {
            return;
          }
          image.src = displaySource;
          displayReady = true;
          setImagePhase("ready");
        };
        preload.onerror = () => {
          if (activeRequestId !== requestId) {
            return;
          }
          displayReady = false;
          image.removeAttribute("src");
          setImagePhase("failed");
        };
        preload.src = displaySource;
      };

      const renderNode = (attributes: Record<string, unknown>, forceReload = false) => {
        latestAttributes = attributes;
        sizeControls.setActiveWidth(applyImageWidth(wrapper, attributes));
        applyImageMeta(attributes);
        const source = String(attributes.src ?? "");

        // Width / alt-only updates must not tear down a successfully loaded image.
        if (!forceReload && source === renderedSource && displayReady && image.getAttribute("src")) {
          return;
        }

        clearRequest();
        renderedSource = source;
        displayReady = false;
        image.removeAttribute("src");
        setImagePhase("loading");

        const activeRequestId = requestId;
        const protectedSource = normalizeProtectedResourceSource(source, baseUrl);
        if (!protectedSource) {
          revealDisplaySource(resolveUrl(source, baseUrl), activeRequestId);
          return;
        }

        void loadResource(protectedSource)
          .then((dataUrl) => {
            if (activeRequestId !== requestId) {
              return;
            }
            // Do not fall back to an unauthenticated absolute URL — that 401s and
            // briefly shows the broken-image icon before any error UI.
            if (!dataUrl) {
              setImagePhase("failed");
              return;
            }
            revealDisplaySource(dataUrl, activeRequestId);
          })
          .catch(() => {
            if (activeRequestId === requestId) {
              setImagePhase("failed");
            }
          });
      };

      renderNode(node.attrs);

      return {
        dom: wrapper,
        update: (updatedNode) => {
          if (updatedNode.type !== imageType) {
            return false;
          }
          renderNode(updatedNode.attrs);
          return true;
        },
        selectNode: () => {
          selected = true;
          wrapper.classList.add("is-selected");
          syncOverlayControls();
        },
        deselectNode: () => {
          selected = false;
          wrapper.classList.remove("is-selected");
          syncOverlayControls();
        },
        destroy: clearRequest,
      };
    };
  },
}).configure({
  allowBase64: false,
  inline: false,
});
