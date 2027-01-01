export const MAC_TITLE_BAR_STYLE = "hiddenInset";

// Aligns the 12px traffic light dots (52px total width) vertically with the
// 36px workspace top row and horizontally with the 12px sidebar content inset.
export const MAC_TRAFFIC_LIGHT_POSITION = Object.freeze({ x: 12, y: 12 });

export const desktopWindowTitleBarStyle = (platform = process.platform) => (
  platform === "darwin" ? MAC_TITLE_BAR_STYLE : "default"
);

export const desktopWindowTitleBarOptions = (platform = process.platform) => (
  platform === "darwin"
    ? {
        titleBarStyle: MAC_TITLE_BAR_STYLE,
        trafficLightPosition: { ...MAC_TRAFFIC_LIGHT_POSITION },
      }
    : {}
);

export const isWindowFullScreen = (window, fallback = false) => {
  if (!window || window.isDestroyed?.()) return false;
  if (typeof window.isFullScreen === "function" && window.isFullScreen()) return true;
  if (typeof window.isSimpleFullScreen === "function" && window.isSimpleFullScreen()) return true;
  if (typeof window.isFullScreen === "function" || typeof window.isSimpleFullScreen === "function") return false;
  return Boolean(fallback);
};

export const attachWindowFullscreenSync = (window, { platform = process.platform } = {}) => {
  if (platform !== "darwin" || !window || typeof window.on !== "function") {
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
