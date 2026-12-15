import { readFile, rename, unlink, writeFile } from "node:fs/promises";
import {
  globalShortcutAccelerator,
  globalShortcutAcceleratorsConflict,
  normalizeGlobalShortcutBinding,
  parseStoredGlobalShortcuts,
  replaceGlobalShortcut,
} from "./global-shortcut.mjs";

export const createGlobalShortcutController = ({
  globalShortcut,
  getShortcutPath,
  onToggleWindow,
  onCaptureScreenshot,
  onRefreshTrayMenu,
  writeDiagnostic,
  readFileImpl = readFile,
  writeFileImpl = writeFile,
  renameImpl = rename,
  unlinkImpl = unlink,
}) => {
  let configuredGlobalShortcut = null;
  let registeredGlobalShortcut = null;
  let configuredScreenshotShortcut = null;
  let registeredScreenshotShortcut = null;
  let globalShortcutUpdate = Promise.resolve();

  const shortcutIsRegistered = (binding) => Boolean(
    binding && globalShortcut.isRegistered(globalShortcutAccelerator(binding)),
  );

  const state = () => ({
    binding: configuredGlobalShortcut,
    registered: shortcutIsRegistered(registeredGlobalShortcut),
    screenshot: configuredScreenshotShortcut,
    screenshotRegistered: shortcutIsRegistered(registeredScreenshotShortcut),
  });

  const persistGlobalShortcutFile = async (slot, next) => {
    const targetPath = getShortcutPath();
    const temporaryPath = `${targetPath}.tmp`;
    const payload = {
      binding: slot === "binding" ? next : configuredGlobalShortcut,
      screenshot: slot === "screenshot" ? next : configuredScreenshotShortcut,
    };
    try {
      await writeFileImpl(temporaryPath, JSON.stringify(payload), { mode: 0o600 });
      await renameImpl(temporaryPath, targetPath);
    } catch (error) {
      await unlinkImpl(temporaryPath).catch(() => {});
      throw error;
    }
  };

  const registerLoadedShortcut = (slot, binding, callback) => {
    const accelerator = globalShortcutAccelerator(binding);
    if (!accelerator) return;
    try {
      if (globalShortcut.register(accelerator, callback)) {
        if (slot === "screenshot") registeredScreenshotShortcut = binding;
        else registeredGlobalShortcut = binding;
        void writeDiagnostic("global-shortcut.registered", { slot, accelerator });
      } else {
        void writeDiagnostic("global-shortcut.registration-failed", { slot, accelerator });
      }
    } catch (error) {
      void writeDiagnostic("global-shortcut.registration-failed", {
        slot,
        accelerator,
        message: error instanceof Error ? error.message : String(error),
      });
      // Keep the preference so the user can change it when registration fails.
    }
  };

  const load = async () => {
    try {
      const stored = JSON.parse(await readFileImpl(getShortcutPath(), "utf8"));
      const parsed = parseStoredGlobalShortcuts(stored);
      configuredGlobalShortcut = parsed.binding;
      configuredScreenshotShortcut = parsed.screenshot;
    } catch {
      configuredGlobalShortcut = null;
      configuredScreenshotShortcut = null;
    }
    registerLoadedShortcut("binding", configuredGlobalShortcut, onToggleWindow);
    registerLoadedShortcut("screenshot", configuredScreenshotShortcut, onCaptureScreenshot);
    onRefreshTrayMenu?.();
  };

  const setNamedGlobalShortcut = (slot, value, callback) => {
    const next = normalizeGlobalShortcutBinding(value);
    if (next === undefined) return Promise.resolve({ ...state(), error: "invalid" });
    const other = slot === "screenshot" ? configuredGlobalShortcut : configuredScreenshotShortcut;
    if (globalShortcutAcceleratorsConflict(next, other)) {
      return Promise.resolve({ ...state(), error: "unavailable" });
    }
    const previous = slot === "screenshot" ? registeredScreenshotShortcut : registeredGlobalShortcut;
    const update = async () => {
      const result = await replaceGlobalShortcut({
        globalShortcut,
        previous,
        next,
        callback,
        persist: (binding) => persistGlobalShortcutFile(slot, binding),
      });
      if (!result.ok) {
        void writeDiagnostic("global-shortcut.update-failed", { slot, reason: result.reason });
        return { ...state(), error: result.reason };
      }
      if (slot === "screenshot") {
        configuredScreenshotShortcut = next;
        registeredScreenshotShortcut = next;
      } else {
        configuredGlobalShortcut = next;
        registeredGlobalShortcut = next;
      }
      onRefreshTrayMenu?.();
      return state();
    };
    const result = globalShortcutUpdate.then(update, update);
    globalShortcutUpdate = result.then(() => undefined, () => undefined);
    return result;
  };

  return {
    state,
    getScreenshotShortcut: () => configuredScreenshotShortcut,
    load,
    setGlobal: (value) => setNamedGlobalShortcut("binding", value, onToggleWindow),
    setScreenshot: (value) => setNamedGlobalShortcut("screenshot", value, onCaptureScreenshot),
  };
};
