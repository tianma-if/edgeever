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
