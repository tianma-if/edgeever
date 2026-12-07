import { fileURLToPath } from "node:url";

const builtRuntimeUrl = new URL("../../build/connector-runtime.mjs", import.meta.url);

const defaultLoadRegistry = async () => {
  try {
    const mod = await import(builtRuntimeUrl.href);
    return mod.createNodeConnectorRegistry();
  } catch (builtError) {
    // Allow direct execution in Bun test environments without running the bundle step first.
    if (typeof globalThis.Bun !== "undefined") {
      const mod = await import("@edgeever/connectors/node");
      return mod.createNodeConnectorRegistry();
    }
    throw new Error(
      `Desktop connector runtime bundle missing at ${fileURLToPath(builtRuntimeUrl)}: ${builtError instanceof Error ? builtError.message : String(builtError)}`,
    );
  }
};

const assertPlainObject = (value, label) => {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`Invalid ${label}`);
  }
  return value;
};

export const createDesktopConnectorExecutor = ({
  loadRegistry = defaultLoadRegistry,
  fetchImpl,
} = {}) => {
  let cachedRegistryPromise = null;
  const getRegistry = () => {
    cachedRegistryPromise ??= Promise.resolve().then(() => loadRegistry());
    return cachedRegistryPromise;
  };

  const resolveContext = (payload) => {
    const input = assertPlainObject(payload, "connector payload");
    const providerId = typeof input.providerId === "string" ? input.providerId.trim() : "";
    if (!providerId) throw new Error("Missing connector providerId");
    const config = input.config && typeof input.config === "object" && !Array.isArray(input.config)
      ? input.config
      : {};
    const secrets = input.secrets && typeof input.secrets === "object" && !Array.isArray(input.secrets)
      ? input.secrets
      : {};
    return {
      providerId,
      context: {
        config,
        secrets,
        ...(fetchImpl ? { fetch: fetchImpl } : {}),
      },
    };
  };

  return {
    async testConnection(payload) {
      const registry = await getRegistry();
      const { providerId, context } = resolveContext(payload);
      const provider = registry.requireProvider(providerId, "desktop");
      return provider.testConnection(context);
    },

    async browse(payload) {
      const registry = await getRegistry();
      const { providerId, context } = resolveContext(payload);
      const provider = registry.requireProvider(providerId, "desktop");
      if (!provider.browse) throw new Error(`Connector "${providerId}" does not support browsing.`);
      const params = payload.params && typeof payload.params === "object" ? payload.params : {};
      const result = await provider.browse(context, params);
      return { items: result.items, nextCursor: result.nextCursor ?? null };
    },

    async pull(payload) {
      const registry = await getRegistry();
      const { providerId, context } = resolveContext(payload);
      const provider = registry.requireProvider(providerId, "desktop");
      if (!provider.pull) throw new Error(`Connector "${providerId}" does not support pulling.`);
      const bindingConfig = payload.bindingConfig && typeof payload.bindingConfig === "object"
        ? payload.bindingConfig
        : {};
      return provider.pull(context, {
        bindingConfig,
        cursor: typeof payload.cursor === "string" ? payload.cursor : null,
        selectedExternalIds: Array.isArray(payload.selectedExternalIds) ? payload.selectedExternalIds : undefined,
        limit: typeof payload.limit === "number" ? payload.limit : undefined,
      });
    },

    async push(payload) {
      const registry = await getRegistry();
      const { providerId, context } = resolveContext(payload);
      const provider = registry.requireProvider(providerId, "desktop");
      if (!provider.push) throw new Error(`Connector "${providerId}" does not support pushing.`);
      const params = assertPlainObject(payload.params, "push params");
      return provider.push(context, params);
    },
  };
};

export const registerConnectorIpc = (
  ipcMain,
  executor,
  { isAllowedSender, onSyncSchedules },
) => {
  const guard = (event) => {
    if (!isAllowedSender(event)) {
      throw new Error("Connector IPC must come from the main window");
    }
  };

  ipcMain.handle("desktop:sync-connector-schedules", async (event, tasks) => {
    guard(event);
    if (!Array.isArray(tasks) || tasks.length > 500) {
      throw new Error("Invalid connector schedule list");
    }
    return onSyncSchedules(tasks);
  });

  ipcMain.handle("desktop:connector-test", async (event, payload) => {
    guard(event);
    return executor.testConnection(payload);
  });

  ipcMain.handle("desktop:connector-browse", async (event, payload) => {
    guard(event);
    return executor.browse(payload);
  });

  ipcMain.handle("desktop:connector-pull", async (event, payload) => {
    guard(event);
    return executor.pull(payload);
  });

  ipcMain.handle("desktop:connector-push", async (event, payload) => {
    guard(event);
    return executor.push(payload);
  });
};
