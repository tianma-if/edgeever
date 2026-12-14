import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("./SharedAssetsDialog.tsx", import.meta.url), "utf8");
const dateFilterSource = readFileSync(new URL("./SharedAssetsDateRangeFilter.tsx", import.meta.url), "utf8");

describe("SharedAssetsDialog filters", () => {
  test("debounces combined text and time filters, cancels stale requests, and keeps previous data", () => {
    expect(source).toContain("window.setTimeout(() => setDebouncedSearch(search.trim()), 300)");
    expect(source).toContain("window.setTimeout(() => setDebouncedFolderSearch(folderSearch.trim()), 300)");
    expect(source).toContain("getSharedAssetDateRangeParams(sharedFrom, sharedTo)");
    expect(source).toContain('queryKey: ["shared-with-me-assets", debouncedSearch, dateRange.sharedFrom, dateRange.sharedTo]');
    expect(source).toContain("query: debouncedSearch || null");
    expect(source).toContain("sharedFrom: dateRange.sharedFrom");
    expect(source).toContain("sharedTo: dateRange.sharedTo");
    expect(source).toContain("queryFn: ({ pageParam, signal }) => api.listSharedWithMeAssets");
    expect(source).toContain("queryFn: ({ pageParam, signal }) => api.listSharedWithMeAssetFolderItems");
    expect(source).toContain("signal,");
    expect(source).toContain("placeholderData: keepPreviousData");
  });

  test("uses the date range popover and searches both shared roots and the current folder", () => {
    expect(source).toContain('t("sharing.sharedWithMeSearchPlaceholder")');
    expect(source).toContain('t("sharing.sharedWithMeFolderSearchPlaceholder")');
    expect(source).toContain("<SharedAssetsDateRangeFilter");
    expect(source).toContain("query: debouncedFolderSearch || null");
    expect(dateFilterSource).toContain('type="date"');
    expect(dateFilterSource).toContain('aria-haspopup="dialog"');
    expect(dateFilterSource).toContain("onClear");
    expect(source).toContain("formatSharedAssetTimestamp(asset.sharedAt");
    expect(source).toContain('asset.path.map((item) => item.name).join(" / ")');
    expect(source).toContain('t("assets.noMatches")');
  });

  test("keeps the search, folder search, and date trigger at the same 36px height", () => {
    expect(source.match(/className="h-9 pl-9 pr-9"/g)).toHaveLength(2);
    expect(dateFilterSource).toContain('className="h-9 w-full justify-start gap-2 px-3 text-xs font-normal sm:w-[240px]"');
    expect(dateFilterSource).toContain('className="h-9 w-full px-2 text-xs"');
    expect(source).not.toContain("title=");
    expect(dateFilterSource).not.toContain("title=");
  });
});
