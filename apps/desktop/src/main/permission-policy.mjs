import { isAllowedAppNavigation } from "./window-open-policy.mjs";

/**
 * Allow HTML fullscreen and audio-only microphone capture only for trusted app
 * main frames; keep camera and all other session permission requests denied.
 */
const isAudioOnlyMediaRequest = (details) => (
  Array.isArray(details?.mediaTypes)
  && details.mediaTypes.length > 0
  && details.mediaTypes.every((type) => type === "audio")
);

export const createPermissionRequestHandler = ({ isAppWebContents, getRendererUrl, requestAudioAccess }) => (
  (webContents, permission, callback, details) => {
    const isFullscreen = permission === "fullscreen";
    const isAudioMedia = permission === "media" && isAudioOnlyMediaRequest(details);
    if (!isFullscreen && !isAudioMedia) {
      callback(false);
      return;
    }
    if (!webContents || webContents.isDestroyed?.() || !isAppWebContents(webContents)) {
      callback(false);
      return;
    }
    if (details?.isMainFrame === false) {
      callback(false);
      return;
    }
    const requestUrl = typeof details?.requestingUrl === "string" && details.requestingUrl
      ? details.requestingUrl
      : webContents.getURL?.() ?? "";
    if (!isAllowedAppNavigation(requestUrl, getRendererUrl())) {
      callback(false);
      return;
    }
    if (isAudioMedia && typeof requestAudioAccess === "function") {
      Promise.resolve()
        .then(() => requestAudioAccess())
        .then((granted) => callback(Boolean(granted)))
        .catch(() => callback(false));
      return;
    }
    callback(true);
  }
);
