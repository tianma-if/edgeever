import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("./PluginManagerCard.tsx", import.meta.url), "utf8");
const catalogCard = readFileSync(new URL("../plugins/PluginCatalogCard.tsx", import.meta.url), "utf8");

describe("plugin manager card layout", () => {
  test("uses one responsive grid for marketplace and installed extension cards", () => {
    expect(source).toContain('const PLUGIN_CARD_GRID_CLASS_NAME = "grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3";');
    expect(source.match(/className=\{PLUGIN_CARD_GRID_CLASS_NAME\}/g)).toHaveLength(1);
    expect(source).toContain("buildPluginCatalogItems");
    expect(source).toContain("<PluginCatalogCard");
    expect(source).not.toContain("md:grid-cols-2");
  });

  test("keeps marketplace cards minimal and moves detail actions into PluginDetailView", () => {
    expect(catalogCard).not.toContain("onOpenPanel");
    expect(catalogCard).not.toContain("isPluginCardCommand");
    expect(catalogCard).not.toContain("onUninstall");
    expect(catalogCard).not.toContain("onInstallMarketplace");
    expect(catalogCard).not.toContain("admissionNotice");
    expect(catalogCard).not.toContain("<GitHubRepositoryLink");
    expect(catalogCard).toContain('role="link"');
    expect(catalogCard).toContain("<Switch");
    expect(source).toContain("commands.filter(isPluginCardCommand)");
    expect(source).toContain("canReplaceWithVerifiedMarketplace");
  });

  test("provides search, sorting, and installed-only filtering above the card grid", () => {
    expect(source).toContain('t("plugins.marketplace.searchPlaceholder")');
    expect(source).toContain('t("plugins.marketplace.sortLabel")');
    expect(source).toContain('t("plugins.marketplace.sort.downloads")');
    expect(source).toContain('t("plugins.marketplace.sort.updated")');
    expect(source).toContain("sortPluginCatalogItems");
    expect(source).toContain('t("plugins.marketplace.installedOnly")');
    expect(source).toContain('t("plugins.marketplace.count"');
    expect(source).toContain('t("plugins.marketplace.installFromUrl")');
  });

  test("renders plugin stats on cards and details using shadcn Tooltip without native title attributes", () => {
    expect(catalogCard).toContain("formatPluginDownloads");
    expect(catalogCard).toContain("formatPluginUpdatedAt");
    expect(catalogCard).toContain("<TooltipContent>");
    expect(catalogCard).not.toContain(" title=");
    expect(source).toContain('t("plugins.details.downloads")');
    expect(source).toContain('t("plugins.details.updatedAt")');
  });

  test("does not present informational capability declarations as plugin permissions", () => {
    expect(source).not.toContain("plugins.details.permissions");
    expect(source).not.toContain("manifest.permissions.map");
    expect(catalogCard).not.toContain("manifest.permissions");
  });

  test("keeps marketplace description below the title row instead of beside header actions", () => {
    expect(source).toContain("{t(\"plugins.syncDescription\")}");
    expect(source).toContain('<div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">');
    expect(source).toContain('<p className="text-xs leading-5 text-slate-500">{t("plugins.syncDescription")}</p>');
    expect(source).not.toContain("flex items-start justify-between gap-3");
  });

  test("shows update checks when marketplace plugins exist without installed extensions", () => {
    expect(source).toContain("snapshot.extensions.length > 0 || (marketplaceQuery.data?.entries.length ?? 0) > 0");
    expect(source).not.toContain("{snapshot.extensions.length > 0 ? (\n              <Button");
  });

  test("does not treat a single plugin update error as a total check failure", () => {
    expect(source).toContain("checkErrors.length === snapshot.extensions.length");
    expect(source).not.toContain("refreshedMarketplace.data?.resolutionErrors ?? {}");
  });

  test("shows a retryable error instead of silently hiding a failed marketplace", () => {
    expect(source).toContain("marketplaceQuery.isError");
    expect(source).toContain('t("plugins.marketplace.loadFailed"');
    expect(source).toContain("marketplaceQuery.refetch()");
  });
});

test("shows per-plugin restore errors with a retry instead of an empty installed list", () => {
  expect(source).toContain("snapshot.catalogErrors.length > 0");
  expect(source).toContain('t("plugins.restoreFailed")');
  expect(source).toContain("failure.message");
  expect(source).toContain("host.syncFromCatalog()");
});

describe("unified plugin catalog cards", () => {
  test("uses one card component for official, community, and sideloaded plugins", () => {
    expect(catalogCard).toContain("getPluginCatalogSourceKey");
    expect(catalogCard).toContain("getPluginCatalogAuthor");
    expect(catalogCard).not.toContain("plugins.marketplace.installed");
    expect(source).not.toContain("border-emerald-100");
  });

  test("does not treat official marketplace plugins as community plugins in the trust dialog", () => {
    expect(source).toContain("getPluginCatalogSourceKey(catalogItem) === \"official\"");
    expect(source).toContain("isOfficial:");
  });

  test("reuses persistent prewarmed marketplace cache and avoids flashing partial lists while local cache loads", () => {
    expect(source).toContain("pluginMarketplaceCacheController.refresh");
    expect(source).toContain("gcTime: Number.POSITIVE_INFINITY");
    expect(source).toContain("readCachedPluginMarketplaceStats");
    expect(source).toContain("marketplaceQuery.isLoading || (snapshot.catalogErrors.length > 0 && catalogItems.length === 0)");
  });

  test("shows a mild platform availability notice instead of red errors for unsupported-platform extensions", async () => {
    const { getUnsupportedExtensionPlatformNoticeKey, isPlatformMismatchErrorMessage } = await import("../../lib/plugins/plugin-host-helpers.ts");
    expect(catalogCard).toContain("getUnsupportedExtensionPlatformNoticeKey");
    expect(catalogCard).toContain("isPlatformMismatchErrorMessage");
    expect(source).toContain("getUnsupportedExtensionPlatformNoticeKey");
    expect(source).toContain("isPlatformMismatchErrorMessage");
    expect(getUnsupportedExtensionPlatformNoticeKey({ platforms: ["desktop"] }, "web")).toBe("plugins.platform.desktopOnly");
    expect(getUnsupportedExtensionPlatformNoticeKey({ platforms: ["desktop"] }, "desktop")).toBeNull();
    expect(getUnsupportedExtensionPlatformNoticeKey({ platforms: ["android"] }, "web")).toBe("plugins.platform.unsupported");
    expect(getUnsupportedExtensionPlatformNoticeKey({}, "web")).toBeNull();
    expect(isPlatformMismatchErrorMessage("EdgeEver AI Memory does not support the web platform.")).toBe(true);
    expect(isPlatformMismatchErrorMessage("Network timeout")).toBe(false);
  });
});
