import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Notebook } from "@edgeever/shared";
import { getMobileNotebookSearchVisibleIds } from "@edgeever/shared/mobile-ui";
import { Animated, ScrollView, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  ActivityIndicator,
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  FileText,
  Folder,
  Plus,
  Search,
  Sliders,
  X,
} from "../components/icons";
import { Pressable, Text, TextInput } from "./LocalizedText";
import { NotebookAppearanceBadge } from "./NotebookAppearanceBadge";
import { useMobileLocale } from "../lib/mobile-locale";
import {
  ALL_NOTES_DIRECTORY_ID,
  buildNotebookDirectoryIndex,
  folderContainsNotebook,
  getDirectoryBreadcrumbs,
  getDirectoryChildren,
  getDirectoryParentIdUp,
  getNotebookAncestorPathLabel,
  getNotebookDirectChildCount,
  resolveInitialDirectoryParentId,
  shouldCloseDrawerOnSwipeEnd,
} from "../lib/mobile-notebook-directory";
import { resolveMobileNotebookPresentation } from "../lib/mobile-notebook-appearance";
import { useMobileTheme } from "../lib/mobile-theme";
import { NotebookAppearanceSelector, type NotebookAppearanceDraft } from "../screens/WorkspacePickers";
import { flattenNotebooks, filterNotebookOptionsById } from "../screens/workspace-utils";
import { styles } from "../screens/workspace-styles";

export const NotebookDirectoryDrawer = ({
  activeNotebookId,
  drawerWidth,
  includeAllNotes = true,
  isOpen,
  notebooks,
  onCancelDrag,
  onClose,
  onCreate,
  onRegisterBackHandler,
  onSelect,
  onUpdateAppearance,
  translateX,
  visible,
}: {
  activeNotebookId: string;
  drawerWidth: number;
  includeAllNotes?: boolean;
  isOpen: boolean;
  notebooks: Notebook[];
  onCancelDrag?: () => void;
  onClose: () => void;
  onCreate?: (
    name: string,
    parentId: string | null,
    appearance?: NotebookAppearanceDraft,
  ) => Promise<string>;
  onRegisterBackHandler?: (handler: (() => boolean) | null) => void;
  onSelect: (notebookId: string) => void;
  onUpdateAppearance?: (
    notebookId: string,
    appearance: { icon: string | null; color: string | null },
  ) => Promise<void>;
  translateX: Animated.Value;
  visible: boolean;
}) => {
  const { translate } = useMobileLocale();
  const { resolvedTheme } = useMobileTheme();
  const safeAreaInsets = useSafeAreaInsets();
  const scrollRef = useRef<ScrollView>(null);

  const [browsingParentId, setBrowsingParentId] = useState<string | null>(() =>
    resolveInitialDirectoryParentId(notebooks, activeNotebookId),
  );
  const [searchText, setSearchText] = useState("");
  const [creating, setCreating] = useState(false);
  const [newNotebookName, setNewNotebookName] = useState("");
  const [newNotebookParentId, setNewNotebookParentId] = useState<string | null>(null);
  const [newNotebookIcon, setNewNotebookIcon] = useState<string | null>(null);
  const [newNotebookColor, setNewNotebookColor] = useState<string | null>(null);
  const [createError, setCreateError] = useState("");
  const [isSavingNotebook, setIsSavingNotebook] = useState(false);
  const createInFlight = useRef(false);

  const [editingNotebookId, setEditingNotebookId] = useState<string | null>(null);
  const [editingIcon, setEditingIcon] = useState<string | null>(null);
  const [editingColor, setEditingColor] = useState<string | null>(null);
  const [editingError, setEditingError] = useState("");
  const [isUpdatingAppearance, setIsUpdatingAppearance] = useState(false);
  const wasOpenRef = useRef(false);

  const directoryIndex = useMemo(() => buildNotebookDirectoryIndex(notebooks), [notebooks]);
  const currentFolder = browsingParentId ? directoryIndex.byId.get(browsingParentId) ?? null : null;
  const breadcrumbs = useMemo(
    () => getDirectoryBreadcrumbs(notebooks, currentFolder?.id ?? null),
    [currentFolder?.id, notebooks],
  );
  const directChildren = useMemo(
    () => getDirectoryChildren(directoryIndex, currentFolder?.id ?? null),
    [currentFolder?.id, directoryIndex],
  );
  const searchQuery = searchText.trim();
  const searchResults = useMemo(() => {
    if (!searchQuery) {
      return [];
    }
    const flattened = flattenNotebooks(notebooks);
    return filterNotebookOptionsById(flattened, getMobileNotebookSearchVisibleIds(notebooks, searchText));
  }, [notebooks, searchQuery, searchText]);

  const activeNotebookName = activeNotebookId === ALL_NOTES_DIRECTORY_ID
    ? "全部笔记"
    : directoryIndex.byId.get(activeNotebookId)?.name ?? "全部笔记";

  const resetDrawerPanels = useCallback((initialParentId: string | null) => {
    setBrowsingParentId(initialParentId);
    setSearchText("");
    setCreating(false);
    setNewNotebookName("");
    setNewNotebookParentId(initialParentId);
    setNewNotebookIcon(null);
    setNewNotebookColor(null);
    setCreateError("");
    setEditingNotebookId(null);
    setEditingIcon(null);
    setEditingColor(null);
    setEditingError("");
  }, []);

  useEffect(() => {
    if (visible && !wasOpenRef.current) {
      resetDrawerPanels(resolveInitialDirectoryParentId(notebooks, activeNotebookId));
    }
    wasOpenRef.current = visible;
  }, [activeNotebookId, notebooks, resetDrawerPanels, visible]);

  useEffect(() => {
    if (browsingParentId && !directoryIndex.byId.has(browsingParentId)) {
      setBrowsingParentId(null);
    }
  }, [browsingParentId, directoryIndex]);

  useEffect(() => {
    if (!creating) {
      setNewNotebookParentId(currentFolder?.id ?? null);
    }
  }, [creating, currentFolder?.id]);

  const scrollToTop = useCallback(() => {
    requestAnimationFrame(() => scrollRef.current?.scrollTo({ animated: false, y: 0 }));
  }, []);

  const enterFolder = useCallback((folderId: string | null) => {
    setBrowsingParentId(folderId);
    setEditingNotebookId(null);
    setEditingError("");
    scrollToTop();
  }, [scrollToTop]);

  const navigateUp = useCallback(() => {
    const parentUp = getDirectoryParentIdUp(notebooks, currentFolder?.id ?? null);
    enterFolder(parentUp);
  }, [currentFolder?.id, enterFolder, notebooks]);

  const handleBackPress = useCallback(() => {
    if (!isOpen) {
      return false;
    }
    if (creating) {
      setCreating(false);
      setCreateError("");
      return true;
    }
    if (editingNotebookId) {
      setEditingNotebookId(null);
      setEditingError("");
      return true;
    }
    if (searchQuery) {
      setSearchText("");
      return true;
    }
    if (currentFolder) {
      navigateUp();
      return true;
    }
    onClose();
    return true;
  }, [creating, currentFolder, editingNotebookId, isOpen, navigateUp, onClose, searchQuery]);

  useEffect(() => {
    if (!onRegisterBackHandler) {
      return;
    }
    onRegisterBackHandler(isOpen ? handleBackPress : null);
    return () => onRegisterBackHandler(null);
  }, [handleBackPress, isOpen, onRegisterBackHandler]);

  const submitNewNotebook = async () => {
    const name = newNotebookName.trim();
    if (!onCreate || createInFlight.current || !name || name.length > 80) {
      return;
    }
    createInFlight.current = true;
    setIsSavingNotebook(true);
    setCreateError("");
    try {
      const appearance = newNotebookIcon || newNotebookColor
        ? { icon: newNotebookIcon, color: newNotebookColor }
        : undefined;
      const notebookId = await onCreate(name, newNotebookParentId, appearance);
      onSelect(notebookId);
    } catch (error) {
      setCreateError(error instanceof Error ? error.message : "创建笔记本失败，请重试");
    } finally {
      createInFlight.current = false;
      setIsSavingNotebook(false);
    }
  };

  const openAppearanceEditor = (notebook: Notebook) => {
    if (editingNotebookId === notebook.id) {
      setEditingNotebookId(null);
      setEditingError("");
      return;
    }
    setEditingNotebookId(notebook.id);
    setEditingIcon(notebook.icon ?? null);
    setEditingColor(notebook.color ?? null);
    setEditingError("");
  };

  const submitAppearanceEdit = async () => {
    if (!onUpdateAppearance || !editingNotebookId || isUpdatingAppearance) {
      return;
    }
    setIsUpdatingAppearance(true);
    setEditingError("");
    try {
      await onUpdateAppearance(editingNotebookId, {
        icon: editingIcon,
        color: editingColor,
      });
      setEditingNotebookId(null);
    } catch (error) {
      setEditingError(error instanceof Error ? error.message : "更新外观失败，请重试");
    } finally {
      setIsUpdatingAppearance(false);
    }
  };

  const closePanGesture = useMemo(
    () => Gesture.Pan()
      .enabled(isOpen)
      .activeOffsetX(-18)
      .failOffsetX(12)
      .failOffsetY([-14, 14])
      .runOnJS(true)
      .onUpdate((event) => {
        translateX.setValue(Math.max(-drawerWidth, Math.min(0, event.translationX)));
      })
      .onEnd((event) => {
        if (shouldCloseDrawerOnSwipeEnd(event.translationX, event.velocityX, drawerWidth)) {
          onClose();
          return;
        }
        onCancelDrag?.();
      }),
    [drawerWidth, isOpen, onCancelDrag, onClose, translateX],
  );

  const backdropOpacity = useMemo(
    () => translateX.interpolate({
      inputRange: [-drawerWidth, 0],
      outputRange: [0, 1],
      extrapolate: "clamp",
    }),
    [drawerWidth, translateX],
  );

  if (!visible) {
    return null;
  }

  const createParentChoices: Array<{ id: string | null; label: string }> = [
    { id: null, label: translate("顶层笔记本") },
  ];
  if (currentFolder) {
    createParentChoices.push({
      id: currentFolder.id,
      label: translate(`位于「${currentFolder.name}」下`),
    });
  } else if (activeNotebookId !== ALL_NOTES_DIRECTORY_ID) {
    createParentChoices.push({
      id: activeNotebookId,
      label: translate(`位于「${activeNotebookName}」下`),
    });
  }

  const renderAppearanceEditor = (notebookId: string) => {
    if (editingNotebookId !== notebookId || !onUpdateAppearance) {
      return null;
    }
    return (
      <View style={styles.notebookAppearanceEditorCard}>
        <NotebookAppearanceSelector
          color={editingColor}
          icon={editingIcon}
          onChangeColor={setEditingColor}
          onChangeIcon={setEditingIcon}
        />
        {editingError ? <Text accessibilityRole="alert" style={styles.notebookCreateError}>{editingError}</Text> : null}
        <View style={styles.notebookAppearanceEditorActions}>
          <Pressable
            accessibilityLabel="取消"
            accessibilityRole="button"
            onPress={() => { setEditingNotebookId(null); setEditingError(""); }}
            style={styles.notebookAppearanceCancelButton}
          >
            <Text style={styles.notebookAppearanceCancelText}>取消</Text>
          </Pressable>
          <Pressable
            accessibilityLabel="保存"
            accessibilityRole="button"
            disabled={isUpdatingAppearance}
            onPress={() => void submitAppearanceEdit()}
            style={styles.notebookAppearanceSaveButton}
          >
            {isUpdatingAppearance
              ? <ActivityIndicator color="#ffffff" size="small" />
              : <Text style={styles.notebookAppearanceSaveText}>保存</Text>}
          </Pressable>
        </View>
      </View>
    );
  };

  const renderNotebookRow = (
    notebook: Notebook,
    options?: { pathLabel?: string; isSearchMatch?: boolean },
  ) => {
    const childCount = getNotebookDirectChildCount(directoryIndex, notebook.id);
    const hasChildren = childCount > 0;
    const isSelected = activeNotebookId === notebook.id;
    const hasActiveDescendant = !options?.isSearchMatch && folderContainsNotebook(notebooks, notebook.id, activeNotebookId);
    const presentation = resolveMobileNotebookPresentation(notebook, {
      dark: resolvedTheme === "dark",
    });

    const handlePrimaryPress = () => {
      if (!options?.isSearchMatch && hasChildren) {
        enterFolder(notebook.id);
        return;
      }
      onSelect(notebook.id);
    };

    return (
      <View key={notebook.id}>
        <View
          style={[
            styles.notebookPickerRow,
            isSelected && styles.notebookPickerRowActive,
            presentation.rowBackgroundColor ? { backgroundColor: presentation.rowBackgroundColor } : null,
          ]}
        >
          <Pressable
            accessibilityLabel={
              !options?.isSearchMatch && hasChildren
                ? `${translate("打开子目录")} ${notebook.name}`
                : `${isSelected ? translate("当前") : translate("切换到")} ${notebook.name}`
            }
            accessibilityRole="button"
            accessibilityState={{ selected: isSelected }}
            onPress={handlePrimaryPress}
            style={styles.moveNotebookSelectArea}
          >
            <View style={{ alignItems: "center", flexDirection: "row", gap: 8 }}>
              <NotebookAppearanceBadge notebook={notebook} size={17} />
              <View style={{ flex: 1 }}>
                <Text
                  numberOfLines={1}
                  style={[
                    styles.panelValue,
                    presentation.titleColor ? { color: presentation.titleColor } : null,
                    presentation.isBold ? { fontWeight: "700" } : null,
                  ]}
                >
                  {notebook.name}
                </Text>
                {options?.pathLabel ? (
                  <Text numberOfLines={1} style={styles.notebookDrawerSubtlePath}>
                    {options.pathLabel}
                  </Text>
                ) : null}
              </View>
            </View>
          </Pressable>

          {hasActiveDescendant ? (
            <View
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
              style={styles.notebookDrawerActiveBranchDot}
            />
          ) : null}

          {hasChildren ? (
            options?.isSearchMatch ? (
              <Pressable
                accessibilityLabel={`${translate("打开子目录")} ${notebook.name}`}
                accessibilityRole="button"
                hitSlop={4}
                onPress={() => {
                  setSearchText("");
                  enterFolder(notebook.id);
                }}
                style={styles.notebookAppearanceButton}
              >
                <ChevronRight color={presentation.rowBackgroundColor ? "#ffffff" : "#64748b"} size={17} />
              </Pressable>
            ) : (
              <Pressable
                accessibilityLabel={`${translate("打开子目录")} ${notebook.name}`}
                accessibilityRole="button"
                hitSlop={4}
                onPress={() => enterFolder(notebook.id)}
                style={{ alignItems: "center", flexDirection: "row", gap: 4 }}
              >
                <View style={styles.notebookDrawerChildCountPill}>
                  <Text style={styles.notebookDrawerChildCountText}>{childCount}</Text>
                </View>
                <ChevronRight color={presentation.rowBackgroundColor ? "#ffffff" : "#64748b"} size={17} />
              </Pressable>
            )
          ) : isSelected ? (
            <Check color={presentation.rowBackgroundColor ? "#ffffff" : "#2a3037"} size={18} />
          ) : null}

          {onUpdateAppearance ? (
            <Pressable
              accessibilityLabel={`编辑外观 ${notebook.name}`}
              accessibilityRole="button"
              accessibilityState={{ expanded: editingNotebookId === notebook.id }}
              hitSlop={4}
              onPress={() => openAppearanceEditor(notebook)}
              style={styles.notebookAppearanceButton}
            >
              <Sliders color={presentation.rowBackgroundColor ? "#ffffff" : "#64748b"} size={15} />
            </Pressable>
          ) : null}
        </View>
        {renderAppearanceEditor(notebook.id)}
      </View>
    );
  };

  return (
    <View
      accessibilityViewIsModal={isOpen}
      pointerEvents={visible ? "auto" : "none"}
      style={styles.notebookDrawerOverlay}
    >
      <Animated.View style={[styles.notebookDrawerBackdrop, { opacity: backdropOpacity }]}>
        <Pressable
          accessibilityLabel="关闭"
          accessibilityRole="button"
          onPress={onClose}
          style={{ flex: 1 }}
        />
      </Animated.View>

      <GestureDetector gesture={closePanGesture}>
        <Animated.View
          style={[
            styles.notebookDrawerPanel,
            {
              paddingBottom: Math.max(12, safeAreaInsets.bottom),
              paddingTop: safeAreaInsets.top,
              transform: [{ translateX }],
              width: drawerWidth,
            },
          ]}
        >
          <View style={styles.notebookDrawerHeader}>
            {currentFolder && !searchQuery ? (
              <Pressable
                accessibilityLabel="返回上一级目录"
                accessibilityRole="button"
                onPress={navigateUp}
                style={styles.notebookDrawerBackButton}
              >
                <ChevronLeft color="#2a3037" size={20} />
                <Text numberOfLines={1} style={styles.notebookDrawerBackText}>
                  返回上一级
                </Text>
              </Pressable>
            ) : (
              <View style={styles.notebookPickerHeaderText}>
                <Text style={styles.actionSheetTitle}>笔记本目录</Text>
                <Text numberOfLines={1} style={styles.panelLabel}>
                  {translate(`当前：${activeNotebookName}`)}
                </Text>
              </View>
            )}
            <Pressable
              accessibilityLabel="关闭"
              accessibilityRole="button"
              hitSlop={6}
              onPress={onClose}
              style={styles.notebookPickerCloseButton}
            >
              <X color="#2a3037" size={20} />
            </Pressable>
          </View>

          {currentFolder && !searchQuery ? (
            <View style={styles.notebookDrawerBreadcrumbBar}>
              <Pressable
                accessibilityLabel="全部目录"
                accessibilityRole="button"
                onPress={() => enterFolder(null)}
                style={styles.notebookDrawerBreadcrumbLink}
              >
                <Text style={styles.notebookDrawerBreadcrumbText}>全部目录</Text>
              </Pressable>
              {breadcrumbs.map((crumb, index) => {
                const isLast = index === breadcrumbs.length - 1;
                return (
                  <View key={crumb.id} style={{ alignItems: "center", flexDirection: "row", gap: 4 }}>
                    <Text style={styles.notebookDrawerBreadcrumbText}>/</Text>
                    {isLast ? (
                      <Text numberOfLines={1} style={styles.notebookDrawerBreadcrumbCurrent}>
                        {crumb.name}
                      </Text>
                    ) : (
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => enterFolder(crumb.id)}
                        style={styles.notebookDrawerBreadcrumbLink}
                      >
                        <Text numberOfLines={1} style={styles.notebookDrawerBreadcrumbText}>
                          {crumb.name}
                        </Text>
                      </Pressable>
                    )}
                  </View>
                );
              })}
            </View>
          ) : null}

          {onCreate ? (
            <View style={styles.notebookCreateWrap}>
              <Pressable
                accessibilityLabel="新建笔记本"
                accessibilityRole="button"
                onPress={() => {
                  setCreating((value) => !value);
                  setCreateError("");
                }}
                style={styles.notebookCreateToggle}
              >
                <Plus color="#2a3037" size={18} />
                <Text style={styles.notebookCreateToggleText}>新建笔记本</Text>
              </Pressable>
              {creating ? (
                <View style={styles.notebookCreateForm}>
                  <TextInput
                    accessibilityLabel="笔记本名称"
                    autoFocus
                    maxLength={80}
                    onChangeText={setNewNotebookName}
                    placeholder="笔记本名称"
                    placeholderTextColor="#94a3b8"
                    returnKeyType="done"
                    style={styles.notebookCreateInput}
                    value={newNotebookName}
                  />
                  <View style={styles.notebookCreateParentRow}>
                    {createParentChoices.map((choice) => (
                      <Pressable
                        key={choice.id ?? "root"}
                        accessibilityRole="button"
                        accessibilityState={{ selected: newNotebookParentId === choice.id }}
                        onPress={() => setNewNotebookParentId(choice.id)}
                        style={[
                          styles.notebookCreateParentChoice,
                          newNotebookParentId === choice.id && styles.notebookCreateParentChoiceActive,
                        ]}
                      >
                        <Text numberOfLines={1} style={styles.notebookCreateParentText}>
                          {choice.label}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                  <NotebookAppearanceSelector
                    color={newNotebookColor}
                    icon={newNotebookIcon}
                    onChangeColor={setNewNotebookColor}
                    onChangeIcon={setNewNotebookIcon}
                  />
                  {createError ? <Text accessibilityRole="alert" style={styles.notebookCreateError}>{createError}</Text> : null}
                  <Pressable
                    accessibilityLabel="创建笔记本"
                    accessibilityRole="button"
                    accessibilityState={{ disabled: !newNotebookName.trim() || isSavingNotebook }}
                    disabled={!newNotebookName.trim() || isSavingNotebook}
                    onPress={() => void submitNewNotebook()}
                    style={styles.notebookCreateSubmit}
                  >
                    {isSavingNotebook
                      ? <ActivityIndicator color="#ffffff" size="small" />
                      : <Text style={styles.notebookCreateSubmitText}>创建笔记本</Text>}
                  </Pressable>
                </View>
              ) : null}
            </View>
          ) : null}

          <ScrollView
            contentContainerStyle={styles.notebookPickerContent}
            keyboardShouldPersistTaps="handled"
            ref={scrollRef}
            showsVerticalScrollIndicator={false}
            style={styles.notebookDrawerScroll}
          >
            <View style={styles.notebookPickerSearchBox}>
              <Search color="#64748b" size={18} />
              <TextInput
                accessibilityLabel="搜索笔记本"
                autoCapitalize="none"
                autoCorrect={false}
                onChangeText={setSearchText}
                placeholder="搜索笔记本"
                placeholderTextColor="#94a3b8"
                style={styles.notebookPickerSearchInput}
                value={searchText}
              />
              {searchText ? (
                <Pressable accessibilityLabel="清空搜索" accessibilityRole="button" hitSlop={6} onPress={() => setSearchText("")}>
                  <X color="#64748b" size={18} />
                </Pressable>
              ) : null}
            </View>

            {searchQuery ? (
              <>
                <View style={styles.notebookPickerSectionHeader}>
                  <Text style={styles.notebookDrawerSectionLabel}>匹配的笔记本</Text>
                </View>
                {searchResults.map(({ notebook }) =>
                  renderNotebookRow(notebook, {
                    isSearchMatch: true,
                    pathLabel: getNotebookAncestorPathLabel(notebooks, notebook.id),
                  }),
                )}
                {searchResults.length === 0 ? (
                  <View style={styles.emptyInlinePanel}>
                    <Folder color="#94a3b8" size={28} />
                    <Text style={styles.mutedText}>没有匹配的笔记本</Text>
                  </View>
                ) : null}
              </>
            ) : currentFolder ? (
              <>
                <View
                  style={[
                    styles.notebookDrawerFolderBanner,
                    activeNotebookId === currentFolder.id && styles.notebookDrawerFolderBannerActive,
                  ]}
                >
                  <Pressable
                    accessibilityLabel={translate(`查看「${currentFolder.name}」笔记`)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: activeNotebookId === currentFolder.id }}
                    onPress={() => onSelect(currentFolder.id)}
                    style={{ alignItems: "center", flex: 1, flexDirection: "row", gap: 10 }}
                  >
                    <BookOpen color="#363c44" size={17} />
                    <Text numberOfLines={1} style={styles.notebookDrawerFolderBannerTitle}>
                      {translate(`查看「${currentFolder.name}」笔记`)}
                    </Text>
                    {activeNotebookId === currentFolder.id ? <Check color="#2a3037" size={18} /> : null}
                  </Pressable>
                  {onUpdateAppearance ? (
                    <Pressable
                      accessibilityLabel={`编辑外观 ${currentFolder.name}`}
                      accessibilityRole="button"
                      hitSlop={4}
                      onPress={() => openAppearanceEditor(currentFolder)}
                      style={styles.notebookAppearanceButton}
                    >
                      <Sliders color="#363c44" size={15} />
                    </Pressable>
                  ) : null}
                </View>
                {renderAppearanceEditor(currentFolder.id)}

                <View style={styles.notebookPickerSectionHeader}>
                  <Text style={styles.notebookDrawerSectionLabel}>子笔记本</Text>
                </View>
                {directChildren.map((notebook) => renderNotebookRow(notebook))}
                {directChildren.length === 0 ? (
                  <View style={styles.emptyInlinePanel}>
                    <Folder color="#94a3b8" size={28} />
                    <Text style={styles.mutedText}>暂无子笔记本</Text>
                  </View>
                ) : null}
              </>
            ) : (
              <>
                {includeAllNotes ? (
                  <Pressable
                    accessibilityLabel={activeNotebookId === ALL_NOTES_DIRECTORY_ID ? "当前：全部笔记" : "切换到全部笔记"}
                    accessibilityRole="button"
                    accessibilityState={{ selected: activeNotebookId === ALL_NOTES_DIRECTORY_ID }}
                    onPress={() => onSelect(ALL_NOTES_DIRECTORY_ID)}
                    style={[
                      styles.notebookPickerRow,
                      styles.notebookPickerAllRow,
                      activeNotebookId === ALL_NOTES_DIRECTORY_ID && styles.notebookPickerRowActive,
                    ]}
                  >
                    <View style={{ alignItems: "center", flex: 1, flexDirection: "row", gap: 8, minWidth: 0 }}>
                      <FileText color="#525b66" size={17} />
                      <Text numberOfLines={1} style={styles.panelValue}>
                        全部笔记
                      </Text>
                    </View>
                    {activeNotebookId === ALL_NOTES_DIRECTORY_ID ? <Check color="#2a3037" size={18} /> : null}
                  </Pressable>
                ) : null}

                <View style={styles.notebookPickerSectionHeader}>
                  <Text style={styles.notebookDrawerSectionLabel}>笔记本</Text>
                </View>
                {directChildren.map((notebook) => renderNotebookRow(notebook))}
                {directChildren.length === 0 ? (
                  <View style={styles.emptyInlinePanel}>
                    <Folder color="#94a3b8" size={28} />
                    <Text style={styles.mutedText}>暂无笔记本</Text>
                  </View>
                ) : null}
              </>
            )}
          </ScrollView>
        </Animated.View>
      </GestureDetector>
    </View>
  );
};
