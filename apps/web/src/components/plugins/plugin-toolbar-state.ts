import { useSyncExternalStore } from "react";

export const PLUGIN_TOOLBAR_COLLAPSED_GROUPS_STORAGE_KEY = "edgeever.plugins.toolbar.collapsedGroups";

export const PLUGIN_TOOLBAR_COLLAPSED_GROUPS_CHANGED_EVENT =
  "edgeever:plugins-toolbar-collapsed-groups-changed";

const EMPTY_COLLAPSED_GROUPS = new Set<string>();

let unsavedCollapsedGroupIds: Set<string> | null = null;
let cachedSnapshotKey: string | null = null;
let cachedSnapshot: Set<string> = EMPTY_COLLAPSED_GROUPS;

export const resolveStoredCollapsedPluginGroupIds = (stored: string | null): Set<string> => {
  if (!stored) return new Set();
  try {
    const parsed: unknown = JSON.parse(stored);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(
      parsed.filter((pluginId): pluginId is string => typeof pluginId === "string" && pluginId.length > 0),
    );
  } catch {
    return new Set();
  }
};

const readCollapsedPluginGroupIdsSnapshot = (): Set<string> => {
  if (typeof window === "undefined") return EMPTY_COLLAPSED_GROUPS;
  if (unsavedCollapsedGroupIds !== null) return unsavedCollapsedGroupIds;
  try {
    const stored = window.localStorage?.getItem(PLUGIN_TOOLBAR_COLLAPSED_GROUPS_STORAGE_KEY) ?? null;
    if (stored === cachedSnapshotKey) return cachedSnapshot;
    cachedSnapshotKey = stored;
    cachedSnapshot = stored ? resolveStoredCollapsedPluginGroupIds(stored) : EMPTY_COLLAPSED_GROUPS;
    return cachedSnapshot;
  } catch {
    return EMPTY_COLLAPSED_GROUPS;
  }
};

export const readCollapsedPluginGroupIdsPreference = (): Set<string> =>
  new Set(readCollapsedPluginGroupIdsSnapshot());

export const writeCollapsedPluginGroupIdsPreference = (collapsedIds: ReadonlySet<string>) => {
  const normalized = [...collapsedIds].filter((pluginId) => typeof pluginId === "string" && pluginId.length > 0);
  if (typeof window === "undefined") return;
  const serialized = JSON.stringify(normalized);
  try {
    window.localStorage?.setItem(PLUGIN_TOOLBAR_COLLAPSED_GROUPS_STORAGE_KEY, serialized);
    unsavedCollapsedGroupIds = null;
    cachedSnapshotKey = serialized;
    cachedSnapshot = normalized.length ? new Set(normalized) : EMPTY_COLLAPSED_GROUPS;
  } catch {
    unsavedCollapsedGroupIds = new Set(normalized);
  }
  window.dispatchEvent(
    new CustomEvent(PLUGIN_TOOLBAR_COLLAPSED_GROUPS_CHANGED_EVENT, { detail: normalized }),
  );
};

export const toggleCollapsedPluginGroupId = (
  collapsedIds: ReadonlySet<string>,
  pluginId: string,
): Set<string> => {
  const next = new Set(collapsedIds);
  if (next.has(pluginId)) {
    next.delete(pluginId);
  } else {
    next.add(pluginId);
  }
  return next;
};

const subscribe = (onChange: () => void) => {
  const handleStorage = (event: StorageEvent) => {
    if (event.key === PLUGIN_TOOLBAR_COLLAPSED_GROUPS_STORAGE_KEY || event.key === null) {
      cachedSnapshotKey = null;
      onChange();
    }
  };
  window.addEventListener(PLUGIN_TOOLBAR_COLLAPSED_GROUPS_CHANGED_EVENT, onChange);
  window.addEventListener("storage", handleStorage);
  return () => {
    window.removeEventListener(PLUGIN_TOOLBAR_COLLAPSED_GROUPS_CHANGED_EVENT, onChange);
    window.removeEventListener("storage", handleStorage);
  };
};

export const useCollapsedPluginGroupIdsPreference = (): Set<string> =>
  useSyncExternalStore(subscribe, readCollapsedPluginGroupIdsSnapshot, () => EMPTY_COLLAPSED_GROUPS);

export const resetPluginToolbarStateCacheForTests = () => {
  unsavedCollapsedGroupIds = null;
  cachedSnapshotKey = null;
  cachedSnapshot = EMPTY_COLLAPSED_GROUPS;
};
