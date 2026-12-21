import type { PluginSidebarView } from "@edgeever/plugin-api";
export type SidebarGroup = "navigation" | "shortcuts";

export const docks = ["sidebar", "right", "bottom", "top", "status", "activity"] as const;
export type Dock = NonNullable<PluginSidebarView["placement"]>;
export type WorkspaceLayout = Record<SidebarGroup | "hidden", string[]> & {
  activeViews?: string[];
  replaceAll?: string;
  placements?: Record<string, Dock>;
  rightWidth?: number;
  bottomHeight?: number;
};
export type SidebarPreference = WorkspaceLayout & {
  startupPanel?: string;
  presets?: { name: string; layout: WorkspaceLayout }[];
};
export const defaultSidebar: SidebarPreference = { navigation: [], shortcuts: [], hidden: [] };

export const sidebarStorageKey = (scope: string) => `edgeever.sidebar.${scope}`;
export const pluginEntryId = (item: { pluginId: string; id: string }) => JSON.stringify([item.pluginId, item.id]);

export function orderEntries<T extends { id: string }>(entries: T[], order: string[]) {
  const remaining = new Map(entries.map(entry => [entry.id, entry]));
  const sorted: T[] = [];
  for (const id of order) {
    const entry = remaining.get(id);
    if (entry) {
      sorted.push(entry);
      remaining.delete(id);
    }
  }
  return [...sorted, ...remaining.values()];
}

export function moveEntry(order: string[], available: string[], from: number, to: number) {
  const moved = [...available];
  moved.splice(to, 0, ...moved.splice(from, 1));
  // Keep slots for temporarily unavailable plugins when another entry moves.
  const ids = new Set(available);
  let index = 0;
  return Array.from(new Set([...order, ...available]), id => ids.has(id) ? moved[index++] : id);
}

const ids = (value: unknown): string[] => Array.isArray(value)
  ? [...new Set(value.filter((id): id is string => typeof id === "string" && id.length <= 512))].slice(0, 500)
  : [];

export function parseLayout(input: unknown): WorkspaceLayout {
  if (!input || typeof input !== "object") throw new Error("Invalid layout");
  const v = input as Record<string, unknown>;
  if (![v.navigation, v.shortcuts, v.hidden].every(Array.isArray)) throw new Error("Invalid layout");
  const placements = Object.fromEntries(Object.entries(v.placements && typeof v.placements === "object" ? v.placements : {})
    .filter(([key, position]) => key.startsWith("[") && key.length <= 512 && docks.includes(position)).slice(0, 500));
  const size = (n: unknown, fallback: number) => typeof n === "number" && Number.isFinite(n)
    ? Math.round(Math.max(120, Math.min(n, 600))) : fallback;
  return {
    navigation: ids(v.navigation), shortcuts: ids(v.shortcuts), hidden: ids(v.hidden),
    replaceAll: ids([v.replaceAll])[0],
    activeViews: ids(v.activeViews), placements, rightWidth: size(v.rightWidth, 300), bottomHeight: size(v.bottomHeight, 220),
  };
}

export function parsePreferences(input: unknown): SidebarPreference {
  const layout: SidebarPreference = parseLayout(input);
  layout.startupPanel = ids([(input as SidebarPreference).startupPanel])[0];
  const presets = (input as SidebarPreference).presets;
  if (!Array.isArray(presets)) return layout;
  return { ...layout, presets: presets.slice(0, 24).flatMap(item => {
    if (!item || typeof item.name !== "string" || !item.name.trim()) return [];
    try { return [{ name: item.name.slice(0, 48), layout: parseLayout(item.layout) }]; } catch { return []; }
  }) };
}
