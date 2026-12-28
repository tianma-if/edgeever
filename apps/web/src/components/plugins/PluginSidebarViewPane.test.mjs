import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const activityBarSource = readFileSync(new URL("./PluginSidebarActivityBar.tsx", import.meta.url), "utf8");
const mobileSwitcherSource = readFileSync(new URL("./PluginSidebarMobileSwitcher.tsx", import.meta.url), "utf8");
const viewPaneSource = readFileSync(new URL("./PluginSidebarViewPane.tsx", import.meta.url), "utf8");
const workspaceAppSource = readFileSync(new URL("../WorkspaceApp.tsx", import.meta.url), "utf8");
const sidebarAndListSource = readFileSync(new URL("../workspace/WorkspaceSidebarAndList.tsx", import.meta.url), "utf8");
const workspaceShellCss = readFileSync(new URL("../../styles/globals/workspace-shell.css", import.meta.url), "utf8");

describe("plugin custom sidebar view integration", () => {
  test("only shows the 48px desktop activity bar when plugin sidebar views are registered and not in focus mode", () => {
    expect(workspaceAppSource).toContain("const hasPluginSidebarViews = plugin.sidebarViews.length > 0;");
    expect(workspaceAppSource).toContain("{hasPluginSidebarViews && !desktopFocusModeActive ? (");
    expect(workspaceAppSource).toContain("<PluginSidebarActivityBar");
    expect(activityBarSource).toContain("w-12");
    expect(activityBarSource).toContain("SidebarRailButton");
    expect(activityBarSource).toContain("SidebarCollapseButton");
    expect(activityBarSource).not.toContain("title=");
    expect(activityBarSource).not.toMatch(/brand-green|emerald-|green-/);
  });

  test("supports two-column default layout and exposes styling hooks for active plugin sidebar views", () => {
    expect(workspaceAppSource).toContain('plugin.activeSidebarView.layout !== "three-column"');
    expect(workspaceAppSource).toContain("data-edgeever-plugin-sidebar-view={plugin.activeSidebarViewKey ?? undefined}");
    expect(sidebarAndListSource).toContain("data-plugin-sidebar-view={plugin.activeSidebarViewKey ?? undefined}");
    expect(sidebarAndListSource).toContain("<PluginSidebarMobileSwitcher");
    expect(sidebarAndListSource).toContain("<PluginSidebarViewPane");
    expect(workspaceShellCss).toContain(".edgeever-workspace-grid--memo-and-editor");
    expect(workspaceShellCss).toContain(".edgeever-activity-bar");
  });

  test("provides mobile switcher and safe mount error recovery back to notes", () => {
    expect(mobileSwitcherSource).toContain("lg:hidden");
    expect(mobileSwitcherSource).toContain("data-plugin-sidebar-mobile-switcher");
    expect(viewPaneSource).toContain("host.mountSidebarView(pluginId, viewId, container, onClose)");
    expect(viewPaneSource).toContain('t("plugins.sidebarViewReturnToNotes")');
  });
});
