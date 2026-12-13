import { useEffect, useRef } from "react";

const APP_BACK_HISTORY_MARKER = "__edgeever_app_back__";

export const isTextEntryTarget = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  Boolean(target.closest("input, textarea, select, [contenteditable='true'], [role='textbox'], .ProseMirror"));

export type BrowserBackLayer = {
  id: string;
  /** Returning false keeps the layer and its history entry for another attempt. */
  onBack: () => boolean | void;
};

let browserBackLayerCounter = 0;
let browserBackLayerPopStateAttached = false;
let browserBackLayerSuppressNextPopState = false;
const browserBackLayerStack: BrowserBackLayer[] = [];
const consumedBrowserBackLayerIds = new Set<string>();

const getBrowserBackMarker = () =>
  window.history.state && typeof window.history.state === "object"
    ? (window.history.state as Record<string, unknown>)[APP_BACK_HISTORY_MARKER]
    : null;

const removeBrowserBackLayer = (id: string) => {
  for (let index = browserBackLayerStack.length - 1; index >= 0; index -= 1) {
    if (browserBackLayerStack[index]?.id === id) {
      browserBackLayerStack.splice(index, 1);
    }
  }
};

const hasBrowserBackLayer = (id: string) => browserBackLayerStack.some((layer) => layer.id === id);

const ensureBrowserBackLayerListener = () => {
  if (browserBackLayerPopStateAttached) {
    return;
  }

  window.addEventListener("popstate", () => {
    if (browserBackLayerSuppressNextPopState) {
      browserBackLayerSuppressNextPopState = false;
      return;
    }

    const layer = browserBackLayerStack.at(-1);

    if (!layer) {
      return;
    }

    removeBrowserBackLayer(layer.id);
    if (layer.onBack() !== false) {
      consumedBrowserBackLayerIds.add(layer.id);
      return;
    }

    // The browser already consumed the history entry. Restore the layer so a
    // deferred decision (for example an unsaved-changes prompt) stays in front.
    browserBackLayerStack.push(layer);
    const currentState =
      window.history.state && typeof window.history.state === "object" ? window.history.state : {};
    window.history.pushState(
      {
        ...currentState,
        [APP_BACK_HISTORY_MARKER]: layer.id,
      },
      "",
      window.location.href
    );
  });
  browserBackLayerPopStateAttached = true;
};

export const useBrowserBackLayer = (active: boolean, onBack: () => boolean | void) => {
  const idRef = useRef("");
  const onBackRef = useRef(onBack);

  if (!idRef.current) {
    browserBackLayerCounter += 1;
    idRef.current = `edgeever-back-layer-${browserBackLayerCounter}`;
  }

  useEffect(() => {
    onBackRef.current = onBack;
  }, [onBack]);

  useEffect(() => {
    if (!active) {
      return;
    }

    ensureBrowserBackLayerListener();

    const id = idRef.current;
    consumedBrowserBackLayerIds.delete(id);
    const currentState =
      window.history.state && typeof window.history.state === "object" ? window.history.state : {};
    const layer: BrowserBackLayer = {
      id,
      onBack: () => onBackRef.current(),
    };

    browserBackLayerStack.push(layer);
    window.history.pushState(
      {
        ...currentState,
        [APP_BACK_HISTORY_MARKER]: id,
      },
      "",
      window.location.href
    );

    return () => {
      removeBrowserBackLayer(id);

      window.setTimeout(() => {
        const alreadyConsumed = consumedBrowserBackLayerIds.delete(id);
        if (alreadyConsumed || hasBrowserBackLayer(id) || getBrowserBackMarker() !== id) {
          return;
        }

        browserBackLayerSuppressNextPopState = true;
        window.history.back();
      }, 0);
    };
  }, [active]);
};
