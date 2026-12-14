import { describe, expect, test } from "bun:test";
import { formatSharedAssetTimestamp, getSharedAssetDateRangeParams } from "./shared-assets-filter.ts";

describe("shared asset filters", () => {
  test("turns local date inputs into an inclusive local-day range", () => {
    const range = getSharedAssetDateRangeParams("2026-12-01", "2026-12-03");
    expect(range.sharedFrom).toBe(new Date(2026, 11, 1).toISOString());
    expect(range.sharedTo).toBe(new Date(2026, 11, 4).toISOString());
  });

  test("ignores partial or invalid date input values", () => {
    expect(getSharedAssetDateRangeParams("", "2026-02-30")).toEqual({
      sharedFrom: null,
      sharedTo: null,
    });
  });

  test("formats valid share timestamps and rejects invalid values", () => {
    expect(formatSharedAssetTimestamp("2026-12-01T08:30:00.000Z", "en-US")).toContain("2026");
    expect(formatSharedAssetTimestamp("not-a-date", "en-US")).toBe("");
  });
});
