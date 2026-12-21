import { expect, test } from "bun:test";
import { defaultSidebar, moveEntry, orderEntries, pluginEntryId, sidebarStorageKey } from "./sidebar-preference";

test("the default sidebar follows registration order and distinguishes plugins sharing an item ID", () => {
  const entries = ["todo", "rss"].map(pluginId => ({ id: pluginEntryId({ pluginId, id: "panel" }) }));
  expect(orderEntries(entries, defaultSidebar.navigation)).toEqual(entries);
  expect(sidebarStorageKey("a/user")).not.toBe(sidebarStorageKey("b/user"));
  expect(sidebarStorageKey("a/user")).not.toBe(sidebarStorageKey("a/other"));
});

test("moving entries preserves absent plugins and appends newly registered ones", () => {
  const saved = ["all", "rss", "todo"];
  const order = moveEntry(saved, ["all", "todo", "new"], 1, 0);
  expect(order).toEqual(["todo", "rss", "all", "new"]);
  const current = ["all", "todo", "new", "other"].map(id => ({ id }));
  expect(orderEntries(current, order).map(entry => entry.id)).toEqual(["todo", "all", "new", "other"]);
});

test("layouts retain missing plugins but reject executable data, invalid positions and nested presets", async () => {
  const { parseLayout, parsePreferences } = await import("./sidebar-preference");
  const id = pluginEntryId({ pluginId: "example", id: "dock" });
  const input = {
    ...defaultSidebar, activeViews: [id, id, null], placements: { [id]: "right", "[]": "unknown" },
    rightWidth: 9000, bottomHeight: -5, script: "unsafe",
  };
  const parsed = parsePreferences({ ...input, presets: [
    { name: "custom", layout: { ...input, presets: [input] } }, { name: "broken", layout: false },
  ] });
  expect(parsed.activeViews).toEqual([id]);
  expect(parsed.placements).toEqual({ [id]: "right" });
  expect(parsed.rightWidth).toBe(600);
  expect(parsed.bottomHeight).toBe(120);
  expect(parsed.script).toBeUndefined();
  expect(parsed.presets).toEqual([{ name: "custom", layout: parseLayout(input) }]);
  expect(() => parseLayout({ hidden: [] })).toThrow();
});
