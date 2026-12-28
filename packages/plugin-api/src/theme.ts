import { isRecord, type ExtensionLocales, type ExtensionPlatform } from "./extension-common";

export const THEME_API_VERSION = "1" as const;

export const THEME_TOKEN_NAMES = [
  "color.background",
  "color.surface",
  "color.surfaceMuted",
  "color.sidebar",
  "color.sidebarText",
  "color.sidebarTextMuted",
  "color.activityBar",
  "color.memoList",
  "color.editorBackground",
  "color.selection",
  "color.hover",
  "color.text",
  "color.textMuted",
  "color.border",
  "color.accent",
  "color.accentForeground",
  "color.createMemoButton",
  "color.createMemoButtonForeground",
  "color.success",
  "color.warning",
  "color.danger",
  "color.link",
  "color.codeBlockBackground",
  "color.codeBlockText",
  "color.codeBlockBorder",
  "color.inlineCodeBackground",
  "color.inlineCodeText",
  "color.blockquoteBackground",
  "color.blockquoteText",
  "font.body",
  "font.mono",
  "font.size",
  "lineHeight.body",
  "radius.medium",
  "density.scale",
  "editor.contentWidth",
  "editor.codeBlockHighlight",
] as const;

export type ThemeTokenName = (typeof THEME_TOKEN_NAMES)[number];
export type ThemeTokens = Partial<Record<ThemeTokenName, string>>;

export interface ThemeManifest {
  type: "theme";
  id: string;
  name: string;
  version: string;
  themeApiVersion: typeof THEME_API_VERSION;
  description?: string;
  /** Localized marketplace and manager copy keyed by a BCP 47 language tag. */
  locales?: ExtensionLocales;
  author?: string;
  platforms?: ExtensionPlatform[];
  modes: Array<"light" | "dark">;
  /** Optional tokens shared across supported modes. Mode-specific tokens override common values. */
  common?: ThemeTokens;
  light?: ThemeTokens;
  dark?: ThemeTokens;
}

export interface PluginThemeState {
  appearance: "light" | "dark";
  activeThemeId: string | null;
  /** False when the active theme does not declare support for the current appearance mode. */
  applied: boolean;
  tokens: ThemeTokens;
}

export interface ThemeContrastWarning {
  pair:
    | "text-on-background"
    | "text-on-surface"
    | "textMuted-on-surface"
    | "sidebarText-on-sidebar"
    | "sidebarTextMuted-on-sidebar"
    | "sidebarText-on-activityBar"
    | "accentForeground-on-accent"
    | "createMemoButtonForeground-on-createMemoButton"
    | "codeBlockText-on-codeBlockBackground"
    | "inlineCodeText-on-inlineCodeBackground"
    | "blockquoteText-on-blockquoteBackground"
    | "link-on-editorBackground";
  foregroundToken: ThemeTokenName;
  backgroundToken: ThemeTokenName;
  ratio: number;
  minimum: number;
}

export interface ParseExtensionManifestOptions {
  /**
   * When true, unknown theme token keys throw an error (useful for marketplace submission checks).
   * Defaults to false so clients gracefully ignore newer optional theme tokens.
   */
  strictThemeTokens?: boolean;
  /** Optional callback receiving non-fatal normalization warnings (e.g. ignored unknown tokens). */
  onWarning?: (warning: string) => void;
}

export const defineTheme = <T extends ThemeManifest>(theme: T): T => theme;

const COLOR_THEME_TOKENS = new Set<ThemeTokenName>([
  "color.background",
  "color.surface",
  "color.surfaceMuted",
  "color.sidebar",
  "color.sidebarText",
  "color.sidebarTextMuted",
  "color.activityBar",
  "color.memoList",
  "color.editorBackground",
  "color.selection",
  "color.hover",
  "color.text",
  "color.textMuted",
  "color.border",
  "color.accent",
  "color.accentForeground",
  "color.createMemoButton",
  "color.createMemoButtonForeground",
  "color.success",
  "color.warning",
  "color.danger",
  "color.link",
  "color.codeBlockBackground",
  "color.codeBlockText",
  "color.codeBlockBorder",
  "color.inlineCodeBackground",
  "color.inlineCodeText",
  "color.blockquoteBackground",
  "color.blockquoteText",
]);
const FONT_THEME_TOKENS = new Set<ThemeTokenName>(["font.body", "font.mono"]);

const parseCssDimension = (
  value: string,
  allowedUnits: readonly string[],
): { amount: number; unit: string } | null => {
  const match = /^(\d+(?:\.\d+)?)([a-z%]*)$/i.exec(value);
  if (!match) return null;
  const amount = Number(match[1]);
  const unit = match[2].toLowerCase();
  if (!Number.isFinite(amount) || !allowedUnits.includes(unit)) return null;
  return { amount, unit };
};

const assertBoundedDimension = (
  key: ThemeTokenName,
  value: string,
  boundsByUnit: Record<string, readonly [number, number]>,
  formatMessage: string,
) => {
  const parsed = parseCssDimension(value, Object.keys(boundsByUnit));
  if (!parsed) throw new Error(formatMessage);
  const [min, max] = boundsByUnit[parsed.unit];
  if (parsed.amount < min || parsed.amount > max) {
    throw new Error(`Theme token ${key} must be between ${min}${parsed.unit} and ${max}${parsed.unit}.`);
  }
};

const validateThemeToken = (key: ThemeTokenName, value: string) => {
  if (COLOR_THEME_TOKENS.has(key) && !/^#[0-9a-f]{6}(?:[0-9a-f]{2})?$/i.test(value)) {
    throw new Error(`Theme color token ${key} must use #RRGGBB or #RRGGBBAA.`);
  }
  if (key === "editor.codeBlockHighlight" && value !== "light" && value !== "dark") {
    throw new Error("Theme editor.codeBlockHighlight must be light or dark.");
  }
  if (FONT_THEME_TOKENS.has(key) && (!/^[\p{L}\p{N}\p{M} ,_'"-]+$/u.test(value) || value.length > 200)) {
    throw new Error(`Theme font token ${key} contains unsupported characters.`);
  }
  if (key === "font.size") {
    assertBoundedDimension(
      key,
      value,
      { px: [11, 24], rem: [0.75, 1.5], em: [0.75, 1.5], "%": [75, 150] },
      "Theme length token font.size must use px, rem, em, or %.",
    );
  }
  if (key === "radius.medium") {
    assertBoundedDimension(
      key,
      value,
      { px: [0, 24], rem: [0, 1.5], em: [0, 1.5] },
      "Theme length token radius.medium must use px, rem, or em.",
    );
  }
  if (key === "editor.contentWidth") {
    assertBoundedDimension(
      key,
      value,
      { px: [480, 1600], rem: [30, 100], em: [30, 100], "%": [50, 100] },
      "Theme length token editor.contentWidth must use px, rem, em, or %.",
    );
  }
  if (key === "lineHeight.body") {
    assertBoundedDimension(
      key,
      value,
      { "": [1.1, 2.4], px: [14, 48], rem: [1.1, 2.4], em: [1.1, 2.4], "%": [110, 240] },
      "Theme lineHeight.body must be a number or a supported CSS length.",
    );
  }
  if (key === "density.scale") {
    if (!/^\d+(?:\.\d{1,3})?$/.test(value)) {
      throw new Error("Theme density.scale must be between 0.75 and 1.35.");
    }
    const scale = Number(value);
    if (!Number.isFinite(scale) || scale < 0.75 || scale > 1.35) {
      throw new Error("Theme density.scale must be between 0.75 and 1.35.");
    }
  }
};

const parseOpaqueHexChannels = (hex: string): [number, number, number] | null => {
  if (!/^#[0-9a-f]{6}(?:ff)?$/i.test(hex)) return null;
  return [
    Number.parseInt(hex.slice(1, 3), 16) / 255,
    Number.parseInt(hex.slice(3, 5), 16) / 255,
    Number.parseInt(hex.slice(5, 7), 16) / 255,
  ];
};

const hexContrastRatio = (foreground: string, background: string): number | null => {
  const fg = parseOpaqueHexChannels(foreground);
  const bg = parseOpaqueHexChannels(background);
  if (!fg || !bg) return null;
  const luminance = (channels: [number, number, number]) =>
    channels
      .map((channel) => (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4))
      .reduce((sum, channel, index) => sum + channel * [0.2126, 0.7152, 0.0722][index], 0);
  const l1 = luminance(fg);
  const l2 = luminance(bg);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
};

export const resolveThemeTokens = (
  theme: Pick<ThemeManifest, "modes" | "common" | "light" | "dark">,
  appearance: "light" | "dark",
): ThemeTokens | null => {
  if (!theme.modes.includes(appearance)) return null;
  const modeTokens = appearance === "dark" ? theme.dark : theme.light;
  if (!modeTokens) return null;
  return {
    ...theme.common,
    ...modeTokens,
  };
};

export const getThemeContrastWarnings = (tokens: ThemeTokens): ThemeContrastWarning[] => {
  const editorBgToken: ThemeTokenName = tokens["color.editorBackground"]
    ? "color.editorBackground"
    : tokens["color.surface"]
      ? "color.surface"
      : "color.background";
  const sidebarBgToken: ThemeTokenName = tokens["color.sidebar"]
    ? "color.sidebar"
    : tokens["color.surfaceMuted"]
      ? "color.surfaceMuted"
      : "color.background";
  const checks: Array<{
    pair: ThemeContrastWarning["pair"];
    foregroundToken: ThemeTokenName;
    backgroundToken: ThemeTokenName;
    minimum: number;
  }> = [
    { pair: "text-on-background", foregroundToken: "color.text", backgroundToken: "color.background", minimum: 4.5 },
    { pair: "text-on-surface", foregroundToken: "color.text", backgroundToken: "color.surface", minimum: 4.5 },
    { pair: "textMuted-on-surface", foregroundToken: "color.textMuted", backgroundToken: "color.surface", minimum: 4.5 },
    { pair: "sidebarText-on-sidebar", foregroundToken: "color.sidebarText", backgroundToken: sidebarBgToken, minimum: 4.5 },
    { pair: "sidebarTextMuted-on-sidebar", foregroundToken: "color.sidebarTextMuted", backgroundToken: sidebarBgToken, minimum: 4.5 },
    { pair: "sidebarText-on-activityBar", foregroundToken: "color.sidebarText", backgroundToken: "color.activityBar", minimum: 4.5 },
    { pair: "accentForeground-on-accent", foregroundToken: "color.accentForeground", backgroundToken: "color.accent", minimum: 4.5 },
    { pair: "createMemoButtonForeground-on-createMemoButton", foregroundToken: "color.createMemoButtonForeground", backgroundToken: "color.createMemoButton", minimum: 4.5 },
    { pair: "codeBlockText-on-codeBlockBackground", foregroundToken: "color.codeBlockText", backgroundToken: "color.codeBlockBackground", minimum: 4.5 },
    { pair: "inlineCodeText-on-inlineCodeBackground", foregroundToken: "color.inlineCodeText", backgroundToken: "color.inlineCodeBackground", minimum: 4.5 },
    { pair: "blockquoteText-on-blockquoteBackground", foregroundToken: "color.blockquoteText", backgroundToken: "color.blockquoteBackground", minimum: 4.5 },
    { pair: "link-on-editorBackground", foregroundToken: "color.link", backgroundToken: editorBgToken, minimum: 4.5 },
  ];
  const warnings: ThemeContrastWarning[] = [];
  for (const check of checks) {
    const fg = tokens[check.foregroundToken];
    const bg = tokens[check.backgroundToken];
    if (!fg || !bg) continue;
    const ratio = hexContrastRatio(fg, bg);
    if (ratio !== null && ratio < check.minimum) {
      warnings.push({
        pair: check.pair,
        foregroundToken: check.foregroundToken,
        backgroundToken: check.backgroundToken,
        ratio: Math.round(ratio * 100) / 100,
        minimum: check.minimum,
      });
    }
  }
  return warnings;
};

export const normalizeThemeTokens = (
  value: unknown,
  options?: ParseExtensionManifestOptions,
): ThemeTokens => {
  if (!isRecord(value)) throw new Error("Theme tokens must be an object.");
  const allowed = new Set<string>(THEME_TOKEN_NAMES);
  const tokens: ThemeTokens = {};
  for (const [key, tokenValue] of Object.entries(value)) {
    if (!allowed.has(key)) {
      if (options?.strictThemeTokens) throw new Error(`Unsupported theme token: ${key}`);
      options?.onWarning?.(`Ignored unsupported theme token: ${key}`);
      continue;
    }
    if (typeof tokenValue !== "string" || !tokenValue.trim()) throw new Error(`Theme token ${key} must be a non-empty string.`);
    const normalizedValue = tokenValue.trim();
    validateThemeToken(key as ThemeTokenName, normalizedValue);
    tokens[key as ThemeTokenName] = normalizedValue;
  }
  return tokens;
};
