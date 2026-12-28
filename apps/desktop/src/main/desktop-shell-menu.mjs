import { existsSync } from "node:fs";
import { desktopMenuCopy } from "./desktop-menu.mjs";
import { formatGlobalShortcutForHumans } from "./global-shortcut.mjs";
import { trayIconPath } from "./tray-icon.mjs";

export const DESKTOP_ABOUT_PANEL_OPTIONS = Object.freeze({
  applicationName: "EdgeEver",
  copyright: "Copyright © 2026 EdgeEver Contributors",
  website: "https://github.com/tianma-if/edgeever",
  credits:
    "Licensed under GNU Affero General Public License v3.0 (AGPL-3.0) with ABSOLUTELY NO WARRANTY.\n"
    + "License: https://github.com/tianma-if/edgeever/blob/main/LICENSE\n"
    + "Source code: https://github.com/tianma-if/edgeever",
});

export const createDesktopShellMenuController = ({
  app,
  BrowserWindow,
  Menu,
  Tray,
  nativeImage,
  projectRoot,
  platform = process.platform,
  resourcesPath = process.resourcesPath,
  existsImpl = existsSync,
  isNoteWindowContents,
  sendDesktopCommand,
  applyMenuBarPreferences,
  getScreenshotShortcut,
  isUpdateDownloaded,
  isQuitting,
  onShowMainWindow,
  onCaptureScreenshot,
  onInstallUpdate,
  onQuit,
}) => {
  let tray = null;

  const buildApplicationMenu = () => {
    const copy = desktopMenuCopy(app.getLocale());
    const template = [
      ...(platform === "darwin" ? [{
        label: app.name,
        submenu: [
          { label: copy.about, role: "about" },
          { type: "separator" },
          { label: copy.hide, role: "hide" },
          { label: copy.quit, role: "quit" },
        ],
      }] : []),
      {
        label: copy.file,
        submenu: [
          { label: copy.newMemo, accelerator: "CmdOrCtrl+N", click: () => sendDesktopCommand("new-memo") },
          { label: copy.newNotebook, accelerator: "CmdOrCtrl+Shift+N", click: () => sendDesktopCommand("new-notebook") },
          { type: "separator" },
          {
            label: copy.openNoteWindow,
            accelerator: "CmdOrCtrl+Shift+O",
            // A note window already shows its note on its own.
            click: () => {
              if (!isNoteWindowContents(BrowserWindow.getFocusedWindow()?.webContents)) {
                sendDesktopCommand("open-memo-window");
              }
            },
          },
          { type: "separator" },
          { label: copy.close, role: "close" },
        ],
      },
      {
        label: copy.edit,
        submenu: [
          { label: copy.undo, role: "undo" },
          { label: copy.redo, role: "redo" },
          { type: "separator" },
          { label: copy.cut, role: "cut" },
          { label: copy.copy, role: "copy" },
          { label: copy.paste, role: "paste" },
          ...(platform === "darwin" ? [{
            label: copy.pasteAsPlainText,
            role: "pasteAndMatchStyle",
            accelerator: "Alt+Shift+Command+V",
          }] : []),
          { label: copy.selectAll, role: "selectAll" },
        ],
      },
      {
        label: copy.view,
        submenu: [
          { label: copy.focusSearch, accelerator: "CmdOrCtrl+Shift+F", click: () => sendDesktopCommand("focus-search") },
          { label: copy.toggleFocusMode, click: () => sendDesktopCommand("toggle-focus-mode") },
          { type: "separator" },
          { label: copy.toggleFullScreen, role: "togglefullscreen" },
          { label: copy.resetZoom, role: "resetZoom" },
          { label: copy.zoomIn, role: "zoomIn" },
          { label: copy.zoomOut, role: "zoomOut" },
        ],
      },
      {
        label: copy.window,
        submenu: [
          { label: copy.minimize, role: "minimize" },
          { label: copy.zoom, role: "zoom" },
          ...(platform === "darwin" ? [{ label: copy.front, role: "front" }] : []),
        ],
      },
    ];
    Menu.setApplicationMenu(Menu.buildFromTemplate(template));
    app.setAboutPanelOptions?.({
      ...DESKTOP_ABOUT_PANEL_OPTIONS,
      ...(typeof app.getVersion === "function" ? { applicationVersion: app.getVersion() } : {}),
    });
    applyMenuBarPreferences?.();
  };

  const buildTrayContextMenu = () => {
    const copy = desktopMenuCopy(app.getLocale());
    const screenshotShortcut = formatGlobalShortcutForHumans(getScreenshotShortcut());
    return Menu.buildFromTemplate([
      { label: copy.show, click: () => onShowMainWindow() },
      {
        label: screenshotShortcut ? `${copy.screenshotToNote}    ${screenshotShortcut}` : copy.screenshotToNote,
        click: () => { void onCaptureScreenshot(); },
      },
      ...(isUpdateDownloaded() ? [{ label: copy.restartToUpdate, click: () => onInstallUpdate() }] : []),
      { type: "separator" },
      { label: copy.quit, click: () => onQuit() },
    ]);
  };

  const createTray = () => {
    if (tray && !tray.isDestroyed?.()) {
      tray.setContextMenu(buildTrayContextMenu());
      return;
    }
    const iconPath = trayIconPath({
      isPackaged: app.isPackaged,
      platform,
      projectRoot,
      resourcesPath,
    });
    const icon = existsImpl(iconPath) ? nativeImage.createFromPath(iconPath) : nativeImage.createEmpty();
    if (platform === "darwin") icon.setTemplateImage(true);
    tray = new Tray(icon);
    tray.setToolTip("EdgeEver");
    tray.setContextMenu(buildTrayContextMenu());
    tray.on("double-click", () => onShowMainWindow());
  };

  const refreshTrayMenu = () => {
    if (isQuitting()) return;
    if (!tray || tray.isDestroyed?.()) {
      createTray();
      return;
    }
    tray.setContextMenu(buildTrayContextMenu());
  };

  const destroyTray = () => {
    const current = tray;
    tray = null;
    current?.destroy();
  };

  return {
    buildApplicationMenu,
    buildTrayContextMenu,
    createTray,
    refreshTrayMenu,
    destroyTray,
  };
};
