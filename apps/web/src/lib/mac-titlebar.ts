import { useSyncExternalStore } from "react";

export const DEFAULT_COLLAPSED_SIDEBAR_WIDTH_PX = 56;
export const MAC_INSET_COLLAPSED_SIDEBAR_WIDTH_PX = 76;

export const WIN_OVERLAY_SYMBOL_LIGHT = "#2a3037";
export const WIN_OVERLAY_SYMBOL_DARK = "#eceff3";

type DesktopTitleBarBridge = Pick<
  EdgeEverDesktopBridge,
  "isAvailable" | "titleBarStyle" | "isFullScreen" | "onFullScreenChange" | "setTitleBarOverlay"
>;

export type DesktopTitleBarMode = "mac-inset" | "win-overlay" | "default";

export type MacTitleBarState = {
  mode: DesktopTitleBarMode;
  integrated: boolean;
  windowsOverlay: boolean;
  fullscreen: boolean;
};

let currentState: MacTitleBarState = {
  mode: "default",
  integrated: false,
  windowsOverlay: false,
  fullscreen: false,
};

const listeners = new Set<() => void>();

const notify = () => {
  for (const listener of listeners) {
    listener();
  }
};

const setState = (next: MacTitleBarState) => {
  if (
    currentState.mode === next.mode
    && currentState.integrated === next.integrated
    && currentState.windowsOverlay === next.windowsOverlay
    && currentState.fullscreen === next.fullscreen
  ) {
    return;
  }
  currentState = next;
  notify();
};

export const isMacIntegratedTitleBar = (
  bridge: Partial<DesktopTitleBarBridge> | undefined = typeof window !== "undefined" ? window.edgeeverDesktop : undefined,
): boolean => bridge?.isAvailable === true && bridge?.titleBarStyle === "hiddenInset";

export const isWindowsOverlayTitleBar = (
  bridge: Partial<DesktopTitleBarBridge> | undefined = typeof window !== "undefined" ? window.edgeeverDesktop : undefined,
): boolean => bridge?.isAvailable === true && bridge?.titleBarStyle === "overlay";

export const resolveDesktopTitleBarMode = (
  bridge: Partial<DesktopTitleBarBridge> | undefined = typeof window !== "undefined" ? window.edgeeverDesktop : undefined,
): DesktopTitleBarMode => {
  if (isMacIntegratedTitleBar(bridge)) return "mac-inset";
  if (isWindowsOverlayTitleBar(bridge)) return "win-overlay";
  return "default";
};

export const applyMacTitleBarAttributes = (
  doc: Pick<Document, "documentElement"> | undefined,
  state: MacTitleBarState,
) => {
  const root = doc?.documentElement;
  if (!root) return;
  if (state.mode === "mac-inset") {
    root.dataset.edgeeverMacTitlebar = "inset";
    root.dataset.edgeeverMacFullscreen = state.fullscreen ? "true" : "false";
    root.dataset.edgeeverWindowFullscreen = state.fullscreen ? "true" : "false";
    delete root.dataset.edgeeverWinTitlebar;
    return;
  }
  if (state.mode === "win-overlay") {
    root.dataset.edgeeverWinTitlebar = "overlay";
    root.dataset.edgeeverWindowFullscreen = state.fullscreen ? "true" : "false";
    delete root.dataset.edgeeverMacTitlebar;
    delete root.dataset.edgeeverMacFullscreen;
    return;
  }
  delete root.dataset.edgeeverMacTitlebar;
  delete root.dataset.edgeeverMacFullscreen;
  delete root.dataset.edgeeverWinTitlebar;
  delete root.dataset.edgeeverWindowFullscreen;
};

export const getCollapsedSidebarWidthPx = (state: MacTitleBarState): number => (
  state.integrated && !state.fullscreen
    ? MAC_INSET_COLLAPSED_SIDEBAR_WIDTH_PX
    : DEFAULT_COLLAPSED_SIDEBAR_WIDTH_PX
);

const isDocumentDark = (doc: Pick<Document, "documentElement"> | undefined): boolean =>
  Boolean(doc?.documentElement?.classList?.contains?.("dark"));

const syncWindowsOverlayAppearance = (
  doc: Pick<Document, "documentElement"> | undefined,
  bridge: Partial<DesktopTitleBarBridge> | undefined,
  lastDarkRef: { value: boolean | null },
) => {
  if (!bridge?.setTitleBarOverlay) return;
  const dark = isDocumentDark(doc);
  if (lastDarkRef.value === dark) return;
  lastDarkRef.value = dark;
  void Promise.resolve(
    bridge.setTitleBarOverlay({
      dark,
      symbolColor: dark ? WIN_OVERLAY_SYMBOL_DARK : WIN_OVERLAY_SYMBOL_LIGHT,
    }),
  ).catch(() => undefined);
};

let activeCleanup: (() => void) | null = null;

export const installMacTitleBarSync = (
  doc: Pick<Document, "documentElement"> | undefined = typeof document !== "undefined" ? document : undefined,
  bridge: Partial<DesktopTitleBarBridge> | undefined = typeof window !== "undefined" ? window.edgeeverDesktop : undefined,
): (() => void) => {
  activeCleanup?.();
  activeCleanup = null;

  const mode = resolveDesktopTitleBarMode(bridge);
  if (mode === "default") {
    const next: MacTitleBarState = {
      mode: "default",
      integrated: false,
      windowsOverlay: false,
      fullscreen: false,
    };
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

  const buildState = (fullscreen: boolean): MacTitleBarState => ({
    mode,
    integrated: mode === "mac-inset",
    windowsOverlay: mode === "win-overlay",
    fullscreen,
  });

  const initialState = buildState(initialFullscreen);
  setState(initialState);
  applyMacTitleBarAttributes(doc, initialState);

  const unsubscribeFullscreen = bridge?.onFullScreenChange?.((fullscreen) => {
    const updated = buildState(Boolean(fullscreen));
    setState(updated);
    applyMacTitleBarAttributes(doc, updated);
  });

  let themeObserver: MutationObserver | null = null;
  if (mode === "win-overlay") {
    const lastDarkRef: { value: boolean | null } = { value: null };
    syncWindowsOverlayAppearance(doc, bridge, lastDarkRef);
    const root = doc?.documentElement;
    if (
      typeof MutationObserver !== "undefined"
      && root
      && typeof Node !== "undefined"
      && root instanceof Node
    ) {
      themeObserver = new MutationObserver(() => {
        syncWindowsOverlayAppearance(doc, bridge, lastDarkRef);
      });
      themeObserver.observe(root, {
        attributes: true,
        attributeFilter: ["class", "data-edgeever-extension-theme"],
      });
    }
  }

  const cleanup = () => {
    unsubscribeFullscreen?.();
    themeObserver?.disconnect();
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
