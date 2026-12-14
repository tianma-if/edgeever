import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("./SharedAssetsDialog.tsx", import.meta.url), "utf8");

describe("SharedAssetsDialog filters", () => {
  test("combines fuzzy text and local date range filters in one request", () => {
    expect(source).toContain("const deferredSearch = useDeferredValue(search.trim())");
    expect(source).toContain("getSharedAssetDateRangeParams(sharedFrom, sharedTo)");
    expect(source).toContain('queryKey: ["shared-with-me-assets", deferredSearch, dateRange.sharedFrom, dateRange.sharedTo]');
    expect(source).toContain("query: deferredSearch || null");
    expect(source).toContain("sharedFrom: dateRange.sharedFrom");
    expect(source).toContain("sharedTo: dateRange.sharedTo");
  });

  test("exposes accessible search and date range controls and shows creation time", () => {
    expect(source).toContain('t("sharing.sharedWithMeSearchPlaceholder")');
    expect(source).toContain('type="date"');
    expect(source).toContain('t("sharing.sharedWithMeStartDate")');
    expect(source).toContain('t("sharing.sharedWithMeEndDate")');
    expect(source).toContain("formatSharedAssetTimestamp(asset.sharedAt");
    expect(source).toContain('t("assets.noMatches")');
  });

  test("keeps both date inputs the same height as the search input", () => {
    expect(source).toContain('className="h-9 pl-9 pr-9"');
    expect(source.match(/className="h-9 w-\[128px\] px-2 text-xs"/g)).toHaveLength(2);
    expect(source).not.toContain('className="h-8 w-[128px] px-2 text-xs"');
  });
});
