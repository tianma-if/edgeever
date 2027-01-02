import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { downloadContentDispositionFromRequest, resourceIdFromRequest } from "./resource-url.mjs";

export const isExternalDownloadUrl = (targetUrl) => {
  if (typeof targetUrl !== "string" || !targetUrl) return false;
  try {
    const target = new URL(targetUrl);
    return ["http:", "https:"].includes(target.protocol)
      && !target.username && !target.password;
  } catch { return false; }
};

export const downloadExternalUrl = (webContents, url, { timeoutMs = 15_000 } = {}) => {
  if (!isExternalDownloadUrl(url) || !webContents || typeof webContents.downloadURL !== "function") {
    return Promise.resolve({ ok: false, state: "invalid" });
  }
  const normalizedUrl = new URL(url).href;
  const targetSession = webContents.session;
  if (!targetSession || typeof targetSession.on !== "function") {
    webContents.downloadURL(normalizedUrl);
    return Promise.resolve({ ok: true, state: "started" });
  }

  return new Promise((resolve) => {
    let settled = false;
    let timer = null;
    const matchesItem = (item, itemContents) => {
      if (itemContents && itemContents !== webContents) return false;
      const itemUrl = typeof item?.getURL === "function" ? item.getURL() : "";
      const chain = typeof item?.getURLChain === "function" ? item.getURLChain() : [];
      return itemUrl === normalizedUrl
        || itemUrl === url
        || (Array.isArray(chain) && (chain.includes(normalizedUrl) || chain.includes(url)));
    };
    const cleanup = () => {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      targetSession.removeListener("will-download", onWillDownload);
      webContents.removeListener?.("destroyed", onDestroyed);
    };
    const finish = (result) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(result);
    };
    const onDestroyed = () => finish({ ok: false, state: "cancelled" });
    const onWillDownload = (_event, item, itemContents) => {
      if (!matchesItem(item, itemContents)) return;
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      targetSession.removeListener("will-download", onWillDownload);
      item.once("done", (_doneEvent, state) => {
        finish({ ok: state === "completed", state: state || "interrupted" });
      });
    };

    targetSession.on("will-download", onWillDownload);
    webContents.once?.("destroyed", onDestroyed);
    try {
      webContents.downloadURL(normalizedUrl);
    } catch {
      finish({ ok: false, state: "interrupted" });
      return;
    }
    if (!settled) {
      timer = setTimeout(() => finish({ ok: false, state: "interrupted" }), timeoutMs);
      timer.unref?.();
    }
  });
};

export const isResourceDownloadUrl = (targetUrl) => {
  try {
    const target = new URL(targetUrl);
    return ["edgeever-resource:", "edgeever-staged:"].includes(target.protocol)
      && !target.username && !target.password && !target.port
      && (target.protocol === "edgeever-resource:"
        ? target.hostname === "resource" && target.pathname.length > 1
        : Boolean(target.hostname) && ["", "/"].includes(target.pathname))
      && Boolean(resourceIdFromRequest(targetUrl))
      && Boolean(downloadContentDispositionFromRequest(targetUrl));
  } catch { return false; }
};

export const isAllowedAppNavigation = (targetUrl, appUrl) => {
  try {
    const target = new URL(targetUrl);
    const expected = new URL(appUrl);
    if (target.username || target.password || target.protocol !== expected.protocol) return false;
    if (target.protocol === "file:") return target.host === expected.host && target.pathname === expected.pathname;
    return ["http:", "https:", "edgeever-app:"].includes(target.protocol)
      && target.hostname === expected.hostname && target.port === expected.port;
  } catch { return false; }
};

export const isAllowedPrintPreviewUrl = (targetUrl, appUrl) => {
  try {
    const target = new URL(targetUrl);
    const currentApp = new URL(appUrl);
    if (target.username || target.password) return false;

    if (currentApp.protocol === "file:") {
      const expected = pathToFileURL(join(dirname(fileURLToPath(currentApp)), "note-print.html"));
      return target.protocol === "file:" && target.pathname === expected.pathname;
    }

    const expected = new URL("/note-print.html", currentApp);
    return target.protocol === expected.protocol &&
      target.hostname === expected.hostname &&
      target.port === expected.port &&
      target.pathname === expected.pathname;
  } catch {
    return false;
  }
};

export const createAppWindowOpenHandler = ({ getAppUrl, printPreloadPath, openExternal }) => ({ url }) => {
  if (isAllowedPrintPreviewUrl(url, getAppUrl())) {
    return {
      action: "allow",
      overrideBrowserWindowOptions: {
        webPreferences: {
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: true,
          preload: printPreloadPath,
        },
      },
    };
  }
  if (url.startsWith("https://") || url.startsWith("http://")) void openExternal(url);
  return { action: "deny" };
};
