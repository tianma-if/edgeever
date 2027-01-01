export const MAC_TITLE_BAR_STYLE = "hiddenInset";
export const WIN_TITLE_BAR_STYLE = "overlay";

// Aligns the 12px traffic light dots (52px total width) vertically with the
// 36px workspace top row and horizontally with the 12px sidebar content inset.
export const MAC_TRAFFIC_LIGHT_POSITION = Object.freeze({ x: 12, y: 12 });

export const WIN_TITLE_BAR_OVERLAY_HEIGHT = 36;
export const WIN_TITLE_BAR_OVERLAY_COLOR = "#00000000";
export const WIN_TITLE_BAR_SYMBOL_LIGHT = "#2a3037";
export const WIN_TITLE_BAR_SYMBOL_DARK = "#eceff3";

const HEX_COLOR_PATTERN = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

const normalizeHexColor = (value, fallback) => (
  typeof value === "string" && HEX_COLOR_PATTERN.test(value.trim())
    ? value.trim()
    : fallback
);

export const desktopWindowTitleBarStyle = (platform = process.platform) => {
  if (platform === "darwin") return MAC_TITLE_BAR_STYLE;
  if (platform === "win32") return WIN_TITLE_BAR_STYLE;
  return "default";
};

export const resolveWindowsTitleBarOverlay = ({
  dark = false,
  color,
  symbolColor,
  height,
} = {}) => {
  const numericHeight = typeof height === "number" && Number.isFinite(height)
    ? Math.max(28, Math.min(64, Math.round(height)))
    : WIN_TITLE_BAR_OVERLAY_HEIGHT;
  return {
    color: normalizeHexColor(color, WIN_TITLE_BAR_OVERLAY_COLOR),
    symbolColor: normalizeHexColor(
      symbolColor,
      dark ? WIN_TITLE_BAR_SYMBOL_DARK : WIN_TITLE_BAR_SYMBOL_LIGHT,
    ),
    height: numericHeight,
  };
};

export const desktopWindowTitleBarOptions = (
  platform = process.platform,
  { dark = false } = {},
) => {
  if (platform === "darwin") {
    return {
      titleBarStyle: MAC_TITLE_BAR_STYLE,
      trafficLightPosition: { ...MAC_TRAFFIC_LIGHT_POSITION },
    };
  }
  if (platform === "win32") {
    return {
      titleBarStyle: "hidden",
      titleBarOverlay: resolveWindowsTitleBarOverlay({ dark }),
    };
  }
  return {};
};

export const applyWindowsTitleBarOverlay = (
  window,
  input,
  { platform = process.platform } = {},
) => {
  if (platform !== "win32" || !window || window.isDestroyed?.()) return false;
  if (typeof window.setTitleBarOverlay !== "function") return false;
  try {
    window.setTitleBarOverlay(resolveWindowsTitleBarOverlay(input && typeof input === "object" ? input : {}));
    return true;
  } catch {
    return false;
  }
};

export const isWindowFullScreen = (window, fallback = false) => {
  if (!window || window.isDestroyed?.()) return false;
  if (typeof window.isFullScreen === "function" && window.isFullScreen()) return true;
  if (typeof window.isSimpleFullScreen === "function" && window.isSimpleFullScreen()) return true;
  if (typeof window.isFullScreen === "function" || typeof window.isSimpleFullScreen === "function") return false;
  return Boolean(fallback);
};

export const attachWindowFullscreenSync = (window, { platform = process.platform } = {}) => {
  if ((platform !== "darwin" && platform !== "win32") || !window || typeof window.on !== "function") {
    return () => {};
  }

  let htmlFullScreen = false;
  const emit = (nativeFullScreenFallback) => {
    if (window.isDestroyed?.()) return;
    const fullscreen = htmlFullScreen || isWindowFullScreen(window, nativeFullScreenFallback);
    window.webContents?.send?.("desktop:window-fullscreen-changed", fullscreen);
  };

  const onEnter = () => emit(true);
  const onLeave = () => emit(false);
  const onEnterHtml = () => {
    htmlFullScreen = true;
    emit(true);
  };
  const onLeaveHtml = () => {
    htmlFullScreen = false;
    emit(false);
  };

  window.on("enter-full-screen", onEnter);
  window.on("leave-full-screen", onLeave);
  window.on("enter-html-full-screen", onEnterHtml);
  window.on("leave-html-full-screen", onLeaveHtml);

  return () => {
    window.removeListener?.("enter-full-screen", onEnter);
    window.removeListener?.("leave-full-screen", onLeave);
    window.removeListener?.("enter-html-full-screen", onEnterHtml);
    window.removeListener?.("leave-html-full-screen", onLeaveHtml);
  };
};
