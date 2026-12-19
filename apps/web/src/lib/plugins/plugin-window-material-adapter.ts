import {
  PLUGIN_WINDOW_MATERIALS,
  type PluginWindowCapabilities,
  type PluginWindowMaterial,
  type PluginWindowMaterialOptions,
  type PluginWindowMaterialResult,
} from "@edgeever/plugin-api";

export interface PluginWindowMaterialApplyInput {
  material: PluginWindowMaterial;
  transparentBackground: boolean;
  appearance: "light" | "dark";
}

export interface PluginWindowMaterialAdapter {
  getCapabilities(): Promise<PluginWindowCapabilities>;
  apply(input: PluginWindowMaterialApplyInput): Promise<PluginWindowMaterialResult>;
}

const VALID_MATERIALS = new Set<string>(PLUGIN_WINDOW_MATERIALS);

export const WEB_WINDOW_CAPABILITIES: PluginWindowCapabilities = {
  platform: "web",
  supportsMaterial: false,
  materials: ["none"],
};

const INACTIVE_RESULT: PluginWindowMaterialResult = {
  applied: false,
  material: "none",
  transparentBackground: false,
};

const RESET_RESULT: PluginWindowMaterialResult = {
  applied: true,
  material: "none",
  transparentBackground: false,
};

export const createDesktopWindowMaterialAdapter = (
  bridge?: Pick<EdgeEverDesktopBridge, "isAvailable" | "windowMaterialCapabilities" | "setWindowMaterial">,
): PluginWindowMaterialAdapter | undefined => {
  if (!bridge?.isAvailable || typeof bridge.windowMaterialCapabilities !== "function" || typeof bridge.setWindowMaterial !== "function") {
    return undefined;
  }
  return {
    async getCapabilities() {
      try {
        const capabilities = await bridge.windowMaterialCapabilities?.();
        if (!capabilities || typeof capabilities !== "object") {
          return { ...WEB_WINDOW_CAPABILITIES, materials: [...WEB_WINDOW_CAPABILITIES.materials] };
        }
        return {
          platform: capabilities.platform,
          supportsMaterial: capabilities.supportsMaterial === true,
          materials: Array.isArray(capabilities.materials) ? [...capabilities.materials] : ["none"],
        };
      } catch {
        return { ...WEB_WINDOW_CAPABILITIES, materials: [...WEB_WINDOW_CAPABILITIES.materials] };
      }
    },
    async apply(input) {
      try {
        const result = await bridge.setWindowMaterial?.(input);
        if (!result || typeof result !== "object") return { ...INACTIVE_RESULT };
        return {
          applied: result.applied === true,
          material: VALID_MATERIALS.has(result.material) ? result.material : "none",
          transparentBackground: result.transparentBackground === true,
        };
      } catch {
        return { ...INACTIVE_RESULT };
      }
    },
  };
};

const normalizeMaterialOptions = (
  options: PluginWindowMaterialOptions | null,
): { material: PluginWindowMaterial; transparentBackground: boolean } => {
  if (options === null) {
    return { material: "none", transparentBackground: false };
  }
  if (!options || typeof options !== "object" || Array.isArray(options)) {
    throw new Error("Plugin window material options must be an object or null.");
  }
  if (typeof options.material !== "string" || !VALID_MATERIALS.has(options.material)) {
    throw new Error(`Unsupported plugin window material: ${String(options.material)}`);
  }
  const material = options.material as PluginWindowMaterial;
  if (material === "none") {
    return { material: "none", transparentBackground: false };
  }
  if (options.transparentBackground !== undefined && typeof options.transparentBackground !== "boolean") {
    throw new Error("Plugin window material transparentBackground must be a boolean.");
  }
  return {
    material,
    transparentBackground: options.transparentBackground !== false,
  };
};

const syncDocumentWindowMaterialAttributes = (result: PluginWindowMaterialResult) => {
  if (typeof document === "undefined" || !document.documentElement) return;
  const root = document.documentElement;
  if (result.applied && result.material !== "none") {
    root.dataset.edgeeverWindowMaterial = result.material;
    if (result.transparentBackground) root.dataset.edgeeverWindowTransparent = "true";
    else delete root.dataset.edgeeverWindowTransparent;
  } else {
    delete root.dataset.edgeeverWindowMaterial;
    delete root.dataset.edgeeverWindowTransparent;
  }
};

export class PluginWindowMaterialRegistry {
  private readonly adapter?: PluginWindowMaterialAdapter;
  private readonly entries = new Map<string, { material: PluginWindowMaterial; transparentBackground: boolean }>();
  private lastApplied: PluginWindowMaterialResult = { ...INACTIVE_RESULT };
  private queue: Promise<void> = Promise.resolve();

  constructor(adapter?: PluginWindowMaterialAdapter) {
    this.adapter = adapter;
  }

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const pending = this.queue.then(task, task);
    this.queue = pending.then(() => undefined, () => undefined);
    return pending;
  }

  private topEntry(): { material: PluginWindowMaterial; transparentBackground: boolean } {
    let latest: { material: PluginWindowMaterial; transparentBackground: boolean } = {
      material: "none",
      transparentBackground: false,
    };
    for (const value of this.entries.values()) latest = value;
    return latest;
  }

  getCapabilities(): Promise<PluginWindowCapabilities> {
    if (!this.adapter) {
      return Promise.resolve({
        ...WEB_WINDOW_CAPABILITIES,
        materials: [...WEB_WINDOW_CAPABILITIES.materials],
      });
    }
    return this.adapter.getCapabilities();
  }

  setForPlugin(
    pluginId: string,
    options: PluginWindowMaterialOptions | null,
    appearance: "light" | "dark",
  ): Promise<PluginWindowMaterialResult> {
    const normalized = normalizeMaterialOptions(options);
    return this.enqueue(async () => {
      if (normalized.material === "none") {
        const hadEntry = this.entries.delete(pluginId);
        if (!hadEntry && this.entries.size === 0 && this.lastApplied.material === "none") {
          syncDocumentWindowMaterialAttributes(RESET_RESULT);
          return { ...RESET_RESULT };
        }
      } else {
        this.entries.delete(pluginId);
        this.entries.set(pluginId, normalized);
      }

      const effective = this.topEntry();
      if (!this.adapter) {
        if (normalized.material !== "none") this.entries.delete(pluginId);
        const result: PluginWindowMaterialResult = effective.material === "none"
          ? { ...RESET_RESULT }
          : { ...INACTIVE_RESULT };
        this.lastApplied = result;
        syncDocumentWindowMaterialAttributes(result);
        return result;
      }

      const result = await this.adapter.apply({
        material: effective.material,
        transparentBackground: effective.transparentBackground,
        appearance,
      });
      if (normalized.material !== "none" && (!result.applied || result.material === "none")) {
        this.entries.delete(pluginId);
      }
      this.lastApplied = result;
      syncDocumentWindowMaterialAttributes(result);
      return result;
    });
  }

  syncAppearance(appearance: "light" | "dark"): Promise<void> {
    if (!this.adapter || this.entries.size === 0) return Promise.resolve();
    return this.enqueue(async () => {
      if (!this.adapter || this.entries.size === 0) return;
      const effective = this.topEntry();
      const result = await this.adapter.apply({
        material: effective.material,
        transparentBackground: effective.transparentBackground,
        appearance,
      });
      this.lastApplied = result;
      syncDocumentWindowMaterialAttributes(result);
    });
  }

  clearForPlugin(pluginId: string, appearance: "light" | "dark"): Promise<void> {
    return this.enqueue(async () => {
      if (!this.entries.delete(pluginId)) return;
      const effective = this.topEntry();
      if (!this.adapter) {
        this.lastApplied = { ...RESET_RESULT };
        syncDocumentWindowMaterialAttributes(RESET_RESULT);
        return;
      }
      const result = await this.adapter.apply({
        material: effective.material,
        transparentBackground: effective.transparentBackground,
        appearance,
      });
      this.lastApplied = result;
      syncDocumentWindowMaterialAttributes(result);
    });
  }

  dispose(appearance: "light" | "dark"): Promise<void> {
    return this.enqueue(async () => {
      const shouldReset = this.entries.size > 0 || this.lastApplied.material !== "none";
      this.entries.clear();
      if (!shouldReset) return;
      if (this.adapter) {
        await this.adapter.apply({
          material: "none",
          transparentBackground: false,
          appearance,
        }).catch(() => undefined);
      }
      this.lastApplied = { ...RESET_RESULT };
      syncDocumentWindowMaterialAttributes(RESET_RESULT);
    });
  }
}
