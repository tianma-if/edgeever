export const PAPER_EDITOR_THEME_IDS = [
  "letter",
  "guide",
  "blueprint",
  "journal",
  "stance",
  "stub",
  "brief",
  "outline",
  "zen",
  "grove",
] as const;
export type PublishLayoutId = (typeof PAPER_EDITOR_THEME_IDS)[number];
export const PUBLISH_LAYOUT_IDS = PAPER_EDITOR_THEME_IDS;

export const PUBLISH_PALETTE_IDS = [
  "emerald",
  "ink",
  "dawn",
  "clay",
  "navy",
  "slate",
  "plum",
  "forest",
  "azure",
  "amber",
  "teal",
  "violet",
  "mist",
] as const;
export type PublishPaletteId = (typeof PUBLISH_PALETTE_IDS)[number];

export const DEFAULT_PUBLISH_LAYOUT: PublishLayoutId = "letter";
export const DEFAULT_PUBLISH_PALETTE: PublishPaletteId = "emerald";

export const PAPER_EDITOR_THEME_PALETTES = {
  letter: "dawn",
  guide: "azure",
  blueprint: "navy",
  journal: "slate",
  stance: "clay",
  stub: "amber",
  brief: "teal",
  outline: "violet",
  zen: "mist",
  grove: "forest",
} as const satisfies Record<PublishLayoutId, PublishPaletteId>;

export const isPaperEditorTheme = (value: string | null | undefined): value is PublishLayoutId =>
  Boolean(value && (PAPER_EDITOR_THEME_IDS as readonly string[]).includes(value));

export const resolvePaperEditorTheme = (theme: string | null | undefined) => {
  if (!isPaperEditorTheme(theme)) return null;
  return { layout: theme, palette: PAPER_EDITOR_THEME_PALETTES[theme] };
};

export const PUBLISH_LAYOUT_STORAGE_KEY = "edgeever.publish-layout";
export const PUBLISH_PALETTE_STORAGE_KEY = "edgeever.publish-palette";
export const PUBLISH_LAYOUT_CHANGED_EVENT = "edgeever:publish-layout-changed";

export type PublishPalette = {
  id: PublishPaletteId;
  accent: string;
  accentSoft: string;
  accentBorder: string;
  accentGrid: string;
  text: string;
  textStrong: string;
  textMuted: string;
  surface: string;
  divider: string;
  link: string;
  codeBg: string;
  codeText: string;
  bg: string;
};

const palette = (
  id: PublishPaletteId,
  colors: Omit<PublishPalette, "id">,
): PublishPalette => ({ id, ...colors });

export const PUBLISH_PALETTES: Record<PublishPaletteId, PublishPalette> = {
  emerald: palette("emerald", {
    accent: "#16A06E",
    accentSoft: "#E8F6F0",
    accentBorder: "#B7E0CC",
    accentGrid: "rgba(22,160,110,0.14)",
    text: "#2C3A34",
    textStrong: "#14241C",
    textMuted: "#5C6F66",
    surface: "#F4FBF7",
    divider: "#D7EBE1",
    link: "#0F7A54",
    codeBg: "#F3F7F5",
    codeText: "#0F7A54",
    bg: "#FFFFFF",
  }),
  ink: palette("ink", {
    accent: "#1A5C4A",
    accentSoft: "#E7F2EE",
    accentBorder: "#B5D2C8",
    accentGrid: "rgba(26,92,74,0.14)",
    text: "#24332E",
    textStrong: "#12201B",
    textMuted: "#5A6C65",
    surface: "#F3F8F6",
    divider: "#D3E3DD",
    link: "#164C3E",
    codeBg: "#EEF4F1",
    codeText: "#164C3E",
    bg: "#FFFFFF",
  }),
  dawn: palette("dawn", {
    accent: "#D9A521",
    accentSoft: "#FFF7DF",
    accentBorder: "#EAD89F",
    accentGrid: "rgba(217,165,33,0.14)",
    text: "#3D2A1B",
    textStrong: "#3A3020",
    textMuted: "#74613C",
    surface: "#FFFDF8",
    divider: "#F0E3BD",
    link: "#7C5500",
    codeBg: "#FFFAF0",
    codeText: "#7C5500",
    bg: "#FFFFFF",
  }),
  clay: palette("clay", {
    accent: "#E02D32",
    accentSoft: "#FFF1F1",
    accentBorder: "#FFC2C2",
    accentGrid: "rgba(224,45,50,0.14)",
    text: "#374151",
    textStrong: "#1C1917",
    textMuted: "#374151",
    surface: "#FFF7F7",
    divider: "#FFD6D6",
    link: "#B42318",
    codeBg: "#FFF1F1",
    codeText: "#B42318",
    bg: "#FFFFFF",
  }),
  navy: palette("navy", {
    accent: "#4271B3",
    accentSoft: "#F3F4F7",
    accentBorder: "#C8D0DB",
    accentGrid: "rgba(66,113,179,0.14)",
    text: "#3D4650",
    textStrong: "#272D35",
    textMuted: "#495464",
    surface: "#F9FAFA",
    divider: "#D7DDE5",
    link: "#2F578A",
    codeBg: "#EEF3F8",
    codeText: "#2F578A",
    bg: "#FFFFFF",
  }),
  slate: palette("slate", {
    accent: "#89798B",
    accentSoft: "#F5F4F6",
    accentBorder: "#D4CDD5",
    accentGrid: "rgba(137,121,139,0.14)",
    text: "#5C505E",
    textStrong: "#312A32",
    textMuted: "#5C505E",
    surface: "#FAFAFA",
    divider: "#E0DBE1",
    link: "#6B5C6D",
    codeBg: "#F5F4F6",
    codeText: "#6B5C6D",
    bg: "#FFFFFF",
  }),
  plum: palette("plum", {
    accent: "#7A4E6E",
    accentSoft: "#F5EEF3",
    accentBorder: "#D4BCCB",
    accentGrid: "rgba(122,78,110,0.14)",
    text: "#3A2E36",
    textStrong: "#241820",
    textMuted: "#746068",
    surface: "#FBF7F9",
    divider: "#E8D7E0",
    link: "#5E3A54",
    codeBg: "#F4ECF1",
    codeText: "#5E3A54",
    bg: "#FFFFFF",
  }),
  forest: palette("forest", {
    accent: "#4D9D7F",
    accentSoft: "#F3F6F5",
    accentBorder: "#CAD8D3",
    accentGrid: "rgba(77,157,127,0.14)",
    text: "#4D6159",
    textStrong: "#29332F",
    textMuted: "#4D6159",
    surface: "#FAFAFA",
    divider: "#D9E3DF",
    link: "#3B7A62",
    codeBg: "#F3F6F5",
    codeText: "#3B7A62",
    bg: "#FFFFFF",
  }),
  azure: palette("azure", {
    accent: "#2F80ED",
    accentSoft: "#EEF6FF",
    accentBorder: "#B9D7FF",
    accentGrid: "rgba(47,128,237,0.14)",
    text: "#374151",
    textStrong: "#111827",
    textMuted: "#4B5563",
    surface: "#F5F8FC",
    divider: "#D7E8FF",
    link: "#1D64C7",
    codeBg: "#EEF6FF",
    codeText: "#1D64C7",
    bg: "#FFFFFF",
  }),
  amber: palette("amber", {
    accent: "#E3A321",
    accentSoft: "#FFF8E8",
    accentBorder: "#F4D58B",
    accentGrid: "rgba(227,163,33,0.14)",
    text: "#555555",
    textStrong: "#1A1A1A",
    textMuted: "#555555",
    surface: "#FFFEF8",
    divider: "#F7E3B4",
    link: "#B07C12",
    codeBg: "#FFF8E8",
    codeText: "#B07C12",
    bg: "#FFFFFF",
  }),
  teal: palette("teal", {
    accent: "#22B8A7",
    accentSoft: "#ECFBF8",
    accentBorder: "#A8E5DD",
    accentGrid: "rgba(34,184,167,0.14)",
    text: "#4D4F46",
    textStrong: "#23251D",
    textMuted: "#4D4F46",
    surface: "#EEEFE9",
    divider: "#CDEFEA",
    link: "#1A8F82",
    codeBg: "#ECFBF8",
    codeText: "#1A8F82",
    bg: "#FFFFFF",
  }),
  violet: palette("violet", {
    accent: "#7567F8",
    accentSoft: "#F3F1FF",
    accentBorder: "#CFC9FF",
    accentGrid: "rgba(117,103,248,0.14)",
    text: "#3F3F46",
    textStrong: "#18181B",
    textMuted: "#3F3F46",
    surface: "#F4F4F5",
    divider: "#E1DEFF",
    link: "#5B4EE0",
    codeBg: "#F3F1FF",
    codeText: "#5B4EE0",
    bg: "#FFFFFF",
  }),
  mist: palette("mist", {
    accent: "#35A7B8",
    accentSoft: "#EEF9FA",
    accentBorder: "#B7E3E8",
    accentGrid: "rgba(53,167,184,0.14)",
    text: "#525252",
    textStrong: "#26352D",
    textMuted: "#526359",
    surface: "#F7FAFA",
    divider: "#D4EEF1",
    link: "#2A8492",
    codeBg: "#EEF9FA",
    codeText: "#2A8492",
    bg: "#FFFFFF",
  }),
};

export const isPublishLayoutId = (value: string | null | undefined): value is PublishLayoutId =>
  Boolean(value && (PUBLISH_LAYOUT_IDS as readonly string[]).includes(value));

export const isPublishPaletteId = (value: string | null | undefined): value is PublishPaletteId =>
  Boolean(value && (PUBLISH_PALETTE_IDS as readonly string[]).includes(value));

export const resolveStoredPublishLayout = (stored: string | null): PublishLayoutId =>
  isPublishLayoutId(stored) ? stored : DEFAULT_PUBLISH_LAYOUT;

export const resolveStoredPublishPalette = (stored: string | null): PublishPaletteId =>
  isPublishPaletteId(stored) ? stored : DEFAULT_PUBLISH_PALETTE;

const readStorage = (key: string): string | null => {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage?.getItem(key) ?? null;
  } catch {
    return null;
  }
};

const writeStorage = (key: string, value: string) => {
  if (typeof window === "undefined") return;
  try {
    window.localStorage?.setItem(key, value);
  } catch {
    // Private mode / blocked storage — preference stays session-only via the event.
  }
};

export const readPublishLayoutPreference = (): PublishLayoutId =>
  resolveStoredPublishLayout(readStorage(PUBLISH_LAYOUT_STORAGE_KEY));

export const readPublishPalettePreference = (): PublishPaletteId =>
  resolveStoredPublishPalette(readStorage(PUBLISH_PALETTE_STORAGE_KEY));

const notifyPublishLayoutChanged = () => {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(PUBLISH_LAYOUT_CHANGED_EVENT));
};

export const writePublishLayoutPreference = (layout: PublishLayoutId) => {
  writeStorage(PUBLISH_LAYOUT_STORAGE_KEY, layout);
  notifyPublishLayoutChanged();
};

export const writePublishPalettePreference = (palette: PublishPaletteId) => {
  writeStorage(PUBLISH_PALETTE_STORAGE_KEY, palette);
  notifyPublishLayoutChanged();
};

export const formatChapterIndex = (index: number) => String(index + 1).padStart(2, "0");

export type PublishHeadingKind = "title" | "chapter" | "small" | "none";
export type PublishChapterStyle =
  | "none"
  | "aside-serif"
  | "aside-part"
  | "badge"
  | "badge-section"
  | "stacked-section"
  | "kicker"
  | "issue";
export type PublishQuoteStyle =
  | "grid-card"
  | "rule"
  | "panel"
  | "marks"
  | "rule-thick"
  | "banner"
  | "labeled"
  | "italic-center"
  | "italic-rule";
export type PublishSmallHeadingStyle = "bookmark" | "slash" | "bar" | "dash" | "plain";
export type PublishTitleRule = "none" | "short" | "brush";

export type PublishLayoutChrome = {
  kicker: string | null;
  h1Align: "left" | "center";
  h1Rule: PublishTitleRule;
  h1Vol: boolean;
  chapter: PublishChapterStyle;
  small: PublishSmallHeadingStyle;
  quote: PublishQuoteStyle;
  quoteBanner?: string;
  strongAccent: boolean;
};

export const PUBLISH_LAYOUT_CHROME: Record<PublishLayoutId, PublishLayoutChrome> = {
  letter: {
    kicker: null,
    h1Align: "center",
    h1Rule: "brush",
    h1Vol: false,
    chapter: "aside-serif",
    small: "bookmark",
    quote: "grid-card",
    strongAccent: true,
  },
  guide: {
    kicker: "GUIDE · ARTICLE",
    h1Align: "left",
    h1Rule: "short",
    h1Vol: false,
    chapter: "aside-part",
    small: "plain",
    quote: "rule",
    strongAccent: true,
  },
  blueprint: {
    kicker: null,
    h1Align: "left",
    h1Rule: "short",
    h1Vol: true,
    chapter: "none",
    small: "bookmark",
    quote: "panel",
    strongAccent: true,
  },
  journal: {
    kicker: null,
    h1Align: "left",
    h1Rule: "short",
    h1Vol: true,
    chapter: "issue",
    small: "dash",
    quote: "italic-rule",
    strongAccent: true,
  },
  stance: {
    kicker: "ARTICLE",
    h1Align: "left",
    h1Rule: "none",
    h1Vol: false,
    chapter: "badge-section",
    small: "bar",
    quote: "marks",
    strongAccent: true,
  },
  stub: {
    kicker: "EDITION · FIELD NOTES",
    h1Align: "left",
    h1Rule: "short",
    h1Vol: false,
    chapter: "badge",
    small: "bar",
    quote: "rule-thick",
    strongAccent: false,
  },
  brief: {
    kicker: "EDITION · FIELD NOTES",
    h1Align: "left",
    h1Rule: "none",
    h1Vol: false,
    chapter: "aside-part",
    small: "plain",
    quote: "banner",
    quoteBanner: "EDITOR'S NOTE",
    strongAccent: true,
  },
  outline: {
    kicker: "MINIMAL · ARTICLE",
    h1Align: "left",
    h1Rule: "none",
    h1Vol: false,
    chapter: "stacked-section",
    small: "plain",
    quote: "labeled",
    quoteBanner: "QUOTE",
    strongAccent: false,
  },
  zen: {
    kicker: "FIELD NOTES",
    h1Align: "left",
    h1Rule: "short",
    h1Vol: false,
    chapter: "kicker",
    small: "bar",
    quote: "italic-center",
    strongAccent: false,
  },
  grove: {
    kicker: null,
    h1Align: "left",
    h1Rule: "none",
    h1Vol: false,
    chapter: "none",
    small: "slash",
    quote: "marks",
    strongAccent: true,
  },
};

export const planHeadingDecoration = (
  tag: string,
  layout: PublishLayoutId,
  chapterIndex: number,
): { kind: PublishHeadingKind; chapterLabel?: string } => {
  if (tag === "h1") return { kind: "title" };
  if (tag === "h3") return { kind: "small" };
  if (tag === "h2" && PUBLISH_LAYOUT_CHROME[layout].chapter !== "none") {
    return { kind: "chapter", chapterLabel: formatChapterIndex(chapterIndex) };
  }
  return { kind: "none" };
};

export type PublishSurface = "desktop" | "phone";

export type PublishRhythm = {
  fontSize: string;
  lineHeight: string;
  paragraphSpacing: string;
  letterSpacing: string;
  headingLetterSpacing: string;
  headingAlign: "left" | "center";
};

export const PHONE_ARTICLE_RHYTHM = {
  h1Size: "24px",
  h2Size: "20px",
  h3Size: "15px",
  h4Size: "14px",
  h5Size: "13px",
  h6Size: "13px",
} as const;

export const resolvePublishRhythm = (layout: PublishLayoutId, _surface: PublishSurface): PublishRhythm =>
  PUBLISH_LAYOUT_RHYTHM[layout];

export const PUBLISH_LAYOUT_RHYTHM: Record<PublishLayoutId, PublishRhythm> = {
  letter: {
    fontSize: "15px",
    lineHeight: "2",
    paragraphSpacing: "28px",
    letterSpacing: "0.06em",
    headingLetterSpacing: "0.08em",
    headingAlign: "center",
  },
  guide: {
    fontSize: "15px",
    lineHeight: "1.72",
    paragraphSpacing: "14px",
    letterSpacing: "0.01em",
    headingLetterSpacing: "0.02em",
    headingAlign: "left",
  },
  blueprint: {
    fontSize: "16px",
    lineHeight: "1.78",
    paragraphSpacing: "18px",
    letterSpacing: "0.02em",
    headingLetterSpacing: "0.04em",
    headingAlign: "left",
  },
  journal: {
    fontSize: "16px",
    lineHeight: "1.95",
    paragraphSpacing: "28px",
    letterSpacing: "0.04em",
    headingLetterSpacing: "0.06em",
    headingAlign: "left",
  },
  stance: {
    fontSize: "16px",
    lineHeight: "1.68",
    paragraphSpacing: "16px",
    letterSpacing: "0em",
    headingLetterSpacing: "0.01em",
    headingAlign: "left",
  },
  stub: {
    fontSize: "15px",
    lineHeight: "1.88",
    paragraphSpacing: "30px",
    letterSpacing: "0.08em",
    headingLetterSpacing: "0.14em",
    headingAlign: "left",
  },
  brief: {
    fontSize: "15px",
    lineHeight: "1.82",
    paragraphSpacing: "22px",
    letterSpacing: "0.03em",
    headingLetterSpacing: "0.05em",
    headingAlign: "left",
  },
  outline: {
    fontSize: "16px",
    lineHeight: "1.76",
    paragraphSpacing: "20px",
    letterSpacing: "0.05em",
    headingLetterSpacing: "0.1em",
    headingAlign: "left",
  },
  zen: {
    fontSize: "16px",
    lineHeight: "2.2",
    paragraphSpacing: "36px",
    letterSpacing: "0.1em",
    headingLetterSpacing: "0.12em",
    headingAlign: "left",
  },
  grove: {
    fontSize: "15px",
    lineHeight: "1.98",
    paragraphSpacing: "26px",
    letterSpacing: "0.045em",
    headingLetterSpacing: "0.06em",
    headingAlign: "left",
  },
};
