import { expect, test } from "bun:test";
import { applySettings, exportSettings, parseSettings } from "./plugin-settings-transfer";

const manifest = { id: "org.test.preferences", settings: { version: 2, fields: [
  { key: "key", type: "secret" },
  { key: "icons", previousKey: "show", type: "boolean" },
  { key: "size", type: "number", min: 8, max: 16 },
  { key: "tabs", type: "multi", options: [{ value: "a" }, { value: "b" }] },
] } };
const file = (values, version = 2) => JSON.stringify({ plugin: manifest.id, version, values });
function mockHost() {
  const values = new Map([["key", "sensitive"], ["icons", false], ["size", 12]]);
  return {
    values,
    hasSettingValue: async (_, k) => values.has(k),
    getSettingValue: async (_, k) => { if (k === "key") throw Error("Unexpected secret read"); return values.get(k) ?? null; },
    removeSettingValue: async (_, k) => values.delete(k),
    setSettingValue: async (_, k, v) => values.set(k, v),
  };
}

test("exports and resets public fields without reading or erasing secrets", async () => {
  const host = mockHost();
  const result = await exportSettings(host, manifest);
  expect(result.values).toEqual({ icons: false, size: 12, tabs: null });
  await applySettings(host, manifest);
  expect([...host.values]).toEqual([["key", "sensitive"]]);
  await applySettings(host, manifest, JSON.stringify(result));
  expect(host.values.get("size")).toBe(12);
});

test("validates the entire file before changing anything and migrates renamed public keys", async () => {
  const host = mockHost();
  for (const bad of [file({ icons: true, size: 17 }), file({ key: "secret" }), file({ tabs: ["a", "a"] }),
    file({ tabs: ["x"] }), file({}, 3), file({ show: false, icons: true }, 1), file({}).replace(manifest.id, "other")]) {
    await expect(applySettings(host, manifest, bad)).rejects.toThrow();
    expect(host.values.get("icons")).toBe(false);
  }
  expect(parseSettings(manifest, file({ show: true }, 1)).get("icons")).toBe(true);
  await applySettings(host, manifest, file({ tabs: ["b", "a"] }));
  expect(host.values.get("tabs")).toEqual(["b", "a"]);
});

test("restores earlier fields after storage failure", async () => {
  const host = mockHost();
  const write = host.setSettingValue;
  host.setSettingValue = (id, k, v) => { if (k === "size") throw Error("quota"); return write(id, k, v); };
  await expect(applySettings(host, manifest, file({ icons: true, size: 14 }))).rejects.toThrow("quota");
  expect(host.values.get("icons")).toBe(false);
});
