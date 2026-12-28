import { expect, test } from "bun:test";
import { desktopMenuCopy } from "./desktop-menu.mjs";
import {
  createDesktopShellMenuController,
  DESKTOP_ABOUT_PANEL_OPTIONS,
} from "./desktop-shell-menu.mjs";

test("desktop shell menu controller builds application and tray menus and manages tray lifecycle", () => {
  const templates = [];
  let appMenuSet = null;
  let aboutPanelOptions = null;
  const commands = [];
  let trayDestroyed = false;
  let captured = 0;
  let shown = 0;
  let quit = 0;
  let installed = 0;
  let updateDownloaded = false;

  class FakeTray {
    constructor(icon) {
      this.icon = icon;
      this.handlers = new Map();
      this.destroyed = false;
    }
    setToolTip(tip) { this.tip = tip; }
    setContextMenu(menu) { this.menu = menu; }
    on(event, fn) { this.handlers.set(event, fn); }
    isDestroyed() { return this.destroyed; }
    destroy() { this.destroyed = true; trayDestroyed = true; }
  }

  const controller = createDesktopShellMenuController({
    app: {
      name: "EdgeEver",
      isPackaged: false,
      getLocale: () => "en-US",
      getVersion: () => "2.73.0",
      setAboutPanelOptions: (options) => { aboutPanelOptions = options; },
    },
    BrowserWindow: { getFocusedWindow: () => null },
    Menu: {
      buildFromTemplate: (template) => {
        templates.push(template);
        return template;
      },
      setApplicationMenu: (menu) => { appMenuSet = menu; },
    },
    Tray: FakeTray,
    nativeImage: {
      createFromPath: () => ({ setTemplateImage: () => {} }),
      createEmpty: () => ({ setTemplateImage: () => {} }),
    },
    projectRoot: "/repo",
    platform: "darwin",
    resourcesPath: "/resources",
    existsImpl: () => false,
    isNoteWindowContents: () => false,
    sendDesktopCommand: (cmd) => commands.push(cmd),
    applyMenuBarPreferences: () => commands.push("apply-menu-bar"),
    getScreenshotShortcut: () => ({ key: "s", ctrl: true, meta: false, alt: false, shift: true }),
    isUpdateDownloaded: () => updateDownloaded,
    isQuitting: () => false,
    onShowMainWindow: () => { shown += 1; },
    onCaptureScreenshot: () => { captured += 1; },
    onInstallUpdate: () => { installed += 1; },
    onQuit: () => { quit += 1; },
  });

  controller.buildApplicationMenu();
  expect(appMenuSet).not.toBeNull();
  expect(aboutPanelOptions).toMatchObject({
    ...DESKTOP_ABOUT_PANEL_OPTIONS,
    applicationVersion: "2.73.0",
  });
  expect(aboutPanelOptions.credits).toContain("AGPL-3.0");
  expect(aboutPanelOptions.credits).toContain("NO WARRANTY");
  expect(aboutPanelOptions.credits).toContain("https://github.com/tianma-if/edgeever/blob/main/LICENSE");
  expect(commands).toContain("apply-menu-bar");

  const copy = desktopMenuCopy("en-US");
  controller.createTray();
  const initialTrayMenu = templates.at(-1);
  expect(initialTrayMenu.some((item) => String(item.label).includes(copy.screenshotToNote))).toBe(true);
  initialTrayMenu[0].click();
  initialTrayMenu[1].click();
  initialTrayMenu.at(-1).click();
  expect(shown).toBe(1);
  expect(captured).toBe(1);
  expect(quit).toBe(1);

  updateDownloaded = true;
  controller.refreshTrayMenu();
  const updatedTrayMenu = templates.at(-1);
  const restartItem = updatedTrayMenu.find((item) => item.label === copy.restartToUpdate);
  expect(restartItem).toBeDefined();
  restartItem.click();
  expect(installed).toBe(1);

  controller.destroyTray();
  expect(trayDestroyed).toBe(true);
});

test("edit menu exposes Paste as Plain Text with the macOS shortcut only on macOS", () => {
  const buildEditMenu = (platform) => {
    let appMenu = null;
    const controller = createDesktopShellMenuController({
      app: {
        name: "EdgeEver",
        isPackaged: false,
        getLocale: () => "en-US",
        getVersion: () => "2.75.2",
      },
      BrowserWindow: { getFocusedWindow: () => null },
      Menu: {
        buildFromTemplate: (template) => template,
        setApplicationMenu: (menu) => { appMenu = menu; },
      },
      Tray: class {},
      nativeImage: { createFromPath: () => ({}), createEmpty: () => ({}) },
      projectRoot: "/repo",
      platform,
      resourcesPath: "/resources",
      existsImpl: () => false,
      isNoteWindowContents: () => false,
      sendDesktopCommand: () => {},
      applyMenuBarPreferences: () => {},
      getScreenshotShortcut: () => ({ key: "s", ctrl: true, meta: false, alt: false, shift: true }),
      isUpdateDownloaded: () => false,
      isQuitting: () => false,
      onShowMainWindow: () => {},
      onCaptureScreenshot: () => {},
      onInstallUpdate: () => {},
      onQuit: () => {},
    });
    controller.buildApplicationMenu();
    return appMenu.find((item) => item.label === desktopMenuCopy("en-US").edit).submenu;
  };

  const macEditMenu = buildEditMenu("darwin");
  const macPlainTextItem = macEditMenu.find((item) => item.role === "pasteAndMatchStyle");
  expect(macPlainTextItem).toEqual({
    label: desktopMenuCopy("en-US").pasteAsPlainText,
    role: "pasteAndMatchStyle",
    accelerator: "Alt+Shift+Command+V",
  });
  expect(macEditMenu.findIndex((item) => item.role === "pasteAndMatchStyle"))
    .toBe(macEditMenu.findIndex((item) => item.role === "paste") + 1);

  for (const platform of ["win32", "linux"]) {
    const editMenu = buildEditMenu(platform);
    expect(editMenu.some((item) => item.role === "pasteAndMatchStyle")).toBe(false);
  }
});
