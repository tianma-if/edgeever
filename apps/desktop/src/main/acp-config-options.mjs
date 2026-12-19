export const MAX_CONFIG_OPTIONS = 32;
export const MAX_CONFIG_SELECT_ENTRIES = 120;
export const MAX_CONFIG_VALUES = 16;

export const isModelConfigOption = (option) => (
  option?.category === "model" || option?.category === "model_config" || option?.id === "model"
);

const publicConfigOptionEntries = (rawOptions) => {
  if (!Array.isArray(rawOptions)) return [];
  const entries = [];
  for (const item of rawOptions) {
    if (!item || typeof item !== "object") continue;
    if (Array.isArray(item.options)) {
      const groupName = typeof item.name === "string" && item.name.trim() ? item.name.trim().slice(0, 80) : "";
      for (const sub of item.options) {
        if (!sub || typeof sub !== "object" || typeof sub.value !== "string" || !sub.value || sub.value.length > 120) continue;
        entries.push({
          value: sub.value,
          name: typeof sub.name === "string" && sub.name.trim() ? sub.name.trim().slice(0, 120) : sub.value,
          ...(typeof sub.description === "string" && sub.description.trim() ? { description: sub.description.trim().slice(0, 200) } : {}),
          ...(groupName ? { group: groupName } : {}),
        });
        if (entries.length >= MAX_CONFIG_SELECT_ENTRIES) return entries;
      }
    } else if (typeof item.value === "string" && item.value && item.value.length <= 120) {
      entries.push({
        value: item.value,
        name: typeof item.name === "string" && item.name.trim() ? item.name.trim().slice(0, 120) : item.value,
        ...(typeof item.description === "string" && item.description.trim() ? { description: item.description.trim().slice(0, 200) } : {}),
      });
      if (entries.length >= MAX_CONFIG_SELECT_ENTRIES) return entries;
    }
  }
  return entries;
};

export function publicAcpConfigOptions(rawConfigOptions, legacyModels = null) {
  const list = [];
  let legacyModelConfigId = null;
  if (Array.isArray(rawConfigOptions)) {
    for (const item of rawConfigOptions) {
      if (!item || typeof item !== "object" || typeof item.id !== "string" || !item.id || item.id.length > 120) continue;
      if (list.some((existing) => existing.id === item.id)) continue;
      const base = {
        id: item.id,
        name: typeof item.name === "string" && item.name.trim() ? item.name.trim().slice(0, 120) : item.id,
        ...(typeof item.category === "string" && item.category.trim() ? { category: item.category.trim().slice(0, 60) } : {}),
        ...(typeof item.description === "string" && item.description.trim() ? { description: item.description.trim().slice(0, 200) } : {}),
      };
      if (item.type === "boolean") {
        if (typeof item.currentValue !== "boolean") continue;
        list.push({ ...base, type: "boolean", currentValue: item.currentValue });
      } else if (!item.type || item.type === "select") {
        const selectOptions = publicConfigOptionEntries(item.options);
        if (!selectOptions.length) continue;
        const currentValue = typeof item.currentValue === "string" && item.currentValue.length <= 120 ? item.currentValue : "";
        list.push({ ...base, type: "select", currentValue, options: selectOptions });
      }
      if (list.length >= MAX_CONFIG_OPTIONS) break;
    }
  }
  // Fall back to legacy ACP session.models (session/set_model) when an agent
  // advertises availableModels without a model entry in configOptions.
  if (!list.some(isModelConfigOption) && Array.isArray(legacyModels?.availableModels) && list.length < MAX_CONFIG_OPTIONS) {
    const modelEntries = [];
    for (const entry of legacyModels.availableModels) {
      if (!entry || typeof entry !== "object") continue;
      const modelId = typeof entry.modelId === "string" ? entry.modelId : "";
      if (!modelId || modelId.length > 120) continue;
      if (modelEntries.some((existing) => existing.value === modelId)) continue;
      modelEntries.push({
        value: modelId,
        name: typeof entry.name === "string" && entry.name.trim() ? entry.name.trim().slice(0, 120) : modelId,
        ...(typeof entry.description === "string" && entry.description.trim() ? { description: entry.description.trim().slice(0, 200) } : {}),
      });
      if (modelEntries.length >= MAX_CONFIG_SELECT_ENTRIES) break;
    }
    if (modelEntries.length) {
      const currentModelId = typeof legacyModels.currentModelId === "string" && legacyModels.currentModelId.length <= 120
        ? legacyModels.currentModelId
        : modelEntries[0].value;
      legacyModelConfigId = "model";
      list.unshift({
        id: "model",
        name: "Model",
        category: "model",
        type: "select",
        currentValue: currentModelId,
        options: modelEntries,
      });
    }
  }
  return { configOptions: list, legacyModelConfigId };
}

export function sanitizeAcpConfigValues(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const entries = {};
  let count = 0;
  for (const [key, value] of Object.entries(input)) {
    if (typeof key !== "string" || !key || key.length > 120) continue;
    if (typeof value === "boolean") {
      entries[key] = value;
      count += 1;
    } else if (typeof value === "string" && value && value.length <= 120) {
      entries[key] = value;
      count += 1;
    }
    if (count >= MAX_CONFIG_VALUES) break;
  }
  return count > 0 ? entries : null;
}

/** Overlays persisted config values onto cached/probed options without mutating raw cache. */
export function applyConfigValuesPreview(configOptions, values) {
  if (!Array.isArray(configOptions) || !configOptions.length) return [];
  const clean = sanitizeAcpConfigValues(values);
  if (!clean) return configOptions;
  return configOptions.map((option) => {
    if (!Object.hasOwn(clean, option.id)) return option;
    const desired = clean[option.id];
    if (option.type === "boolean") {
      return typeof desired === "boolean" && desired !== option.currentValue
        ? { ...option, currentValue: desired }
        : option;
    }
    if (typeof desired === "string" && option.options.some((entry) => entry.value === desired) && desired !== option.currentValue) {
      return { ...option, currentValue: desired };
    }
    return option;
  });
}

export function matchingAdapterStatus(cached, id, { launchMode, customPath, normalizeAntigravityMode }) {
  if (!cached) return null;
  if (id !== "antigravity") return cached;
  const expectedMode = normalizeAntigravityMode(launchMode);
  const expectedPath = typeof customPath === "string" ? customPath.trim() : "";
  return normalizeAntigravityMode(cached.antigravityMode) === expectedMode && (cached.customPath ?? "") === expectedPath
    ? cached
    : null;
}

export function buildWarmSessionKey({
  adapterId,
  command,
  commandFingerprint,
  customPath,
  wantsNotes,
  allowPermissions,
  access,
  sessionKey,
}) {
  if (!sessionKey) return null;
  return [
    adapterId,
    commandFingerprint(command),
    customPath,
    wantsNotes ? "notes" : "isolated",
    allowPermissions ? "allow-permissions" : "deny-permissions",
    wantsNotes ? `${access?.baseUrl ?? ""}\0${access?.accountId ?? ""}` : "",
    sessionKey,
  ].join("\0");
}

export function createSessionConfigController({ onConfigUpdate } = {}) {
  let connection = null;
  let sessionId = null;
  let currentConfigOptions = [];
  let legacyModelConfigId = null;

  const mergeNormalized = (next) => {
    if (!Array.isArray(next) || !next.length) return false;
    if (legacyModelConfigId && !next.some(isModelConfigOption)) {
      const legacyModel = currentConfigOptions.find((item) => item.id === legacyModelConfigId);
      currentConfigOptions = legacyModel ? [legacyModel, ...next] : next;
    } else {
      currentConfigOptions = next;
      if (next.some(isModelConfigOption)) legacyModelConfigId = null;
    }
    return true;
  };

  const attachSession = ({ connection: nextConnection, sessionId: nextSessionId, initialConfigOptions, initialModels }) => {
    connection = nextConnection;
    sessionId = nextSessionId;
    const parsed = publicAcpConfigOptions(initialConfigOptions, initialModels);
    if (parsed.configOptions.length && !currentConfigOptions.length) {
      currentConfigOptions = parsed.configOptions;
      legacyModelConfigId = parsed.legacyModelConfigId;
    }
  };

  const handleConfigOptionsUpdate = (next) => {
    if (!mergeNormalized(next)) return;
    try { onConfigUpdate?.(currentConfigOptions); } catch { /* cache update is optional */ }
  };

  const setConfigOption = async (configId, value) => {
    if (!connection || !sessionId) throw new Error("session_unavailable");
    if (typeof configId !== "string" || !configId || configId.length > 120) throw new Error("invalid_config_option");
    const existing = currentConfigOptions.find((item) => item.id === configId);
    if (existing?.type === "boolean") {
      if (typeof value !== "boolean") throw new Error("invalid_config_option");
      const result = await connection.setSessionConfigOption({
        sessionId,
        configId,
        type: "boolean",
        value,
      });
      if (!mergeNormalized(publicAcpConfigOptions(result?.configOptions).configOptions)) {
        currentConfigOptions = currentConfigOptions.map((item) => item.id === configId ? { ...item, currentValue: value } : item);
      }
      return currentConfigOptions;
    }
    if (typeof value !== "string" || !value || value.length > 120) throw new Error("invalid_config_option");
    if (legacyModelConfigId && configId === legacyModelConfigId) {
      await connection.extMethod("session/set_model", { sessionId, modelId: value });
      currentConfigOptions = currentConfigOptions.map((item) => item.id === configId ? { ...item, currentValue: value } : item);
      return currentConfigOptions;
    }
    const result = await connection.setSessionConfigOption({ sessionId, configId, value });
    if (!mergeNormalized(publicAcpConfigOptions(result?.configOptions).configOptions)) {
      currentConfigOptions = currentConfigOptions.map((item) => item.id === configId ? { ...item, currentValue: value } : item);
    }
    return currentConfigOptions;
  };

  const applyConfigValues = async (values) => {
    const clean = sanitizeAcpConfigValues(values);
    if (!clean || !currentConfigOptions.length) return currentConfigOptions;
    // Apply model first because changing model can add, remove, or clamp
    // available thought_level / reasoning_effort values.
    const ordered = Object.entries(clean).sort(([leftId], [rightId]) => {
      const leftOpt = currentConfigOptions.find((item) => item.id === leftId);
      const rightOpt = currentConfigOptions.find((item) => item.id === rightId);
      return (isModelConfigOption(leftOpt ?? { id: leftId }) ? 0 : 1) - (isModelConfigOption(rightOpt ?? { id: rightId }) ? 0 : 1);
    });
    for (const [configId, value] of ordered) {
      const option = currentConfigOptions.find((item) => item.id === configId);
      if (!option || option.currentValue === value) continue;
      if (option.type === "boolean") {
        if (typeof value !== "boolean") continue;
      } else {
        if (typeof value !== "string" || !option.options.some((entry) => entry.value === value)) continue;
      }
      try {
        await setConfigOption(configId, value);
      } catch { /* Ignore stale or unsupported persisted preference. */ }
    }
    return currentConfigOptions;
  };

  return {
    attachSession,
    getConfigOptions: () => currentConfigOptions,
    handleConfigOptionsUpdate,
    setConfigOption,
    applyConfigValues,
  };
}

export async function runWarmConfigTask(warm, armIdle, fn) {
  if (!warm || warm.retired || warm.busy) return { busy: true };
  while (warm.configTask) {
    try { await warm.configTask; } catch { /* previous config op handled its own error */ }
    if (warm.retired || warm.busy) return { busy: true };
  }
  clearTimeout(warm.idleTimer);
  const task = Promise.resolve().then(fn);
  warm.configTask = task;
  try {
    return { busy: false, result: await task };
  } finally {
    if (warm.configTask === task) warm.configTask = null;
    if (!warm.busy && !warm.retired) armIdle(warm);
  }
}

export function createAcpConfigService(ctx) {
  const {
    adapterIds,
    normalizeAntigravityMode,
    adapterShell,
    latestStatus,
    warmSessions,
    preparing,
    mcpAccess,
    resolveCommand,
    sessionKeyOf,
    commandFingerprint,
    accountCheckFor,
    retireWarm,
    armIdle,
    startWarmSession,
    withHandshakeTimeout,
    connect,
    cleanupWorkspace,
    classifyAcpFailure,
    promptFailureMessage,
    runtime,
  } = ctx;

  const resolveContext = async (input) => {
    const adapterId = input?.adapterId ?? input?.id;
    if (!adapterId || !adapterIds.has(adapterId)) return { ok: false, reason: "unknown_adapter" };
    let sessionKey = null;
    try { sessionKey = sessionKeyOf(input); } catch { return { ok: false, reason: "invalid_session" }; }
    const resolved = resolveCommand({ id: adapterId, path: input?.path, launchMode: input?.launchMode });
    if (!resolved.ok) return { ok: false, reason: "unresolved", resolved };
    const customPath = adapterId === "antigravity" && typeof input?.path === "string" ? input.path.trim() : "";
    const antigravityMode = adapterId === "antigravity" ? normalizeAntigravityMode(input?.launchMode) : undefined;
    const rememberPromptStatus = (fields) => latestStatus.set(adapterId, {
      ...adapterShell(adapterId),
      ...(antigravityMode ? { antigravityMode } : {}),
      ...latestStatus.get(adapterId),
      ...fields,
      ...(customPath ? { customPath } : {}),
    });
    const wantsNotes = Boolean(mcpAccess) && input?.noteAccess !== false && adapterId !== "openClaw";
    const allowPermissions = input?.allowPermissions !== false;
    let access = null;
    if (wantsNotes) {
      try { access = await mcpAccess(); } catch { return { ok: false, reason: "mcp_unavailable", adapterId, customPath }; }
    }
    const key = buildWarmSessionKey({
      adapterId,
      command: resolved.command,
      commandFingerprint,
      customPath,
      wantsNotes,
      allowPermissions,
      access,
      sessionKey,
    });
    return {
      ok: true,
      adapterId,
      sessionKey,
      resolved,
      customPath,
      antigravityMode,
      rememberPromptStatus,
      wantsNotes,
      allowPermissions,
      access,
      key,
    };
  };

  const getExactWarm = async (key) => {
    if (!key) return null;
    const warm = warmSessions.get(key) ?? null;
    if (warm && (warm.retired || warm.child?.exitCode != null || warm.child?.signalCode != null)) {
      await retireWarm(warm);
      return null;
    }
    return warm;
  };

  const prepare = async (input) => {
    if (!input || typeof input !== "object" || !adapterIds.has(input.adapterId)) return { ready: false };
    const target = await resolveContext(input);
    if (!target.ok || !target.sessionKey) return { ready: false };
    const { adapterId, resolved, rememberPromptStatus, wantsNotes, allowPermissions, access, key } = target;
    const configValues = sanitizeAcpConfigValues(input.configValues);
    const warm = await getExactWarm(key);
    if (warm?.busy || warm) {
      if (warm && !warm.busy) {
        if (configValues) {
          await runWarmConfigTask(warm, armIdle, () => warm.applyConfigValues(configValues)).catch(() => {});
          const nextConfig = warm.getConfigOptions();
          if (nextConfig.length) {
            rememberPromptStatus({
              state: "available",
              authMethods: warm.authMethods,
              promptCapabilities: warm.promptCapabilities,
              configOptions: nextConfig,
            });
          }
        } else {
          armIdle(warm);
        }
      }
      const configOptions = warm.getConfigOptions();
      return configOptions.length ? { ready: true, configOptions } : { ready: true };
    }
    try {
      const started = await (preparing.get(key) ?? startWarmSession(key, {
        command: resolved.command,
        wantsNotes,
        allowPermissions,
        access,
        accountCheck: accountCheckFor(adapterId),
        rememberPromptStatus,
        latestStatus: () => latestStatus.get(adapterId),
        configValues,
      }));
      const configOptions = started.getConfigOptions();
      return configOptions.length ? { ready: true, configOptions } : { ready: true };
    } catch {
      return { ready: false };
    }
  };

  return {
    prepare,
    async getConfigOptions(input) {
      const target = await resolveContext(input);
      if (!target.ok) {
        if (target.reason === "mcp_unavailable") {
          const matching = matchingAdapterStatus(latestStatus.get(target.adapterId), target.adapterId, {
            launchMode: input?.launchMode,
            customPath: target.customPath,
            normalizeAntigravityMode,
          });
          return {
            ok: true,
            configOptions: applyConfigValuesPreview(matching?.configOptions ?? [], input?.configValues),
            live: false,
          };
        }
        return { ok: false, configOptions: [] };
      }
      const { adapterId, sessionKey, customPath, key } = target;
      const configValues = sanitizeAcpConfigValues(input?.configValues);

      // Only match the exact warm session for this sessionKey; never borrow
      // another thread's or mode's warm session.
      const warm = await getExactWarm(key);
      if (warm) {
        if (!warm.busy && configValues) {
          await runWarmConfigTask(warm, armIdle, () => warm.applyConfigValues(configValues)).catch(() => {});
        }
        return { ok: true, configOptions: warm.getConfigOptions(), live: true };
      }

      if (key && preparing.has(key)) {
        try {
          const started = await preparing.get(key);
          if (started && !started.retired) {
            if (!started.busy && configValues) {
              await runWarmConfigTask(started, armIdle, () => started.applyConfigValues(configValues)).catch(() => {});
            }
            return { ok: true, configOptions: started.getConfigOptions(), live: true };
          }
        } catch { /* fall through */ }
      }

      if (input?.prepareIfMissing === true) {
        if (sessionKey) {
          const prepared = await prepare({ ...input, adapterId, sessionKey, configValues });
          if (prepared?.ready) {
            return { ok: true, configOptions: prepared.configOptions ?? [], live: true };
          }
        } else {
          const probed = await runtime.probeAdapter({ id: adapterId, path: input?.path, launchMode: input?.launchMode });
          if (probed?.state === "available") {
            return {
              ok: true,
              configOptions: applyConfigValuesPreview(probed.configOptions ?? [], configValues),
              live: false,
            };
          }
        }
      }

      const matching = matchingAdapterStatus(latestStatus.get(adapterId), adapterId, {
        launchMode: input?.launchMode,
        customPath,
        normalizeAntigravityMode,
      });
      return {
        ok: true,
        configOptions: applyConfigValuesPreview(matching?.configOptions ?? [], configValues),
        live: false,
      };
    },

    async setConfigOption(input) {
      const adapterId = input?.adapterId ?? input?.id;
      if (!adapterId || !adapterIds.has(adapterId)) throw new Error("unknown_adapter");
      if (typeof input?.configId !== "string" || !input.configId || input.configId.length > 120) {
        throw new Error("invalid_config_option");
      }
      const validValue = typeof input?.value === "boolean"
        || (typeof input?.value === "string" && input.value.length > 0 && input.value.length <= 120);
      if (!validValue) throw new Error("invalid_config_option");

      const target = await resolveContext(input);
      if (!target.ok) {
        return { ok: false, error: target.resolved ? promptFailureMessage(target.resolved) : "unknown_adapter" };
      }
      const { resolved, rememberPromptStatus, wantsNotes, allowPermissions, access, key } = target;
      let warm = await getExactWarm(key);
      if (!warm && key) {
        const pending = preparing.get(key) ?? startWarmSession(key, {
          command: resolved.command,
          wantsNotes,
          allowPermissions,
          access,
          accountCheck: accountCheckFor(adapterId),
          rememberPromptStatus,
          latestStatus: () => latestStatus.get(adapterId),
          configValues: sanitizeAcpConfigValues(input?.configValues),
        });
        try {
          warm = await pending;
        } catch (error) {
          return { ok: false, error: promptFailureMessage(classifyAcpFailure(error)) };
        }
      }

      if (warm) {
        try {
          const outcome = await runWarmConfigTask(warm, armIdle, () => warm.setConfigOption(input.configId, input.value));
          if (outcome.busy) return { ok: false, error: "session_busy" };
          rememberPromptStatus({ state: "available", configOptions: outcome.result });
          return { ok: true, configOptions: outcome.result };
        } catch (error) {
          return { ok: false, error: promptFailureMessage(classifyAcpFailure(error)) };
        }
      }

      // Sessionless fallback (e.g., infographic sidebar or sessionless calls):
      // verify and read the updated configOptions via a short-lived connection.
      let connected;
      try {
        connected = await withHandshakeTimeout((signal) => connect(
          resolved.command, `config-${adapterId}`, () => {}, signal, undefined, [], false, null,
          accountCheckFor(adapterId), null, sanitizeAcpConfigValues(input?.configValues),
        ));
        const configOptions = await connected.setConfigOption(input.configId, input.value);
        rememberPromptStatus({
          state: "available",
          authMethods: connected.authMethods,
          promptCapabilities: connected.promptCapabilities,
          configOptions,
        });
        return { ok: true, configOptions };
      } catch (error) {
        return { ok: false, error: promptFailureMessage(classifyAcpFailure(error)) };
      } finally {
        if (connected) {
          await connected.stop();
          await cleanupWorkspace(connected.cwd);
        }
      }
    },
  };
}
