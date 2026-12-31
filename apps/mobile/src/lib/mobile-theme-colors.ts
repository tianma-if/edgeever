export type MobileResolvedTheme = "light" | "dark";
export type MobileThemeColorUsage = "foreground" | "background" | "border";

const foregroundDarkMap: Record<string, string> = {
  "#020617": "#f2f2f2",
  "#0f172a": "#f2f2f2",
  "#18181b": "#f2f2f2",
  "#1e293b": "#f2f2f2",
  "#17211a": "#f2f2f2",
  "#27272a": "#f2f2f2",
  "#2a3037": "#f2f2f2",
  "#334155": "#dddddf",
  "#363c44": "#dddddf",
  "#404040": "#dddddf",
  "#45494e": "#e8eaed",
  "#475569": "#dddddf",
  "#525252": "#dddddf",
  "#525b66": "#b6b6b8",
  "#64748b": "#b6b6b8",
  "#7b8490": "#949598",
  "#94a3b8": "#949598",
  "#047857": "#6ee7b7",
  "#059669": "#6ee7b7",
  "#10b981": "#34d399",
  "#12c578": "#36d98e",
  "#16a06e": "#34d399",
  "#15803d": "#86efac",
  "#0f766e": "#5eead4",
  "#134e4a": "#99f6e4",
  "#92400e": "#fde68a",
  "#78350f": "#fde68a",
  "#b45309": "#fbbf24",
  "#c2410c": "#fdba74",
  "#1d4ed8": "#93c5fd",
  "#1e3a8a": "#bfdbfe",
  "#991b1b": "#fca5a5",
  "#dc2626": "#fca5a5",
  "#b91c1c": "#fca5a5",
  "#be123c": "#fda4af",
  "#e11d48": "#fb7185",
};

const backgroundDarkMap: Record<string, string> = {
  "#ffffff": "#1d1e20",
  "#fff": "#1d1e20",
  "#f8fafc": "#121315",
  "#f7f8fa": "#121315",
  "#f7faf7": "#121315",
  "#f8f8f8": "#121315",
  "#f1f5f9": "#27282a",
  "#f3f5f8": "#27282a",
  "#f3f4f6": "#27282a",
  "#f0f0f0": "#27282a",
  "#e2e8f0": "#323437",
  "#e4e7ec": "#323437",
  "#e8ecf0": "#323437",
  "#cbd5e1": "#484a4c",
  "#020617": "#3a3e45",
  "#0f172a": "#3a3e45",
  "#18181b": "#3a3e45",
  "#27272a": "#3a3e45",
  "#2a3037": "#3a3e45",
  "#45494e": "#3a3e45",
  "#363c44": "#42464d",
  "#334155": "#42464d",
  "#525252": "#484a4c",
  "#12c578": "#36d98e",
  "#ecfdf5": "#21342b",
  "#ecfdf3": "#21342b",
  "#d1fae5": "#21342b",
  "#f0fdf4": "#1c2b24",
  "#fef2f2": "#450a0a",
  "#fff1f2": "#4c0519",
  "#fffbeb": "#451a03",
  "#fef3c7": "#78350f",
  "#fff7ed": "#431407",
  "#eff6ff": "#172554",
  "#ccfbf1": "#134e4a",
};

const borderDarkMap: Record<string, string> = {
  "#ffffff": "#1d1e20",
  "#fff": "#1d1e20",
  "#f1f5f9": "#2c2e31",
  "#f3f5f8": "#2c2e31",
  "#e2e8f0": "#383a3d",
  "#e4e7ec": "#383a3d",
  "#e8ecf0": "#383a3d",
  "#cbd5e1": "#4e5156",
  "#2a3037": "#555961",
  "#45494e": "#555961",
  "#363c44": "#555961",
  "#525252": "#555961",
  "#0f172a": "#555961",
  "#020617": "#555961",
  "#334155": "#555961",
  "#a7f3d0": "#5b8270",
  "#fecaca": "#7f1d1d",
  "#fda4af": "#9f1239",
  "#dce7dd": "#383a3d",
  "#cad8cc": "#4e5156",
  "#bbf7d0": "#5b8270",
  "#fde68a": "#92400e",
  "#bfdbfe": "#1e3a8a",
  "#fecdd3": "#9f1239",
};

const palettes: Record<MobileThemeColorUsage, Record<string, string>> = {
  foreground: foregroundDarkMap,
  background: backgroundDarkMap,
  border: borderDarkMap,
};

export const resolveMobileThemeColor = (
  value: string | undefined,
  theme: MobileResolvedTheme,
  usage: MobileThemeColorUsage = "foreground"
) => {
  if (theme !== "dark" || typeof value !== "string") {
    return value;
  }
  return palettes[usage][value.toLowerCase()] ?? value;
};

export const resolveMobileThemeStyles = <T extends Record<string, unknown>>(styleSheet: T, theme: MobileResolvedTheme): T => {
  if (theme === "light") {
    return styleSheet;
  }
  return Object.fromEntries(
    Object.entries(styleSheet).map(([styleName, styleValue]) => {
      if (!styleValue || typeof styleValue !== "object") {
        return [styleName, styleValue];
      }
      const resolvedStyle = Object.fromEntries(
        Object.entries(styleValue).map(([property, value]) => {
          if (property === "color" || property === "tintColor") {
            return [property, typeof value === "string" ? resolveMobileThemeColor(value, theme, "foreground") : value];
          }
          if (property === "backgroundColor") {
            return [property, typeof value === "string" ? resolveMobileThemeColor(value, theme, "background") : value];
          }
          if (property.startsWith("border") && property.endsWith("Color")) {
            return [property, typeof value === "string" ? resolveMobileThemeColor(value, theme, "border") : value];
          }
          return [property, value];
        })
      );
      return [styleName, resolvedStyle];
    })
  ) as T;
};
