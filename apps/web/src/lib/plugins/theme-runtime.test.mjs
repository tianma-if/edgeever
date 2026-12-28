import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { parseExtensionManifest } from "@edgeever/plugin-api";
import { applyExtensionThemeToRoot, clearExtensionThemeFromRoot } from "./theme-runtime.ts";

const createFakeRoot = (dark = false) => {
  const styles = new Map();
  const attrs = new Map();
  const dataset = {};
  return {
    styles,
    attrs,
    root: {
      classList: { contains: (name) => name === "dark" && dark },
      dataset,
      style: {
        setProperty: (key, value) => styles.set(key, value),
        removeProperty: (key) => styles.delete(key),
      },
      removeAttribute: (name) => {
        attrs.delete(name);
        if (name === "data-edgeever-extension-theme") delete dataset.edgeeverExtensionTheme;
        if (name === "data-edgeever-theme-has-surface") delete dataset.edgeeverThemeHasSurface;
        if (name === "data-edgeever-theme-has-density") delete dataset.edgeeverThemeHasDensity;
        if (name === "data-edgeever-theme-has-link") delete dataset.edgeeverThemeHasLink;
        if (name === "data-edgeever-theme-has-inline-code") delete dataset.edgeeverThemeHasInlineCode;
        if (name === "data-edgeever-theme-has-sidebar-text") delete dataset.edgeeverThemeHasSidebarText;
        if (name === "data-edgeever-theme-has-sidebar-text-muted") delete dataset.edgeeverThemeHasSidebarTextMuted;
      },
    },
  };
};

describe("extension theme runtime", () => {
  test("drives host semantic variables in dark mode and merges common tokens", () => {
    const { root, styles } = createFakeRoot(true);
    const manifest = parseExtensionManifest({
      type: "theme",
      id: "org.edgeever.nord-test",
      name: "Nord Test",
      version: "1.0.0",
      themeApiVersion: "1",
      modes: ["light", "dark"],
      common: {
        "font.body": '"霞鹜文楷", Inter, sans-serif',
        "font.mono": "JetBrains Mono, monospace",
        "editor.contentWidth": "920px",
        "density.scale": "0.9",
      },
      light: { "color.background": "#ffffff" },
      dark: {
        "color.background": "#242933",
        "color.surface": "#2e3440",
        "color.surfaceMuted": "#3b4252",
        "color.sidebar": "#292e39",
        "color.selection": "#434c5e",
        "color.text": "#eceff4",
        "color.textMuted": "#b7c0d0",
        "color.border": "#4c566a",
        "color.accent": "#5ec49a",
        "color.warning": "#ebcb8b",
        "color.danger": "#bf616a",
        "color.link": "#88c0d0",
        "color.inlineCodeBackground": "#3b4252",
        "color.inlineCodeText": "#eceff4",
      },
    });

    const state = applyExtensionThemeToRoot(root, manifest);
    expect(state.appearance).toBe("dark");
    expect(state.applied).toBe(true);
    expect(state.activeThemeId).toBe("org.edgeever.nord-test");
    expect(styles.get("--workspace-canvas")).toBe("#242933");
    expect(styles.get("--workspace-sidebar")).toBe("#292e39");
    expect(styles.get("--workspace-editor")).toBe("#2e3440");
    expect(styles.get("--workspace-selection")).toBe("#434c5e");
    expect(styles.get("--workspace-sidebar-selection")).toBe("#434c5e");
    expect(styles.get("--workspace-divider")).toBe("#4c566a");
    expect(styles.get("--brand-green")).toBe("#5ec49a");
    expect(styles.get("--destructive")).toBeDefined();
    expect(styles.get("--amber-500-rgb")).toBe("235 203 139");
    expect(styles.get("--rose-500-rgb")).toBe("191 97 106");
    expect(styles.get("--edgeever-system-font-family")).toBe('"霞鹜文楷", Inter, sans-serif');
    expect(styles.get("--editor-content-max-width")).toBe("920px");
    expect(root.dataset.edgeeverThemeHasDensity).toBe("true");
    expect(root.dataset.edgeeverThemeHasLink).toBe("true");
    expect(root.dataset.edgeeverThemeHasInlineCode).toBe("true");

    clearExtensionThemeFromRoot(root);
    expect(styles.size).toBe(0);
    expect(root.dataset.edgeeverExtensionTheme).toBeUndefined();
    expect(root.dataset.edgeeverThemeHasDensity).toBeUndefined();
  });

  test("does not apply a light-only theme when the host is in dark mode", () => {
    const { root, styles } = createFakeRoot(true);
    const lightOnly = parseExtensionManifest({
      type: "theme",
      id: "org.edgeever.light-only",
      name: "Light Only",
      version: "1.0.0",
      themeApiVersion: "1",
      modes: ["light"],
      light: {
        "color.background": "#ffffff",
        "color.text": "#111111",
      },
    });

    const state = applyExtensionThemeToRoot(root, lightOnly);
    expect(state).toEqual({
      appearance: "dark",
      activeThemeId: "org.edgeever.light-only",
      applied: false,
      tokens: {},
    });
    expect(styles.size).toBe(0);
    expect(root.dataset.edgeeverExtensionTheme).toBeUndefined();
  });

  test("partial dark themes leave unset host semantic surfaces untouched", () => {
    const { root, styles } = createFakeRoot(true);
    const codeOnly = parseExtensionManifest({
      type: "theme",
      id: "org.edgeever.code-only",
      name: "Code Only",
      version: "1.0.0",
      themeApiVersion: "1",
      modes: ["dark"],
      dark: {
        "color.codeBlockBackground": "#1a1b26",
        "color.codeBlockText": "#c0caf5",
        "editor.codeBlockHighlight": "dark",
      },
    });

    const state = applyExtensionThemeToRoot(root, codeOnly);
    expect(state.applied).toBe(true);
    expect(styles.get("--edgeever-theme-code-block-background")).toBe("#1a1b26");
    expect(styles.has("--workspace-canvas")).toBe(false);
    expect(styles.has("--card")).toBe(false);
    expect(styles.has("--foreground")).toBe(false);
    expect(styles.has("--workspace-sidebar-selection")).toBe(false);
    expect(root.dataset.edgeeverThemeHasSurface).toBeUndefined();
  });

  test("applies color.selection to both memo list and sidebar selection tokens without surfaceMuted", () => {
    const { root, styles } = createFakeRoot(false);
    const selectionOnly = parseExtensionManifest({
      type: "theme",
      id: "org.edgeever.selection-only",
      name: "Selection Only",
      version: "1.0.0",
      themeApiVersion: "1",
      modes: ["light"],
      light: {
        "color.selection": "#dbeafe",
      },
    });

    applyExtensionThemeToRoot(root, selectionOnly);
    expect(styles.get("--workspace-selection")).toBe("#dbeafe");
    expect(styles.get("--workspace-sidebar-selection")).toBe("#dbeafe");

    clearExtensionThemeFromRoot(root);
    expect(styles.has("--workspace-sidebar-selection")).toBe(false);
  });

  test("bundled nord-emerald example theme passes strict theme validation", () => {
    const source = readFileSync(new URL("../../../public/extensions/nord-emerald/manifest.json", import.meta.url), "utf8");
    const parsed = parseExtensionManifest(JSON.parse(source), { strictThemeTokens: true });
    expect(parsed.type).toBe("theme");
    expect(parsed.modes).toEqual(["light", "dark"]);
    expect(parsed.common?.["editor.contentWidth"]).toBe("840px");
  });

  test("maps color.createMemoButton and color.createMemoButtonForeground and falls back to color.accent", () => {
    const { root, styles } = createFakeRoot(false);
    const accentFallbackTheme = parseExtensionManifest({
      type: "theme",
      id: "org.edgeever.accent-only",
      name: "Accent Only",
      version: "1.0.0",
      themeApiVersion: "1",
      modes: ["light"],
      light: {
        "color.accent": "#2563eb",
        "color.accentForeground": "#f8fafc",
      },
    }, { strictThemeTokens: true });

    applyExtensionThemeToRoot(root, accentFallbackTheme);
    expect(styles.get("--edgeever-theme-create-memo-button-start")).toBe("#2563eb");
    expect(styles.get("--edgeever-theme-create-memo-button-end")).toBeDefined();
    expect(styles.get("--edgeever-theme-create-memo-button-rgb")).toBe("37 99 235");
    expect(styles.get("--edgeever-theme-create-memo-button-foreground")).toBe("#f8fafc");

    const dedicatedTheme = parseExtensionManifest({
      type: "theme",
      id: "org.edgeever.custom-button",
      name: "Custom Button",
      version: "1.0.0",
      themeApiVersion: "1",
      modes: ["light"],
      light: {
        "color.accent": "#2563eb",
        "color.accentForeground": "#111827",
        "color.createMemoButton": "#f59e0b",
        "color.createMemoButtonForeground": "#18181b",
      },
    }, { strictThemeTokens: true });

    applyExtensionThemeToRoot(root, dedicatedTheme);
    expect(styles.get("--edgeever-theme-create-memo-button")).toBe("#f59e0b");
    expect(styles.get("--edgeever-theme-create-memo-button-start")).toBe("#f59e0b");
    expect(styles.get("--edgeever-theme-create-memo-button-end")).toBeDefined();
    expect(styles.get("--edgeever-theme-create-memo-button-rgb")).toBe("245 158 11");
    expect(styles.get("--edgeever-theme-create-memo-button-foreground")).toBe("#18181b");

    const buttonWithoutCustomFg = parseExtensionManifest({
      type: "theme",
      id: "org.edgeever.custom-button-default-fg",
      name: "Custom Button Default FG",
      version: "1.0.0",
      themeApiVersion: "1",
      modes: ["light"],
      light: {
        "color.accent": "#fde047",
        "color.accentForeground": "#111827",
        "color.createMemoButton": "#16a06e",
      },
    }, { strictThemeTokens: true });

    applyExtensionThemeToRoot(root, buttonWithoutCustomFg);
    expect(styles.get("--edgeever-theme-create-memo-button-start")).toBe("#16a06e");
    expect(styles.get("--edgeever-theme-create-memo-button-foreground")).toBeUndefined();

    clearExtensionThemeFromRoot(root);
    expect(styles.size).toBe(0);
  });

  test("maps color.sidebarText, color.sidebarTextMuted, and color.activityBar for contrast sidebars", () => {
    const { root, styles } = createFakeRoot(false);
    const contrastSidebarTheme = parseExtensionManifest({
      type: "theme",
      id: "org.edgeever.contrast-sidebar",
      name: "Contrast Sidebar",
      version: "1.0.0",
      themeApiVersion: "1",
      modes: ["light"],
      light: {
        "color.background": "#f8fafc",
        "color.surface": "#ffffff",
        "color.text": "#1f2937",
        "color.sidebar": "#1d1a33",
        "color.sidebarText": "#f4f2ff",
        "color.sidebarTextMuted": "#b8b0d9",
        "color.activityBar": "#141126",
        "color.selection": "#312b54",
      },
    }, { strictThemeTokens: true });

    applyExtensionThemeToRoot(root, contrastSidebarTheme);
    expect(styles.get("--workspace-sidebar")).toBe("#1d1a33");
    expect(styles.get("--workspace-activity-bar")).toBe("#141126");
    expect(styles.get("--workspace-sidebar-selection")).toBe("#312b54");
    expect(styles.get("--edgeever-theme-sidebar-text")).toBe("#f4f2ff");
    expect(styles.get("--edgeever-theme-sidebar-text-muted")).toBe("#b8b0d9");
    expect(styles.get("--edgeever-theme-sidebar-slate-950-rgb")).toBe("244 242 255");
    expect(styles.get("--edgeever-theme-sidebar-slate-500-rgb")).toBe("184 176 217");
    expect(styles.get("--edgeever-theme-sidebar-card")).toBeDefined();
    expect(root.dataset.edgeeverThemeHasSidebarText).toBe("true");
    // Editor text remains governed by global color.text, not sidebarText.
    expect(styles.get("--slate-950-rgb")).toBe("31 41 55");

    clearExtensionThemeFromRoot(root);
    expect(styles.size).toBe(0);
    expect(root.dataset.edgeeverThemeHasSidebarText).toBeUndefined();
  });
});
