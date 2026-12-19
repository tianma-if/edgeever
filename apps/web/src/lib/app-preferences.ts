import type { MemoFilterMode, MemoSortMode } from "@edgeever/client";
import type { TFunction } from "i18next";

export type NotebookSortMode = "custom" | "name-asc" | "memo-count-desc" | "updated-desc";
export type EditorContentAlignment = "start" | "center";
export type DesktopFocusWidth = "standard" | "wide" | "full";
export type MemoListDensity = "preview" | "compact";

export const IMAGE_COMPRESSION_STORAGE_KEY = "edgeever.imageCompressionEnabled";
export const DESKTOP_FOCUS_MODE_STORAGE_KEY = "edgeever.desktopFocusMode";
export const DESKTOP_FOCUS_WIDTH_STORAGE_KEY = "edgeever.desktopFocusWidth";
export const DEFAULT_DESKTOP_FOCUS_WIDTH: DesktopFocusWidth = "standard";
export const NOTEBOOK_SIDEBAR_COLLAPSED_STORAGE_KEY = "edgeever.notebookSidebarCollapsed";
export const NOTEBOOK_SIDEBAR_WIDTH_STORAGE_KEY = "edgeever.notebookSidebarWidth";
export const DESKTOP_READING_PROTECTION_STORAGE_KEY = "edgeever.desktopReadingProtection";
export const EDITOR_OUTLINE_COLLAPSED_STORAGE_KEY = "edgeever.editorOutlineCollapsed";
export const EDITOR_CONTENT_ALIGNMENT_STORAGE_KEY = "edgeever.editorContentAlignment";
export const EDITOR_TOOLBAR_EXPANDED_STORAGE_KEY = "edgeever.editorToolbarExpanded";
export const EDITOR_PHONE_PREVIEW_STORAGE_KEY = "edgeever.editor.phonePreviewOpen";
export const EDITOR_PHONE_PREVIEW_FOLLOW_STORAGE_KEY = "edgeever.editor.phonePreviewFollow";
export const EDITOR_HTML_PHONE_PREVIEW_STORAGE_KEY = "edgeever.editor.htmlPhonePreviewOpen";
export const MEMO_LIST_DENSITY_STORAGE_KEY = "edgeever.memoListDensity";
const COMPACT_MEMO_DESCRIPTION_STORAGE_KEY = "edgeever.showCompactMemoDescription";
export const MEMO_LIST_WIDTH_STORAGE_KEY = "edgeever.memoListWidth";
export const MEMO_SORT_STORAGE_KEY = "edgeever.memoSort";
export const NOTEBOOK_SORT_STORAGE_KEY = "edgeever.notebookSort";
export const NOTEBOOK_TREE_COLLAPSED_IDS_STORAGE_KEY = "edgeever.notebookTreeCollapsedIds:v1";
export const NOTEBOOK_SECTION_COLLAPSED_STORAGE_KEY = "edgeever.notebookSectionCollapsed";
export const DEFAULT_MEMO_LIST_WIDTH_PX = 360;
export const MIN_MEMO_LIST_WIDTH_PX = 300;
export const MAX_MEMO_LIST_WIDTH_PX = 800;
export const MIN_EDITOR_WIDTH_PX = 640;
export const DEFAULT_NOTEBOOK_SIDEBAR_WIDTH_PX = 240;
export const MIN_NOTEBOOK_SIDEBAR_WIDTH_PX = 180;
export const MAX_NOTEBOOK_SIDEBAR_WIDTH_PX = 420;
export const EDITOR_LOCAL_SAVE_DELAY_MS = 1_200;

export const getMemoSortOptions = (t: TFunction): Array<{ value: MemoSortMode; label: string }> => [
  { value: "updated-desc", label: t("options.memoSort.updatedDesc") },
  { value: "updated-asc", label: t("options.memoSort.updatedAsc") },
  { value: "created-desc", label: t("options.memoSort.createdDesc") },
  { value: "created-asc", label: t("options.memoSort.createdAsc") },
  { value: "title-asc", label: t("options.memoSort.titleAsc") },
  { value: "title-desc", label: t("options.memoSort.titleDesc") },
];

const MEMO_SORT_VALUES: MemoSortMode[] = [
  "updated-desc",
  "updated-asc",
  "created-desc",
  "created-asc",
  "title-asc",
  "title-desc",
];
const NOTEBOOK_SORT_VALUES: NotebookSortMode[] = ["custom", "name-asc", "memo-count-desc", "updated-desc"];

export const getNotebookSortOptions = (t: TFunction): Array<{ value: NotebookSortMode; label: string }> => [
  { value: "custom", label: t("options.notebookSort.custom") },
  { value: "name-asc", label: t("options.notebookSort.nameAsc") },
  { value: "memo-count-desc", label: t("options.notebookSort.memoCountDesc") },
  { value: "updated-desc", label: t("options.notebookSort.updatedDesc") },
];

export const getMemoFilterOptions = (t: TFunction): Array<{ value: MemoFilterMode; label: string }> => [
  { value: "all", label: t("options.memoFilter.all") },
  { value: "pinned", label: t("options.memoFilter.pinned") },
  { value: "tagged", label: t("options.memoFilter.tagged") },
  { value: "untagged", label: t("options.memoFilter.untagged") },
];

export const readImageCompressionPreference = () => {
  try {
    return window.localStorage.getItem(IMAGE_COMPRESSION_STORAGE_KEY) !== "false";
  } catch {
    return true;
  }
};

export const writeImageCompressionPreference = (enabled: boolean) => {
  try {
    window.localStorage.setItem(IMAGE_COMPRESSION_STORAGE_KEY, enabled ? "true" : "false");
  } catch {
    // Local storage can be unavailable in private or restricted browser contexts.
  }
};

export const readDesktopFocusModePreference = () => {
  try {
    return window.localStorage.getItem(DESKTOP_FOCUS_MODE_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
};

export const writeDesktopFocusModePreference = (enabled: boolean) => {
  try {
    window.localStorage.setItem(DESKTOP_FOCUS_MODE_STORAGE_KEY, enabled ? "true" : "false");
  } catch {
    // Local storage can be unavailable in private or restricted browser contexts.
  }
};

export const normalizeDesktopFocusWidth = (value: unknown): DesktopFocusWidth =>
  value === "wide" || value === "full" ? value : DEFAULT_DESKTOP_FOCUS_WIDTH;

export const readDesktopFocusWidthPreference = (): DesktopFocusWidth => {
  try {
    return normalizeDesktopFocusWidth(window.localStorage.getItem(DESKTOP_FOCUS_WIDTH_STORAGE_KEY));
  } catch {
    return DEFAULT_DESKTOP_FOCUS_WIDTH;
  }
};

export const writeDesktopFocusWidthPreference = (width: DesktopFocusWidth) => {
  try {
    window.localStorage.setItem(DESKTOP_FOCUS_WIDTH_STORAGE_KEY, normalizeDesktopFocusWidth(width));
  } catch {
    // Local storage can be unavailable in private or restricted browser contexts.
  }
};

export const readNotebookSidebarCollapsedPreference = () => {
  try {
    return window.localStorage.getItem(NOTEBOOK_SIDEBAR_COLLAPSED_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
};

export const writeNotebookSidebarCollapsedPreference = (collapsed: boolean) => {
  try {
    window.localStorage.setItem(NOTEBOOK_SIDEBAR_COLLAPSED_STORAGE_KEY, collapsed ? "true" : "false");
  } catch {
    // Local storage can be unavailable in private or restricted browser contexts.
  }
};

export const clampNotebookSidebarWidth = (width: number) =>
  Math.min(MAX_NOTEBOOK_SIDEBAR_WIDTH_PX, Math.max(MIN_NOTEBOOK_SIDEBAR_WIDTH_PX, Math.round(width)));

export const readNotebookSidebarWidthPreference = () => {
  try {
    const storedWidth = window.localStorage.getItem(NOTEBOOK_SIDEBAR_WIDTH_STORAGE_KEY);
    if (storedWidth === null) return DEFAULT_NOTEBOOK_SIDEBAR_WIDTH_PX;
    const width = Number(storedWidth);
    return Number.isFinite(width) ? clampNotebookSidebarWidth(width) : DEFAULT_NOTEBOOK_SIDEBAR_WIDTH_PX;
  } catch {
    return DEFAULT_NOTEBOOK_SIDEBAR_WIDTH_PX;
  }
};

export const writeNotebookSidebarWidthPreference = (width: number) => {
  try {
    window.localStorage.setItem(NOTEBOOK_SIDEBAR_WIDTH_STORAGE_KEY, String(clampNotebookSidebarWidth(width)));
  } catch {
    // Local storage can be unavailable in private or restricted browser contexts.
  }
};

export const readDesktopReadingProtectionPreference = () => {
  try {
    return window.localStorage.getItem(DESKTOP_READING_PROTECTION_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
};

export const writeDesktopReadingProtectionPreference = (enabled: boolean) => {
  try {
    window.localStorage.setItem(DESKTOP_READING_PROTECTION_STORAGE_KEY, enabled ? "true" : "false");
  } catch {
    // Local storage can be unavailable in private or restricted browser contexts.
  }
};

export const readEditorOutlineCollapsedPreference = (options?: { defaultCollapsed?: boolean }) => {
  try {
    const value = window.localStorage.getItem(EDITOR_OUTLINE_COLLAPSED_STORAGE_KEY);
    if (value === "false") return false;
    if (value === "true") return true;
    return options?.defaultCollapsed ?? true;
  } catch {
    return options?.defaultCollapsed ?? true;
  }
};

export const writeEditorOutlineCollapsedPreference = (collapsed: boolean) => {
  try {
    window.localStorage.setItem(EDITOR_OUTLINE_COLLAPSED_STORAGE_KEY, collapsed ? "true" : "false");
  } catch {
    // Local storage can be unavailable in private or restricted browser contexts.
  }
};

export const readEditorContentAlignmentPreference = (): EditorContentAlignment => {
  try {
    return window.localStorage.getItem(EDITOR_CONTENT_ALIGNMENT_STORAGE_KEY) === "center" ? "center" : "start";
  } catch {
    return "start";
  }
};

export const writeEditorContentAlignmentPreference = (alignment: EditorContentAlignment) => {
  try {
    window.localStorage.setItem(EDITOR_CONTENT_ALIGNMENT_STORAGE_KEY, alignment);
  } catch {
    // Local storage can be unavailable in private or restricted browser contexts.
  }
};

export const readEditorToolbarExpandedPreference = () => {
  try {
    return window.localStorage.getItem(EDITOR_TOOLBAR_EXPANDED_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
};

export const writeEditorToolbarExpandedPreference = (expanded: boolean) => {
  try {
    window.localStorage.setItem(EDITOR_TOOLBAR_EXPANDED_STORAGE_KEY, expanded ? "true" : "false");
  } catch {
    // Local storage can be unavailable in private or restricted browser contexts.
  }
};

export const readEditorPhonePreviewPreference = () => {
  try {
    return window.localStorage.getItem(EDITOR_PHONE_PREVIEW_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
};

export const writeEditorPhonePreviewPreference = (enabled: boolean) => {
  try {
    window.localStorage.setItem(EDITOR_PHONE_PREVIEW_STORAGE_KEY, enabled ? "true" : "false");
  } catch {
    // Local storage can be unavailable in private or restricted browser contexts.
  }
};

export const readEditorPhonePreviewFollowPreference = () => {
  try {
    return window.localStorage.getItem(EDITOR_PHONE_PREVIEW_FOLLOW_STORAGE_KEY) !== "false";
  } catch {
    return true;
  }
};

export const writeEditorPhonePreviewFollowPreference = (enabled: boolean) => {
  try {
    window.localStorage.setItem(EDITOR_PHONE_PREVIEW_FOLLOW_STORAGE_KEY, enabled ? "true" : "false");
  } catch {
    // Local storage can be unavailable in private or restricted browser contexts.
  }
};

export const readEditorHtmlPhonePreviewPreference = () => {
  try {
    return window.localStorage.getItem(EDITOR_HTML_PHONE_PREVIEW_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
};

export const writeEditorHtmlPhonePreviewPreference = (enabled: boolean) => {
  try {
    window.localStorage.setItem(EDITOR_HTML_PHONE_PREVIEW_STORAGE_KEY, enabled ? "true" : "false");
  } catch {
    // Local storage can be unavailable in private or restricted browser contexts.
  }
};

export const readMemoListDensityPreference = (): MemoListDensity => {
  try {
    const density = window.localStorage.getItem(MEMO_LIST_DENSITY_STORAGE_KEY);
    return density === "compact" ? "compact" : "preview";
  } catch {
    return "preview";
  }
};

export const writeMemoListDensityPreference = (density: MemoListDensity) => {
  try {
    window.localStorage.setItem(MEMO_LIST_DENSITY_STORAGE_KEY, density);
  } catch {
    // Local storage can be unavailable in private or restricted browser contexts.
  }
};

export const readCompactMemoDescriptionPreference = () => {
  try {
    return window.localStorage.getItem(COMPACT_MEMO_DESCRIPTION_STORAGE_KEY) !== "false";
  } catch {
    return true;
  }
};

export const writeCompactMemoDescriptionPreference = (show: boolean) => {
  try {
    window.localStorage.setItem(COMPACT_MEMO_DESCRIPTION_STORAGE_KEY, String(show));
  } catch {
    // The list can still apply the preference for the current session.
  }
};

export const clampMemoListWidth = (width: number) =>
  Math.min(MAX_MEMO_LIST_WIDTH_PX, Math.max(MIN_MEMO_LIST_WIDTH_PX, Math.round(width)));

export const getMaxMemoListWidthForViewport = (
  viewportWidth: number,
  notebookSidebarWidth: number,
) => Math.min(MAX_MEMO_LIST_WIDTH_PX, Math.max(0, viewportWidth - notebookSidebarWidth - MIN_EDITOR_WIDTH_PX));

/** Reserve the editor and a usable list on compact three-pane desktops.
 * Keep the saved preferences intact when the window temporarily gets smaller.
 */
export const getEditorPaneWidths = (viewportWidth: number, sidebarWidth: number, listWidth: number) => {
  const sidebar = Math.min(sidebarWidth, Math.max(0, viewportWidth - MIN_EDITOR_WIDTH_PX - 180));
  const maximum = getMaxMemoListWidthForViewport(viewportWidth, sidebar);
  const minimum = Math.min(MIN_MEMO_LIST_WIDTH_PX, maximum);
  return { sidebar, minimum, maximum, list: Math.min(maximum, Math.max(minimum, listWidth)) };
};

export const readMemoListWidthPreference = () => {
  try {
    const storedWidth = window.localStorage.getItem(MEMO_LIST_WIDTH_STORAGE_KEY);
    if (storedWidth === null) return DEFAULT_MEMO_LIST_WIDTH_PX;
    const width = Number(storedWidth);
    return Number.isFinite(width) ? clampMemoListWidth(width) : DEFAULT_MEMO_LIST_WIDTH_PX;
  } catch {
    return DEFAULT_MEMO_LIST_WIDTH_PX;
  }
};

export const writeMemoListWidthPreference = (width: number) => {
  try {
    window.localStorage.setItem(MEMO_LIST_WIDTH_STORAGE_KEY, String(clampMemoListWidth(width)));
  } catch {
    // Local storage can be unavailable in private or restricted browser contexts.
  }
};

export const readMemoSortPreference = (notebookId?: string | null, globalMode?: MemoSortMode): MemoSortMode => {
  try {
    if (notebookId) {
      const override = window.localStorage.getItem(`${MEMO_SORT_STORAGE_KEY}.${notebookId}`);
      if (MEMO_SORT_VALUES.includes(override as MemoSortMode)) return override as MemoSortMode;
    }
    if (globalMode) return globalMode;
    const sortMode = window.localStorage.getItem(MEMO_SORT_STORAGE_KEY);
    return MEMO_SORT_VALUES.includes(sortMode as MemoSortMode) ? (sortMode as MemoSortMode) : "updated-desc";
  } catch {
    return globalMode ?? "updated-desc";
  }
};

export const writeMemoSortPreference = (sortMode: MemoSortMode, notebookId?: string | null) => {
  try {
    window.localStorage.setItem(notebookId ? `${MEMO_SORT_STORAGE_KEY}.${notebookId}` : MEMO_SORT_STORAGE_KEY, sortMode);
  } catch {
    // Local storage can be unavailable in private or restricted browser contexts.
  }
};

export const readNotebookSortPreference = (): NotebookSortMode => {
  try {
    const sortMode = window.localStorage.getItem(NOTEBOOK_SORT_STORAGE_KEY);
    return NOTEBOOK_SORT_VALUES.includes(sortMode as NotebookSortMode) ? (sortMode as NotebookSortMode) : "name-asc";
  } catch {
    return "name-asc";
  }
};

export const writeNotebookSortPreference = (sortMode: NotebookSortMode) => {
  try {
    window.localStorage.setItem(NOTEBOOK_SORT_STORAGE_KEY, sortMode);
  } catch {
    // Local storage can be unavailable in private or restricted browser contexts.
  }
};

export const readNotebookTreeCollapsedIdsPreference = () => {
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(NOTEBOOK_TREE_COLLAPSED_IDS_STORAGE_KEY) ?? "[]");

    if (!Array.isArray(value)) {
      return new Set<string>();
    }

    return new Set(value.filter((notebookId): notebookId is string => typeof notebookId === "string" && notebookId.length > 0));
  } catch {
    return new Set<string>();
  }
};

export const writeNotebookTreeCollapsedIdsPreference = (notebookIds: Iterable<string>) => {
  try {
    window.localStorage.setItem(NOTEBOOK_TREE_COLLAPSED_IDS_STORAGE_KEY, JSON.stringify(Array.from(new Set(notebookIds))));
  } catch {
    // Local storage can be unavailable in private or restricted browser contexts.
  }
};

export const readNotebookSectionCollapsedPreference = () => {
  try {
    return window.localStorage.getItem(NOTEBOOK_SECTION_COLLAPSED_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
};

export const writeNotebookSectionCollapsedPreference = (collapsed: boolean) => {
  try {
    window.localStorage.setItem(NOTEBOOK_SECTION_COLLAPSED_STORAGE_KEY, collapsed ? "true" : "false");
  } catch {
    // Local storage can be unavailable in private or restricted browser contexts.
  }
};
