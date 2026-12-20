import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { readGlobalsCss } from "../styles/read-globals-css.mjs";
import { contrastRatio } from "./color-contrast";

const globals = readGlobalsCss().replace(/\r\n?/g, "\n");

describe("application color system", () => {
  test("uses the same restrained brand green throughout the application", () => {
    const mobileEditor = readFileSync(new URL("../styles/mobile-markdown-editor.css", import.meta.url), "utf8");

    expect(globals).toContain("--brand-green: #16a06e;");
    expect(globals).toContain("--brand-green-500-rgb: 22 160 110;");
    expect(globals).not.toContain("--brand-green: #00a82d;");
    expect(mobileEditor).toContain("color: #16a06e;");
    expect(contrastRatio("#11694a", "#f0f8f4")).toBeGreaterThanOrEqual(4.5);
  });

  test("keeps menus, switches, solid buttons, and secondary icons in neutral ink", () => {
    const button = readFileSync(new URL("../components/ui/button.tsx", import.meta.url), "utf8");
    const switchSource = readFileSync(new URL("../components/ui/switch.tsx", import.meta.url), "utf8");
    const checkbox = readFileSync(new URL("../components/ui/checkbox.tsx", import.meta.url), "utf8");
    const settings = readFileSync(new URL("../components/SettingsPane.tsx", import.meta.url), "utf8");

    expect(button).toContain("export const DARK_ACTION_PRIMARY_CLASS_NAME");
    expect(button).toContain("dark:border-[var(--action-primary-bg)] dark:bg-[var(--action-primary-bg)] dark:text-[var(--action-primary-fg)]");
    expect(button).toContain("solid: `bg-primary/85 text-primary-foreground hover:bg-primary/95 border-primary/85 ${DARK_ACTION_PRIMARY_CLASS_NAME}`");
    expect(button).not.toContain("bg-emerald-500");

    expect(globals).toContain("--primary: 213 13% 16%;");
    expect(globals).toContain("--accent: 210 16% 89%;");
    expect(globals).toContain("--accent-foreground: 213 13% 16%;");
    expect(globals).not.toContain("--primary: 0 0% 9%;");
    expect(globals).not.toContain("--accent-foreground: 0 0% 7%;");
    expect(globals).not.toContain("--accent-foreground: 158 70% 25%;");
    expect(globals).toContain("--switch-track-on: #525252;");
    expect(globals).toContain("--checkbox-on: #525252;");
    expect(globals).toContain("--switch-thumb-on: #f0f0f0;");
    expect(globals).toContain("--checkbox-mark: #f0f0f0;");
    expect(globals).not.toContain("--switch-track-on: #e8e8e8;");
    expect(globals).not.toContain("--checkbox-on: #e8e8e8;");
    expect(switchSource).toContain("data-[state=checked]:bg-[var(--switch-track-on)]");
    expect(switchSource).not.toContain("bg-emerald-500");
    expect(checkbox).toContain("data-[state=checked]:bg-[var(--checkbox-on)]");
    expect(checkbox).not.toContain("bg-emerald-500");
    expect(settings).not.toContain("text-emerald-");
    expect(contrastRatio("#ffffff", "#525252")).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio("#ffffff", "#24292f")).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio("#f0f0f0", "#525252")).toBeGreaterThanOrEqual(4.5);
  });

  test("keeps dark filled actions on neutral charcoal instead of the light primary token", () => {
    const button = readFileSync(new URL("../components/ui/button.tsx", import.meta.url), "utf8");
    const shareDialog = readFileSync(new URL("../components/dialogs/share-dialog-layout.ts", import.meta.url), "utf8");
    const assetPicker = readFileSync(new URL("../components/assets/AssetPickerDialog.tsx", import.meta.url), "utf8");
    const folderSelect = readFileSync(new URL("../components/assets/AssetFolderTreeSelect.tsx", import.meta.url), "utf8");
    const assetsParts = readFileSync(new URL("../components/AssetsPaneParts.tsx", import.meta.url), "utf8");

    expect(globals).toContain("--action-primary-bg: #525252;");
    expect(globals).toContain("--action-primary-bg-hover: #666666;");
    expect(globals).toContain("--action-primary-fg: #f0f0f0;");
    expect(contrastRatio("#f0f0f0", "#525252")).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio("#f0f0f0", "#666666")).toBeGreaterThanOrEqual(4.5);

    expect(button).toContain("export const DARK_ACTION_SURFACE_CLASS_NAME");
    expect(shareDialog).toContain("DARK_ACTION_PRIMARY_CLASS_NAME");
    expect(assetPicker).toContain("DARK_ACTION_SURFACE_CLASS_NAME");
    expect(folderSelect).toContain("DARK_ACTION_SURFACE_CLASS_NAME");
    expect(assetsParts).toContain("DARK_ACTION_SURFACE_CLASS_NAME");
  });

  test("keeps structured table chrome and controls free of brand green", () => {
    const componentsDir = new URL("../components/", import.meta.url);
    const forbiddenGreenPattern = /(?:emerald|green)-\d|--brand-green|#16a06e|#12c578|#36d98e/i;
    const tableChromeFiles = [
      ...readdirSync(componentsDir)
        .filter((name) => /^Table.*\.tsx$/.test(name) && name !== "TableChartView.tsx")
        .sort(),
      "PublicTableFormPage.tsx",
      "dialogs/TableFormDialog.tsx",
    ];

    const violations = tableChromeFiles.flatMap((relativePath) => {
      const source = readFileSync(new URL(relativePath, componentsDir), "utf8");
      const match = source.match(forbiddenGreenPattern);
      return match ? [`${relativePath}: ${match[0]}`] : [];
    });

    expect(tableChromeFiles.length).toBeGreaterThan(10);
    expect(violations).toEqual([]);
  });

  test("keeps the light workspace on a low-chroma charcoal palette while preserving text hierarchy", () => {
    expect(globals).toContain("--workspace-canvas: #eef0f2;");
    expect(globals).toContain("--workspace-sidebar: #ebedf0;");
    expect(globals).toContain("--workspace-memo-list: #f5f6f7;");
    expect(globals).toContain("--workspace-editor: #fcfcfd;");
    expect(globals).toContain("--workspace-selection: #e4e7ea;");
    expect(globals).toContain("--workspace-sidebar-selection: #dde0e5;");
    expect(globals).toContain("--workspace-selection: var(--workspace-sidebar-selection);");
    expect(globals).not.toContain("--tooltip-fg: #6b726e;");
    // Panes step from darkest sidebar to brightest editor, and selection stays visible in each pane.
    expect(contrastRatio("#ebedf0", "#f5f6f7")).toBeGreaterThanOrEqual(1.06);
    expect(contrastRatio("#f5f6f7", "#fcfcfd")).toBeGreaterThanOrEqual(1.04);
    expect(contrastRatio("#e4e7ea", "#f5f6f7")).toBeGreaterThanOrEqual(1.12);
    expect(contrastRatio("#dde0e5", "#ebedf0")).toBeGreaterThanOrEqual(1.1);
    expect(globals).toContain("--color-workspace-canvas: var(--workspace-canvas);");
    expect(globals).toContain("--workspace-hover: color-mix(in srgb, var(--workspace-sidebar) 40%, white);");
    expect(globals).toContain(".edgeever-workspace-sidebar-footer {\n  background: var(--workspace-sidebar);");
    expect(globals).toContain("--slate-500-rgb: 115 115 115;");
    expect(globals).toContain("--slate-800-rgb: 54 60 68;");
    expect(globals).toContain("--slate-900-rgb: 42 48 55;");
    expect(globals).toContain("--slate-950-rgb: 36 41 47;");
    expect(globals).not.toContain("--slate-950-rgb: 10 10 10;");
    expect(globals).toContain("--amber-50-rgb: 255 251 235;");
    expect(globals).toContain("--amber-300-rgb: 252 211 77;");
    expect(globals).toContain("--amber-400-rgb: 251 191 36;");
    expect(globals).toContain("--amber-500-rgb: 245 158 11;");
    expect(globals).toContain("--rose-50-rgb: 255 241 242;");
    expect(globals).toContain("--rose-400-rgb: 251 113 133;");
    expect(globals).not.toContain("--slate-500-rgb: 100 116 139;");
    expect(contrastRatio("#24292f", "#ffffff")).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio("#737373", "#ffffff")).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio("#2a3037", "#fcfcfd")).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio("#737373", "#fcfcfd")).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio("#666666", "#ebedf0")).toBeGreaterThanOrEqual(4.5);
  });

  test("keeps dark workspace surfaces distinct and neutral", () => {
    expect(globals).toContain("--workspace-canvas: #121315;");
    expect(globals).toContain("--workspace-sidebar: #17181a;");
    expect(globals).toContain("--workspace-memo-list: #1d1e20;");
    expect(globals).toContain("--workspace-editor: #222325;");
    expect(globals).toContain("--foreground: 0 0% 87%;");
    expect(globals).toContain("--border: 0 0% 23%;");
    expect(globals).toContain("--amber-300-rgb: 180 83 9;");
    expect(globals).not.toContain("scrollbar-color: rgba(100, 116, 139, 0.18)");
    expect(contrastRatio("#dedede", "#222325")).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio("#a3a3a3", "#222325")).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio("#a0a0a0", "#222325")).toBeGreaterThanOrEqual(4.5);
  });

  test("keeps share-management surfaces on the shared theme tokens", () => {
    const shareManagementCss = readFileSync(new URL("../styles/share-management.css", import.meta.url), "utf8");

    // The feature stylesheet must not carry a second palette or shadow the app tokens.
    expect(shareManagementCss).not.toContain("--esm-");
    expect(shareManagementCss).not.toContain("--slate-50-rgb:");
    expect(shareManagementCss).not.toMatch(/(?:emerald|green)-\d|--brand-green|#16a06e|#12c578|#36d98e/i);
    expect(globals).toContain("--border-strong: #cbd5e1;");
    expect(globals).toContain("--border-strong: #45474a;");
    expect(globals).toContain("--action-primary-bg: hsl(var(--primary));");
    expect(globals).toContain("--action-primary-fg: hsl(var(--primary-foreground));");
    expect(globals).toContain("--action-primary-bg: #525252;");
    expect(globals).toContain("--action-primary-fg: #f0f0f0;");
    expect(globals).not.toContain("--brand-button");
    expect(shareManagementCss).toContain("accent-color: var(--action-primary-bg)");
    expect(shareManagementCss).toContain(".esm-share-block.is-selecting .esm-checkbox:checked { border-color: var(--action-primary-bg); background: var(--action-primary-bg); }");
    expect(globals).toContain("--row-hover: #fbfdff;");
    expect(globals).toContain("--row-hover: #1b1c1e;");
    expect(globals).toContain("--focus-ring: rgb(100 116 139 / .18);");
    expect(globals).toContain("--focus-ring: rgb(148 163 184 / .28);");
    expect(globals).toContain("--shadow-rgb: 15 23 42;");
    expect(globals).toContain("--shadow-rgb: 0 0 0;");
    expect(globals).toContain("--blue-700-rgb: 29 78 216;");
    expect(globals).toContain("--blue-700-rgb: 147 197 253;");
    expect(globals).toContain("--rose-300-rgb: 253 164 175;");
    expect(globals).toContain("--rose-300-rgb: 159 18 57;");
  });
});
