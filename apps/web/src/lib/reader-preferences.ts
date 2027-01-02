const STORAGE_KEY = "edgeever.reader-preferences";
export const READER_WIDTHS = { narrow: 560, standard: 720, wide: 920 } as const;
export const READER_SPACING = { compact: 1.55, standard: 1.8, relaxed: 2.05 } as const;
export const MIN_READER_SIZE = 14;
export const MAX_READER_SIZE = 28;

export type ReaderPreferences = {
  paper: "default" | "warm";
  font: "default" | "serif";
  fontSize: number;
  width: keyof typeof READER_WIDTHS;
  spacing: keyof typeof READER_SPACING;
};

export const DEFAULT_READER_PREFERENCES: ReaderPreferences = {
  paper: "default",
  font: "default",
  fontSize: 18,
  width: "standard",
  spacing: "standard",
};

export function readReaderPreferences(): ReaderPreferences {
  try {
    const value = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "null");
    if (!value || typeof value !== "object") return DEFAULT_READER_PREFERENCES;
    const { paper, font, fontSize, width, spacing } = value;
    return {
      paper: paper === "warm" ? paper : "default",
      font: font === "serif" ? font : "default",
      fontSize: Number.isInteger(fontSize) && fontSize >= MIN_READER_SIZE && fontSize <= MAX_READER_SIZE
        ? fontSize : DEFAULT_READER_PREFERENCES.fontSize,
      width: width === "wide" || width === "narrow" ? width : "standard",
      spacing: spacing === "compact" || spacing === "relaxed" ? spacing : "standard",
    };
  } catch {
    return DEFAULT_READER_PREFERENCES;
  }
}

export function writeReaderPreferences(value: ReaderPreferences) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
  } catch {
    // Private browsing can disable storage. The controls still work for this session.
  }
}

export function readingProgress({ scrollTop, scrollHeight, clientHeight }: Pick<HTMLElement, "scrollTop" | "scrollHeight" | "clientHeight">) {
  const distance = scrollHeight - clientHeight;
  if (distance <= 0) return null;
  // Reserve 100% for the bottom, allowing for fractional CSS pixels.
  if (scrollTop <= 0) return 0;
  if (scrollTop >= distance - 1) return 100;
  return Math.max(1, Math.min(99, Math.round(scrollTop / distance * 100)));
}
