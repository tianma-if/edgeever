import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
  applyMenuBarPreferenceToWindow,
  createMenuBarPreferenceController,
  DEFAULT_MENU_BAR_TOGGLE_SHORTCUT,
  matchesMenuBarToggleShortcut,
  menuBarAutoHideSupported,
  menuBarBrowserWindowOptions,
  normalizeMenuBarPatch,
  normalizeMenuBarToggleShortcut,
  parseMenuBarPreference,
} from "./menu-bar-preference.mjs";

const createHarness = ({ platform = "win32", windows = [], failWrite = false } = {}) => {
  const files = new Map();
  const controller = createMenuBarPreferenceController({
    platform,
    preferencePath: "/user/menu-bar.json",
    readFile: async (path) => {
      if (!files.has(path)) throw new Error("ENOENT");
      return files.get(path);
    },
    writeFile: async (path, content) => {
      if (failWrite) throw new Error("EACCES");
      files.set(path, content);
    },
    rename: async (from, to) => {
      files.set(to, files.get(from));
      files.delete(from);
    },
    unlink: async (path) => {
      files.delete(path);
    },
    getWindows: () => windows,
  });
  return { files, controller };
};

const createFakeWindow = ({ destroyed = false, menuBarVisible = false } = {}) => {
  const calls = [];
  const windowListeners = new Map();
  const webContentsListeners = new Map();
  let visible = menuBarVisible;

  return {
    calls,
    isDestroyed: () => destroyed,
    isMenuBarVisible: () => visible,
    setAutoHideMenuBar: (value) => calls.push(["setAutoHideMenuBar", value]),
    setMenuBarVisibility: (value) => {
      visible = value;
      calls.push(["setMenuBarVisibility", value]);
    },
    on: (event, handler) => {
      windowListeners.set(event, [...(windowListeners.get(event) ?? []), handler]);
    },
    webContents: {
      on: (event, handler) => {
        webContentsListeners.set(event, [...(webContentsListeners.get(event) ?? []), handler]);
      },
    },
    emitWindow: (event, ...args) => {
      for (const handler of windowListeners.get(event) ?? []) handler(...args);
    },
    emitWebContents: (event, ...args) => {
      for (const handler of webContentsListeners.get(event) ?? []) handler(...args);
    },
  };
};

describe("desktop menu bar auto-hide preference", () => {
  test("supports Windows and Linux but not macOS", () => {
    expect(menuBarAutoHideSupported({ platform: "win32" })).toBe(true);
    expect(menuBarAutoHideSupported({ platform: "linux" })).toBe(true);
    expect(menuBarAutoHideSupported({ platform: "darwin" })).toBe(false);
  });

  test("defaults auto-hide to enabled with Alt+0 and keeps native single-Alt autoHide disabled", async () => {
    const win = createFakeWindow();
    const { controller } = createHarness({ platform: "win32", windows: [win] });
    const loaded = await controller.load();
    expect(loaded).toEqual({
      supported: true,
      autoHideMenuBar: true,
      toggleShortcut: DEFAULT_MENU_BAR_TOGGLE_SHORTCUT,
    });
    expect(controller.browserWindowOptions()).toEqual({ autoHideMenuBar: false });
    expect(win.calls).toEqual([
      ["setAutoHideMenuBar", false],
      ["setMenuBarVisibility", false],
    ]);
  });

  test("restores saved false preference and applies live updates to all windows", async () => {
    const mainWin = createFakeWindow();
    const noteWin = createFakeWindow();
    const destroyedWin = createFakeWindow({ destroyed: true });
    const { files, controller } = createHarness({
      platform: "win32",
      windows: [mainWin, noteWin, destroyedWin],
    });
    files.set("/user/menu-bar.json", JSON.stringify({ autoHideMenuBar: false }));

    expect(await controller.load()).toEqual({
      supported: true,
      autoHideMenuBar: false,
      toggleShortcut: DEFAULT_MENU_BAR_TOGGLE_SHORTCUT,
    });
    expect(controller.browserWindowOptions()).toEqual({ autoHideMenuBar: false });
    expect(mainWin.calls).toEqual([
      ["setAutoHideMenuBar", false],
      ["setMenuBarVisibility", true],
    ]);
    expect(noteWin.calls).toEqual([
      ["setAutoHideMenuBar", false],
      ["setMenuBarVisibility", true],
    ]);
    expect(destroyedWin.calls).toEqual([]);

    const updated = await controller.update({ autoHideMenuBar: true });
    expect(updated).toEqual({
      supported: true,
      autoHideMenuBar: true,
      toggleShortcut: DEFAULT_MENU_BAR_TOGGLE_SHORTCUT,
    });
    expect(JSON.parse(files.get("/user/menu-bar.json"))).toEqual({
      autoHideMenuBar: true,
      toggleShortcut: DEFAULT_MENU_BAR_TOGGLE_SHORTCUT,
    });
    expect(mainWin.calls.slice(-2)).toEqual([
      ["setAutoHideMenuBar", false],
      ["setMenuBarVisibility", false],
    ]);
    expect(noteWin.calls.slice(-2)).toEqual([
      ["setAutoHideMenuBar", false],
      ["setMenuBarVisibility", false],
    ]);
  });

  test("toggles menu bar visibility on configured shortcut, hides on blur, and ignores standalone Alt", async () => {
    const win = createFakeWindow();
    const { files, controller } = createHarness({ platform: "win32", windows: [win] });
    await controller.load();
    controller.attachWindow(win);

    // Standalone Alt must never toggle or preventDefault.
    let prevented = false;
    win.emitWebContents("before-input-event", { preventDefault: () => { prevented = true; } }, {
      type: "keyDown", key: "Alt", code: "AltLeft", alt: true, control: false, meta: false, shift: false,
    });
    expect(prevented).toBe(false);
    expect(win.isMenuBarVisible()).toBe(false);

    // Default Alt+0 reveals the menu bar.
    win.emitWebContents("before-input-event", { preventDefault: () => { prevented = true; } }, {
      type: "keyDown", key: "0", code: "Digit0", alt: true, control: false, meta: false, shift: false,
    });
    expect(prevented).toBe(true);
    expect(win.isMenuBarVisible()).toBe(true);

    // Pressing Alt+0 again hides it.
    prevented = false;
    win.emitWebContents("before-input-event", { preventDefault: () => { prevented = true; } }, {
      type: "keyDown", key: "0", code: "Numpad0", alt: true, control: false, meta: false, shift: false,
    });
    expect(prevented).toBe(true);
    expect(win.isMenuBarVisible()).toBe(false);

    // Reveal again, then window blur hides it.
    win.emitWebContents("before-input-event", { preventDefault: () => {} }, {
      type: "keyDown", key: "0", code: "Digit0", alt: true, control: false, meta: false, shift: false,
    });
    expect(win.isMenuBarVisible()).toBe(true);
    win.emitWindow("blur");
    expect(win.isMenuBarVisible()).toBe(false);

    // Suspending shortcuts while recording lets Alt+0 pass to the renderer recorder.
    controller.setShortcutSuspended(true);
    prevented = false;
    win.emitWebContents("before-input-event", { preventDefault: () => { prevented = true; } }, {
      type: "keyDown", key: "0", code: "Digit0", alt: true, control: false, meta: false, shift: false,
    });
    expect(prevented).toBe(false);
    controller.setShortcutSuspended(false);

    // Updating the shortcut switches the active key combination without revealing the menu bar.
    const customShortcut = { key: "m", ctrlOrMeta: false, ctrl: false, meta: false, shift: false, alt: true };
    const updated = await controller.update({ toggleShortcut: customShortcut });
    expect(updated.toggleShortcut).toEqual(customShortcut);
    expect(JSON.parse(files.get("/user/menu-bar.json")).toggleShortcut).toEqual(customShortcut);
    expect(win.isMenuBarVisible()).toBe(false);

    prevented = false;
    win.emitWebContents("before-input-event", { preventDefault: () => { prevented = true; } }, {
      type: "keyDown", key: "0", code: "Digit0", alt: true, control: false, meta: false, shift: false,
    });
    expect(prevented).toBe(false);

    win.emitWebContents("before-input-event", { preventDefault: () => { prevented = true; } }, {
      type: "keyDown", key: "m", code: "KeyM", alt: true, control: false, meta: false, shift: false,
    });
    expect(prevented).toBe(true);
    expect(win.isMenuBarVisible()).toBe(true);

    // Turning auto-hide off pins the menu bar visible and disables blur hiding / toggle interception.
    await controller.update({ autoHideMenuBar: false });
    expect(win.isMenuBarVisible()).toBe(true);
    win.emitWindow("blur");
    expect(win.isMenuBarVisible()).toBe(true);
    prevented = false;
    win.emitWebContents("before-input-event", { preventDefault: () => { prevented = true; } }, {
      type: "keyDown", key: "m", code: "KeyM", alt: true, control: false, meta: false, shift: false,
    });
    expect(prevented).toBe(false);
    expect(win.isMenuBarVisible()).toBe(true);
  });

  test("reports persistence failure without mutating saved state", async () => {
    const win = createFakeWindow();
    const { controller } = createHarness({ platform: "win32", windows: [win], failWrite: true });
    await controller.load();
    const result = await controller.update({ autoHideMenuBar: false });
    expect(result).toEqual({
      supported: true,
      autoHideMenuBar: true,
      toggleShortcut: DEFAULT_MENU_BAR_TOGGLE_SHORTCUT,
      error: "saveFailed",
    });
    expect(controller.current()).toEqual({
      supported: true,
      autoHideMenuBar: true,
      toggleShortcut: DEFAULT_MENU_BAR_TOGGLE_SHORTCUT,
    });
  });

  test("ignores macOS windows and invalid patches", async () => {
    const macWin = createFakeWindow();
    const { controller } = createHarness({ platform: "darwin", windows: [macWin] });
    expect(await controller.load()).toEqual({
      supported: false,
      autoHideMenuBar: false,
      toggleShortcut: DEFAULT_MENU_BAR_TOGGLE_SHORTCUT,
    });
    expect(controller.browserWindowOptions()).toEqual({});
    applyMenuBarPreferenceToWindow(macWin, controller.current());
    controller.attachWindow(macWin);
    expect(macWin.calls).toEqual([]);
    expect(parseMenuBarPreference(null)).toEqual({
      autoHideMenuBar: true,
      toggleShortcut: DEFAULT_MENU_BAR_TOGGLE_SHORTCUT,
    });
    expect(normalizeMenuBarPatch({ autoHideMenuBar: "yes" })).toBeNull();
    expect(normalizeMenuBarPatch({})).toBeNull();
    expect(normalizeMenuBarToggleShortcut({ key: "0", ctrlOrMeta: false, shift: false, alt: false })).toBeNull();
    expect(menuBarBrowserWindowOptions({ supported: false, autoHideMenuBar: true })).toEqual({});
    expect(matchesMenuBarToggleShortcut({
      type: "keyUp", key: "0", code: "Digit0", alt: true, control: false, meta: false, shift: false,
    }, DEFAULT_MENU_BAR_TOGGLE_SHORTCUT, "win32")).toBe(false);
    expect(matchesMenuBarToggleShortcut({
      type: "keyDown", key: "0", code: "Digit0", alt: true, control: false, meta: false, shift: false, isComposing: true,
    }, DEFAULT_MENU_BAR_TOGGLE_SHORTCUT, "win32")).toBe(false);
  });

  test("invokes onPopupMenuBar on Windows when the toggle shortcut fires", async () => {
    const win = createFakeWindow();
    const popped = [];
    const controller = createMenuBarPreferenceController({
      platform: "win32",
      preferencePath: "/user/menu-bar.json",
      readFile: async () => { throw new Error("ENOENT"); },
      writeFile: async () => {},
      rename: async () => {},
      unlink: async () => {},
      getWindows: () => [win],
      onPopupMenuBar: (target) => {
        popped.push(target);
        return true;
      },
    });
    await controller.load();
    let prevented = false;
    const handled = controller.handleInput(
      win,
      { type: "keyDown", key: "0", code: "Digit0", alt: true, control: false, meta: false, shift: false },
      () => { prevented = true; },
    );
    expect(handled).toBe(true);
    expect(prevented).toBe(true);
    expect(popped).toEqual([win]);
  });
});

describe("desktop menu bar auto-hide wiring", () => {
  test("main, preload, settings item, shortcuts, and preferences share menu bar wiring", () => {
    const main = ["./index.mjs", "./main-windows-and-recovery.mjs", "./main-ipc-handlers.mjs"]
      .map((file) => readFileSync(new URL(file, import.meta.url), "utf8"))
      .join("\n");
    const preload = readFileSync(new URL("../preload/index.cjs", import.meta.url), "utf8");
    const settings = readFileSync(new URL("../../../web/src/components/settings/MenuBarSettingsItem.tsx", import.meta.url), "utf8");
    const shortcuts = readFileSync(new URL("../../../web/src/components/settings/ShortcutSettingsItem.tsx", import.meta.url), "utf8");
    const prefsHook = readFileSync(new URL("../../../web/src/hooks/useWorkspacePreferences.ts", import.meta.url), "utf8");
    const preferences = readFileSync(new URL("../../../web/src/components/settings/PreferenceCard.tsx", import.meta.url), "utf8");

    expect(main).toContain("createMenuBarPreferenceController");
    expect(main).toContain("menuBarPreferences?.attachWindow(mainWindow)");
    expect(main).toContain("menuBarPreferences?.attachWindow(window)");
    expect(main).toContain("menuBarPreferences?.setShortcutSuspended(capturing)");
    expect(main).toContain('ipcMain.handle("desktop:menu-bar"');
    expect(main).toContain('ipcMain.handle("desktop:set-menu-bar"');
    expect(preload).toContain('menuBar: () => ipcRenderer.invoke("desktop:menu-bar")');
    expect(preload).toContain('setMenuBar: (patch) => ipcRenderer.invoke("desktop:set-menu-bar", patch)');
    expect(settings).toContain('t("settings.menuBar.title")');
    expect(settings).toContain("bridge.menuBar()");
    expect(settings).toContain("bridge.setMenuBar(patch)");
    expect(shortcuts).toContain("window.edgeeverDesktop?.menuBar");
    expect(shortcuts).toContain("includeMenuBar: menuBarSupported");
    expect(prefsHook).toContain("toggleShortcut: shortcutSettings.toggleMenuBar");
    expect(preferences).toContain("<MenuBarSettingsItem />");
  });
});
