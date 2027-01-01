import { useSyncExternalStore } from "react";

export const DEFAULT_COLLAPSED_SIDEBAR_WIDTH_PX = 56;
export const MAC_INSET_COLLAPSED_SIDEBAR_WIDTH_PX = 76;

type MacTitleBarBridge = Pick<
  EdgeEverDesktopBridge,
  "isAvailable" | "titleBarStyle" | "isFullScreen" | "onFullScreenChange"
>;

export type MacTitleBarState = {
  integrated: boolean;
  fullscreen: boolean;
};

let currentState: MacTitleBarState = {
  integrated: false,
  fullscreen: false,
};

const listeners = new Set<() => void>();

const notify = () => {
  for (const listener of listeners) {
    listener();
  }
};

const setState = (next: MacTitleBarState) => {
  if (currentState.integrated === next.integrated && currentState.fullscreen === next.fullscreen) {
    return;
  }
  currentState = next;
  notify();
};

export const isMacIntegratedTitleBar = (
  bridge: Partial<MacTitleBarBridge> | undefined = typeof window !== "undefined" ? window.edgeeverDesktop : undefined,
): boolean => bridge?.isAvailable === true && bridge?.titleBarStyle === "hiddenInset";

export const applyMacTitleBarAttributes = (
  doc: Pick<Document, "documentElement"> | undefined,
  state: MacTitleBarState,
) => {
  const root = doc?.documentElement;
  if (!root) return;
  if (!state.integrated) {
    delete root.dataset.edgeeverMacTitlebar;
    delete root.dataset.edgeeverMacFullscreen;
    return;
  }
  root.dataset.edgeeverMacTitlebar = "inset";
  root.dataset.edgeeverMacFullscreen = state.fullscreen ? "true" : "false";
};

export const getCollapsedSidebarWidthPx = (state: MacTitleBarState): number => (
  state.integrated && !state.fullscreen
    ? MAC_INSET_COLLAPSED_SIDEBAR_WIDTH_PX
    : DEFAULT_COLLAPSED_SIDEBAR_WIDTH_PX
);

let activeCleanup: (() => void) | null = null;

export const installMacTitleBarSync = (
  doc: Pick<Document, "documentElement"> | undefined = typeof document !== "undefined" ? document : undefined,
  bridge: Partial<MacTitleBarBridge> | undefined = typeof window !== "undefined" ? window.edgeeverDesktop : undefined,
): (() => void) => {
  activeCleanup?.();
  activeCleanup = null;

  if (!isMacIntegratedTitleBar(bridge)) {
    const next: MacTitleBarState = { integrated: false, fullscreen: false };
    setState(next);
    applyMacTitleBarAttributes(doc, next);
    return () => {};
  }

  let initialFullscreen = false;
  try {
    initialFullscreen = Boolean(bridge?.isFullScreen?.());
  } catch {
    initialFullscreen = false;
  }

  const initialState: MacTitleBarState = {
    integrated: true,
    fullscreen: initialFullscreen,
  };
  setState(initialState);
  applyMacTitleBarAttributes(doc, initialState);

  const unsubscribe = bridge?.onFullScreenChange?.((fullscreen) => {
    const updated: MacTitleBarState = {
      integrated: true,
      fullscreen: Boolean(fullscreen),
    };
    setState(updated);
    applyMacTitleBarAttributes(doc, updated);
  });

  const cleanup = () => {
    unsubscribe?.();
    if (activeCleanup === cleanup) {
      activeCleanup = null;
    }
  };
  activeCleanup = cleanup;
  return cleanup;
};

const subscribeMacTitleBar = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const getMacTitleBarState = (): MacTitleBarState => currentState;

export const useMacTitleBarState = (): MacTitleBarState =>
  useSyncExternalStore(subscribeMacTitleBar, getMacTitleBarState, getMacTitleBarState);
