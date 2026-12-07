export const menuBarAutoHideSupported = ({ platform }) => platform === "win32" || platform === "linux";

export const parseMenuBarPreference = (raw) => ({
  autoHideMenuBar: raw?.autoHideMenuBar !== false,
});

export const normalizeMenuBarPatch = (patch) => {
  if (!patch || typeof patch !== "object" || typeof patch.autoHideMenuBar !== "boolean") return null;
  return { autoHideMenuBar: patch.autoHideMenuBar };
};

export const menuBarBrowserWindowOptions = ({ supported, autoHideMenuBar }) =>
  supported ? { autoHideMenuBar: autoHideMenuBar === true } : {};

export const applyMenuBarPreferenceToWindow = (window, { supported, autoHideMenuBar }) => {
  if (!supported || !window || window.isDestroyed?.()) return;
  const hidden = autoHideMenuBar === true;
  window.setAutoHideMenuBar?.(hidden);
  window.setMenuBarVisibility?.(!hidden);
};

export const createMenuBarPreferenceController = ({
  platform,
  preferencePath,
  readFile,
  writeFile,
  rename,
  unlink,
  getWindows = () => [],
}) => {
  const supported = menuBarAutoHideSupported({ platform });
  let saved = { autoHideMenuBar: true };
  let chain = Promise.resolve();

  const state = (error) => ({
    supported,
    autoHideMenuBar: supported ? saved.autoHideMenuBar : false,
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

  return {
    load() {
      return enqueue(async () => {
        if (!supported) return state();
        try {
          const raw = JSON.parse(await readFile(preferencePath, "utf8"));
          saved = parseMenuBarPreference(raw);
        } catch {
          saved = { autoHideMenuBar: true };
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
    applyAll,
    update(patch) {
      return enqueue(async () => {
        if (!supported) return state();
        const next = normalizeMenuBarPatch(patch);
        if (!next) return state("invalid");
        try {
          await persist(next);
        } catch {
          return state("saveFailed");
        }
        applyAll();
        return state();
      });
    },
  };
};
