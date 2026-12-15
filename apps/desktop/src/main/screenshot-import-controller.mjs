import { join } from "node:path";
import { desktopMenuCopy, screenshotRegionCopy } from "./desktop-menu.mjs";
import {
  captureRegionScreenToNote,
  captureScreenToNote,
  createScreenshotCaptureGuard,
  screenshotImportIpcPayload,
  writeScreenshotTempPath,
} from "./screenshot-capture.mjs";
import { cancelScreenshotRegionSelection, openScreenshotRegionSelector } from "./screenshot-region.mjs";
import { showWindow } from "./window-visibility.mjs";

export const createScreenshotImportController = ({
  app,
  BrowserWindow,
  ipcMain,
  dialog,
  desktopCapturer,
  screen,
  currentDirectory,
  platform = process.platform,
  getMainWindow,
  isRendererReady,
  isQuitting,
  writeDiagnostic,
  captureScreenToNoteImpl = captureScreenToNote,
  captureRegionScreenToNoteImpl = captureRegionScreenToNote,
  openScreenshotRegionSelectorImpl = openScreenshotRegionSelector,
  cancelScreenshotRegionSelectionImpl = cancelScreenshotRegionSelection,
  showWindowImpl = showWindow,
  hideDelayMs = 250,
}) => {
  let pendingScreenshotImport = null;
  const screenshotCaptureGuard = createScreenshotCaptureGuard();
  const sentScreenshotCaptureIds = new Set();

  const sendImport = (payload) => {
    const ipcPayload = screenshotImportIpcPayload(payload);
    if (!ipcPayload.bytes.byteLength) return;
    if (ipcPayload.captureId && sentScreenshotCaptureIds.has(ipcPayload.captureId)) return;
    const mainWindow = getMainWindow();
    if (!mainWindow || mainWindow.isDestroyed() || mainWindow.webContents.isLoading() || !isRendererReady()) {
      pendingScreenshotImport = ipcPayload;
      return;
    }
    pendingScreenshotImport = null;
    if (ipcPayload.captureId) sentScreenshotCaptureIds.add(ipcPayload.captureId);
    mainWindow.webContents.send("desktop:import-screenshot", ipcPayload);
  };

  const flushPending = () => {
    const mainWindow = getMainWindow();
    if (!pendingScreenshotImport || !isRendererReady() || !mainWindow || mainWindow.isDestroyed()) return;
    const payload = pendingScreenshotImport;
    pendingScreenshotImport = null;
    if (!payload.bytes?.byteLength) return;
    if (payload.captureId && sentScreenshotCaptureIds.has(payload.captureId)) return;
    if (payload.captureId) sentScreenshotCaptureIds.add(payload.captureId);
    mainWindow.webContents.send("desktop:import-screenshot", payload);
  };

  const captureToNote = async () => {
    if (!screenshotCaptureGuard.tryBegin()) return;
    const captureStartedAt = Date.now();
    const copy = desktopMenuCopy(app.getLocale());
    const mainWindow = getMainWindow();
    const wasVisible = Boolean(mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible());
    const revealWindow = () => {
      if (isQuitting()) return;
      if (platform === "darwin") app.show();
      showWindowImpl(getMainWindow());
    };
    try {
      if (platform === "darwin") app.hide();
      else if (wasVisible) mainWindow.hide();
      if (hideDelayMs > 0) await new Promise((resolve) => setTimeout(resolve, hideDelayMs));
      const captured = platform === "darwin"
        ? await captureScreenToNoteImpl({
          platform,
          locale: app.getLocale(),
          outputPath: writeScreenshotTempPath(app.getPath("temp")),
          desktopCapturer,
          screen,
        })
        : await captureRegionScreenToNoteImpl({
          locale: app.getLocale(),
          desktopCapturer,
          screen,
          selectRegion: ({ display, image }) => openScreenshotRegionSelectorImpl({
            BrowserWindow,
            ipcMain,
            display,
            image,
            copy: screenshotRegionCopy(app.getLocale()),
            preloadPath: join(currentDirectory, "screenshot-region-preload.cjs"),
            htmlPath: join(currentDirectory, "screenshot-region.html"),
          }),
        });
      if (!captured) {
        if (wasVisible) revealWindow();
        return;
      }
      revealWindow();
      sendImport(captured);
    } catch (error) {
      if (wasVisible) revealWindow();
      void writeDiagnostic("screenshot.failed", {
        message: error instanceof Error ? error.message : String(error),
      });
      if (!isQuitting()) {
        await dialog.showMessageBox({
          type: "warning",
          message: copy.screenshotFailed,
        });
      }
    } finally {
      if (Date.now() - captureStartedAt >= 1000) screenshotCaptureGuard.release();
      else screenshotCaptureGuard.end();
    }
  };

  return {
    sendImport,
    flushPending,
    captureToNote,
    cancelRegionSelection: () => cancelScreenshotRegionSelectionImpl(),
  };
};
