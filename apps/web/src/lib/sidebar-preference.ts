export type SidebarGroup = "navigation" | "shortcuts";
export type SidebarPreference = Record<SidebarGroup | "hidden", string[]>;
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
