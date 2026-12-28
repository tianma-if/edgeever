import {
  resolveThemeTokens,
  type PluginThemeState,
  type ThemeManifest,
  type ThemeTokenName,
} from "@edgeever/plugin-api";

export const THEME_TOKEN_CSS_VARIABLES: Record<Exclude<ThemeTokenName, "editor.codeBlockHighlight">, string> = {
  "color.background": "--edgeever-theme-background",
  "color.surface": "--edgeever-theme-surface",
  "color.surfaceMuted": "--edgeever-theme-surface-muted",
  "color.sidebar": "--edgeever-theme-sidebar",
  "color.sidebarText": "--edgeever-theme-sidebar-text",
  "color.sidebarTextMuted": "--edgeever-theme-sidebar-text-muted",
  "color.activityBar": "--edgeever-theme-activity-bar",
  "color.memoList": "--edgeever-theme-memo-list",
  "color.editorBackground": "--edgeever-theme-editor-background",
  "color.selection": "--edgeever-theme-selection",
  "color.hover": "--edgeever-theme-hover",
  "color.text": "--edgeever-theme-text",
  "color.textMuted": "--edgeever-theme-text-muted",
  "color.border": "--edgeever-theme-border",
  "color.accent": "--edgeever-theme-accent",
  "color.accentForeground": "--edgeever-theme-accent-foreground",
  "color.createMemoButton": "--edgeever-theme-create-memo-button",
  "color.createMemoButtonForeground": "--edgeever-theme-create-memo-button-foreground",
  "color.success": "--edgeever-theme-success",
  "color.warning": "--edgeever-theme-warning",
  "color.danger": "--edgeever-theme-danger",
  "color.link": "--edgeever-theme-link",
  "color.codeBlockBackground": "--edgeever-theme-code-block-background",
  "color.codeBlockText": "--edgeever-theme-code-block-text",
  "color.codeBlockBorder": "--edgeever-theme-code-block-border",
  "color.inlineCodeBackground": "--edgeever-theme-inline-code-background",
  "color.inlineCodeText": "--edgeever-theme-inline-code-text",
  "color.blockquoteBackground": "--edgeever-theme-blockquote-background",
  "color.blockquoteText": "--edgeever-theme-blockquote-text",
  "font.body": "--edgeever-theme-font-body",
  "font.mono": "--edgeever-theme-font-mono",
  "font.size": "--edgeever-theme-font-size",
  "lineHeight.body": "--edgeever-theme-line-height",
  "radius.medium": "--edgeever-theme-radius",
  "density.scale": "--edgeever-theme-density",
  "editor.contentWidth": "--editor-content-max-width",
};

const HOST_SEMANTIC_THEME_VARIABLES = [
  "--background",
  "--foreground",
  "--card",
  "--card-foreground",
  "--popover",
  "--popover-foreground",
  "--secondary",
  "--secondary-foreground",
  "--muted",
  "--muted-foreground",
  "--accent",
  "--accent-foreground",
  "--border",
  "--input",
  "--ring",
  "--destructive",
  "--radius",
  "--font-sans",
  "--font-mono",
  "--edgeever-system-font-family",
  "--editor-body-line-height",
  "--workspace-canvas",
  "--workspace-sidebar",
  "--workspace-activity-bar",
  "--workspace-memo-list",
  "--workspace-editor",
  "--workspace-divider",
  "--workspace-memo-divider",
  "--workspace-selection",
  "--workspace-sidebar-selection",
  "--workspace-hover",
  "--brand-green",
  "--brand-green-hover",
  "--brand-green-soft",
  "--brand-green-muted",
  "--brand-green-border",
  "--brand-green-text",
  "--brand-green-rgb",
  "--brand-green-hover-rgb",
  "--brand-green-50-rgb",
  "--brand-green-100-rgb",
  "--brand-green-200-rgb",
  "--brand-green-500-rgb",
  "--brand-green-600-rgb",
  "--brand-green-700-rgb",
  "--slate-50-rgb",
  "--slate-100-rgb",
  "--slate-200-rgb",
  "--slate-300-rgb",
  "--slate-400-rgb",
  "--slate-500-rgb",
  "--slate-600-rgb",
  "--slate-700-rgb",
  "--slate-800-rgb",
  "--slate-900-rgb",
  "--slate-950-rgb",
  "--amber-50-rgb",
  "--amber-100-rgb",
  "--amber-200-rgb",
  "--amber-500-rgb",
  "--amber-600-rgb",
  "--amber-700-rgb",
  "--rose-50-rgb",
  "--rose-100-rgb",
  "--rose-200-rgb",
  "--rose-500-rgb",
  "--rose-600-rgb",
  "--rose-700-rgb",
  "--edgeever-theme-success-rgb",
  "--edgeever-theme-warning-rgb",
  "--edgeever-theme-danger-rgb",
  "--edgeever-theme-create-memo-button-start",
  "--edgeever-theme-create-memo-button-end",
  "--edgeever-theme-create-memo-button-rgb",
  "--edgeever-theme-sidebar-foreground",
  "--edgeever-theme-sidebar-muted-foreground",
  "--edgeever-theme-sidebar-card",
  "--edgeever-theme-sidebar-surface-rgb",
  "--edgeever-theme-sidebar-hover-rgb",
  "--edgeever-theme-sidebar-border-rgb",
  "--edgeever-theme-sidebar-slate-400-rgb",
  "--edgeever-theme-sidebar-slate-500-rgb",
  "--edgeever-theme-sidebar-slate-600-rgb",
  "--edgeever-theme-sidebar-slate-700-rgb",
  "--edgeever-theme-sidebar-slate-800-rgb",
  "--edgeever-theme-sidebar-slate-900-rgb",
  "--edgeever-theme-sidebar-slate-950-rgb",
] as const;

type Rgb = { r: number; g: number; b: number };

const parseHexRgb = (hex: string | undefined): Rgb | null => {
  if (!hex || !/^#[0-9a-f]{6}(?:[0-9a-f]{2})?$/i.test(hex)) return null;
  return {
    r: Number.parseInt(hex.slice(1, 3), 16),
    g: Number.parseInt(hex.slice(3, 5), 16),
    b: Number.parseInt(hex.slice(5, 7), 16),
  };
};

const rgbTriplet = (rgb: Rgb) => `${Math.round(rgb.r)} ${Math.round(rgb.g)} ${Math.round(rgb.b)}`;

const mixRgb = (a: Rgb, b: Rgb, weightA: number): Rgb => ({
  r: a.r * weightA + b.r * (1 - weightA),
  g: a.g * weightA + b.g * (1 - weightA),
  b: a.b * weightA + b.b * (1 - weightA),
});

const rgbToHex = (rgb: Rgb) =>
  `#${[rgb.r, rgb.g, rgb.b]
    .map((channel) => Math.max(0, Math.min(255, Math.round(channel))).toString(16).padStart(2, "0"))
    .join("")}`;

const rgbToHslTriplet = ({ r, g, b }: Rgb): string => {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn:
        h = (gn - bn) / d + (gn < bn ? 6 : 0);
        break;
      case gn:
        h = (bn - rn) / d + 2;
        break;
      default:
        h = (rn - gn) / d + 4;
        break;
    }
    h /= 6;
  }
  return `${Math.round(h * 360)} ${Math.round(s * 1000) / 10}% ${Math.round(l * 1000) / 10}%`;
};

export const themeStatesEqual = (left: PluginThemeState, right: PluginThemeState): boolean => {
  if (
    left.appearance !== right.appearance
    || left.activeThemeId !== right.activeThemeId
    || left.applied !== right.applied
  ) {
    return false;
  }
  const leftEntries = Object.entries(left.tokens);
  const rightEntries = Object.entries(right.tokens);
  if (leftEntries.length !== rightEntries.length) return false;
  return leftEntries.every(([key, value]) => right.tokens[key as ThemeTokenName] === value);
};

export const clearExtensionThemeFromRoot = (root: HTMLElement) => {
  for (const cssVariable of Object.values(THEME_TOKEN_CSS_VARIABLES)) root.style.removeProperty(cssVariable);
  for (const cssVariable of HOST_SEMANTIC_THEME_VARIABLES) root.style.removeProperty(cssVariable);
  root.removeAttribute("data-edgeever-extension-theme");
  root.removeAttribute("data-edgeever-theme-has-surface");
  root.removeAttribute("data-edgeever-theme-has-density");
  root.removeAttribute("data-edgeever-theme-has-link");
  root.removeAttribute("data-edgeever-theme-has-inline-code");
  root.removeAttribute("data-edgeever-theme-has-sidebar-text");
  root.removeAttribute("data-edgeever-theme-has-sidebar-text-muted");
  delete root.dataset.edgeeverThemeHasSurface;
  delete root.dataset.edgeeverThemeHasDensity;
  delete root.dataset.edgeeverThemeHasLink;
  delete root.dataset.edgeeverThemeHasInlineCode;
  delete root.dataset.edgeeverThemeHasSidebarText;
  delete root.dataset.edgeeverThemeHasSidebarTextMuted;
  delete root.dataset.edgeeverCodeHighlight;
};

export const applyExtensionThemeToRoot = (
  root: HTMLElement,
  theme: ThemeManifest | null,
): PluginThemeState => {
  const appearance: "light" | "dark" = root.classList.contains("dark") ? "dark" : "light";
  clearExtensionThemeFromRoot(root);
  if (!theme) {
    return { appearance, activeThemeId: null, applied: false, tokens: {} };
  }

  const resolvedTokens = resolveThemeTokens(theme, appearance);
  if (!resolvedTokens) {
    return { appearance, activeThemeId: theme.id, applied: false, tokens: {} };
  }

  const { "editor.codeBlockHighlight": highlight, ...cssTokens } = resolvedTokens;
  if (highlight) root.dataset.edgeeverCodeHighlight = highlight;
  for (const [token, value] of Object.entries(cssTokens)) {
    const cssVariable = THEME_TOKEN_CSS_VARIABLES[token as keyof typeof cssTokens];
    if (cssVariable && value !== undefined) root.style.setProperty(cssVariable, value);
  }

  const set = (name: string, value: string) => root.style.setProperty(name, value);
  const bgRgb = parseHexRgb(resolvedTokens["color.background"]);
  const surfaceRgb = parseHexRgb(resolvedTokens["color.surface"]);
  const surfaceMutedRgb = parseHexRgb(resolvedTokens["color.surfaceMuted"]);
  const sidebarRgb = parseHexRgb(resolvedTokens["color.sidebar"]);
  const sidebarTextRgb = parseHexRgb(resolvedTokens["color.sidebarText"]);
  const sidebarTextMutedRgb = parseHexRgb(resolvedTokens["color.sidebarTextMuted"]);
  const textRgb = parseHexRgb(resolvedTokens["color.text"]);
  const textMutedRgb = parseHexRgb(resolvedTokens["color.textMuted"]);
  const borderRgb = parseHexRgb(resolvedTokens["color.border"]);
  const accentRgb = parseHexRgb(resolvedTokens["color.accent"]);
  const createMemoButtonRgb = parseHexRgb(resolvedTokens["color.createMemoButton"]);
  const successRgb = parseHexRgb(resolvedTokens["color.success"]);
  const warningRgb = parseHexRgb(resolvedTokens["color.warning"]);
  const dangerRgb = parseHexRgb(resolvedTokens["color.danger"]);

  const baseSurfaceForMix = surfaceRgb ?? bgRgb ?? (appearance === "dark" ? { r: 24, g: 25, b: 28 } : { r: 255, g: 255, b: 255 });
  const contrastEdge: Rgb = appearance === "dark" ? { r: 255, g: 255, b: 255 } : { r: 0, g: 0, b: 0 };

  if (resolvedTokens["color.background"] && bgRgb) {
    set("--workspace-canvas", resolvedTokens["color.background"]);
    set("--background", rgbToHslTriplet(bgRgb));
  }

  if (resolvedTokens["color.surface"] && surfaceRgb) {
    root.dataset.edgeeverThemeHasSurface = "true";
    const hsl = rgbToHslTriplet(surfaceRgb);
    set("--card", hsl);
    set("--popover", hsl);
    set("--workspace-editor", resolvedTokens["color.editorBackground"] ?? resolvedTokens["color.surface"]);
    set("--workspace-memo-list", resolvedTokens["color.memoList"] ?? resolvedTokens["color.surface"]);
    set("--slate-50-rgb", rgbTriplet(surfaceMutedRgb ? mixRgb(surfaceRgb, surfaceMutedRgb, 0.55) : surfaceRgb));
  } else {
    if (resolvedTokens["color.editorBackground"]) set("--workspace-editor", resolvedTokens["color.editorBackground"]);
    if (resolvedTokens["color.memoList"]) set("--workspace-memo-list", resolvedTokens["color.memoList"]);
  }

  if (resolvedTokens["color.surfaceMuted"] && surfaceMutedRgb) {
    const hsl = rgbToHslTriplet(surfaceMutedRgb);
    set("--secondary", hsl);
    set("--muted", hsl);
    set("--accent", hsl);
    set("--workspace-sidebar", resolvedTokens["color.sidebar"] ?? resolvedTokens["color.surfaceMuted"]);
    const resolvedSelection = resolvedTokens["color.selection"] ?? resolvedTokens["color.surfaceMuted"];
    set("--workspace-selection", resolvedSelection);
    set("--workspace-sidebar-selection", resolvedSelection);
    set(
      "--workspace-hover",
      resolvedTokens["color.hover"]
        ?? rgbToHex(mixRgb(surfaceMutedRgb, baseSurfaceForMix, appearance === "dark" ? 0.72 : 0.55)),
    );
    set("--slate-100-rgb", rgbTriplet(surfaceMutedRgb));
  } else {
    if (resolvedTokens["color.sidebar"]) set("--workspace-sidebar", resolvedTokens["color.sidebar"]);
    if (resolvedTokens["color.selection"]) {
      set("--workspace-selection", resolvedTokens["color.selection"]);
      set("--workspace-sidebar-selection", resolvedTokens["color.selection"]);
    }
    if (resolvedTokens["color.hover"]) set("--workspace-hover", resolvedTokens["color.hover"]);
  }

  if (resolvedTokens["color.activityBar"]) {
    set("--workspace-activity-bar", resolvedTokens["color.activityBar"]);
  }

  const sidebarBaseRgb = sidebarRgb ?? surfaceMutedRgb ?? baseSurfaceForMix;
  if (resolvedTokens["color.sidebarText"] && sidebarTextRgb) {
    root.dataset.edgeeverThemeHasSidebarText = "true";
    const effectiveSidebarMutedRgb = sidebarTextMutedRgb ?? mixRgb(sidebarTextRgb, sidebarBaseRgb, 0.72);
    const sidebarCardRgb = mixRgb(sidebarTextRgb, sidebarBaseRgb, 0.08);
    set("--edgeever-theme-sidebar-foreground", rgbToHslTriplet(sidebarTextRgb));
    set("--edgeever-theme-sidebar-muted-foreground", rgbToHslTriplet(effectiveSidebarMutedRgb));
    set("--edgeever-theme-sidebar-card", rgbToHslTriplet(sidebarCardRgb));
    set("--edgeever-theme-sidebar-surface-rgb", rgbTriplet(sidebarCardRgb));
    set("--edgeever-theme-sidebar-hover-rgb", rgbTriplet(mixRgb(sidebarTextRgb, sidebarBaseRgb, 0.14)));
    set("--edgeever-theme-sidebar-border-rgb", rgbTriplet(mixRgb(sidebarTextRgb, sidebarBaseRgb, 0.18)));
    set("--edgeever-theme-sidebar-slate-700-rgb", rgbTriplet(mixRgb(sidebarTextRgb, effectiveSidebarMutedRgb, 0.65)));
    set("--edgeever-theme-sidebar-slate-800-rgb", rgbTriplet(mixRgb(sidebarTextRgb, effectiveSidebarMutedRgb, 0.85)));
    set("--edgeever-theme-sidebar-slate-900-rgb", rgbTriplet(sidebarTextRgb));
    set("--edgeever-theme-sidebar-slate-950-rgb", rgbTriplet(sidebarTextRgb));
    set("--edgeever-theme-sidebar-slate-400-rgb", rgbTriplet(mixRgb(effectiveSidebarMutedRgb, sidebarBaseRgb, 0.75)));
    set("--edgeever-theme-sidebar-slate-500-rgb", rgbTriplet(effectiveSidebarMutedRgb));
    set("--edgeever-theme-sidebar-slate-600-rgb", rgbTriplet(mixRgb(effectiveSidebarMutedRgb, sidebarTextRgb, 0.7)));
  } else if (resolvedTokens["color.sidebarTextMuted"] && sidebarTextMutedRgb) {
    root.dataset.edgeeverThemeHasSidebarTextMuted = "true";
    set("--edgeever-theme-sidebar-muted-foreground", rgbToHslTriplet(sidebarTextMutedRgb));
    set("--edgeever-theme-sidebar-slate-400-rgb", rgbTriplet(mixRgb(sidebarTextMutedRgb, sidebarBaseRgb, 0.75)));
    set("--edgeever-theme-sidebar-slate-500-rgb", rgbTriplet(sidebarTextMutedRgb));
    set("--edgeever-theme-sidebar-slate-600-rgb", rgbTriplet(textRgb ? mixRgb(sidebarTextMutedRgb, textRgb, 0.7) : sidebarTextMutedRgb));
  }

  if (resolvedTokens["color.text"] && textRgb) {
    const hsl = rgbToHslTriplet(textRgb);
    set("--foreground", hsl);
    set("--card-foreground", hsl);
    set("--popover-foreground", hsl);
    set("--secondary-foreground", hsl);
    set("--accent-foreground", hsl);
    const tone700 = textMutedRgb ? mixRgb(textRgb, textMutedRgb, 0.65) : textRgb;
    const tone800 = textMutedRgb ? mixRgb(textRgb, textMutedRgb, 0.85) : textRgb;
    set("--slate-700-rgb", rgbTriplet(tone700));
    set("--slate-800-rgb", rgbTriplet(tone800));
    set("--slate-900-rgb", rgbTriplet(textRgb));
    set("--slate-950-rgb", rgbTriplet(textRgb));
  }

  if (resolvedTokens["color.textMuted"] && textMutedRgb) {
    set("--muted-foreground", rgbToHslTriplet(textMutedRgb));
    const softer = mixRgb(textMutedRgb, baseSurfaceForMix, 0.75);
    const stronger = textRgb ? mixRgb(textMutedRgb, textRgb, 0.7) : textMutedRgb;
    set("--slate-400-rgb", rgbTriplet(softer));
    set("--slate-500-rgb", rgbTriplet(textMutedRgb));
    set("--slate-600-rgb", rgbTriplet(stronger));
  }

  if (resolvedTokens["color.border"] && borderRgb) {
    const hsl = rgbToHslTriplet(borderRgb);
    set("--border", hsl);
    set("--input", hsl);
    set("--workspace-divider", resolvedTokens["color.border"]);
    set("--workspace-memo-divider", resolvedTokens["color.border"]);
    set("--slate-200-rgb", rgbTriplet(borderRgb));
    set("--slate-300-rgb", rgbTriplet(mixRgb(borderRgb, contrastEdge, 0.88)));
  }

  if (resolvedTokens["color.accent"] && accentRgb) {
    const hoverRgb = mixRgb(accentRgb, contrastEdge, appearance === "dark" ? 0.86 : 0.84);
    const softRgb = mixRgb(accentRgb, baseSurfaceForMix, appearance === "dark" ? 0.16 : 0.1);
    const mutedRgb = mixRgb(accentRgb, baseSurfaceForMix, appearance === "dark" ? 0.24 : 0.18);
    const accentBorderRgb = mixRgb(accentRgb, borderRgb ?? baseSurfaceForMix, 0.45);
    const textAccentRgb = appearance === "dark" ? mixRgb(accentRgb, { r: 255, g: 255, b: 255 }, 0.75) : mixRgb(accentRgb, { r: 0, g: 0, b: 0 }, 0.78);
    set("--brand-green", resolvedTokens["color.accent"]);
    set("--brand-green-hover", rgbToHex(hoverRgb));
    set("--brand-green-soft", rgbToHex(softRgb));
    set("--brand-green-muted", rgbToHex(mutedRgb));
    set("--brand-green-border", rgbToHex(accentBorderRgb));
    set("--brand-green-text", rgbToHex(textAccentRgb));
    set("--brand-green-rgb", rgbTriplet(accentRgb));
    set("--brand-green-hover-rgb", rgbTriplet(hoverRgb));
    set("--brand-green-50-rgb", rgbTriplet(softRgb));
    set("--brand-green-100-rgb", rgbTriplet(mutedRgb));
    set("--brand-green-200-rgb", rgbTriplet(accentBorderRgb));
    set("--brand-green-500-rgb", rgbTriplet(accentRgb));
    set("--brand-green-600-rgb", rgbTriplet(hoverRgb));
    set("--brand-green-700-rgb", rgbTriplet(textAccentRgb));
    set("--ring", rgbToHslTriplet(accentRgb));
    if (!createMemoButtonRgb) {
      set("--edgeever-theme-create-memo-button-start", resolvedTokens["color.accent"]);
      set("--edgeever-theme-create-memo-button-end", rgbToHex(hoverRgb));
      set("--edgeever-theme-create-memo-button-rgb", rgbTriplet(accentRgb));
      if (!resolvedTokens["color.createMemoButtonForeground"] && resolvedTokens["color.accentForeground"]) {
        set("--edgeever-theme-create-memo-button-foreground", resolvedTokens["color.accentForeground"]);
      }
    }
  }

  if (resolvedTokens["color.createMemoButton"] && createMemoButtonRgb) {
    const buttonHoverRgb = mixRgb(createMemoButtonRgb, contrastEdge, appearance === "dark" ? 0.86 : 0.84);
    set("--edgeever-theme-create-memo-button-start", resolvedTokens["color.createMemoButton"]);
    set("--edgeever-theme-create-memo-button-end", rgbToHex(buttonHoverRgb));
    set("--edgeever-theme-create-memo-button-rgb", rgbTriplet(createMemoButtonRgb));
  }

  if (successRgb) {
    set("--edgeever-theme-success-rgb", rgbTriplet(successRgb));
  }

  if (warningRgb) {
    const softRgb = mixRgb(warningRgb, baseSurfaceForMix, appearance === "dark" ? 0.2 : 0.12);
    const mutedRgb = mixRgb(warningRgb, baseSurfaceForMix, appearance === "dark" ? 0.28 : 0.2);
    const borderTint = mixRgb(warningRgb, baseSurfaceForMix, 0.42);
    const textTint = appearance === "dark" ? mixRgb(warningRgb, { r: 255, g: 255, b: 255 }, 0.7) : mixRgb(warningRgb, { r: 0, g: 0, b: 0 }, 0.75);
    set("--edgeever-theme-warning-rgb", rgbTriplet(warningRgb));
    set("--amber-50-rgb", rgbTriplet(softRgb));
    set("--amber-100-rgb", rgbTriplet(mutedRgb));
    set("--amber-200-rgb", rgbTriplet(borderTint));
    set("--amber-500-rgb", rgbTriplet(warningRgb));
    set("--amber-600-rgb", rgbTriplet(warningRgb));
    set("--amber-700-rgb", rgbTriplet(textTint));
  }

  if (dangerRgb) {
    const softRgb = mixRgb(dangerRgb, baseSurfaceForMix, appearance === "dark" ? 0.2 : 0.1);
    const mutedRgb = mixRgb(dangerRgb, baseSurfaceForMix, appearance === "dark" ? 0.28 : 0.18);
    const borderTint = mixRgb(dangerRgb, baseSurfaceForMix, 0.42);
    const textTint = appearance === "dark" ? mixRgb(dangerRgb, { r: 255, g: 255, b: 255 }, 0.72) : mixRgb(dangerRgb, { r: 0, g: 0, b: 0 }, 0.8);
    set("--edgeever-theme-danger-rgb", rgbTriplet(dangerRgb));
    set("--destructive", rgbToHslTriplet(dangerRgb));
    set("--rose-50-rgb", rgbTriplet(softRgb));
    set("--rose-100-rgb", rgbTriplet(mutedRgb));
    set("--rose-200-rgb", rgbTriplet(borderTint));
    set("--rose-500-rgb", rgbTriplet(dangerRgb));
    set("--rose-600-rgb", rgbTriplet(dangerRgb));
    set("--rose-700-rgb", rgbTriplet(textTint));
  }

  if (resolvedTokens["radius.medium"]) set("--radius", resolvedTokens["radius.medium"]);
  if (resolvedTokens["font.body"]) {
    set("--font-sans", resolvedTokens["font.body"]);
    set("--edgeever-system-font-family", resolvedTokens["font.body"]);
  }
  if (resolvedTokens["font.mono"]) set("--font-mono", resolvedTokens["font.mono"]);
  if (resolvedTokens["lineHeight.body"]) set("--editor-body-line-height", resolvedTokens["lineHeight.body"]);
  if (resolvedTokens["density.scale"]) root.dataset.edgeeverThemeHasDensity = "true";
  if (resolvedTokens["color.link"]) root.dataset.edgeeverThemeHasLink = "true";
  if (resolvedTokens["color.inlineCodeBackground"] || resolvedTokens["color.inlineCodeText"]) {
    root.dataset.edgeeverThemeHasInlineCode = "true";
  }

  root.dataset.edgeeverExtensionTheme = theme.id;
  return {
    appearance,
    activeThemeId: theme.id,
    applied: true,
    tokens: { ...resolvedTokens },
  };
};
