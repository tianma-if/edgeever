import { describe, expect, test } from "bun:test";
import {
  areAllFilteredResourcesSelected,
  deleteSelectedResources,
  reconcileSelectedResourceIds,
  toggleSelectAllFilteredResources,
  toggleSelectedResourceId,
} from "./assets-selection.ts";

describe("assets selection helpers", () => {
  test("toggles individual items and reconciles selection against filtered items", () => {
    const first = toggleSelectedResourceId(new Set(), "res-1");
    expect([...first]).toEqual(["res-1"]);

    const second = toggleSelectedResourceId(first, "res-2");
    expect([...second]).toEqual(["res-1", "res-2"]);

    const unchecked = toggleSelectedResourceId(second, "res-1");
    expect([...unchecked]).toEqual(["res-2"]);

    const reconciled = reconcileSelectedResourceIds(
      new Set(["res-1", "res-2", "res-3"]),
      [{ id: "res-2" }, { id: "res-4" }],
    );
    expect([...reconciled]).toEqual(["res-2"]);
  });

  test("selects and deselects all currently filtered items", () => {
    const filtered = [{ id: "res-1" }, { id: "res-2" }, { id: "res-3" }];
    expect(areAllFilteredResourcesSelected(new Set(["res-1", "res-2"]), filtered)).toBe(false);
    expect(areAllFilteredResourcesSelected(new Set(), [])).toBe(false);

    const selectedAll = toggleSelectAllFilteredResources(new Set(["res-1"]), filtered);
    expect([...selectedAll]).toEqual(["res-1", "res-2", "res-3"]);
    expect(areAllFilteredResourcesSelected(selectedAll, filtered)).toBe(true);

    const cleared = toggleSelectAllFilteredResources(selectedAll, filtered);
    expect([...cleared]).toEqual([]);
  });

  test("deletes selected resources in bounded batches and reports partial failures", async () => {
    const called = [];
    const result = await deleteSelectedResources({
      resourceIds: ["res-1", "res-2", "res-2", "res-3", "res-4"],
      deleteResource: async (id) => {
        called.push(id);
        if (id === "res-2" || id === "res-4") {
          throw new Error(`failed:${id}`);
        }
        return { ok: true };
      },
    });

    expect(called).toEqual(["res-1", "res-2", "res-3", "res-4"]);
    expect(result.deletedIds).toEqual(["res-1", "res-3"]);
    expect(result.failed).toEqual([
      { id: "res-2", error: "failed:res-2" },
      { id: "res-4", error: "failed:res-4" },
    ]);
  });
});
