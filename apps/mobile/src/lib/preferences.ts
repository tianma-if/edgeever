import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  AI_ASSISTANT_LAST_ACTION_STORAGE_KEY,
  parseStartupNotebookPreference,
  startupNotebookStorageKeys,
  type StartupNotebookPreference,
  parseAiAssistantLastActionStore,
  serializeAiAssistantLastActionStore,
  type AiAssistantLastActionPreference,
  type AiAssistantLastActionScope,
} from "@edgeever/shared/mobile-native";

const MEMO_LIST_DENSITY_KEY = "edgeever.mobile.memoListDensity";
const IMAGE_COMPRESSION_KEY = "edgeever.mobile.imageCompressionEnabled";
const SHOW_DESCENDANT_NOTES_KEY = "edgeever.mobile.showDescendantNotes";
const TAP_BODY_TO_EDIT_KEY = "edgeever.mobile.tapBodyToEdit";
const CLIPBOARD_URL_DETECTION_KEY = "edgeever.mobile.clipboardUrlDetection";
const LAST_HANDLED_CLIPBOARD_URL_KEY = "edgeever.mobile.lastHandledClipboardUrl";
const LOCALE_PREFERENCE_KEY = "edgeever.mobile.localePreference";
const THEME_PREFERENCE_KEY = "edgeever.mobile.themePreference";
const LAST_INSTANCE_URL_KEY = "edgeever.mobile.lastInstanceUrl";

export type MobileMemoListDensity = "preview" | "compact";
export type MobileLocalePreference = "system" | "zh-CN" | "zh-TW" | "en-US" | "ja" | "pl" | "ru" | "es" | "de" | "fr";
export type MobileThemePreference = "system" | "light" | "dark";

export const readMobileMemoListDensity = async (): Promise<MobileMemoListDensity> => {
  const value = await AsyncStorage.getItem(MEMO_LIST_DENSITY_KEY);
  return value === "compact" ? "compact" : "preview";
};

export const writeMobileMemoListDensity = (density: MobileMemoListDensity) => AsyncStorage.setItem(MEMO_LIST_DENSITY_KEY, density);

export const readMobileImageCompressionEnabled = async () => {
  const value = await AsyncStorage.getItem(IMAGE_COMPRESSION_KEY);
  return value !== "false";
};

export const writeMobileImageCompressionEnabled = (enabled: boolean) => AsyncStorage.setItem(IMAGE_COMPRESSION_KEY, enabled ? "true" : "false");

// Parent notebooks keep listing their sub-notebooks' notes unless turned off.
export const readMobileShowDescendantNotes = async () => {
  try {
    const value = await AsyncStorage.getItem(SHOW_DESCENDANT_NOTES_KEY);
    return value !== "false";
  } catch {
    // A display preference must not leave all note queries disabled.
    return true;
  }
};

export const writeMobileShowDescendantNotes = (enabled: boolean) => AsyncStorage.setItem(SHOW_DESCENDANT_NOTES_KEY, enabled ? "true" : "false");

export const readMobileTapBodyToEdit = async (): Promise<boolean> => {
  try {
    const value = await AsyncStorage.getItem(TAP_BODY_TO_EDIT_KEY);
    return value === "true";
  } catch {
    return false;
  }
};

export const writeMobileTapBodyToEdit = (enabled: boolean) =>
  AsyncStorage.setItem(TAP_BODY_TO_EDIT_KEY, enabled ? "true" : "false");

export const readMobileClipboardUrlDetectionEnabled = async (): Promise<boolean> => {
  try {
    const value = await AsyncStorage.getItem(CLIPBOARD_URL_DETECTION_KEY);
    return value === "true";
  } catch {
    return false;
  }
};

export const writeMobileClipboardUrlDetectionEnabled = (enabled: boolean) =>
  AsyncStorage.setItem(CLIPBOARD_URL_DETECTION_KEY, enabled ? "true" : "false");

export const readMobileLastHandledClipboardUrl = async (): Promise<string | null> => {
  try {
    const value = await AsyncStorage.getItem(LAST_HANDLED_CLIPBOARD_URL_KEY);
    const trimmed = value?.trim();
    return trimmed ? trimmed : null;
  } catch {
    return null;
  }
};

export const writeMobileLastHandledClipboardUrl = (url: string) =>
  AsyncStorage.setItem(LAST_HANDLED_CLIPBOARD_URL_KEY, url).catch(() => undefined);

// Resolves to the value that is actually stored, so the list never shows a scope
// that would silently revert on the next launch.
export const saveMobileShowDescendantNotes = async (enabled: boolean) => {
  try {
    await writeMobileShowDescendantNotes(enabled);
    return { value: enabled, saved: true };
  } catch {
    return { value: await readMobileShowDescendantNotes(), saved: false };
  }
};

export const readMobileLocalePreference = async (): Promise<MobileLocalePreference> => {
  const value = await AsyncStorage.getItem(LOCALE_PREFERENCE_KEY);
  return isMobileLocalePreference(value) ? value : "system";
};

export const writeMobileLocalePreference = (locale: MobileLocalePreference) => AsyncStorage.setItem(LOCALE_PREFERENCE_KEY, locale);

export const readMobileThemePreference = async (): Promise<MobileThemePreference> => {
  const value = await AsyncStorage.getItem(THEME_PREFERENCE_KEY);
  return value === "light" || value === "dark" || value === "system" ? value : "system";
};

export const writeMobileThemePreference = (theme: MobileThemePreference) => AsyncStorage.setItem(THEME_PREFERENCE_KEY, theme);

const isMobileLocalePreference = (value: unknown): value is MobileLocalePreference =>
  value === "system" || value === "zh-CN" || value === "zh-TW" || value === "en-US" || value === "ja" || value === "pl" || value === "ru" || value === "es" || value === "de";

export const readMobileAiAssistantLastAction = async (
  scope: AiAssistantLastActionScope,
): Promise<AiAssistantLastActionPreference | null> => {
  try {
    return parseAiAssistantLastActionStore(await AsyncStorage.getItem(AI_ASSISTANT_LAST_ACTION_STORAGE_KEY))[scope] ?? null;
  } catch {
    return null;
  }
};

export const writeMobileAiAssistantLastAction = (
  scope: AiAssistantLastActionScope,
  preference: AiAssistantLastActionPreference,
) =>
  AsyncStorage.getItem(AI_ASSISTANT_LAST_ACTION_STORAGE_KEY)
    .then((raw) => {
      const current = parseAiAssistantLastActionStore(raw);
      return AsyncStorage.setItem(
        AI_ASSISTANT_LAST_ACTION_STORAGE_KEY,
        serializeAiAssistantLastActionStore({ ...current, [scope]: preference }),
      );
    })
    .catch(() => undefined);

export const readMobileStartupNotebookState = async (scope: string) => {
  const keys = startupNotebookStorageKeys(scope);
  try {
    const [raw, recent] = await Promise.all([AsyncStorage.getItem(keys.preference), AsyncStorage.getItem(keys.recent)]);
    return { preference: parseStartupNotebookPreference(raw), recent: recent || null };
  } catch {
    return { preference: parseStartupNotebookPreference(null), recent: null };
  }
};

export const writeMobileStartupNotebookPreference = (scope: string, preference: StartupNotebookPreference) =>
  AsyncStorage.setItem(startupNotebookStorageKeys(scope).preference, JSON.stringify(preference));

export const rememberMobileNotebook = (scope: string, notebookId: string | null) =>
  AsyncStorage.setItem(startupNotebookStorageKeys(scope).recent, notebookId ?? "").catch(() => undefined);

export const readMobileLastInstanceUrl = async (): Promise<string> => {
  try {
    const value = await AsyncStorage.getItem(LAST_INSTANCE_URL_KEY);
    return value?.trim() ?? "";
  } catch {
    return "";
  }
};

export const writeMobileLastInstanceUrl = async (url: string): Promise<void> => {
  const normalized = url.trim();
  if (!normalized) return;
  await AsyncStorage.setItem(LAST_INSTANCE_URL_KEY, normalized).catch(() => undefined);
};
