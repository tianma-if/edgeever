import type { MarketplaceRevocation } from "@edgeever/plugin-api";
import type { WorkspaceExtension } from "@edgeever/shared";
import {
  readRevocationMap,
  type CommunityRegistryStorage,
} from "@/lib/plugins/community-registry-store";
import {
  planCatalogReconcile,
  toLocalCatalogExtension,
  toWorkspaceExtensionUpsert,
  type PluginCatalogAdapter,
} from "@/lib/plugins/plugin-catalog-sync";
import { loadPluginMarketplace } from "@/lib/plugins/plugin-marketplace";
import { hasAcknowledgedPluginTrustWarning } from "@/lib/plugins/plugin-trust";
import { formatRevocationError } from "./plugin-host-helpers";
import type { InstalledExtension, PluginHostSnapshot } from "./plugin-host-types";

export interface EnforceHostRevocationsOptions {
  registryStorage: CommunityRegistryStorage;
  extraRevocations?: readonly MarketplaceRevocation[];
  getExtensions: () => InstalledExtension[];
  setExtensions: (extensions: InstalledExtension[]) => void;
  isExtensionRunningOrEnabled: (extension: InstalledExtension) => boolean;
  deactivatePlugin: (extensionId: string) => Promise<void>;
  clearActiveTheme: (extensionId: string) => void;
  applyActiveTheme: () => void;
  persist: () => void;
  markCatalogDirty: (extensionId: string) => void;
  pushCatalog: (extension: InstalledExtension) => Promise<void>;
}

/**
 * Disables and tears down any installed or running extensions matched by the
 * community registry revocation list or caller-supplied extra revocations.
 */
export const enforceHostRevocations = async ({
  registryStorage,
  extraRevocations,
  getExtensions,
  setExtensions,
  isExtensionRunningOrEnabled,
  deactivatePlugin,
  clearActiveTheme,
  applyActiveTheme,
  persist,
  markCatalogDirty,
  pushCatalog,
}: EnforceHostRevocationsOptions): Promise<string[]> => {
  const revocations = await readRevocationMap(registryStorage);
  for (const item of extraRevocations ?? []) revocations.set(item.id, item);
  if (revocations.size === 0) return [];

  const disabledIds: string[] = [];
  for (const extension of getExtensions().slice()) {
    const extensionId = extension.manifest.id;
    const revocation = revocations.get(extensionId);
    if (!revocation) continue;
    if (!isExtensionRunningOrEnabled(extension)) continue;

    const message = formatRevocationError(extensionId, revocation);
    if (extension.manifest.type === "plugin") {
      await deactivatePlugin(extensionId);
    } else {
      clearActiveTheme(extensionId);
    }
    setExtensions(
      getExtensions().map((item) =>
        item.manifest.id === extensionId ? { ...item, enabled: false, error: message } : item,
      ),
    );
    disabledIds.push(extensionId);
  }

  if (disabledIds.length === 0) return disabledIds;
  applyActiveTheme();
  persist();
  for (const extensionId of disabledIds) {
    const updated = getExtensions().find((item) => item.manifest.id === extensionId);
    if (!updated) continue;
    markCatalogDirty(extensionId);
    await pushCatalog(updated).catch(() => undefined);
  }
  return disabledIds;
};

export interface SyncHostCatalogOptions {
  catalogAdapter?: PluginCatalogAdapter;
  getExtensions: () => InstalledExtension[];
  setCatalogErrors: (errors: PluginHostSnapshot["catalogErrors"]) => void;
  pushCatalogError: (error: PluginHostSnapshot["catalogErrors"][number]) => void;
  adjustCatalogSyncSuspended: (delta: number) => void;
  refreshSnapshot: () => void;
  uninstall: (extensionId: string) => Promise<void>;
  installFromCatalogEntry: (entry: WorkspaceExtension) => Promise<unknown>;
  setEnabled: (extensionId: string, enabled: boolean) => Promise<void>;
  patchCatalogUpdatedAt: (extensionId: string, catalogUpdatedAt: string) => void;
  pushCatalog: (extension: InstalledExtension, options?: { ignoreSuspend?: boolean }) => Promise<void>;
}

/**
 * Reconciles locally installed extensions against the workspace catalog adapter
 * and returns community plugin IDs awaiting user trust acknowledgement.
 */
export const syncHostCatalog = async ({
  catalogAdapter,
  getExtensions,
  setCatalogErrors,
  pushCatalogError,
  adjustCatalogSyncSuspended,
  refreshSnapshot,
  uninstall,
  installFromCatalogEntry,
  setEnabled,
  patchCatalogUpdatedAt,
  pushCatalog,
}: SyncHostCatalogOptions): Promise<string[]> => {
  if (!catalogAdapter) return [];
  let remote: WorkspaceExtension[];
  try {
    remote = await catalogAdapter.list();
  } catch (error) {
    setCatalogErrors([{ extensionId: null, message: error instanceof Error ? error.message : String(error) }]);
    refreshSnapshot();
    console.error("Workspace extension catalog sync failed.", error);
    return [];
  }

  setCatalogErrors([]);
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
    local: getExtensions().map(toLocalCatalogExtension),
    remote,
    hasTrustAcknowledgement: hasAcknowledgedPluginTrustWarning(),
    officialIds,
  });
  const pendingTrustPluginIds: string[] = [];
  const failed = new Set<string>();
  adjustCatalogSyncSuspended(1);
  try {
    for (const action of actions) {
      try {
        if (action.type === "uninstall") {
          await uninstall(action.extensionId);
          continue;
        }
        if (action.type === "install") {
          await installFromCatalogEntry(action.entry);
          patchCatalogUpdatedAt(action.entry.extensionId, action.entry.updatedAt);
          continue;
        }
        if (action.type === "setEnabled") {
          if (failed.has(action.extensionId) || !getExtensions().some((item) => item.manifest.id === action.extensionId)) continue;
          await setEnabled(action.extensionId, action.enabled);
          const remoteEntry = remote.find((item) => item.extensionId === action.extensionId);
          if (remoteEntry && !remoteEntry.deletedAt) patchCatalogUpdatedAt(action.extensionId, remoteEntry.updatedAt);
          continue;
        }
        if (action.type === "awaitTrust") {
          if (!failed.has(action.extensionId)) pendingTrustPluginIds.push(action.extensionId);
          continue;
        }
        const extension = getExtensions().find((item) => item.manifest.id === action.extensionId);
        if (extension) await pushCatalog(extension, { ignoreSuspend: true });
      } catch (error) {
        const extensionId = action.type === "install" ? action.entry.extensionId : action.extensionId;
        pushCatalogError({ extensionId, message: error instanceof Error ? error.message : String(error) });
        if (action.type === "install") failed.add(action.entry.extensionId);
        console.error("Workspace extension catalog sync failed.", error);
      }
    }
  } finally {
    adjustCatalogSyncSuspended(-1);
    refreshSnapshot();
  }
  return pendingTrustPluginIds;
};

/**
 * Pushes a single installed extension record to the workspace catalog adapter.
 */
export const pushExtensionToCatalog = async (
  catalogAdapter: PluginCatalogAdapter,
  extension: InstalledExtension,
  patchCatalogUpdatedAt: (extensionId: string, catalogUpdatedAt: string) => void,
) => {
  try {
    const remote = await catalogAdapter.upsert(extension.manifest.id, toWorkspaceExtensionUpsert(extension));
    patchCatalogUpdatedAt(extension.manifest.id, remote.updatedAt);
  } catch (error) {
    console.error("Workspace extension catalog sync failed.", error);
  }
};

/**
 * Removes an uninstalled extension record from the workspace catalog adapter.
 */
export const removeExtensionFromCatalog = async (
  catalogAdapter: PluginCatalogAdapter,
  extensionId: string,
) => {
  try {
    await catalogAdapter.remove(extensionId);
  } catch (error) {
    console.error("Workspace extension catalog sync failed.", error);
  }
};
