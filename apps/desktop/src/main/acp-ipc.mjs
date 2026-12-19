import { normalizeAntigravityMode, validateTrustedAcpPath } from "./acp-path-store.mjs";

export function registerAcpIpc(ipcMain, runtime, {
  allowInstall = () => false,
  allowPrompt = allowInstall,
  adapterPathStore = { get: async () => null, set: async () => {} },
  chooseAdapterPath = async () => null,
  validateAdapterPath = validateTrustedAcpPath,
} = {}) {
  let choosing = false;
  const readRecordedAntigravity = async () => {
    if (typeof adapterPathStore.getEntry === "function") {
      const entry = await adapterPathStore.getEntry();
      return { mode: normalizeAntigravityMode(entry?.mode), path: entry?.path ?? null };
    }
    const recorded = await adapterPathStore.get();
    return { mode: "standalone", path: recorded ?? null };
  };
  const saveRecordedAntigravityPath = async (value, targetMode = null) => {
    if (typeof adapterPathStore.setPath === "function") return adapterPathStore.setPath(value, targetMode);
    return adapterPathStore.set(value ?? null);
  };
  const clearRecordedAntigravityPaths = async () => {
    if (typeof adapterPathStore.clearAll === "function") return adapterPathStore.clearAll();
    return adapterPathStore.set(null);
  };
  const saveRecordedAntigravityMode = async (nextMode) => {
    if (typeof adapterPathStore.setMode !== "function") return false;
    await adapterPathStore.setMode(nextMode);
    return true;
  };
  const normalizeChosenPath = (selected) => {
    if (typeof selected === "string" && selected) return selected;
    if (selected && typeof selected === "object" && typeof selected.path === "string" && selected.path) return selected.path;
    return null;
  };
  const withRecordedPath = async (input) => {
    if ((input?.id ?? input?.adapterId) !== "antigravity") {
      return { ...input, path: undefined, launchMode: undefined };
    }
    const recorded = await readRecordedAntigravity();
    if (!recorded.path) return { ...input, path: undefined, launchMode: recorded.mode };
    return { ...input, path: await validateAdapterPath(recorded.path), launchMode: recorded.mode };
  };
  const send = (sender, event) => {
    if (!sender || sender.isDestroyed?.()) return;
    sender.send("desktop:acp-event", event);
  };
  ipcMain.handle("desktop:acp-list", async (event) => {
    if (!allowPrompt(event.sender, event)) throw new Error("acp_list_forbidden");
    const recorded = await readRecordedAntigravity();
    const recordedPath = recorded.path;
    return runtime.listAdapters({ antigravity: recordedPath }, { antigravity: recorded.mode }).map((adapter) => (
      adapter.id === "antigravity"
        ? { ...adapter, antigravityMode: recorded.mode, ...(recordedPath ? { customPath: recordedPath } : {}) }
        : adapter
    ));
  });
  ipcMain.handle("desktop:acp-set-mode", async (event, id, nextMode) => {
    if (!allowInstall(event.sender, event) || id !== "antigravity") throw new Error("adapter_path_forbidden");
    if (nextMode !== "standalone" && nextMode !== "cli") throw new Error("invalid_antigravity_mode");
    if (choosing || event.sender.isFocused?.() !== true) return false;
    const saved = await saveRecordedAntigravityMode(nextMode);
    if (!saved) return false;
    runtime.clearAdapterStatus?.("antigravity");
    return true;
  });
  ipcMain.handle("desktop:acp-choose-path", async (event, id) => {
    if (!allowInstall(event.sender, event) || id !== "antigravity") throw new Error("adapter_path_forbidden");
    if (choosing || event.sender.isFocused?.() !== true) return null;
    choosing = true;
    try {
      const selected = normalizeChosenPath(await chooseAdapterPath());
      if (!selected) return null;
      const { mode } = await readRecordedAntigravity();
      await saveRecordedAntigravityPath(selected, mode);
      runtime.clearAdapterStatus?.("antigravity");
      return selected;
    } finally { choosing = false; }
  });
  ipcMain.handle("desktop:acp-clear-path", async (event, id) => {
    if (!allowInstall(event.sender, event) || id !== "antigravity") throw new Error("adapter_path_forbidden");
    if (choosing || event.sender.isFocused?.() !== true) return false;
    await clearRecordedAntigravityPaths();
    runtime.clearAdapterStatus?.("antigravity");
    return true;
  });
  ipcMain.handle("desktop:acp-probe", async (event, input) => {
    if (!allowPrompt(event.sender, event)) throw new Error("acp_probe_forbidden");
    return runtime.probeAdapter(await withRecordedPath(input));
  });
  ipcMain.handle("desktop:acp-install", async (event, id) => {
    if (!allowInstall(event.sender, event)) throw new Error("adapter_install_forbidden");
    const result = await runtime.installAdapter(id);
    if (id === "antigravity" && (result.updated || result.version)) {
      await saveRecordedAntigravityPath(null, "standalone");
    }
    return result;
  });
  ipcMain.handle("desktop:acp-authenticate", async (event, input) => {
    if (!allowInstall(event.sender, event)) throw new Error("adapter_auth_forbidden");
    return runtime.authenticateAdapter(await withRecordedPath(input));
  });
  ipcMain.handle("desktop:acp-cancel-auth", (event, id) => {
    if (!allowInstall(event.sender, event)) throw new Error("adapter_auth_forbidden");
    return runtime.cancelAuthentication(id);
  });
  ipcMain.handle("desktop:acp-reopen-login", (event, id) => {
    if (!allowInstall(event.sender, event)) throw new Error("adapter_auth_forbidden");
    return runtime.reopenLoginPage(id);
  });
  ipcMain.handle("desktop:acp-prepare", async (event, input) => {
    if (!allowPrompt(event.sender, event)) throw new Error("acp_prepare_forbidden");
    return runtime.prepare(await withRecordedPath(input));
  });
  ipcMain.handle("desktop:acp-get-config", async (event, input) => {
    if (!allowPrompt(event.sender, event)) throw new Error("acp_config_forbidden");
    return runtime.getConfigOptions(await withRecordedPath(input));
  });
  ipcMain.handle("desktop:acp-set-config", async (event, input) => {
    if (!allowPrompt(event.sender, event)) throw new Error("acp_config_forbidden");
    return runtime.setConfigOption(await withRecordedPath(input));
  });
  ipcMain.handle("desktop:acp-prompt", async (event, input) => {
    if (!allowPrompt(event.sender, event)) throw new Error("acp_prompt_forbidden");
    return runtime.prompt(await withRecordedPath(input), (acpEvent) => send(event.sender, acpEvent));
  });
  ipcMain.handle("desktop:acp-cancel", (event, requestId) => {
    if (!allowPrompt(event.sender, event)) throw new Error("acp_cancel_forbidden");
    return runtime.cancel(requestId);
  });
  return runtime;
}
