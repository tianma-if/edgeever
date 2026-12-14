import { expect, test } from "bun:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createGlobalShortcutController } from "./global-shortcut-controller.mjs";

const createFakeGlobalShortcut = () => {
  const registered = new Map();
  return {
    registered,
    register: (accelerator, callback) => {
      registered.set(accelerator, callback);
      return true;
    },
    unregister: (accelerator) => {
      registered.delete(accelerator);
    },
    isRegistered: (accelerator) => registered.has(accelerator),
  };
};

test("global shortcut controller persists both slots, detects conflicts, and reloads cleanly", async () => {
  const root = await mkdtemp(join(tmpdir(), "edgeever-shortcut-ctrl-"));
  const shortcutPath = join(root, "global-shortcut.json");
  const fakeShortcut = createFakeGlobalShortcut();
  let trayRefreshes = 0;
  const diagnostics = [];

  try {
    const controller = createGlobalShortcutController({
      globalShortcut: fakeShortcut,
      getShortcutPath: () => shortcutPath,
      onToggleWindow: () => {},
      onCaptureScreenshot: () => {},
      onRefreshTrayMenu: () => { trayRefreshes += 1; },
      writeDiagnostic: (event, details) => diagnostics.push([event, details]),
    });

    await controller.load();
    expect(controller.state()).toEqual({
      binding: null,
      registered: false,
      screenshot: null,
      screenshotRegistered: false,
    });

    const toggleBinding = { key: "e", ctrl: true, meta: false, alt: false, shift: true };
    const screenshotBinding = { key: "s", ctrl: true, meta: false, alt: false, shift: true };

    const first = await controller.setGlobal(toggleBinding);
    expect(first.registered).toBe(true);
    expect(first.binding).toEqual(toggleBinding);

    const conflict = await controller.setScreenshot(toggleBinding);
    expect(conflict.error).toBe("unavailable");

    const second = await controller.setScreenshot(screenshotBinding);
    expect(second.screenshotRegistered).toBe(true);
    expect(controller.getScreenshotShortcut()).toEqual(screenshotBinding);
    expect(trayRefreshes).toBe(3);

    const saved = JSON.parse(await readFile(shortcutPath, "utf8"));
    expect(saved).toEqual({
      binding: toggleBinding,
      screenshot: screenshotBinding,
    });

    const reloadedShortcut = createFakeGlobalShortcut();
    const reloaded = createGlobalShortcutController({
      globalShortcut: reloadedShortcut,
      getShortcutPath: () => shortcutPath,
      onToggleWindow: () => {},
      onCaptureScreenshot: () => {},
      onRefreshTrayMenu: () => {},
      writeDiagnostic: () => {},
    });
    await reloaded.load();
    expect(reloaded.state()).toEqual({
      binding: toggleBinding,
      registered: true,
      screenshot: screenshotBinding,
      screenshotRegistered: true,
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
