import { isAllowedAppNavigation } from "./window-open-policy.mjs";

/**
 * Allow HTML fullscreen only for trusted app main frames; keep all other
 * session permission requests denied.
 */
export const createPermissionRequestHandler = ({ isAppWebContents, getRendererUrl }) => (
  (webContents, permission, callback, details) => {
    if (permission !== "fullscreen") {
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
    callback(isAllowedAppNavigation(requestUrl, getRendererUrl()));
  }
);
