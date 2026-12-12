import {
  paletteForLegacyEditorTheme,
  parseNoteProseCodeCollapseMinLines,
  parseNoteProseCodeCollapseStyle,
  parseNoteProseCustomColors,
  parseNoteProseFontSize,
  parseNoteProseLineHeight,
  parseNoteProsePalette,
  sanitizeNoteProseCss,
  type AccountNoteProse,
  type NoteProseCustomColors,
  type NoteProsePaletteChoice,
  type NoteProsePatch,
} from "@edgeever/shared";

const EDITOR_THEME_STORAGE_KEY = "edgeever.editor-theme";
const CUSTOM_EDITOR_THEMES_STORAGE_KEY = "edgeever.custom-editor-themes";
export const DEMO_NOTE_PROSE_STORAGE_KEY = "edgeever.demo-note-prose";
export const DEMO_NOTE_PROSE_CHANGED_EVENT = "edgeever:demo-note-prose-changed";

export const EMPTY_ACCOUNT_NOTE_PROSE: AccountNoteProse = {
  fontSize: null,
  lineHeight: null,
  palette: null,
  customCss: null,
  customColors: null,
  codeCollapseStyle: null,
  codeCollapseMinLines: null,
};

let unsavedDemoNoteProse: AccountNoteProse | null = null;

export type LocalNoteProseMigration = {
  palette: NoteProsePaletteChoice | null;
  customCss: string | null;
  customColors: NoteProseCustomColors | null;
};

const readStorage = (key: string) => {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
};

export const resolveStoredDemoNoteProse = (stored: string | null): AccountNoteProse => {
  if (!stored) return { ...EMPTY_ACCOUNT_NOTE_PROSE };
  try {
    const parsed = JSON.parse(stored) as {
      fontSize?: unknown;
      lineHeight?: unknown;
      palette?: unknown;
      customCss?: unknown;
      customColors?: unknown;
      codeCollapseStyle?: unknown;
      codeCollapseMinLines?: unknown;
    } | null;
    if (typeof parsed !== "object" || parsed === null) {
      return { ...EMPTY_ACCOUNT_NOTE_PROSE };
    }
    return {
      fontSize: parseNoteProseFontSize(parsed.fontSize),
      lineHeight: parseNoteProseLineHeight(parsed.lineHeight),
      palette: parseNoteProsePalette(parsed.palette),
      customCss: typeof parsed.customCss === "string" ? sanitizeNoteProseCss(parsed.customCss) : null,
      customColors: parseNoteProseCustomColors(parsed.customColors),
      codeCollapseStyle: parseNoteProseCodeCollapseStyle(parsed.codeCollapseStyle),
      codeCollapseMinLines: parseNoteProseCodeCollapseMinLines(parsed.codeCollapseMinLines),
    };
  } catch {
    return { ...EMPTY_ACCOUNT_NOTE_PROSE };
  }
};

export const readDemoNoteProse = (): AccountNoteProse => {
  if (unsavedDemoNoteProse !== null) return unsavedDemoNoteProse;
  return resolveStoredDemoNoteProse(readStorage(DEMO_NOTE_PROSE_STORAGE_KEY));
};

export const writeDemoNoteProse = (patch: NoteProsePatch): AccountNoteProse => {
  const current = readDemoNoteProse();
  const next: AccountNoteProse = {
    fontSize: patch.fontSize !== undefined ? parseNoteProseFontSize(patch.fontSize) : current.fontSize,
    lineHeight: patch.lineHeight !== undefined ? parseNoteProseLineHeight(patch.lineHeight) : current.lineHeight,
    palette: patch.palette !== undefined ? parseNoteProsePalette(patch.palette) : current.palette,
    customCss: patch.customCss !== undefined
      ? (patch.customCss === null ? null : sanitizeNoteProseCss(patch.customCss))
      : current.customCss,
    customColors: patch.customColors !== undefined
      ? parseNoteProseCustomColors(patch.customColors)
      : current.customColors,
    codeCollapseStyle: patch.codeCollapseStyle !== undefined
      ? parseNoteProseCodeCollapseStyle(patch.codeCollapseStyle)
      : current.codeCollapseStyle,
    codeCollapseMinLines: patch.codeCollapseMinLines !== undefined
      ? parseNoteProseCodeCollapseMinLines(patch.codeCollapseMinLines)
      : current.codeCollapseMinLines,
  };
  if (typeof window === "undefined") {
    unsavedDemoNoteProse = next;
    return next;
  }
  try {
    window.localStorage.setItem(DEMO_NOTE_PROSE_STORAGE_KEY, JSON.stringify(next));
    unsavedDemoNoteProse = null;
  } catch {
    unsavedDemoNoteProse = next;
  }
  window.dispatchEvent(new CustomEvent(DEMO_NOTE_PROSE_CHANGED_EVENT, { detail: next }));
  return next;
};

export const clearDemoNoteProse = (): void => {
  unsavedDemoNoteProse = null;
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(DEMO_NOTE_PROSE_STORAGE_KEY);
  } catch {
    // Local storage can be unavailable in private or restricted browser contexts.
  }
  window.dispatchEvent(new CustomEvent(DEMO_NOTE_PROSE_CHANGED_EVENT, { detail: { ...EMPTY_ACCOUNT_NOTE_PROSE } }));
};

export const readLocalNoteProseMigration = (): LocalNoteProseMigration => {
  const theme = readStorage(EDITOR_THEME_STORAGE_KEY);
  const palette = paletteForLegacyEditorTheme(theme);
  let customCss: string | null = null;
  const rawThemes = readStorage(CUSTOM_EDITOR_THEMES_STORAGE_KEY);
  if (rawThemes) {
    try {
      const parsed = JSON.parse(rawThemes) as unknown;
      if (Array.isArray(parsed)) {
        const selected = parsed.find((item) =>
          typeof item === "object" && item !== null && (item as { id?: unknown }).id === theme);
        const cssOwner = [selected, ...parsed].find((item) =>
          typeof item === "object"
          && item !== null
          && typeof (item as { customCss?: unknown }).customCss === "string"
          && (item as { customCss: string }).customCss.trim());
        if (cssOwner) customCss = (cssOwner as { customCss: string }).customCss;
      }
    } catch {
      customCss = null;
    }
  }
  return { palette, customCss, customColors: null };
};
