export const menuBarAutoHideSupported = ({ platform }) => platform === "win32" || platform === "linux";

export const DEFAULT_MENU_BAR_TOGGLE_SHORTCUT = Object.freeze({
  key: "0",
  ctrlOrMeta: false,
  ctrl: false,
  meta: false,
  shift: false,
  alt: true,
});

const normalizeMenuBarShortcutKey = (key) => {
  if (typeof key !== "string") return "";
  if (key === " ") return "space";
  return key.trim().toLowerCase();
};

export const normalizeMenuBarToggleShortcut = (value) => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const key = normalizeMenuBarShortcutKey(value.key);
  if (!key || ["control", "meta", "shift", "alt", "escape"].includes(key)) return null;
  if (typeof value.shift !== "boolean" || typeof value.alt !== "boolean") return null;
  const splitModifiers = typeof value.ctrl === "boolean" && typeof value.meta === "boolean";
  if (typeof value.ctrlOrMeta !== "boolean" && !splitModifiers) return null;
  const ctrl = typeof value.ctrl === "boolean" ? value.ctrl : false;
  const meta = typeof value.meta === "boolean" ? value.meta : false;
  const ctrlOrMeta = typeof value.ctrlOrMeta === "boolean" ? value.ctrlOrMeta : false;
  if (!ctrl && !meta && !ctrlOrMeta && !value.alt) return null;
  return {
    key,
    ctrlOrMeta,
    ...(typeof value.ctrl === "boolean" ? { ctrl } : {}),
    ...(typeof value.meta === "boolean" ? { meta } : {}),
    shift: value.shift,
    alt: value.alt,
  };
};

export const parseMenuBarPreference = (raw) => ({
  autoHideMenuBar: raw?.autoHideMenuBar !== false,
  toggleShortcut: normalizeMenuBarToggleShortcut(raw?.toggleShortcut) ?? { ...DEFAULT_MENU_BAR_TOGGLE_SHORTCUT },
});

export const normalizeMenuBarPatch = (patch) => {
  if (!patch || typeof patch !== "object" || Array.isArray(patch)) return null;
  const next = {};
  if ("autoHideMenuBar" in patch) {
    if (typeof patch.autoHideMenuBar !== "boolean") return null;
    next.autoHideMenuBar = patch.autoHideMenuBar;
  }
  if ("toggleShortcut" in patch) {
    const toggleShortcut = normalizeMenuBarToggleShortcut(patch.toggleShortcut);
    if (!toggleShortcut) return null;
    next.toggleShortcut = toggleShortcut;
  }
  return Object.keys(next).length > 0 ? next : null;
};

// Keep Electron's native single-Alt autoHideMenuBar disabled so standalone Alt
// presses do not steal focus or conflict with Alt+Tab / IME switching.
export const menuBarBrowserWindowOptions = ({ supported }) =>
  supported ? { autoHideMenuBar: false } : {};

export const applyMenuBarPreferenceToWindow = (window, { supported, autoHideMenuBar }) => {
  if (!supported || !window || window.isDestroyed?.()) return;
  const hidden = autoHideMenuBar === true;
  window.setAutoHideMenuBar?.(false);
  window.setMenuBarVisibility?.(!hidden);
};

const resolvedShortcutModifiers = (shortcut, platform = process.platform) => {
  if (typeof shortcut.ctrl === "boolean" || typeof shortcut.meta === "boolean") {
    return { ctrl: shortcut.ctrl === true, meta: shortcut.meta === true };
  }
  const apple = platform === "darwin";
  return {
    ctrl: shortcut.ctrlOrMeta === true && !apple,
    meta: shortcut.ctrlOrMeta === true && apple,
  };
};

const shortcutInputKey = (input, platform = process.platform) => {
  if (!input) return "";
  const digitKey = typeof input.code === "string" ? /^(?:Digit|Numpad)([0-9])$/.exec(input.code)?.[1] : undefined;
  if (digitKey) return digitKey;
  const letterCode = typeof input.code === "string" ? /^Key([A-Z])$/.exec(input.code)?.[1]?.toLowerCase() : undefined;
  if (input.alt && platform === "darwin" && !/^[a-z]$/i.test(input.key ?? "") && letterCode) {
    return letterCode;
  }
  return normalizeMenuBarShortcutKey(input.key);
};

export const matchesMenuBarToggleShortcut = (input, shortcut, platform = process.platform) => {
  if (!input || input.type !== "keyDown" || input.isComposing || input.isAutoRepeat) return false;
  const normalized = normalizeMenuBarToggleShortcut(shortcut);
  if (!normalized) return false;
  const modifiers = resolvedShortcutModifiers(normalized, platform);
  if (
    Boolean(input.control) !== modifiers.ctrl
    || Boolean(input.meta) !== modifiers.meta
    || Boolean(input.alt) !== normalized.alt
    || Boolean(input.shift) !== normalized.shift
  ) {
    return false;
  }
  return shortcutInputKey(input, platform) === normalized.key;
};

export const createMenuBarPreferenceController = ({
  platform,
  preferencePath,
  readFile,
  writeFile,
  rename,
  unlink,
  getWindows = () => [],
  onPopupMenuBar = null,
}) => {
  const supported = menuBarAutoHideSupported({ platform });
  let saved = parseMenuBarPreference(null);
  let shortcutSuspended = false;
  let chain = Promise.resolve();

  const state = (error) => ({
    supported,
    autoHideMenuBar: supported ? saved.autoHideMenuBar : false,
    toggleShortcut: saved.toggleShortcut,
    ...(error ? { error } : {}),
  });

  const enqueue = (task) => {
    const run = chain.then(task, task);
    chain = run.then(() => {}, () => {});
    return run;
  };

  const persist = async (preference) => {
    const temporaryPath = `${preferencePath}.tmp`;
    await writeFile(temporaryPath, JSON.stringify(preference), { mode: 0o600 });
    try {
      await rename(temporaryPath, preferencePath);
    } catch (error) {
      await unlink(temporaryPath).catch(() => {});
      throw error;
    }
    saved = preference;
  };

  const applyAll = () => {
    const snapshot = state();
    for (const window of getWindows()) {
      applyMenuBarPreferenceToWindow(window, snapshot);
    }
  };

  const handleInput = (window, input, preventDefault) => {
    if (shortcutSuspended || !supported || !window || window.isDestroyed?.()) {
      return false;
    }
    if (!onPopupMenuBar && !saved.autoHideMenuBar) {
      return false;
    }
    if (!matchesMenuBarToggleShortcut(input, saved.toggleShortcut, platform)) {
      return false;
    }
    preventDefault?.();
    if (typeof onPopupMenuBar === "function") {
      onPopupMenuBar(window);
      return true;
    }
    const visible = window.isMenuBarVisible?.() === true;
    window.setMenuBarVisibility?.(!visible);
    return true;
  };

  const handleWindowBlur = (window) => {
    if (!supported || !saved.autoHideMenuBar || !window || window.isDestroyed?.()) return false;
    if (window.isMenuBarVisible?.() !== false) {
      window.setMenuBarVisibility?.(false);
      return true;
    }
    return false;
  };

  return {
    load() {
      return enqueue(async () => {
        if (!supported) return state();
        try {
          const raw = JSON.parse(await readFile(preferencePath, "utf8"));
          saved = parseMenuBarPreference(raw);
        } catch {
          saved = parseMenuBarPreference(null);
        }
        applyAll();
        return state();
      });
    },
    current() {
      return state();
    },
    browserWindowOptions() {
      return menuBarBrowserWindowOptions(state());
    },
    apply(window) {
      applyMenuBarPreferenceToWindow(window, state());
    },
    attachWindow(window) {
      applyMenuBarPreferenceToWindow(window, state());
      if (!supported || !window || window.isDestroyed?.()) return;
      window.webContents?.on("before-input-event", (event, input) => {
        handleInput(window, input, () => event.preventDefault());
      });
      window.on?.("blur", () => {
        handleWindowBlur(window);
      });
    },
    applyAll,
    setShortcutSuspended(suspended) {
      shortcutSuspended = suspended === true;
    },
    handleInput,
    handleWindowBlur,
    update(patch) {
      return enqueue(async () => {
        if (!supported) return state();
        const normalized = normalizeMenuBarPatch(patch);
        if (!normalized) return state("invalid");
        const next = { ...saved, ...normalized };
        try {
          await persist(next);
        } catch {
          return state("saveFailed");
        }
        if ("autoHideMenuBar" in normalized) {
          applyAll();
        }
        return state();
      });
    },
  };
};
