import {
  normalizePluginPanelChrome,
  parseExtensionManifest,
  type ExtensionManifest,
  type MarketplaceEntry,
  type MarketplaceRevocation,
  type PluginCommand,
  type PluginContext,
  type PluginEmbedInstance,
  type PluginEmbedRenderer,
  type PluginEventMap,
  type PluginInlineFieldClickInfo,
  type PluginManifest,
  type PluginPanel,
  type PluginPanelCloseDecision,
  type PluginPanelOpenOptions,
  type PluginSettingValue,
  type PluginSidebarIcon,
  type PluginSidebarView,
  type PluginSidebarViewLayout,
  type PluginThemeState,
  type ThemeManifest,
} from "@edgeever/plugin-api";
import { PluginWindowMaterialRegistry } from "./plugin-window-material-adapter";
import { applyExtensionThemeToRoot, themeStatesEqual } from "./theme-runtime";
import type { EdgeEverRepository } from "@/lib/repository";
import { WebPluginSecretStore, type PluginSecretStorage } from "@/lib/plugins/plugin-secret-store";
import { WebPluginPackageStore, type CachedPluginPackage, type PluginPackageStorage } from "@/lib/plugins/plugin-package-store";
import {
  communityRegistryStorage,
  getPluginRevocation,
  isPluginIdRevoked,
  readRevocationMap,
  type CommunityRegistryStorage,
} from "@/lib/plugins/community-registry-store";
import { parseGithubRepositoryUrl } from "@/lib/plugins/github-plugin-distribution";
import {
  planCatalogReconcile,
  toLocalCatalogExtension,
  toWorkspaceExtensionUpsert,
  type PluginCatalogAdapter,
} from "@/lib/plugins/plugin-catalog-sync";
import { loadPluginMarketplace } from "@/lib/plugins/plugin-marketplace";
import { hasAcknowledgedPluginTrustWarning } from "@/lib/plugins/plugin-trust";
import { subscribeRepositoryMutations, type RepositoryMutationEvent } from "@/lib/repository-events";
import type { WorkspaceExtension } from "@edgeever/shared";
import { createPluginDataContext } from "./plugin-context-data";
import { createPluginRuntimeContext } from "./plugin-context-runtime";
import {
  ACTIVE_THEME_STORAGE_KEY,
  INSTALLED_EXTENSIONS_STORAGE_KEY,
  SETTINGS_STORAGE_PREFIX,
  STORAGE_PREFIX,
  applyPluginMarkdownEdits,
  clearStoragePrefix,
  createPluginHostSnapshot,
  emitRepositoryMutationEvent,
  formatRevocationError,
  getErrorMessage,
  normalizePanelState,
  readInstalledExtensions,
  readStorageItem,
  removeStorageItem,
  requireSettingField,
  trackMountedContribution,
  validateSettingValue,
  writeStorageItem,
} from "./plugin-host-helpers";
import {
  downloadCatalogEntryForHost,
  downloadGithubExtensionForHost,
  downloadManifestExtensionForHost,
  loadPluginEntryModule,
} from "./plugin-host-install";
import type {
  ActivePlugin,
  ExtensionInstallSource,
  InstalledExtension,
  PluginEditorAdapter,
  PluginHostOptions,
  PluginHostSnapshot,
  PluginNavigationAdapter,
  PluginNotificationAdapter,
  PluginPanelAdapter,
  PluginPanelChromeAdapter,
  PluginScheduleAdapter,
  PluginSidebarViewAdapter,
  RegisteredPluginAction,
  RegisteredPluginCommand,
  RegisteredPluginEditorAction,
  RegisteredPluginEmbed,
  RegisteredPluginPanel,
  RegisteredPluginSidebarItem,
  RegisteredPluginSidebarView,
} from "./plugin-host-types";

export { applyPluginMarkdownEdits };
export type {
  ExtensionInstallSource,
  InstalledExtension,
  PluginEditorAdapter,
  PluginHostSnapshot,
  PluginNavigationAdapter,
  PluginNotificationAdapter,
  PluginPanelAdapter,
  PluginPanelChromeAdapter,
  PluginScheduleAdapter,
  PluginSidebarViewAdapter,
  RegisteredPluginAction,
  RegisteredPluginCommand,
  RegisteredPluginEditorAction,
  RegisteredPluginEmbed,
  RegisteredPluginPanel,
  RegisteredPluginSidebarItem,
  RegisteredPluginSidebarView,
};

export class EdgeEverPluginHost {
  private readonly aiAdapter?: PluginHostOptions["aiAdapter"];
  private readonly agentSessionsAdapter?: PluginHostOptions["agentSessionsAdapter"];
  private readonly publicNetworkAdapter?: PluginHostOptions["publicNetworkAdapter"];
  private readonly repository: EdgeEverRepository;
  private readonly scope: string;
  private readonly onWorkspaceChanged?: () => void | Promise<void>;
  private readonly onNotice?: (message: string) => void;
  private readonly secretStorage: PluginSecretStorage;
  private readonly packageStorage: PluginPackageStorage;
  private readonly registryStorage: CommunityRegistryStorage;
  private readonly scheduleAdapter?: PluginScheduleAdapter;
  private readonly catalogAdapter?: PluginCatalogAdapter;
  private catalogSyncSuspended = 0;
  private catalogErrors: PluginHostSnapshot["catalogErrors"] = [];
  private readonly listeners = new Set<() => void>();
  private readonly activePlugins = new Map<string, ActivePlugin>();
  private readonly commands = new Map<string, PluginCommand & { pluginId: string }>();
  private readonly panels = new Map<string, PluginPanel & { pluginId: string }>();
  private readonly mountedPanels = new Map<string, Set<() => void>>();
  private readonly embeds = new Map<string, PluginEmbedRenderer & { pluginId: string }>();
  private readonly mountedEmbeds = new Map<string, Set<() => void>>();
  private readonly sidebarItems = new Map<string, RegisteredPluginSidebarItem & { onClick: () => void | Promise<void> }>();
  private readonly sidebarViews = new Map<string, PluginSidebarView & { pluginId: string; icon: PluginSidebarIcon; layout: PluginSidebarViewLayout }>();
  private readonly mountedSidebarViews = new Map<string, Set<() => void>>();
  private readonly editorActions = new Map<string, RegisteredPluginEditorAction & { run: () => void | Promise<void> }>();
  private readonly inlineFieldActions = new Map<string, { pluginId: string; id: string; keys: Set<string>; onClick: (info: PluginInlineFieldClickInfo) => void | Promise<void> }>();
  private readonly windowMaterialRegistry: PluginWindowMaterialRegistry;
  private readonly eventListeners = new Map<keyof PluginEventMap, Set<{ pluginId: string; listener: (payload: never) => void }>>();
  private extensions = readInstalledExtensions();
  private activeThemeId = readStorageItem(ACTIVE_THEME_STORAGE_KEY);
  private currentThemeState: PluginThemeState = {
    appearance: typeof document !== "undefined" && document.documentElement.classList.contains("dark") ? "dark" : "light",
    activeThemeId: null,
    applied: false,
    tokens: {},
  };
  private snapshot: PluginHostSnapshot = {
    catalogErrors: [],
    extensions: [],
    commands: [],
    panels: [],
    embeds: [],
    sidebarItems: [],
    sidebarViews: [],
    editorActions: [],
    inlineFieldActionKeys: [],
    activeThemeId: null,
    themeState: { appearance: "light", activeThemeId: null, applied: false, tokens: {} },
  };
  private editorAdapter: PluginEditorAdapter | null = null;
  private navigationAdapter: PluginNavigationAdapter | null = null;
  private panelAdapter: PluginPanelAdapter | null = null;
  private sidebarViewAdapter: PluginSidebarViewAdapter | null = null;
  private notificationAdapter: PluginNotificationAdapter | null = null;
  private themeObserver: MutationObserver | null = null;
  private themeSyncListening = false;
  private repositoryEventDisposer: (() => void) | null = null;
  private started = false;
  private lifecycleQueue: Promise<void> = Promise.resolve();
  private readonly activatingPlugins = new Map<string, Promise<void>>();
  private readonly noteWrites = new Map<string, Promise<unknown>>();

  private enqueueLifecycle<T>(action: () => Promise<T>): Promise<T> {
    const pending = this.lifecycleQueue.then(action, action);
    this.lifecycleQueue = pending.then(() => undefined, () => undefined);
    return pending;
  }

  constructor(options: PluginHostOptions) {
    this.aiAdapter = options.aiAdapter;
    this.agentSessionsAdapter = options.agentSessionsAdapter;
    this.publicNetworkAdapter = options.publicNetworkAdapter;
    this.repository = options.repository;
    this.scope = options.scope;
    this.onWorkspaceChanged = options.onWorkspaceChanged;
    this.onNotice = options.onNotice;
    this.secretStorage = options.secretStorage ?? new WebPluginSecretStore();
    this.packageStorage = options.packageStorage ?? new WebPluginPackageStore();
    this.registryStorage = options.communityRegistryStorage ?? communityRegistryStorage();
    this.scheduleAdapter = options.scheduleAdapter;
    this.catalogAdapter = options.catalogAdapter;
    this.windowMaterialRegistry = new PluginWindowMaterialRegistry(options.windowMaterialAdapter);
    this.refreshSnapshot();
  }

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  readonly getSnapshot = () => this.snapshot;

  getThemeState(): PluginThemeState {
    return {
      appearance: this.currentThemeState.appearance,
      activeThemeId: this.currentThemeState.activeThemeId,
      applied: this.currentThemeState.applied,
      tokens: { ...this.currentThemeState.tokens },
    };
  }

  /**
   * Starts only the declarative theme observer and cross-tab storage sync without
   * activating JavaScript plugins (used by pop-out note windows).
   */
  startThemeSync(): () => void {
    this.ensureThemeListeners();
    this.applyActiveTheme();
    return () => {
      if (!this.started) this.stopThemeListeners();
    };
  }

  setEditorAdapter(adapter: PluginEditorAdapter | null) {
    this.editorAdapter = adapter;
    return () => {
      if (this.editorAdapter === adapter) this.editorAdapter = null;
    };
  }

  setNavigationAdapter(adapter: PluginNavigationAdapter | null) {
    this.navigationAdapter = adapter;
    return () => {
      if (this.navigationAdapter === adapter) this.navigationAdapter = null;
    };
  }

  setPanelAdapter(adapter: PluginPanelAdapter | null) {
    this.panelAdapter = adapter;
    return () => {
      if (this.panelAdapter === adapter) this.panelAdapter = null;
    };
  }

  setSidebarViewAdapter(adapter: PluginSidebarViewAdapter | null) {
    this.sidebarViewAdapter = adapter;
    return () => {
      if (this.sidebarViewAdapter === adapter) this.sidebarViewAdapter = null;
    };
  }

  setNotificationAdapter(adapter: PluginNotificationAdapter | null) {
    this.notificationAdapter = adapter;
    return () => {
      if (this.notificationAdapter === adapter) this.notificationAdapter = null;
    };
  }

  activateEnabled() {
    return this.enqueueLifecycle(async () => {
      this.start();
      const pendingTrustPluginIds = await this.syncFromCatalogOnce();
      await this.enforceRevocationsOnce();
      for (const extension of this.extensions) {
        if (!extension.enabled || extension.manifest.type !== "plugin") continue;
        await this.activatePlugin(extension.manifest.id).catch(() => undefined);
      }
      this.applyActiveTheme();
      return pendingTrustPluginIds;
    });
  }

  enforceRevocations(revocations?: readonly MarketplaceRevocation[]) {
    return this.enqueueLifecycle(async () => this.enforceRevocationsOnce(revocations));
  }

  private async enforceRevocationsOnce(extraRevocations?: readonly MarketplaceRevocation[]) {
    const revocations = await readRevocationMap(this.registryStorage);
    for (const item of extraRevocations ?? []) revocations.set(item.id, item);
    if (revocations.size === 0) return [] as string[];

    const disabledIds: string[] = [];
    for (const extension of this.extensions.slice()) {
      const extensionId = extension.manifest.id;
      const revocation = revocations.get(extensionId);
      if (!revocation) continue;
      const isRunningOrEnabled = extension.enabled
        || this.activePlugins.has(extensionId)
        || this.activatingPlugins.has(extensionId)
        || this.activeThemeId === extensionId;
      if (!isRunningOrEnabled) continue;

      const message = formatRevocationError(extensionId, revocation);
      if (extension.manifest.type === "plugin") {
        await this.deactivatePlugin(extensionId);
      } else if (this.activeThemeId === extensionId) {
        this.activeThemeId = null;
        removeStorageItem(ACTIVE_THEME_STORAGE_KEY);
      }
      this.extensions = this.extensions.map((item) => item.manifest.id === extensionId
        ? { ...item, enabled: false, error: message }
        : item);
      disabledIds.push(extensionId);
    }

    if (disabledIds.length === 0) return disabledIds;
    this.applyActiveTheme();
    this.persist();
    for (const extensionId of disabledIds) {
      const updated = this.extensions.find((item) => item.manifest.id === extensionId);
      if (!updated) continue;
      this.markCatalogDirty(extensionId);
      await this.pushCatalog(updated).catch(() => undefined);
    }
    return disabledIds;
  }

  syncFromCatalog() {
    return this.enqueueLifecycle(async () => this.syncFromCatalogOnce());
  }

  private async syncFromCatalogOnce() {
    if (!this.catalogAdapter) return [] as string[];
    let remote: WorkspaceExtension[];
    try {
      remote = await this.catalogAdapter.list();
    } catch (error) {
      this.catalogErrors = [{ extensionId: null, message: error instanceof Error ? error.message : String(error) }];
      this.refreshSnapshot();
      console.error("Workspace extension catalog sync failed.", error);
      return [];
    }

    this.catalogErrors = [];
    let officialIds = new Set<string>();
    try {
      // Reconciliation only needs the bundled publisher/id trust list, not
      // a new GitHub release lookup and package download for every focus.
      const marketplace = await loadPluginMarketplace();
      officialIds = new Set(
        marketplace.entries.filter((entry) => entry.publisher === "edgeever").map((entry) => entry.id),
      );
    } catch {
      officialIds = new Set();
    }

    const actions = planCatalogReconcile({
      local: this.extensions.map(toLocalCatalogExtension),
      remote,
      hasTrustAcknowledgement: hasAcknowledgedPluginTrustWarning(),
      officialIds,
    });
    const pendingTrustPluginIds: string[] = [];
    const failed = new Set<string>();
    this.catalogSyncSuspended += 1;
    try {
      for (const action of actions) {
        try {
          if (action.type === "uninstall") {
            await this.uninstall(action.extensionId);
            continue;
          }
          if (action.type === "install") {
            await this.installFromCatalogEntry(action.entry);
            this.patchCatalogUpdatedAt(action.entry.extensionId, action.entry.updatedAt);
            continue;
          }
          if (action.type === "setEnabled") {
            if (failed.has(action.extensionId) || !this.extensions.some((item) => item.manifest.id === action.extensionId)) continue;
            await this.setEnabled(action.extensionId, action.enabled);
            const remoteEntry = remote.find((item) => item.extensionId === action.extensionId);
            if (remoteEntry && !remoteEntry.deletedAt) this.patchCatalogUpdatedAt(action.extensionId, remoteEntry.updatedAt);
            continue;
          }
          if (action.type === "awaitTrust") {
            if (!failed.has(action.extensionId)) pendingTrustPluginIds.push(action.extensionId);
            continue;
          }
          const extension = this.extensions.find((item) => item.manifest.id === action.extensionId);
          if (extension) await this.pushCatalog(extension, { ignoreSuspend: true });
        } catch (error) {
          const extensionId = action.type === "install" ? action.entry.extensionId : action.extensionId;
          this.catalogErrors.push({ extensionId, message: error instanceof Error ? error.message : String(error) });
          if (action.type === "install") failed.add(action.entry.extensionId);
          console.error("Workspace extension catalog sync failed.", error);
        }
      }
    } finally {
      this.catalogSyncSuspended -= 1;
      this.refreshSnapshot();
    }
    return pendingTrustPluginIds;
  }

  private async installFromCatalogEntry(entry: WorkspaceExtension) {
    const payload = await downloadCatalogEntryForHost(entry);
    return this.replaceInstalledExtension(payload.manifest, payload.manifestUrl, payload.source, payload.pluginPackage);
  }

  async installFromSource(input: string) {
    if (parseGithubRepositoryUrl(input)) return this.installFromGithubRepository(input);
    return this.installFromManifestUrl(input);
  }

  async installFromGithubRepository(input: string, marketplaceEntry?: MarketplaceEntry, confirmedManifest?: ExtensionManifest) {
    const payload = await downloadGithubExtensionForHost(input, marketplaceEntry, confirmedManifest);
    return this.replaceInstalledExtension(payload.manifest, payload.manifestUrl, payload.source, payload.pluginPackage);
  }

  async installMarketplaceEntry(entry: MarketplaceEntry, confirmedManifest?: ExtensionManifest) {
    if (entry.distribution.type === "github") {
      return this.installFromGithubRepository(entry.distribution.repositoryUrl, entry, confirmedManifest);
    }
    return this.installFromManifestUrl(entry.distribution.manifestUrl, entry, confirmedManifest);
  }

  async installFromManifestUrl(input: string, marketplaceEntry?: MarketplaceEntry, confirmedManifest?: ExtensionManifest) {
    const payload = await downloadManifestExtensionForHost(input, marketplaceEntry, confirmedManifest);
    return this.replaceInstalledExtension(payload.manifest, payload.manifestUrl, payload.source, payload.pluginPackage);
  }

  private async replaceInstalledExtension(
    manifest: ExtensionManifest,
    manifestUrl: string,
    source: ExtensionInstallSource,
    pluginPackage: CachedPluginPackage | null,
  ) {
    if (await isPluginIdRevoked(manifest.id, this.registryStorage)) {
      throw new Error(`Extension ${manifest.id} was revoked and can no longer be installed or updated.`);
    }
    const previous = this.extensions.find((item) => item.manifest.id === manifest.id);
    const wasActive = this.activePlugins.has(manifest.id);
    if (pluginPackage) await this.packageStorage.put(pluginPackage);
    if (wasActive) await this.deactivatePlugin(manifest.id);
    const installed = this.installManifest(manifest, manifestUrl, source);
    try {
      if (installed.enabled && installed.manifest.type === "plugin") await this.activatePlugin(installed.manifest.id);
      if (installed.manifest.type === "theme" && (installed.enabled || this.activeThemeId === installed.manifest.id)) {
        this.applyActiveTheme();
      }
      this.markCatalogDirty(installed.manifest.id);
      await this.pushCatalog(this.requireExtension(installed.manifest.id));
      return this.requireExtension(installed.manifest.id);
    } catch (error) {
      if (previous) {
        this.extensions = [...this.extensions.filter((item) => item.manifest.id !== previous.manifest.id), previous]
          .sort((left, right) => left.manifest.name.localeCompare(right.manifest.name));
        this.persist();
        if (previous.enabled && previous.manifest.type === "plugin") {
          await this.activatePlugin(previous.manifest.id).catch(() => undefined);
        } else if (previous.manifest.type === "theme" && (previous.enabled || this.activeThemeId === previous.manifest.id)) {
          this.applyActiveTheme();
        }
      }
      if (pluginPackage && previous?.manifest.version !== pluginPackage.version) {
        await this.packageStorage.remove(pluginPackage.pluginId, pluginPackage.version).catch(() => undefined);
      }
      throw error;
    }
  }

  installManifest(manifest: ExtensionManifest, manifestUrl: string, source: ExtensionInstallSource = { kind: "manifest", verified: false }) {
    const normalizedManifest = parseExtensionManifest(manifest);
    const existing = this.extensions.find((item) => item.manifest.id === normalizedManifest.id);
    const installedAt = existing?.installedAt ?? new Date().toISOString();
    const installed: InstalledExtension = {
      manifestUrl,
      manifest: normalizedManifest,
      enabled: existing?.enabled ?? false,
      installedAt,
      catalogUpdatedAt: existing?.catalogUpdatedAt ?? installedAt,
      error: null,
      source,
    };
    this.extensions = [...this.extensions.filter((item) => item.manifest.id !== normalizedManifest.id), installed]
      .sort((left, right) => left.manifest.name.localeCompare(right.manifest.name));
    this.persist();
    return installed;
  }

  async setEnabled(extensionId: string, enabled: boolean) {
    const extension = this.requireExtension(extensionId);
    if (enabled) {
      const revocation = await getPluginRevocation(extensionId, this.registryStorage);
      if (revocation) {
        const message = formatRevocationError(extensionId, revocation);
        if (extension.manifest.type === "plugin") {
          await this.deactivatePlugin(extensionId);
        } else if (this.activeThemeId === extensionId) {
          this.activeThemeId = null;
          removeStorageItem(ACTIVE_THEME_STORAGE_KEY);
          this.applyActiveTheme();
        }
        this.extensions = this.extensions.map((item) => item.manifest.id === extensionId
          ? { ...item, enabled: false, error: message }
          : item);
        this.persist();
        throw new Error(message);
      }
    }
    if (extension.manifest.type === "theme") {
      this.extensions = this.extensions.map((item) => {
        if (item.manifest.type !== "theme") return item;
        if (enabled) return { ...item, enabled: item.manifest.id === extensionId, error: item.manifest.id === extensionId ? null : item.error };
        return item.manifest.id === extensionId ? { ...item, enabled: false, error: null } : item;
      });
      if (enabled) {
        this.activeThemeId = extensionId;
        writeStorageItem(ACTIVE_THEME_STORAGE_KEY, extensionId);
      } else if (this.activeThemeId === extensionId) {
        this.activeThemeId = null;
        removeStorageItem(ACTIVE_THEME_STORAGE_KEY);
      }
      this.applyActiveTheme();
      this.persist();
      this.markCatalogDirty(extensionId);
      await this.pushCatalog(this.requireExtension(extensionId));
      return;
    }

    if (enabled) {
      this.extensions = this.extensions.map((item) => item.manifest.id === extensionId ? { ...item, enabled: true, error: null } : item);
      this.persist();
      this.markCatalogDirty(extensionId);
      await this.pushCatalog(this.requireExtension(extensionId));
      await this.activatePlugin(extensionId);
      return;
    }

    await this.deactivatePlugin(extensionId);
    this.extensions = this.extensions.map((item) => item.manifest.id === extensionId ? { ...item, enabled: false, error: null } : item);
    this.persist();
    this.markCatalogDirty(extensionId);
    await this.pushCatalog(this.requireExtension(extensionId));
  }

  async uninstall(extensionId: string) {
    const extension = this.requireExtension(extensionId);
    if (extension.manifest.type === "plugin") await this.deactivatePlugin(extensionId);
    this.extensions = this.extensions.filter((item) => item.manifest.id !== extensionId);
    if (this.activeThemeId === extensionId) {
      this.activeThemeId = null;
      removeStorageItem(ACTIVE_THEME_STORAGE_KEY);
      this.applyActiveTheme();
    }
    this.persist();
    await this.removeFromCatalog(extensionId);
    await Promise.all([
      this.packageStorage.remove(extensionId),
      this.secretStorage.clearNamespace(`${this.scope}:${extensionId}`),
    ]);
    clearStoragePrefix(`${STORAGE_PREFIX}:${this.scope}:${extensionId}:`);
    clearStoragePrefix(`${SETTINGS_STORAGE_PREFIX}:${this.scope}:${extensionId}:`);
  }

  async getSettingValue(extensionId: string, key: string, revealSecret = false): Promise<PluginSettingValue | null> {
    const extension = this.requireExtension(extensionId);
    if (extension.manifest.type !== "plugin") throw new Error("Themes do not declare plugin settings.");
    const field = requireSettingField(extension.manifest, key);
    if (field.type === "secret") {
      if (!revealSecret) return null;
      return this.secretStorage.get(`${this.scope}:${extensionId}`, `setting:${key}`);
    }
    const stored = readStorageItem(`${SETTINGS_STORAGE_PREFIX}:${this.scope}:${extensionId}:${key}`);
    if (stored !== null) return validateSettingValue(field, JSON.parse(stored) as PluginSettingValue);
    return field.default ?? null;
  }

  async hasSettingValue(extensionId: string, key: string) {
    const extension = this.requireExtension(extensionId);
    if (extension.manifest.type !== "plugin") return false;
    const field = requireSettingField(extension.manifest, key);
    if (field.type === "secret") return (await this.secretStorage.get(`${this.scope}:${extensionId}`, `setting:${key}`)) !== null;
    return readStorageItem(`${SETTINGS_STORAGE_PREFIX}:${this.scope}:${extensionId}:${key}`) !== null;
  }

  async setSettingValue(extensionId: string, key: string, value: PluginSettingValue) {
    const extension = this.requireExtension(extensionId);
    if (extension.manifest.type !== "plugin") throw new Error("Themes do not declare plugin settings.");
    const field = requireSettingField(extension.manifest, key);
    const normalized = validateSettingValue(field, value);
    if (field.type === "secret") {
      await this.secretStorage.set(`${this.scope}:${extensionId}`, `setting:${key}`, String(normalized));
      this.emit("settings.changed", { key }, extensionId);
      return;
    }
    writeStorageItem(`${SETTINGS_STORAGE_PREFIX}:${this.scope}:${extensionId}:${key}`, JSON.stringify(normalized));
    this.emit("settings.changed", { key }, extensionId);
  }

  async removeSettingValue(extensionId: string, key: string) {
    const extension = this.requireExtension(extensionId);
    if (extension.manifest.type !== "plugin") throw new Error("Themes do not declare plugin settings.");
    const field = requireSettingField(extension.manifest, key);
    if (field.type === "secret") {
      await this.secretStorage.remove(`${this.scope}:${extensionId}`, `setting:${key}`);
      this.emit("settings.changed", { key }, extensionId);
      return;
    }
    removeStorageItem(`${SETTINGS_STORAGE_PREFIX}:${this.scope}:${extensionId}:${key}`);
    this.emit("settings.changed", { key }, extensionId);
  }

  async runCommand(pluginId: string, commandId: string) {
    const command = this.commands.get(`${pluginId}:${commandId}`);
    if (!command) throw new Error("Plugin command is not registered.");
    await command.run();
  }

  async runSidebarItem(pluginId: string, itemId: string) {
    const item = this.sidebarItems.get(`${pluginId}:${itemId}`);
    if (!item) throw new Error("Plugin sidebar item is not registered.");
    await item.onClick();
  }

  async runEditorAction(pluginId: string, actionId: string) {
    const action = this.editorActions.get(`${pluginId}:${actionId}`);
    if (!action) throw new Error("Plugin editor action is not registered.");
    await action.run();
  }

  hasInlineFieldAction(fieldKey: string) {
    const normalized = fieldKey.trim().toLowerCase();
    if (!normalized) return false;
    for (const action of this.inlineFieldActions.values()) {
      if (action.keys.has(normalized)) return true;
    }
    return false;
  }

  async triggerInlineFieldAction(info: PluginInlineFieldClickInfo): Promise<boolean> {
    const normalized = info.key.trim().toLowerCase();
    if (!normalized) return false;
    for (const action of this.inlineFieldActions.values()) {
      if (!action.keys.has(normalized)) continue;
      await action.onClick({ ...info, key: normalized });
      return true;
    }
    return false;
  }

  async openPanel(pluginId: string, panelId: string, options?: PluginPanelOpenOptions) {
    if (!this.panels.has(`${pluginId}:${panelId}`)) throw new Error("Plugin panel is not registered.");
    if (!this.panelAdapter) throw new Error("Plugin panel presentation is unavailable in this host.");
    await this.panelAdapter.openPanel(pluginId, panelId, {
      state: normalizePanelState(options?.state),
    });
  }

  async openSidebarView(pluginId: string, viewId: string) {
    if (!this.sidebarViews.has(`${pluginId}:${viewId}`)) throw new Error("Plugin sidebar view is not registered.");
    if (!this.sidebarViewAdapter) throw new Error("Plugin sidebar views are unavailable in this host.");
    await this.sidebarViewAdapter.openSidebarView(pluginId, viewId);
  }

  async closeSidebarView() {
    if (!this.sidebarViewAdapter) throw new Error("Plugin sidebar views are unavailable in this host.");
    await this.sidebarViewAdapter.closeSidebarView();
  }

  async mountSidebarView(
    pluginId: string,
    viewId: string,
    container: HTMLElement,
    onClose?: () => void,
  ) {
    const key = `${pluginId}:${viewId}`;
    const view = this.sidebarViews.get(key);
    if (!view) throw new Error("Plugin sidebar view is not registered.");
    const pluginDispose = await view.mount(container, {
      close: () => { onClose?.(); },
    });
    return trackMountedContribution(
      this.mountedSidebarViews,
      key,
      () => this.sidebarViews.get(key) === view,
      pluginDispose,
      "Plugin sidebar view was closed while mounting.",
    );
  }

  async mountPanel(
    pluginId: string,
    panelId: string,
    container: HTMLElement,
    options?: PluginPanelOpenOptions,
    onRequestClose?: () => void | Promise<void>,
    chromeAdapter?: PluginPanelChromeAdapter,
  ) {
    const key = `${pluginId}:${panelId}`;
    const panel = this.panels.get(key);
    if (!panel) throw new Error("Plugin panel is not registered.");
    const pluginDispose = await panel.mount(container, {
      state: normalizePanelState(options?.state),
      requestClose: async () => { await onRequestClose?.(); },
      shell: {
        set(chrome) {
          chromeAdapter?.set(normalizePluginPanelChrome(chrome));
        },
      },
    });
    return trackMountedContribution(
      this.mountedPanels,
      key,
      () => this.panels.get(key) === panel,
      pluginDispose,
      "Plugin panel was closed while mounting.",
    );
  }

  async getPanelCloseDecision(pluginId: string, panelId: string): Promise<PluginPanelCloseDecision> {
    const panel = this.panels.get(`${pluginId}:${panelId}`);
    if (!panel) return true;
    return panel.beforeClose ? panel.beforeClose() : true;
  }

  async mountEmbed(pluginId: string, type: string, container: HTMLElement, embed: PluginEmbedInstance) {
    const key = `${pluginId}:${type}`;
    const renderer = this.embeds.get(key);
    if (!renderer) throw new Error("Plugin embed renderer is not registered.");
    const pluginDispose = await renderer.mount(container, embed);
    return trackMountedContribution(
      this.mountedEmbeds,
      key,
      () => this.embeds.get(key) === renderer,
      pluginDispose,
      "Plugin embed renderer was removed while mounting.",
    );
  }

  dispose() {
    return this.enqueueLifecycle(async () => {
      this.started = false;
      window.removeEventListener("edgeever:sync-queue-changed", this.handleSyncQueueChanged);
      this.stopThemeListeners();
      this.repositoryEventDisposer?.();
      this.repositoryEventDisposer = null;
      for (const pluginId of new Set([...this.activePlugins.keys(), ...this.activatingPlugins.keys()])) await this.deactivatePlugin(pluginId);
      await this.windowMaterialRegistry.dispose(this.currentThemeState.appearance);
    });
  }

  private start() {
    if (this.started) return;
    this.started = true;
    this.ensureThemeListeners();
    window.addEventListener("edgeever:sync-queue-changed", this.handleSyncQueueChanged);
    this.repositoryEventDisposer = subscribeRepositoryMutations(this.scope, this.handleRepositoryMutation);
    this.applyActiveTheme();
  }

  private ensureThemeListeners() {
    if (!this.themeObserver && typeof MutationObserver !== "undefined" && typeof document !== "undefined") {
      this.themeObserver = new MutationObserver(() => this.applyActiveTheme());
      this.themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    }
    if (!this.themeSyncListening && typeof window !== "undefined") {
      window.addEventListener("storage", this.handleStorageEvent);
      this.themeSyncListening = true;
    }
  }

  private stopThemeListeners() {
    this.themeObserver?.disconnect();
    this.themeObserver = null;
    if (this.themeSyncListening && typeof window !== "undefined") {
      window.removeEventListener("storage", this.handleStorageEvent);
      this.themeSyncListening = false;
    }
  }

  private readonly handleStorageEvent = (event: StorageEvent) => {
    if (event.key !== null && event.key !== ACTIVE_THEME_STORAGE_KEY && event.key !== INSTALLED_EXTENSIONS_STORAGE_KEY) {
      return;
    }
    this.extensions = readInstalledExtensions();
    this.activeThemeId = readStorageItem(ACTIVE_THEME_STORAGE_KEY);
    this.applyActiveTheme();
    this.refreshSnapshot();
  };

  private readonly handleSyncQueueChanged = () => {
    this.emit("workspace.sync-queue-changed", {});
  };

  private readonly handleRepositoryMutation = (event: RepositoryMutationEvent) => {
    emitRepositoryMutationEvent(event, (type, payload) => this.emit(type, payload));
  };

  private requireExtension(extensionId: string) {
    const extension = this.extensions.find((item) => item.manifest.id === extensionId);
    if (!extension) throw new Error("Extension is not installed.");
    return extension;
  }

  private activatePlugin(pluginId: string) {
    const current = this.activatingPlugins.get(pluginId);
    if (current) return current;
    const pending = this.activatePluginOnce(pluginId).finally(() => { this.activatingPlugins.delete(pluginId); });
    this.activatingPlugins.set(pluginId, pending);
    return pending;
  }

  private async activatePluginOnce(pluginId: string) {
    if (this.activePlugins.has(pluginId)) return;
    const extension = this.requireExtension(pluginId);
    if (extension.manifest.type !== "plugin") return;

    const disposers: Array<() => void> = [];
    try {
      const revocation = await getPluginRevocation(pluginId, this.registryStorage);
      if (revocation) {
        throw new Error(formatRevocationError(pluginId, revocation));
      }
      const platform = window.edgeeverDesktop?.isAvailable ? "desktop" : "web";
      if (extension.manifest.platforms?.length && !extension.manifest.platforms.includes(platform)) {
        throw new Error(`${extension.manifest.name} does not support the ${platform} platform.`);
      }
      const plugin = await loadPluginEntryModule(extension.manifest, extension.manifestUrl, this.packageStorage, disposers);
      const context = this.createContext(extension.manifest, disposers);
      const deactivate = await plugin.activate(context);
      if (typeof deactivate === "function" && !disposers.includes(deactivate)) disposers.push(deactivate);
      this.activePlugins.set(pluginId, { plugin, disposers });
      this.setExtensionError(pluginId, null);
    } catch (error) {
      for (const dispose of disposers.reverse()) dispose();
      await this.windowMaterialRegistry.clearForPlugin(pluginId, this.currentThemeState.appearance);
      const message = getErrorMessage(error);
      this.extensions = this.extensions.map((item) => item.manifest.id === pluginId ? { ...item, enabled: false, error: message } : item);
      this.persist();
      throw error;
    }
  }

  private async deactivatePlugin(pluginId: string) {
    await this.activatingPlugins.get(pluginId)?.catch(() => undefined);
    const active = this.activePlugins.get(pluginId);
    if (!active) return;
    this.activePlugins.delete(pluginId);
    for (const dispose of active.disposers.reverse()) {
      try { dispose(); } catch { /* A broken disposer must not strand the plugin. */ }
    }
    try { await active.plugin.deactivate?.(); } catch { /* Cleanup must continue after a broken deactivate hook. */ }
    for (const map of [this.commands, this.panels, this.embeds, this.sidebarItems, this.sidebarViews, this.editorActions, this.inlineFieldActions]) {
      for (const key of Array.from(map.keys())) {
        if (key.startsWith(`${pluginId}:`)) map.delete(key);
      }
    }
    this.notificationAdapter?.dismissForPlugin?.(pluginId);
    await this.windowMaterialRegistry.clearForPlugin(pluginId, this.currentThemeState.appearance);
    for (const mountedMap of [this.mountedPanels, this.mountedEmbeds, this.mountedSidebarViews]) {
      for (const [key, disposers] of Array.from(mountedMap)) {
        if (!key.startsWith(`${pluginId}:`)) continue;
        for (const dispose of Array.from(disposers)) {
          try { dispose(); } catch { /* Cleanup must not strand the plugin. */ }
        }
      }
    }
    this.refreshSnapshot();
  }

  private async withNoteWrite<T>(noteId: string, write: () => Promise<T>): Promise<T> {
    const previous = this.noteWrites.get(noteId) ?? Promise.resolve();
    const pending = previous.catch(() => {}).then(write);
    this.noteWrites.set(noteId, pending);
    try {
      return await pending;
    } finally {
      if (this.noteWrites.get(noteId) === pending) this.noteWrites.delete(noteId);
    }
  }

  private createContext(manifest: PluginManifest, disposers: Array<() => void>): PluginContext {
    return {
      pluginId: manifest.id,
      ...createPluginDataContext({
        manifest,
        scope: this.scope,
        repository: this.repository,
        getEditorAdapter: () => this.editorAdapter,
        withNoteWrite: (noteId, write) => this.withNoteWrite(noteId, write),
        onWorkspaceChanged: this.onWorkspaceChanged,
      }),
      ...createPluginRuntimeContext({
        manifest,
        disposers,
        scope: this.scope,
        repository: this.repository,
        aiAdapter: this.aiAdapter,
        agentSessionsAdapter: this.agentSessionsAdapter,
        publicNetworkAdapter: this.publicNetworkAdapter,
        secretStorage: this.secretStorage,
        scheduleAdapter: this.scheduleAdapter,
        onNotice: this.onNotice,
        getEditorAdapter: () => this.editorAdapter,
        getNavigationAdapter: () => this.navigationAdapter,
        getPanelAdapter: () => this.panelAdapter,
        getSidebarViewAdapter: () => this.sidebarViewAdapter,
        getNotificationAdapter: () => this.notificationAdapter,
        getThemeState: () => this.getThemeState(),
        getSettingValue: (extensionId, key, revealSecret) => this.getSettingValue(extensionId, key, revealSecret),
        setSettingValue: (extensionId, key, value) => this.setSettingValue(extensionId, key, value),
        removeSettingValue: (extensionId, key) => this.removeSettingValue(extensionId, key),
        commands: this.commands,
        panels: this.panels,
        embeds: this.embeds,
        mountedEmbeds: this.mountedEmbeds,
        sidebarItems: this.sidebarItems,
        sidebarViews: this.sidebarViews,
        mountedSidebarViews: this.mountedSidebarViews,
        editorActions: this.editorActions,
        inlineFieldActions: this.inlineFieldActions,
        windowMaterialRegistry: this.windowMaterialRegistry,
        eventListeners: this.eventListeners,
        refreshSnapshot: () => this.refreshSnapshot(),
      }),
    };
  }

  private emit<K extends keyof PluginEventMap>(event: K, payload: PluginEventMap[K], targetPluginId?: string) {
    for (const entry of this.eventListeners.get(event) ?? []) {
      if (targetPluginId && entry.pluginId !== targetPluginId) continue;
      try {
        const result = (entry.listener as (value: never) => unknown)(payload as never);
        if (result && typeof (result as PromiseLike<unknown>).then === "function") {
          void Promise.resolve(result).catch((error) => console.error(`Plugin event listener failed for ${event}`, error));
        }
      } catch (error) {
        console.error(`Plugin event listener failed for ${event}`, error);
      }
    }
  }

  private applyActiveTheme() {
    if (typeof document === "undefined") return;
    const extension = this.activeThemeId
      ? this.extensions.find((item) => item.enabled && item.manifest.id === this.activeThemeId && item.manifest.type === "theme")
      : undefined;
    const theme = extension ? (extension.manifest as ThemeManifest) : null;
    const nextState = applyExtensionThemeToRoot(document.documentElement, theme);
    const previousAppearance = this.currentThemeState.appearance;
    const changed = !themeStatesEqual(this.currentThemeState, nextState);
    this.currentThemeState = nextState;
    if (previousAppearance !== nextState.appearance) {
      void this.windowMaterialRegistry.syncAppearance(nextState.appearance);
    }
    if (changed) {
      this.refreshSnapshot();
      this.emit("theme.changed", this.getThemeState());
    }
  }

  private setExtensionError(extensionId: string, error: string | null) {
    this.extensions = this.extensions.map((item) => item.manifest.id === extensionId ? { ...item, error } : item);
    this.persist();
  }

  private markCatalogDirty(extensionId: string) {
    if (this.catalogSyncSuspended > 0) return;
    const now = new Date().toISOString();
    this.extensions = this.extensions.map((item) => item.manifest.id === extensionId ? { ...item, catalogUpdatedAt: now } : item);
    this.persist();
  }

  private patchCatalogUpdatedAt(extensionId: string, catalogUpdatedAt: string) {
    if (!this.extensions.some((item) => item.manifest.id === extensionId)) return;
    this.extensions = this.extensions.map((item) => item.manifest.id === extensionId ? { ...item, catalogUpdatedAt } : item);
    this.persist();
  }

  private async pushCatalog(extension: InstalledExtension, options?: { ignoreSuspend?: boolean }) {
    if (!this.catalogAdapter) return;
    if (this.catalogSyncSuspended > 0 && !options?.ignoreSuspend) return;
    try {
      const remote = await this.catalogAdapter.upsert(extension.manifest.id, toWorkspaceExtensionUpsert(extension));
      this.patchCatalogUpdatedAt(extension.manifest.id, remote.updatedAt);
    } catch (error) {
      console.error("Workspace extension catalog sync failed.", error);
    }
  }

  private async removeFromCatalog(extensionId: string) {
    if (!this.catalogAdapter || this.catalogSyncSuspended > 0) return;
    try {
      await this.catalogAdapter.remove(extensionId);
    } catch (error) {
      console.error("Workspace extension catalog sync failed.", error);
    }
  }

  private persist() {
    writeStorageItem(INSTALLED_EXTENSIONS_STORAGE_KEY, JSON.stringify(this.extensions));
    this.refreshSnapshot();
  }

  private refreshSnapshot() {
    this.snapshot = createPluginHostSnapshot({
      catalogErrors: this.catalogErrors,
      extensions: this.extensions,
      commands: this.commands,
      panels: this.panels,
      embeds: this.embeds,
      sidebarItems: this.sidebarItems,
      sidebarViews: this.sidebarViews,
      editorActions: this.editorActions,
      inlineFieldActions: this.inlineFieldActions,
      activeThemeId: this.activeThemeId,
      themeState: this.getThemeState(),
    });
    for (const listener of this.listeners) listener();
  }
}
