import { useCallback, useEffect, useState } from "react";
import {
  DEFAULT_MEMO_LIST_WIDTH_PX,
  DEFAULT_NOTEBOOK_SIDEBAR_WIDTH_PX,
  clampMemoListWidth,
  clampNotebookSidebarWidth,
  readDesktopFocusModePreference,
  readDesktopFocusWidthPreference,
  readImageCompressionPreference,
  readMemoListWidthPreference,
  readNotebookSidebarCollapsedPreference,
  readNotebookSidebarWidthPreference,
  readShortcutSettingsPreference,
  writeDesktopFocusModePreference,
  writeDesktopFocusWidthPreference,
  writeImageCompressionPreference,
  writeMemoListWidthPreference,
  writeNotebookSidebarCollapsedPreference,
  writeNotebookSidebarWidthPreference,
  writeShortcutSettingsPreference,
  type DesktopFocusWidth,
  type ShortcutSettings,
} from "@/lib/app-helpers";
import { defaultSidebar, parsePreferences, sidebarStorageKey, type SidebarPreference } from "@/lib/sidebar-preference";

const readSidebar = (key: string): SidebarPreference => {
  try {
    const stored = localStorage.getItem(key);
    if (!stored) return defaultSidebar;
    const value = JSON.parse(stored);
    return parsePreferences(value);
  } catch (error) {
    console.warn("Could not read sidebar preferences", error);
  }
  // As with other workspace preferences, restricted storage must not block startup.
  return defaultSidebar;
};

export const useWorkspacePreferences = (scope: string) => {
  const key = sidebarStorageKey(scope);
  const [saved, setSaved] = useState(() => ({ key, sidebar: readSidebar(key) }));
  if (saved.key !== key) setSaved({ key, sidebar: readSidebar(key) });
  const sidebar = saved.sidebar;
  const updateSidebar = (next: SidebarPreference) => {
    try {
      if (next === defaultSidebar) localStorage.removeItem(key);
      else localStorage.setItem(key, JSON.stringify(next));
    } catch (error) {
      // Keep the current workspace usable when browser storage is restricted.
      console.warn("Could not save sidebar preferences", error);
    }
    setSaved({ key, sidebar: next });
  };

  const [imageCompressionEnabled, setImageCompressionEnabled] = useState(readImageCompressionPreference);
  const [desktopFocusMode, setDesktopFocusModeState] = useState(readDesktopFocusModePreference);
  const [desktopFocusWidth, setDesktopFocusWidthState] = useState(readDesktopFocusWidthPreference);
  const [notebookSidebarCollapsed, setNotebookSidebarCollapsedState] = useState(readNotebookSidebarCollapsedPreference);
  const [notebookSidebarWidth, setNotebookSidebarWidthState] = useState(readNotebookSidebarWidthPreference);
  const [shortcutSettings, setShortcutSettings] = useState<ShortcutSettings>(readShortcutSettingsPreference);
  const [memoListWidth, setMemoListWidthState] = useState(readMemoListWidthPreference);

  useEffect(() => writeImageCompressionPreference(imageCompressionEnabled), [imageCompressionEnabled]);
  useEffect(() => writeShortcutSettingsPreference(shortcutSettings), [shortcutSettings]);
  useEffect(() => {
    if (typeof window === "undefined") return;
    void window.edgeeverDesktop?.setMenuBar?.({ toggleShortcut: shortcutSettings.toggleMenuBar }).catch(() => {});
  }, [shortcutSettings.toggleMenuBar]);

  const setDesktopFocusMode = useCallback((enabled: boolean) => {
    setDesktopFocusModeState(enabled);
    writeDesktopFocusModePreference(enabled);
  }, []);

  const setDesktopFocusWidth = useCallback((width: DesktopFocusWidth) => {
    setDesktopFocusWidthState(width);
    writeDesktopFocusWidthPreference(width);
  }, []);

  const setNotebookSidebarCollapsed = useCallback((collapsed: boolean) => {
    setNotebookSidebarCollapsedState(collapsed);
    writeNotebookSidebarCollapsedPreference(collapsed);
  }, []);

  const setMemoListWidth = useCallback((width: number) => {
    const nextWidth = clampMemoListWidth(width);
    setMemoListWidthState(nextWidth);
    writeMemoListWidthPreference(nextWidth);
  }, []);

  const setNotebookSidebarWidth = useCallback((width: number) => {
    const nextWidth = clampNotebookSidebarWidth(width);
    setNotebookSidebarWidthState(nextWidth);
    writeNotebookSidebarWidthPreference(nextWidth);
  }, []);

  const resetMemoListWidth = useCallback(() => {
    setMemoListWidth(DEFAULT_MEMO_LIST_WIDTH_PX);
  }, [setMemoListWidth]);

  const resetNotebookSidebarWidth = useCallback(() => {
    setNotebookSidebarWidth(DEFAULT_NOTEBOOK_SIDEBAR_WIDTH_PX);
  }, [setNotebookSidebarWidth]);

  return {
    sidebarStorageKey: key,
    sidebar,
    updateSidebar,
    desktopFocusMode,
    desktopFocusWidth,
    imageCompressionEnabled,
    memoListWidth,
    notebookSidebarCollapsed,
    notebookSidebarWidth,
    resetMemoListWidth,
    resetNotebookSidebarWidth,
    setDesktopFocusMode,
    setDesktopFocusWidth,
    setNotebookSidebarCollapsed,
    setImageCompressionEnabled,
    setMemoListWidth,
    setNotebookSidebarWidth,
    setShortcutSettings,
    shortcutSettings,
  };
};
