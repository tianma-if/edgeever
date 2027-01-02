import { compareMemoTitleOrder } from "@edgeever/shared/memo-title";
import type { MemoSummary, Notebook, NotebookUpdateInput } from "@edgeever/shared";
import { DEFAULT_MEMO_TITLE, getNotebookDescendantIds } from "@edgeever/shared";
import { getMobileNotebookSearchVisibleIds } from "@edgeever/shared/mobile-ui";
import type { MemoFilterMode, MemoSortMode } from "@edgeever/client";
import { buildNotebookTree, type NotebookNode, type NotebookNodeComparator } from "./utils";
import type { NotebookSortMode } from "./app-preferences";
import * as React from "react";
import type { TFunction } from "i18next";

export {
  DEFAULT_DESKTOP_FOCUS_WIDTH,
  DEFAULT_MEMO_LIST_WIDTH_PX,
  DEFAULT_NOTEBOOK_SIDEBAR_WIDTH_PX,
  DESKTOP_FOCUS_MODE_STORAGE_KEY,
  DESKTOP_FOCUS_WIDTH_STORAGE_KEY,
  DESKTOP_READING_PROTECTION_STORAGE_KEY,
  EDITOR_CONTENT_ALIGNMENT_STORAGE_KEY,
  EDITOR_LOCAL_SAVE_DELAY_MS,
  EDITOR_OUTLINE_COLLAPSED_STORAGE_KEY,
  EDITOR_PHONE_PREVIEW_FOLLOW_STORAGE_KEY,
  EDITOR_PHONE_PREVIEW_STORAGE_KEY,
  EDITOR_TOOLBAR_EXPANDED_STORAGE_KEY,
  EDITOR_TOOLBAR_VISIBLE_STORAGE_KEY,
  IMAGE_COMPRESSION_STORAGE_KEY,
  MAX_MEMO_LIST_WIDTH_PX,
  MAX_NOTEBOOK_SIDEBAR_WIDTH_PX,
  MEMO_LIST_DENSITY_STORAGE_KEY,
  MEMO_LIST_WIDTH_STORAGE_KEY,
  MEMO_SORT_STORAGE_KEY,
  MIN_EDITOR_WIDTH_PX,
  MIN_MEMO_LIST_WIDTH_PX,
  MIN_NOTEBOOK_SIDEBAR_WIDTH_PX,
  NOTEBOOK_SECTION_COLLAPSED_STORAGE_KEY,
  NOTEBOOK_SIDEBAR_COLLAPSED_STORAGE_KEY,
  NOTEBOOK_SIDEBAR_WIDTH_STORAGE_KEY,
  NOTEBOOK_SORT_STORAGE_KEY,
  NOTEBOOK_TREE_COLLAPSED_IDS_STORAGE_KEY,
  clampMemoListWidth,
  clampNotebookSidebarWidth,
  getEditorPaneWidths,
  getMaxMemoListWidthForViewport,
  getMemoFilterOptions,
  getMemoSortOptions,
  getNotebookSortOptions,
  normalizeDesktopFocusWidth,
  readCompactMemoDescriptionPreference,
  readDesktopFocusModePreference,
  readDesktopFocusWidthPreference,
  readDesktopReadingProtectionPreference,
  readEditorContentAlignmentPreference,
  readEditorOutlineCollapsedPreference,
  readEditorPhonePreviewFollowPreference,
  readEditorPhonePreviewPreference,
  readEditorToolbarExpandedPreference,
  readEditorToolbarVisiblePreference,
  readImageCompressionPreference,
  readMemoListDensityPreference,
  readMemoListWidthPreference,
  readMemoSortPreference,
  readNotebookSectionCollapsedPreference,
  readNotebookSidebarCollapsedPreference,
  readNotebookSidebarWidthPreference,
  readNotebookSortPreference,
  readNotebookTreeCollapsedIdsPreference,
  writeCompactMemoDescriptionPreference,
  writeDesktopFocusModePreference,
  writeDesktopFocusWidthPreference,
  writeDesktopReadingProtectionPreference,
  writeEditorContentAlignmentPreference,
  writeEditorOutlineCollapsedPreference,
  writeEditorPhonePreviewFollowPreference,
  writeEditorPhonePreviewPreference,
  writeEditorToolbarExpandedPreference,
  writeEditorToolbarVisiblePreference,
  writeImageCompressionPreference,
  writeMemoListDensityPreference,
  writeMemoListWidthPreference,
  writeMemoSortPreference,
  writeNotebookSectionCollapsedPreference,
  writeNotebookSidebarCollapsedPreference,
  writeNotebookSidebarWidthPreference,
  writeNotebookSortPreference,
  writeNotebookTreeCollapsedIdsPreference,
  type DesktopFocusWidth,
  type EditorContentAlignment,
  type MemoListDensity,
  type NotebookSortMode,
} from "./app-preferences";

export type Pane = "notebooks" | "memos" | "editor";
export type MemoView = "notebook" | "trash" | "shared";
export type { MemoFilterMode, MemoSortMode } from "@edgeever/client";
export type ShortcutAction =
  | "createMemo"
  | "createNotebook"
  | "focusSearch"
  | "focusGlobalSearch"
  | "focusReplace"
  | "openQuickSwitcher"
  | "openPreviousMemo"
  | "openNextMemo"
  | "openAiAssistant"
  | "saveAndSync"
  | "toggleReadingProtection"
  | "toggleReaderMode"
  | "toggleEditorMode"
  | "toggleOutline"
  | "toggleSidebar"
  | "toggleMenuBar"
  | "focusTitle"
  | "focusBody";
export type ShortcutBinding = {
  key: string;
  // Defaults and shortcuts saved before Control and Command were stored apart.
  // True means the platform primary modifier: Command on Apple, Control elsewhere.
  // A recorded shortcut also sets ctrl and meta, and those exact keys win.
  ctrlOrMeta: boolean;
  ctrl?: boolean;
  meta?: boolean;
  shift: boolean;
  alt: boolean;
};
export type ShortcutSettings = Record<ShortcutAction, ShortcutBinding>;
export type MobileBottomNavItem = "home" | "search" | "templates" | "settings";
export type MemoContextMenuState = { memo: MemoSummary; x: number; y: number };
export type MemoDocumentAction =
  | "share"
  | "export-markdown"
  | "export-html"
  | "export-pdf"
  | "share-image"
  | "save-as-template"
  | "copy-wechat";
export type MemoWeChatCopyResult = "editor" | "copied" | "error";
export type MemoDocumentActionRequest = {
  id: number;
  memoId: string;
  action: MemoDocumentAction;
  printWindow?: Window | null;
};
export type MemoSelectionContextMenuState = { x: number; y: number };
export type NotebookContextMenuState = { notebook: NotebookNode; x: number; y: number };
export type MemoDeleteConfirmation = { kind: "single" | "bulk"; memoIds: string[]; permanent: boolean };

export type NotebookNameDialogState =
  | { mode: "create"; parentId: string | null }
  | { mode: "rename"; notebook: Notebook };

export type AppNoticeDialogState = { title: string; description: string };

export const isTextEntryTarget = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  Boolean(target.closest("input, textarea, select, [contenteditable='true'], [role='textbox'], .ProseMirror"));

/** Whiteboards and diagrams use Ctrl/Cmd for their own copy, paste and multi-select. */
export const isCanvasTarget = (target: EventTarget | null) =>
  target instanceof Element &&
  Boolean(target.closest(".edgeever-whiteboard-canvas, .edgeever-diagram-canvas"));

export const getSearchShortcutScope = (selectedMemoId: string | null): "note" | "memo-list" =>
  selectedMemoId ? "note" : "memo-list";

export const getCreateMemoNotebookId = (
  selectedNotebookId: string | null,
  notebooks: ReadonlyArray<Pick<Notebook, "id">>,
  defaultNotebookId: string | null,
) => selectedNotebookId
  ? notebooks.some((notebook) => notebook.id === selectedNotebookId) ? selectedNotebookId : null
  : defaultNotebookId;

export const getNotebookAncestorIds = (nodes: NotebookNode[], targetNotebookId: string) => {
  const walk = (items: NotebookNode[], ancestors: string[]): string[] | null => {
    for (const node of items) {
      if (node.id === targetNotebookId) {
        return node.children.length > 0 ? [...ancestors, node.id] : ancestors;
      }

      const result = walk(node.children, [...ancestors, node.id]);

      if (result) {
        return result;
      }
    }

    return null;
  };

  return walk(nodes, []) ?? [];
};

export const getExpandableNotebookIds = (nodes: NotebookNode[]) => {
  const ids: string[] = [];
  const walk = (items: NotebookNode[]) => {
    for (const node of items) {
      if (node.children.length > 0) {
        ids.push(node.id);
        walk(node.children);
      }
    }
  };

  walk(nodes);
  return ids;
};

export const filterNotebookTree = (nodes: NotebookNode[], search: string): NotebookNode[] => {
  if (!search.trim()) {
    return nodes;
  }

  const notebooks: Notebook[] = [];
  const collectNotebooks = (items: NotebookNode[]) => {
    for (const node of items) {
      notebooks.push(node);
      collectNotebooks(node.children);
    }
  };
  collectNotebooks(nodes);
  const visibleIds = getMobileNotebookSearchVisibleIds(notebooks, search);

  const walk = (items: NotebookNode[]): NotebookNode[] => {
    return items
      .filter((node) => visibleIds.has(node.id))
      .map((node) => ({ ...node, children: walk(node.children) }));
  };

  return walk(nodes);
};

export { buildNotebookTree, type NotebookNode };
export { DEFAULT_MEMO_TITLE };

export const SHORTCUT_SETTINGS_STORAGE_KEY = "edgeever.shortcutSettings";
export const MEMO_DRAG_MIME = "application/x-edgeever-memos";
export const NOTEBOOK_DRAG_MIME = "application/x-edgeever-notebook";

export const getShortcutActionOptions = (
  t: TFunction,
  options?: { includeMenuBar?: boolean },
): Array<{ value: ShortcutAction; label: string }> => {
  const items: Array<{ value: ShortcutAction; label: string }> = [
    { value: "createMemo", label: t("shortcuts.actions.createMemo.label") },
    { value: "createNotebook", label: t("shortcuts.actions.createNotebook.label") },
    { value: "focusSearch", label: t("shortcuts.actions.focusSearch.label") },
    { value: "focusGlobalSearch", label: t("shortcuts.actions.focusGlobalSearch.label") },
    { value: "focusReplace", label: t("shortcuts.actions.focusReplace.label") },
    { value: "openQuickSwitcher", label: t("shortcuts.actions.openQuickSwitcher.label") },
    { value: "openPreviousMemo", label: t("shortcuts.actions.openPreviousMemo.label") },
    { value: "openNextMemo", label: t("shortcuts.actions.openNextMemo.label") },
    { value: "openAiAssistant", label: t("shortcuts.actions.openAiAssistant.label") },
    { value: "saveAndSync", label: t("shortcuts.actions.saveAndSync.label") },
    { value: "toggleReadingProtection", label: t("shortcuts.actions.toggleReadingProtection.label") },
    { value: "toggleReaderMode", label: t("editor.readerMode") },
    { value: "toggleEditorMode", label: t("shortcuts.actions.toggleEditorMode.label") },
    { value: "toggleOutline", label: t("shortcuts.actions.toggleOutline.label") },
    { value: "toggleSidebar", label: t("shortcuts.actions.toggleSidebar.label") },
    { value: "toggleMenuBar", label: t("shortcuts.actions.toggleMenuBar.label") },
    { value: "focusTitle", label: t("shortcuts.actions.focusTitle.label") },
    { value: "focusBody", label: t("shortcuts.actions.focusBody.label") },
  ];
  return options?.includeMenuBar === false ? items.filter((item) => item.value !== "toggleMenuBar") : items;
};

export const DEFAULT_SHORTCUT_SETTINGS: ShortcutSettings = {
  createMemo: { key: "n", ctrlOrMeta: true, shift: false, alt: false },
  createNotebook: { key: "n", ctrlOrMeta: true, shift: true, alt: false },
  focusSearch: { key: "f", ctrlOrMeta: true, shift: false, alt: false },
  focusGlobalSearch: { key: "f", ctrlOrMeta: true, shift: true, alt: false },
  focusReplace: { key: "h", ctrlOrMeta: true, shift: false, alt: false },
  openQuickSwitcher: { key: "o", ctrlOrMeta: true, shift: false, alt: false },
  openPreviousMemo: { key: "[", ctrlOrMeta: true, shift: false, alt: false },
  openNextMemo: { key: "]", ctrlOrMeta: true, shift: false, alt: false },
  openAiAssistant: { key: "j", ctrlOrMeta: true, shift: false, alt: false },
  saveAndSync: { key: "s", ctrlOrMeta: true, shift: false, alt: false },
  toggleReadingProtection: { key: "e", ctrlOrMeta: true, shift: false, alt: false },
  toggleReaderMode: { key: "e", ctrlOrMeta: true, shift: true, alt: false },
  toggleEditorMode: { key: "/", ctrlOrMeta: true, shift: false, alt: false },
  toggleOutline: { key: "1", ctrlOrMeta: true, shift: true, alt: false },
  toggleSidebar: { key: "\\", ctrlOrMeta: true, shift: false, alt: false },
  toggleMenuBar: { key: "0", ctrlOrMeta: false, ctrl: false, meta: false, shift: false, alt: true },
  focusTitle: { key: "t", ctrlOrMeta: true, shift: false, alt: true },
  focusBody: { key: "b", ctrlOrMeta: true, shift: false, alt: true },
};

// Linux desktops and ChromeOS open a terminal with Ctrl+Alt+T, so the title
// shortcut adds Shift there. Other platforms keep Primary+Alt+T.
const LINUX_FOCUS_TITLE_SHORTCUT: ShortcutBinding = { key: "t", ctrlOrMeta: true, shift: true, alt: true };

export const getDefaultShortcutSettings = (platform = readShortcutPlatform()): ShortcutSettings =>
  /linux|cros/i.test(platform) && !/android/i.test(platform)
    ? { ...DEFAULT_SHORTCUT_SETTINGS, focusTitle: LINUX_FOCUS_TITLE_SHORTCUT }
    : DEFAULT_SHORTCUT_SETTINGS;

const LEGACY_READING_PROTECTION_SHORTCUT: ShortcutBinding = {
  key: "l",
  ctrlOrMeta: true,
  shift: true,
  alt: false,
};

const SHORTCUT_ALIASES: Partial<Record<ShortcutAction, ShortcutBinding[]>> = {
  focusReplace: [{ key: "h", ctrlOrMeta: true, shift: true, alt: false }],
};

const SHORTCUT_ACTION_VALUES: ShortcutAction[] = [
  "createMemo",
  "createNotebook",
  "focusSearch",
  "focusGlobalSearch",
  "focusReplace",
  "openQuickSwitcher",
  "openPreviousMemo",
  "openNextMemo",
  "openAiAssistant",
  "saveAndSync",
  "toggleReadingProtection",
  "toggleEditorMode",
  "toggleOutline",
  "toggleSidebar",
  "toggleMenuBar",
  "focusTitle",
  "focusBody",
  // Preserve existing custom bindings if they already use the new default.
  "toggleReaderMode",
];

export const isDefaultMemoTitle = (title: string | null | undefined) => title?.trim() === DEFAULT_MEMO_TITLE;

export const getEditableMemoTitle = (title: string | null | undefined) =>
  isDefaultMemoTitle(title) ? "" : title?.trim() || "";

export const getMemoTitle = (title: string | null | undefined) => title?.trim() || DEFAULT_MEMO_TITLE;

export const EDITOR_HEADING_LEVELS = [1, 2, 3, 4, 5, 6] as const;
export type EditorHeadingLevel = (typeof EDITOR_HEADING_LEVELS)[number];

export const headingBlockValue = (level: EditorHeadingLevel) => `heading-${level}` as const;

export const parseHeadingBlockValue = (value: string): EditorHeadingLevel | null => {
  const match = /^heading-([1-6])$/.exec(value);
  return match ? Number(match[1]) as EditorHeadingLevel : null;
};

export const getActiveBlockValue = (editor: any): string => {
  if (!editor || editor.isDestroyed || !editor.extensionManager) {
    return "paragraph";
  }

  try {
    for (const level of EDITOR_HEADING_LEVELS) {
      if (editor.isActive("heading", { level })) {
        return headingBlockValue(level);
      }
    }
  } catch {
    return "paragraph";
  }
  return "paragraph";
};

export const normalizeShortcutKey = (key: string) => {
  if (key === " ") {
    return "space";
  }

  return key.toLowerCase();
};

const readShortcutPlatform = () => {
  if (typeof window !== "undefined" && window.navigator?.platform) return window.navigator.platform;
  if (typeof navigator !== "undefined" && navigator.platform) return navigator.platform;
  return "";
};

export const isAppleShortcutPlatform = (platform = readShortcutPlatform()) =>
  /mac|iphone|ipad|ipod/i.test(platform);

// Recorded ctrl/meta describe the keys the user pressed. Older ctrlOrMeta
// bindings follow the modifier the settings screen drew for this platform.
export const resolvedShortcutModifiers = (
  binding: Pick<ShortcutBinding, "ctrlOrMeta" | "ctrl" | "meta">,
  platform = readShortcutPlatform(),
) => {
  if (typeof binding.ctrl === "boolean" || typeof binding.meta === "boolean") {
    return { ctrl: binding.ctrl === true, meta: binding.meta === true };
  }

  if (binding.ctrlOrMeta && isAppleShortcutPlatform(platform)) {
    return { ctrl: false, meta: true };
  }

  if (binding.ctrlOrMeta) {
    return { ctrl: true, meta: false };
  }

  return { ctrl: false, meta: false };
};

export const isPrimaryModifierPressed = (
  event: { ctrlKey?: boolean; metaKey?: boolean },
  platform = readShortcutPlatform(),
) => {
  const ctrl = event.ctrlKey === true;
  const meta = event.metaKey === true;
  return isAppleShortcutPlatform(platform) ? meta && !ctrl : ctrl && !meta;
};

const isShortcutBinding = (value: unknown): value is ShortcutBinding => {
  if (!value || typeof value !== "object") return false;
  const binding = value as ShortcutBinding;
  const splitModifiers = typeof binding.ctrl === "boolean" && typeof binding.meta === "boolean";
  return (
    typeof binding.key === "string" &&
    binding.key.trim().length > 0 &&
    (typeof binding.ctrlOrMeta === "boolean" || splitModifiers) &&
    typeof binding.shift === "boolean" &&
    typeof binding.alt === "boolean"
  );
};

export const readShortcutSettingsPreference = (): ShortcutSettings => {
  const defaults = getDefaultShortcutSettings();
  try {
    const rawValue = window.localStorage.getItem(SHORTCUT_SETTINGS_STORAGE_KEY);
    if (!rawValue) {
      return defaults;
    }

    const parsedValue = JSON.parse(rawValue) as Partial<ShortcutSettings>;
    return SHORTCUT_ACTION_VALUES.reduce<ShortcutSettings>((settings, action) => {
      const storedBinding = parsedValue[action];
      const normalizedBinding = isShortcutBinding(storedBinding)
        ? {
            ...storedBinding,
            key: normalizeShortcutKey(storedBinding.key),
            ctrlOrMeta: typeof storedBinding.ctrlOrMeta === "boolean" ? storedBinding.ctrlOrMeta : false,
          }
        : defaults[action];
      const binding = action === "toggleReadingProtection"
        && shortcutBindingsEqual(normalizedBinding, LEGACY_READING_PROTECTION_SHORTCUT)
          ? defaults.toggleReadingProtection
          : normalizedBinding;

      return { ...settings, [action]: binding };
    }, { ...defaults });
  } catch {
    return defaults;
  }
};

export const writeShortcutSettingsPreference = (settings: ShortcutSettings) => {
  try {
    window.localStorage.setItem(SHORTCUT_SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Local storage can be unavailable in private or restricted browser contexts.
  }
};

export const formatShortcutBinding = (binding: ShortcutBinding, platform = readShortcutPlatform()) => {
  const apple = isAppleShortcutPlatform(platform);
  const modifiers = resolvedShortcutModifiers(binding, platform);
  const parts = [
    modifiers.ctrl ? (apple ? "⌃" : "Ctrl") : null,
    modifiers.meta ? (apple ? "⌘" : "Meta") : null,
    binding.alt ? (apple ? "⌥" : "Alt") : null,
    binding.shift ? (apple ? "⇧" : "Shift") : null,
    binding.key === "space" ? "Space" : binding.key.length === 1 ? binding.key.toUpperCase() : binding.key,
  ].filter(Boolean);

  return parts.join(apple ? "" : " + ");
};

type ShortcutKeyEvent = {
  key: string;
  code?: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
};

export const shortcutBindingFromKeyboardEvent = (
  event: ShortcutKeyEvent,
  platform = readShortcutPlatform(),
): ShortcutBinding | null => {
  const digitKey = typeof event.code === "string" ? /^Digit([0-9])$/.exec(event.code)?.[1] : undefined;
  // On Apple keyboards Option rewrites the key value (⌘⌥T reports "†"), so
  // read the physical letter there, as the shortcut recorder does. Elsewhere
  // Ctrl+Alt is AltGr and must keep typing its character.
  const optionLetterKey = event.altKey && isAppleShortcutPlatform(platform) && !/^[a-z]$/i.test(event.key) && typeof event.code === "string"
    ? /^Key([A-Z])$/.exec(event.code)?.[1]?.toLowerCase()
    : undefined;
  const key = digitKey ?? optionLetterKey ?? normalizeShortcutKey(event.key);

  if (["control", "meta", "shift", "alt", "escape"].includes(key)) {
    return null;
  }

  if (!event.ctrlKey && !event.metaKey && !event.altKey) {
    return null;
  }

  return {
    key,
    ctrlOrMeta: isPrimaryModifierPressed(event, platform),
    ctrl: event.ctrlKey,
    meta: event.metaKey,
    shift: event.shiftKey,
    alt: event.altKey,
  };
};

export const shortcutBindingsEqual = (
  first: ShortcutBinding,
  second: ShortcutBinding,
  platform = readShortcutPlatform(),
) => {
  const firstModifiers = resolvedShortcutModifiers(first, platform);
  const secondModifiers = resolvedShortcutModifiers(second, platform);
  return first.key === second.key &&
    firstModifiers.ctrl === secondModifiers.ctrl &&
    firstModifiers.meta === secondModifiers.meta &&
    first.shift === second.shift &&
    first.alt === second.alt;
};

// The sidebar shortcut only acts when the sidebar can be seen: Focus Mode hides
// it, so toggling there would change a persisted state without any feedback.
export const canToggleNotebookSidebar = ({ isDesktop, focusModeActive }: {
  isDesktop: boolean;
  focusModeActive: boolean;
}) => isDesktop && !focusModeActive;

export const getShortcutActionForEvent = (
  event: ShortcutKeyEvent,
  settings: ShortcutSettings,
  platform = readShortcutPlatform(),
  options?: { includeMenuBar?: boolean },
): ShortcutAction | null => {
  const eventBinding = shortcutBindingFromKeyboardEvent(event, platform);

  if (!eventBinding) {
    return null;
  }

  return SHORTCUT_ACTION_VALUES.find((action) =>
    (action !== "toggleMenuBar" || options?.includeMenuBar === true) && (
      shortcutBindingsEqual(settings[action], eventBinding, platform) ||
      (SHORTCUT_ALIASES[action] ?? []).some((binding) => shortcutBindingsEqual(binding, eventBinding, platform))
    )
  ) ?? null;
};

export const compareDateDesc = (first: string, second: string) => {
  const firstTime = Date.parse(first);
  const secondTime = Date.parse(second);

  if (Number.isNaN(firstTime) && Number.isNaN(secondTime)) {
    return 0;
  }

  if (Number.isNaN(firstTime)) {
    return 1;
  }

  if (Number.isNaN(secondTime)) {
    return -1;
  }

  return secondTime - firstTime;
};

const compareNotebookNameAsc = (first: Notebook, second: Notebook) =>
  first.name.localeCompare(second.name, "zh-CN", { numeric: true, sensitivity: "base" });

const compareNotebookUpdatedDesc = (first: Notebook, second: Notebook) => {
  const dateCompare = compareDateDesc(first.lastMemoUpdatedAt ?? first.updatedAt, second.lastMemoUpdatedAt ?? second.updatedAt);
  return dateCompare !== 0 ? dateCompare : compareNotebookNameAsc(first, second);
};

export const getNotebookSortComparator = (sortMode: NotebookSortMode): NotebookNodeComparator => {
  if (sortMode === "custom") {
    return (first, second) => first.sortOrder - second.sortOrder || compareNotebookNameAsc(first, second);
  }

  if (sortMode === "memo-count-desc") {
    return (first, second) => second.memoCount - first.memoCount || compareNotebookNameAsc(first, second);
  }

  if (sortMode === "updated-desc") {
    return compareNotebookUpdatedDesc;
  }

  return compareNotebookNameAsc;
};

export const sortMemos = (memos: MemoSummary[], sortMode: MemoSortMode, prioritizePinned = true) =>
  [...memos].sort((first, second) => {
    if (prioritizePinned && first.isPinned !== second.isPinned) {
      return first.isPinned ? -1 : 1;
    }

    if (sortMode === "title-asc" || sortMode === "title-desc") {
      return compareMemoTitleOrder(first, second, sortMode);
    }

    if (sortMode === "created-desc") {
      return compareDateDesc(first.createdAt, second.createdAt);
    }

    if (sortMode === "created-asc") {
      return compareDateDesc(second.createdAt, first.createdAt);
    }

    if (sortMode === "updated-asc") {
      return compareDateDesc(second.updatedAt, first.updatedAt);
    }

    return compareDateDesc(first.updatedAt, second.updatedAt);
  });

export const filterMemos = (memos: MemoSummary[], filterMode: MemoFilterMode) => {
  if (filterMode === "tagged") {
    return memos.filter((memo) => memo.tags.length > 0);
  }

  if (filterMode === "untagged") {
    return memos.filter((memo) => memo.tags.length === 0);
  }

  if (filterMode === "pinned") {
    return memos.filter((memo) => memo.isPinned);
  }

  return memos;
};

export type NotebookMoveOption = { id: string; name: string; selectLabel: string; slug: string | null; depth: number };

export const getNotebookMoveOptions = (notebooks: Notebook[]) => {
  const options: NotebookMoveOption[] = [];
  const walk = (nodes: NotebookNode[], depth: number) => {
    for (const node of nodes) {
      options.push({
        id: node.id,
        name: node.name,
        selectLabel: `${"\u00A0\u00A0".repeat(depth)}${depth > 0 ? "└ " : ""}${node.name}`,
        slug: node.slug,
        depth,
      });
      walk(node.children, depth + 1);
    }
  };

  walk(buildNotebookTree(notebooks), 0);
  return options;
};

export const resolveSelectionMoveTargetNotebookId = (
  currentTargetId: string,
  optionIds: string[],
  selectedNotebookId?: string | null
) => {
  if (optionIds.includes(currentTargetId)) {
    return currentTargetId;
  }

  if (selectedNotebookId && optionIds.includes(selectedNotebookId)) {
    return selectedNotebookId;
  }

  return optionIds[0] ?? "";
};

export const getMemoIdsNeedingMove = (
  memos: Array<{ id: string; notebookId: string }>,
  memoIds: string[],
  targetNotebookId: string
) => {
  if (!targetNotebookId) {
    return [];
  }

  const memoNotebookMap = new Map(memos.map((memo) => [memo.id, memo.notebookId]));
  return Array.from(new Set(memoIds.filter(Boolean))).filter((memoId) => memoNotebookMap.get(memoId) !== targetNotebookId);
};

export const hasMemoDragData = (dataTransfer: DataTransfer) => Array.from(dataTransfer.types).includes(MEMO_DRAG_MIME);
export const hasNotebookDragData = (dataTransfer: DataTransfer) => Array.from(dataTransfer.types).includes(NOTEBOOK_DRAG_MIME);
export const hasEdgeEverDragData = (dataTransfer: DataTransfer) => hasMemoDragData(dataTransfer) || hasNotebookDragData(dataTransfer);

export const getMemoDragIds = (dataTransfer: DataTransfer) => {
  if (!hasMemoDragData(dataTransfer)) {
    return [];
  }

  try {
    const parsed = JSON.parse(dataTransfer.getData(MEMO_DRAG_MIME)) as unknown;

    if (!Array.isArray(parsed)) {
      return [];
    }

    return parsed.filter((value): value is string => typeof value === "string" && Boolean(value.trim()));
  } catch {
    return [];
  }
};

export type NotebookDropPosition = "before" | "inside" | "after";

export const getNotebookDropPosition = (event: React.DragEvent<HTMLElement> | DragEvent): NotebookDropPosition => {
  const currentTarget = event.currentTarget as HTMLElement;
  const rect = currentTarget.getBoundingClientRect();
  const offset = event.clientY - rect.top;

  if (offset < rect.height * 0.28) {
    return "before";
  }

  if (offset > rect.height * 0.72) {
    return "after";
  }

  return "inside";
};

export const getNotebookDropSortOrder = (
  notebooks: Notebook[],
  target: Notebook,
  position: Exclude<NotebookDropPosition, "inside">
) => {
  const siblings = notebooks
    .filter((notebook) => notebook.parentId === target.parentId)
    .sort((left, right) => left.sortOrder - right.sortOrder || left.name.localeCompare(right.name));
  const targetIndex = siblings.findIndex((notebook) => notebook.id === target.id);
  const insertionIndex = targetIndex < 0 ? siblings.length : position === "before" ? targetIndex : targetIndex + 1;
  const previous = siblings[insertionIndex - 1];
  const next = siblings[insertionIndex];

  if (!previous && !next) {
    return target.sortOrder + (position === "before" ? -1000 : 1000);
  }

  if (!previous) {
    return next.sortOrder - 1000;
  }

  if (!next) {
    return previous.sortOrder + 1000;
  }

  return Math.floor((previous.sortOrder + next.sortOrder) / 2);
};

export type NotebookMoveUpdate = {
  notebookId: string;
  payload: NotebookUpdateInput;
};

export const planNotebookMoveUpdates = (
  notebooks: Notebook[],
  notebookId: string,
  targetNotebookId: string,
  position: NotebookDropPosition,
  fromSortMode: NotebookSortMode = "custom",
): NotebookMoveUpdate[] => {
  if (notebookId === targetNotebookId) {
    return [];
  }

  const moved = notebooks.find((notebook) => notebook.id === notebookId);
  const target = notebooks.find((notebook) => notebook.id === targetNotebookId);
  if (!moved || !target) {
    return [];
  }

  if (getNotebookDescendantIds(notebooks, notebookId).includes(targetNotebookId)) {
    return [];
  }

  const nextParentId = position === "inside" ? target.id : target.parentId;
  if (fromSortMode === "custom") {
    return [{
      notebookId,
      payload: {
        parentId: nextParentId,
        sortOrder: position === "inside" ? Date.now() : getNotebookDropSortOrder(notebooks, target, position),
      },
    }];
  }

  const notebookById = new Map(notebooks.map((notebook) => [notebook.id, notebook]));
  const tree = buildNotebookTree(notebooks, getNotebookSortComparator(fromSortMode));
  const groups: Array<{ parentId: string | null; children: NotebookNode[] }> = [
    { parentId: null, children: tree },
  ];
  const collectGroups = (nodes: NotebookNode[]) => {
    for (const node of nodes) {
      groups.push({ parentId: node.id, children: node.children });
      collectGroups(node.children);
    }
  };
  collectGroups(tree);

  const updates: NotebookMoveUpdate[] = [];
  for (const group of groups) {
    const orderedIds = group.children.map((item) => item.id).filter((id) => id !== notebookId);
    if (group.parentId === nextParentId) {
      if (position === "inside") {
        orderedIds.push(notebookId);
      } else {
        const targetIndex = orderedIds.indexOf(targetNotebookId);
        const insertIndex = targetIndex < 0 ? orderedIds.length : position === "before" ? targetIndex : targetIndex + 1;
        orderedIds.splice(insertIndex, 0, notebookId);
      }
    }

    for (let index = 0; index < orderedIds.length; index += 1) {
      const id = orderedIds[index];
      const nextSortOrder = (index + 1) * 1000;
      if (id === notebookId) {
        updates.push({
          notebookId: id,
          payload: { parentId: nextParentId, sortOrder: nextSortOrder },
        });
        continue;
      }
      const existing = notebookById.get(id);
      if (existing && existing.sortOrder !== nextSortOrder) {
        updates.push({
          notebookId: id,
          payload: { sortOrder: nextSortOrder },
        });
      }
    }
  }

  return updates;
};

export const focusNotebookTreeButton = (
  currentButton: HTMLButtonElement,
  direction: "next" | "previous" | "first" | "last"
) => {
  const tree = currentButton.closest<HTMLElement>("[data-notebook-tree]");

  if (!tree) {
    return;
  }

  const buttons = Array.from(tree.querySelectorAll<HTMLButtonElement>("[data-notebook-tree-button]")).filter(
    (button) => !button.disabled
  );
  const currentIndex = buttons.indexOf(currentButton);

  if (currentIndex < 0 || buttons.length === 0) {
    return;
  }

  const nextIndex =
    direction === "first"
      ? 0
      : direction === "last"
        ? buttons.length - 1
        : direction === "next"
          ? Math.min(currentIndex + 1, buttons.length - 1)
          : Math.max(currentIndex - 1, 0);
  const nextButton = buttons[nextIndex];

  if (!nextButton || nextButton === currentButton) {
    return;
  }

  nextButton.focus({ preventScroll: true });
  nextButton.scrollIntoView({ block: "nearest" });
};

export const notebookTreeContainsId = (nodes: NotebookNode[], targetNotebookId: string): boolean => {
  for (const node of nodes) {
    if (node.id === targetNotebookId || notebookTreeContainsId(node.children, targetNotebookId)) {
      return true;
    }
  }

  return false;
};

export const setMemoDragPreview = (dataTransfer: DataTransfer, label: string) => {
  const dragImage = document.createElement("div");

  dragImage.innerHTML = `
    <svg style="width: 15px; height: 15px; color: var(--brand-green); flex-shrink: 0;" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24">
      <path stroke-linecap="round" stroke-linejoin="round" d="M19.5 14.25v-2.625a3.375 3.375 0 00-3.375-3.375h-1.5A1.125 1.125 0 0113.5 7.125v-1.5a3.375 3.375 0 00-3.375-3.375H8.25m0 12.75h7.5m-7.5 3H12M10.5 2.25H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 00-9-9z"></path>
    </svg>
    <span style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600;"></span>
  `;

  dragImage.querySelector("span")!.textContent = label;

  Object.assign(dragImage.style, {
    position: "fixed",
    top: "-9999px",
    left: "-9999px",
    display: "flex",
    alignItems: "center",
    gap: "8px",
    maxWidth: "240px",
    border: "1px solid rgba(98, 127, 88, 0.28)",
    borderRadius: "8px",
    background: "rgba(244, 248, 243, 0.9)",
    backdropFilter: "blur(10px)",
    webkitBackdropFilter: "blur(10px)",
    boxShadow: "0 12px 24px -4px rgba(98, 127, 88, 0.15), 0 4px 12px -2px rgba(15, 23, 42, 0.05)",
    color: "#2c3b28",
    font: "13px system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
    padding: "8px 12px",
    pointerEvents: "none",
    zIndex: "9999",
  });

  document.body.appendChild(dragImage);
  dataTransfer.setDragImage(dragImage, 16, 18);
  window.setTimeout(() => dragImage.remove(), 0);
};
