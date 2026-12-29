import Feather from "@expo/vector-icons/Feather";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ApiRequestError } from "@edgeever/client/mobile";
import { useQuery } from "@tanstack/react-query";
import type { Notebook } from "@edgeever/shared";
import {
  getMobileCenteredScrollOffset,
  getMobileNotebookSearchVisibleIds,
} from "@edgeever/shared/mobile-ui";
import {
  ActivityIndicator,
  Check,
  ChevronDown,
  ChevronRight,
  Folder,
  Plus,
  Search,
  Sliders,
  Tag,
  TagPlus,
  X,
} from "../components/icons";
import {
  type LayoutChangeEvent,
  Modal,
  ScrollView,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Alert, Pressable, Text, TextInput } from "../components/LocalizedText";
import { NotebookAppearanceBadge } from "../components/NotebookAppearanceBadge";
import { useMobileLocale } from "../lib/mobile-locale";
import {
  MOBILE_QUICK_NOTEBOOK_COLORS,
  MOBILE_QUICK_NOTEBOOK_ICONS,
  resolveMobileNotebookFeatherIcon,
  resolveMobileNotebookPresentation,
} from "../lib/mobile-notebook-appearance";
import { useMobileTheme } from "../lib/mobile-theme";
import { listLocalTags } from "../lib/local-mirror";
import { useSession } from "../lib/session";
import {
  filterCollapsedNotebookOptions,
  filterNotebookOptions,
  filterNotebookOptionsById,
  flattenNotebooks,
  getNotebookAncestorIds,
  getNotebookParentIdSet,
  parseTags,
  type NotebookOption,
} from "./workspace-utils";
import { styles } from "./workspace-styles";

const ALL_NOTES_ID = "all";

const useAutoCenterSelectedScrollRow = (visible: boolean, selectedKey: string) => {
  const scrollRef = useRef<ScrollView>(null);
  const viewportHeightRef = useRef(0);
  const rowLayoutsRef = useRef(new Map<string, { height: number; y: number }>());
  const hasCenteredRef = useRef(false);

  const centerSelectedRow = useCallback(() => {
    const selectedLayout = rowLayoutsRef.current.get(selectedKey);
    const viewportHeight = viewportHeightRef.current;
    if (!visible || hasCenteredRef.current || !selectedLayout || viewportHeight <= 0) {
      return;
    }

    hasCenteredRef.current = true;
    const y = getMobileCenteredScrollOffset(selectedLayout.y, selectedLayout.height, viewportHeight);
    requestAnimationFrame(() => scrollRef.current?.scrollTo({ animated: false, y }));
  }, [selectedKey, visible]);

  useLayoutEffect(() => {
    hasCenteredRef.current = false;
    const frame = requestAnimationFrame(centerSelectedRow);
    return () => cancelAnimationFrame(frame);
  }, [centerSelectedRow]);

  const onViewportLayout = useCallback((event: LayoutChangeEvent) => {
    viewportHeightRef.current = event.nativeEvent.layout.height;
    hasCenteredRef.current = false;
    centerSelectedRow();
  }, [centerSelectedRow]);

  const onRowLayout = useCallback((rowKey: string, event: LayoutChangeEvent) => {
    const { height, y } = event.nativeEvent.layout;
    rowLayoutsRef.current.set(rowKey, { height, y });
    if (rowKey === selectedKey) {
      hasCenteredRef.current = false;
      centerSelectedRow();
    }
  }, [centerSelectedRow, selectedKey]);

  return { onRowLayout, onViewportLayout, scrollRef };
};

export type NotebookAppearanceDraft = {
  icon?: string | null;
  color?: string | null;
};

export const NotebookAppearanceSelector = ({
  color,
  icon,
  onChangeColor,
  onChangeIcon,
}: {
  color: string | null;
  icon: string | null;
  onChangeColor: (color: string | null) => void;
  onChangeIcon: (icon: string | null) => void;
}) => (
  <>
    <View style={styles.notebookAppearanceSection}>
      <Text style={styles.notebookAppearanceLabel}>颜色</Text>
      <View style={styles.notebookAppearanceRow}>
        <Pressable
          accessibilityLabel="默认颜色"
          accessibilityRole="button"
          accessibilityState={{ selected: color === null }}
          onPress={() => onChangeColor(null)}
          style={[styles.notebookColorChip, color === null && styles.notebookColorChipActive]}
        >
          <View style={styles.notebookColorDefaultDot} />
        </Pressable>
        {MOBILE_QUICK_NOTEBOOK_COLORS.map((colorHex) => {
          const selected = color === colorHex;
          return (
            <Pressable
              key={colorHex}
              accessibilityLabel={`颜色 ${colorHex}`}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              onPress={() => onChangeColor(selected ? null : colorHex)}
              style={[
                styles.notebookColorChip,
                { backgroundColor: colorHex, borderColor: colorHex },
                selected && styles.notebookColorChipActive,
              ]}
            >
              {selected ? <Check color="#ffffff" size={14} /> : null}
            </Pressable>
          );
        })}
      </View>
    </View>
    <View style={styles.notebookAppearanceSection}>
      <Text style={styles.notebookAppearanceLabel}>图标</Text>
      <View style={styles.notebookAppearanceRow}>
        <Pressable
          accessibilityLabel="默认图标"
          accessibilityRole="button"
          accessibilityState={{ selected: icon === null }}
          onPress={() => onChangeIcon(null)}
          style={[styles.notebookIconChip, icon === null && styles.notebookIconChipActive]}
        >
          <Text style={styles.notebookAppearanceLabel}>默认</Text>
        </Pressable>
        {MOBILE_QUICK_NOTEBOOK_ICONS.map((iconId) => {
          const selected = icon === iconId;
          return (
            <Pressable
              key={iconId}
              accessibilityLabel={`图标 ${iconId}`}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              onPress={() => onChangeIcon(selected ? null : iconId)}
              style={[styles.notebookIconChip, selected && styles.notebookIconChipActive]}
            >
              <Feather
                color={selected ? "#2a3037" : "#64748b"}
                name={resolveMobileNotebookFeatherIcon(iconId)}
                size={15}
              />
            </Pressable>
          );
        })}
      </View>
    </View>
  </>
);

export const NotebookPickerModal = ({
  activeNotebookId,
  includeAllNotes = true,
  notebooks,
  onClose,
  onCreate,
  onSelect,
  onUpdateAppearance,
  title,
  visible,
}: {
  activeNotebookId: string;
  includeAllNotes?: boolean;
  title?: string;
  notebooks: Notebook[];
  onClose: () => void;
  onCreate?: (
    name: string,
    parentId: string | null,
    appearance?: NotebookAppearanceDraft,
  ) => Promise<string>;
  onSelect: (notebookId: string) => void;
  onUpdateAppearance?: (
    notebookId: string,
    appearance: { icon: string | null; color: string | null },
  ) => Promise<void>;
  visible: boolean;
}) => {
  const { translate } = useMobileLocale();
  const { resolvedTheme } = useMobileTheme();
  const safeAreaInsets = useSafeAreaInsets();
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
  const [collapsedNotebookIds, setCollapsedNotebookIds] = useState<Set<string>>(() => new Set());
  const selectedScroll = useAutoCenterSelectedScrollRow(visible, activeNotebookId);
  const notebookOptions = flattenNotebooks(notebooks);
  const searchQuery = searchText.trim();
  const childNotebookIds = getNotebookParentIdSet(notebooks);
  const activeNotebookAncestorIds = getNotebookAncestorIds(notebooks, activeNotebookId);
  const visibleNotebookOptions = searchQuery
    ? filterNotebookOptionsById(notebookOptions, getMobileNotebookSearchVisibleIds(notebooks, searchText))
    : filterCollapsedNotebookOptions(notebookOptions, collapsedNotebookIds);
  const activeNotebookName = activeNotebookId === ALL_NOTES_ID
    ? "全部笔记"
    : notebooks.find((notebook) => notebook.id === activeNotebookId)?.name ?? "全部笔记";
  const allNotebookBranchesExpanded = childNotebookIds.size > 0 && Array.from(childNotebookIds).every((notebookId) => !collapsedNotebookIds.has(notebookId));

  useEffect(() => {
    if (visible) {
      setSearchText("");
      setCreating(false);
      setNewNotebookName("");
      setNewNotebookParentId(null);
      setNewNotebookIcon(null);
      setNewNotebookColor(null);
      setCreateError("");
      setEditingNotebookId(null);
      setEditingIcon(null);
      setEditingColor(null);
      setEditingError("");
      setCollapsedNotebookIds(new Set(Array.from(childNotebookIds).filter((notebookId) => !activeNotebookAncestorIds.has(notebookId))));
    }
  }, [visible, activeNotebookId, notebooks]);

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

  const toggleNotebookCollapsed = (notebookId: string) => {
    setCollapsedNotebookIds((current) => {
      const next = new Set(current);

      if (next.has(notebookId)) {
        next.delete(notebookId);
      } else {
        next.add(notebookId);
      }

      return next;
    });
  };

  const toggleAllNotebookBranches = () => {
    setCollapsedNotebookIds(allNotebookBranchesExpanded ? new Set(childNotebookIds) : new Set());
  };

  return (
    <Modal animationType="fade" onRequestClose={onClose} transparent visible={visible}>
      <Pressable onPress={onClose} style={styles.actionSheetBackdrop}>
        <Pressable onPress={(event) => event.stopPropagation()} style={[styles.actionSheet, styles.notebookPickerSheet, { paddingBottom: Math.max(12, safeAreaInsets.bottom) }]}>
          <View style={styles.actionSheetHandle} />
          <View style={styles.notebookPickerHeader}>
            <View style={styles.notebookPickerHeaderText}>
              <Text style={styles.actionSheetTitle}>{title ?? "切换笔记本"}</Text>
              {(!title || activeNotebookId) && <Text style={styles.panelLabel}>{translate(`当前：${activeNotebookName}`)}</Text>}
            </View>
            <Pressable accessibilityLabel="关闭" accessibilityRole="button" hitSlop={6} onPress={onClose} style={styles.notebookPickerCloseButton}>
              <X color="#2a3037" size={20} />
            </Pressable>
          </View>

          {onCreate ? (
            <View style={styles.notebookCreateWrap}>
              <Pressable accessibilityLabel="新建笔记本" accessibilityRole="button" onPress={() => { setCreating((value) => !value); setCreateError(""); }} style={styles.notebookCreateToggle}>
                <Plus color="#2a3037" size={18} />
                <Text style={styles.notebookCreateToggleText}>新建笔记本</Text>
              </Pressable>
              {creating ? (
                <View style={styles.notebookCreateForm}>
                  <TextInput accessibilityLabel="笔记本名称" autoFocus maxLength={80} onChangeText={setNewNotebookName} placeholder="笔记本名称" placeholderTextColor="#94a3b8" returnKeyType="done" style={styles.notebookCreateInput} value={newNotebookName} />
                  <View style={styles.notebookCreateParentRow}>
                    <Pressable accessibilityRole="button" accessibilityState={{ selected: newNotebookParentId === null }} onPress={() => setNewNotebookParentId(null)} style={[styles.notebookCreateParentChoice, newNotebookParentId === null && styles.notebookCreateParentChoiceActive]}>
                      <Text style={styles.notebookCreateParentText}>顶层笔记本</Text>
                    </Pressable>
                    {activeNotebookId !== ALL_NOTES_ID ? (
                      <Pressable accessibilityRole="button" accessibilityState={{ selected: newNotebookParentId === activeNotebookId }} onPress={() => setNewNotebookParentId(activeNotebookId)} style={[styles.notebookCreateParentChoice, newNotebookParentId === activeNotebookId && styles.notebookCreateParentChoiceActive]}>
                        <Text numberOfLines={1} style={styles.notebookCreateParentText}>{translate(`位于「${activeNotebookName}」下`)}</Text>
                      </Pressable>
                    ) : null}
                  </View>
                  <NotebookAppearanceSelector
                    color={newNotebookColor}
                    icon={newNotebookIcon}
                    onChangeColor={setNewNotebookColor}
                    onChangeIcon={setNewNotebookIcon}
                  />
                  {createError ? <Text accessibilityRole="alert" style={styles.notebookCreateError}>{createError}</Text> : null}
                  <Pressable accessibilityLabel="创建笔记本" accessibilityRole="button" accessibilityState={{ disabled: !newNotebookName.trim() || isSavingNotebook }} disabled={!newNotebookName.trim() || isSavingNotebook} onPress={() => void submitNewNotebook()} style={styles.notebookCreateSubmit}>
                    {isSavingNotebook ? <ActivityIndicator color="#ffffff" size="small" /> : <Text style={styles.notebookCreateSubmitText}>创建笔记本</Text>}
                  </Pressable>
                </View>
              ) : null}
            </View>
          ) : null}

          <ScrollView
            contentContainerStyle={styles.notebookPickerContent}
            onLayout={selectedScroll.onViewportLayout}
            ref={selectedScroll.scrollRef}
            showsVerticalScrollIndicator={false}
            style={styles.notebookPickerScroll}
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
              <Pressable onPress={() => setSearchText("")}>
                <X color="#64748b" size={18} />
              </Pressable>
            ) : null}
          </View>

          {includeAllNotes ? (
          <Pressable
            accessibilityLabel={activeNotebookId === ALL_NOTES_ID ? "当前：全部笔记" : "切换到全部笔记"}
            accessibilityRole="button"
            accessibilityState={{ selected: activeNotebookId === ALL_NOTES_ID }}
            onLayout={(event) => selectedScroll.onRowLayout(ALL_NOTES_ID, event)}
            onPress={() => onSelect(ALL_NOTES_ID)}
            style={[styles.notebookPickerRow, styles.notebookPickerAllRow, activeNotebookId === ALL_NOTES_ID && styles.notebookPickerRowActive]}
          >
            <View style={styles.moveNotebookText}>
              <Text numberOfLines={1} style={styles.panelValue}>
                全部笔记
              </Text>
            </View>
            {activeNotebookId === ALL_NOTES_ID ? <Check color="#2a3037" size={18} /> : null}
          </Pressable>
          ) : null}

          <View style={styles.notebookPickerSectionHeader}>
            <Text style={styles.label}>{searchQuery ? "匹配的笔记本" : "笔记本"}</Text>
            {!searchQuery && childNotebookIds.size > 0 ? (
              <Pressable
                accessibilityLabel={allNotebookBranchesExpanded ? "收起全部笔记本" : "展开全部笔记本"}
                accessibilityRole="button"
                onPress={toggleAllNotebookBranches}
                style={styles.notebookPickerToggleAll}
              >
                <Text style={styles.notebookPickerToggleAllText}>{allNotebookBranchesExpanded ? "收起全部" : "展开全部"}</Text>
              </Pressable>
            ) : null}
          </View>
          {visibleNotebookOptions.map(({ depth, notebook }) => {
            const presentation = resolveMobileNotebookPresentation(notebook, {
              dark: resolvedTheme === "dark",
            });
            const isEditingAppearance = editingNotebookId === notebook.id;
            return (
              <View key={notebook.id}>
                <View
                  onLayout={(event) => selectedScroll.onRowLayout(notebook.id, event)}
                  style={[
                    styles.notebookPickerRow,
                    activeNotebookId === notebook.id && styles.notebookPickerRowActive,
                    presentation.rowBackgroundColor ? { backgroundColor: presentation.rowBackgroundColor } : null,
                    depth > 0 && { marginLeft: Math.min(depth * 18, 54) },
                  ]}
                >
                  {childNotebookIds.has(notebook.id) && !searchQuery ? (
                    <Pressable
                      accessibilityLabel={`${collapsedNotebookIds.has(notebook.id) ? "展开" : "收起"} ${notebook.name}`}
                      accessibilityRole="button"
                      accessibilityState={{ expanded: !collapsedNotebookIds.has(notebook.id) }}
                      onPress={() => toggleNotebookCollapsed(notebook.id)}
                      style={styles.notebookTreeToggle}
                    >
                      {collapsedNotebookIds.has(notebook.id)
                        ? <ChevronRight color={presentation.rowBackgroundColor ? "#ffffff" : "#64748b"} size={17} />
                        : <ChevronDown color={presentation.rowBackgroundColor ? "#ffffff" : "#64748b"} size={17} />}
                    </Pressable>
                  ) : (
                    <View style={styles.notebookTreeTogglePlaceholder} />
                  )}
                  <Pressable
                    accessibilityLabel={`${activeNotebookId === notebook.id ? "当前" : "切换到"} ${notebook.name}`}
                    accessibilityRole="button"
                    accessibilityState={{ selected: activeNotebookId === notebook.id }}
                    onPress={() => onSelect(notebook.id)}
                    style={styles.moveNotebookSelectArea}
                  >
                    <View style={{ alignItems: "center", flexDirection: "row", gap: 8 }}>
                      <NotebookAppearanceBadge notebook={notebook} size={16} />
                      <Text
                        numberOfLines={1}
                        style={[
                          styles.panelValue,
                          { flexShrink: 1 },
                          presentation.titleColor ? { color: presentation.titleColor } : null,
                          presentation.isBold ? { fontWeight: "700" } : null,
                        ]}
                      >
                        {notebook.name}
                      </Text>
                    </View>
                  </Pressable>
                  {onUpdateAppearance ? (
                    <Pressable
                      accessibilityLabel={`编辑外观 ${notebook.name}`}
                      accessibilityRole="button"
                      accessibilityState={{ expanded: isEditingAppearance }}
                      onPress={() => openAppearanceEditor(notebook)}
                      style={styles.notebookAppearanceButton}
                    >
                      <Sliders color={presentation.rowBackgroundColor ? "#ffffff" : "#64748b"} size={15} />
                    </Pressable>
                  ) : null}
                  {activeNotebookId === notebook.id ? <Check color={presentation.rowBackgroundColor ? "#ffffff" : "#2a3037"} size={18} /> : null}
                </View>
                {isEditingAppearance && onUpdateAppearance ? (
                  <View style={[styles.notebookAppearanceEditorCard, depth > 0 && { marginLeft: Math.min(depth * 18, 54) }]}>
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
                ) : null}
              </View>
            );
          })}
          {visibleNotebookOptions.length === 0 ? (
            <View style={styles.emptyInlinePanel}>
              <Folder color="#94a3b8" size={28} />
              <Text style={styles.mutedText}>没有匹配的笔记本</Text>
            </View>
          ) : null}
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
};

export const SmartTagButton = ({
  client,
  contentMarkdown,
  disabled = false,
  onChange,
  selectedTags,
  title,
}: {
  client: ReturnType<typeof useSession>["client"];
  contentMarkdown: string;
  disabled?: boolean;
  onChange: (tags: string[]) => void;
  selectedTags: string[];
  title: string;
}) => {
  const { resolvedLocale, translate } = useMobileLocale();
  const [status, setStatus] = useState<"idle" | "loading" | "success">("idle");
  const controllerRef = useRef<AbortController | null>(null);
  const feedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const unavailable = disabled || !client || selectedTags.length >= 24 || (!title.trim() && !contentMarkdown.trim());

  useEffect(() => () => {
    controllerRef.current?.abort();
    if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
  }, []);

  const generateAndApplyTags = async () => {
    if (unavailable || !client) return;
    controllerRef.current?.abort();
    if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
    const controller = new AbortController();
    controllerRef.current = controller;
    setStatus("loading");
    try {
      const selectedTagKeys = new Set(selectedTags.map((tag) => tag.toLocaleLowerCase()));
      const result = await client.suggestAiTags({
        title,
        contentMarkdown,
        currentTags: selectedTags,
        locale: resolvedLocale,
      }, controller.signal);
      const additions = result.suggestions
        .filter((suggestion) => !selectedTagKeys.has(suggestion.name.toLocaleLowerCase()))
        .slice(0, Math.max(0, 24 - selectedTags.length))
        .map((suggestion) => suggestion.name);
      if (additions.length === 0) {
        setStatus("idle");
        Alert.alert(translate("智能标签"), translate("没有找到适合这篇笔记的新标签。"));
        return;
      }
      onChange(Array.from(new Set([...selectedTags, ...additions])).slice(0, 24));
      setStatus("success");
      feedbackTimerRef.current = setTimeout(() => {
        setStatus("idle");
        feedbackTimerRef.current = null;
      }, 4000);
    } catch (error) {
      if (controller.signal.aborted) return;
      setStatus("idle");
      Alert.alert(
        translate("智能标签生成失败"),
        error instanceof ApiRequestError && error.code === "ai_not_configured"
          ? translate("请先在“模型与代理”中配置默认模型。")
          : error instanceof Error
            ? error.message
            : translate("AI 标签建议生成失败。")
      );
    } finally {
      if (controllerRef.current === controller) controllerRef.current = null;
    }
  };

  const accessibilityLabel = status === "loading"
    ? translate("正在生成智能标签")
    : status === "success"
      ? translate("智能标签已添加")
      : translate("智能标签");

  return (
    <Pressable
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="button"
      accessibilityState={{ disabled: unavailable || status === "loading" }}
      disabled={unavailable || status === "loading"}
      onPress={() => void generateAndApplyTags()}
      style={[styles.smartTagButton, status === "success" && styles.smartTagButtonSuccess, unavailable && styles.buttonDisabled]}
    >
      {status === "loading"
        ? <ActivityIndicator color="#525b66" size="small" />
        : status === "success"
          ? <Check color="#2a3037" size={17} />
          : <TagPlus color="#363c44" size={18} />}
    </Pressable>
  );
};

export const TagPickerModal = ({
  allowCreate = true,
  dataScope,
  description = "点选已有标签，或输入名称创建新标签",
  headerContent,
  footerContent,
  disabled = false,
  maxSelections = 24,
  onChange,
  onClose,
  selectedTags,
  title = "选择标签",
  visible,
}: {
  allowCreate?: boolean;
  dataScope: string;
  description?: string;
  headerContent?: ReactNode;
  footerContent?: ReactNode;
  disabled?: boolean;
  maxSelections?: number;
  onChange: (tags: string[]) => void;
  onClose: () => void;
  selectedTags: string[];
  title?: string;
  visible: boolean;
}) => {
  const { translate } = useMobileLocale();
  const safeAreaInsets = useSafeAreaInsets();
  const [searchText, setSearchText] = useState("");
  const tagsQuery = useQuery({
    queryKey: ["mobile-tags", dataScope],
    queryFn: () => listLocalTags(dataScope),
    enabled: visible && Boolean(dataScope),
  });
  const normalizedSearch = searchText.trim().replace(/^#/, "");
  const tags = tagsQuery.data?.tags ?? [];
  const visibleTags = tags.filter((tag) => tag.name.toLocaleLowerCase().includes(normalizedSearch.toLocaleLowerCase()));
  const exactMatch = tags.some((tag) => tag.name.toLocaleLowerCase() === normalizedSearch.toLocaleLowerCase());

  useEffect(() => {
    if (visible) {
      setSearchText("");
    }
  }, [visible]);

  const commit = (nextTags: string[]) => onChange(Array.from(new Set(nextTags)).slice(0, maxSelections));
  const toggleTag = (name: string) => {
    if (selectedTags.includes(name)) {
      commit(selectedTags.filter((tag) => tag !== name));
      return;
    }
    commit(maxSelections === 1 ? [name] : [...selectedTags, name]);
  };
  const createTag = () => {
    const additions = parseTags(normalizedSearch);
    if (additions.length === 0) return;
    commit([...selectedTags, ...additions]);
    setSearchText("");
  };

  const isSingleSelect = maxSelections === 1;

  return (
    <Modal animationType="fade" onRequestClose={onClose} transparent visible={visible}>
      <Pressable onPress={onClose} style={styles.actionSheetBackdrop}>
        <Pressable onPress={(event) => event.stopPropagation()} style={[styles.actionSheet, styles.notebookPickerSheet, { paddingBottom: Math.max(12, safeAreaInsets.bottom) }]}>
          <View style={styles.actionSheetHandle} />
          <View style={styles.notebookPickerHeader}>
            <View style={styles.notebookPickerHeaderText}>
              <Text style={styles.actionSheetTitle}>{translate(title)}</Text>
              <Text style={styles.panelLabel}>{translate(description)}</Text>
            </View>
            <Pressable accessibilityLabel="关闭" accessibilityRole="button" disabled={disabled} hitSlop={6} onPress={onClose} style={styles.notebookPickerCloseButton}>
              <X color="#2a3037" size={20} />
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={styles.notebookPickerContent} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} style={styles.notebookPickerScroll}>
            {headerContent}
            {selectedTags.length > 0 ? (
              <View accessibilityLabel="已选标签" style={styles.tagPickerSelectedList}>
                {selectedTags.map((tag) => (
                  <Pressable key={tag} accessibilityLabel={`移除标签 ${tag}`} accessibilityRole="button" disabled={disabled} onPress={() => toggleTag(tag)} style={styles.tagPickerChip}>
                    <Text style={styles.tagPickerChipText}>#{tag}</Text>
                    <X color="#363c44" size={14} />
                  </Pressable>
                ))}
              </View>
            ) : null}

            <View style={styles.notebookPickerSearchBox}>
              <Search color="#64748b" size={18} />
              <TextInput
                accessibilityLabel={allowCreate ? "搜索或输入新标签" : "搜索标签"}
                autoCapitalize="none"
                autoCorrect={false}
                editable={!disabled}
                onChangeText={setSearchText}
                onSubmitEditing={allowCreate ? createTag : undefined}
                placeholder={allowCreate ? "搜索或输入新标签" : "搜索标签"}
                placeholderTextColor="#94a3b8"
                returnKeyType={allowCreate ? "done" : "search"}
                style={styles.notebookPickerSearchInput}
                value={searchText}
              />
              {allowCreate && normalizedSearch && !exactMatch && selectedTags.length < maxSelections ? (
                <Pressable accessibilityLabel={`新建标签 ${normalizedSearch}`} accessibilityRole="button" disabled={disabled} onPress={createTag}>
                  <Text style={styles.tagPickerCreateText}>{translate("新建")}</Text>
                </Pressable>
              ) : null}
            </View>

            {tagsQuery.isLoading ? (
              <ActivityIndicator color="#525b66" style={styles.tagPickerLoading} />
            ) : visibleTags.length === 0 ? (
              <View style={styles.emptyInlinePanel}>
                <Tag color="#94a3b8" size={28} />
                <Text style={styles.mutedText}>{translate(allowCreate ? "没有匹配的现有标签，可直接新建" : "没有匹配的标签")}</Text>
              </View>
            ) : visibleTags.map((tag) => {
              const selected = selectedTags.includes(tag.name);
              return (
                <Pressable
                  key={tag.name}
                  accessibilityLabel={`标签 ${tag.name}`}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  disabled={disabled}
                  onPress={() => toggleTag(tag.name)}
                  style={[styles.notebookPickerRow, selected && styles.notebookPickerRowActive]}
                >
                  {!isSingleSelect ? (
                    <View style={[styles.tagPickerCheckbox, selected && styles.tagPickerCheckboxSelected]}>
                      {selected ? <Check color="#ffffff" size={14} /> : null}
                    </View>
                  ) : null}
                  <Text numberOfLines={1} style={styles.tagPickerRowText}>#{tag.name}</Text>
                  <Text style={styles.panelLabel}>{translate(`${tag.memoCount} 条笔记`)}</Text>
                  {isSingleSelect && selected ? <Check color="#2a3037" size={18} /> : null}
                </Pressable>
              );
            })}
          </ScrollView>
          {footerContent}
        </Pressable>
      </Pressable>
    </Modal>
  );
};

export const MoveSelectionModal = ({
  bottomOffset: _bottomOffset,
  errorMessage,
  isMoving,
  notebooks,
  onClose,
  onMove,
  selectedCount,
  selectedNotebookId,
  visible,
}: {
  bottomOffset?: number;
  errorMessage?: string | null;
  isMoving: boolean;
  notebooks: Notebook[];
  onClose: () => void;
  onMove: (notebookId: string) => void;
  selectedCount: number;
  selectedNotebookId: string;
  visible: boolean;
}) => {
  const safeAreaInsets = useSafeAreaInsets();
  const [searchText, setSearchText] = useState("");
  const [pendingNotebookId, setPendingNotebookId] = useState<string | null>(null);
  const notebookOptions = flattenNotebooks(notebooks);
  const selectedScroll = useAutoCenterSelectedScrollRow(visible, selectedNotebookId);

  useEffect(() => {
    if (visible) {
      setSearchText("");
    } else {
      setPendingNotebookId(null);
    }
  }, [visible]);

  useEffect(() => {
    if (!isMoving) {
      setPendingNotebookId(null);
    }
  }, [isMoving]);

  return (
    <Modal animationType="fade" onRequestClose={onClose} transparent visible={visible}>
      <Pressable onPress={onClose} style={styles.actionSheetBackdrop}>
        <Pressable
          onPress={(event) => event.stopPropagation()}
          style={[styles.listActionSheet, styles.moveSelectionSheet, { paddingBottom: Math.max(12, safeAreaInsets.bottom) }]}
        >
          <View style={styles.actionSheetHandle} />
          <View style={styles.listActionSheetHeader}>
            <View style={styles.listActionSheetHeaderText}>
              <Text style={styles.actionSheetTitle}>移动到笔记本</Text>
              <Text style={styles.actionSheetSubtitle}>{selectedCount > 0 ? `已选择 ${selectedCount} 条` : "选择笔记"}</Text>
            </View>
            <Pressable accessibilityLabel="关闭" accessibilityRole="button" hitSlop={6} onPress={onClose} style={styles.sheetCloseButton}>
              <X color="#2a3037" size={18} />
            </Pressable>
          </View>
          <View style={styles.moveSelectionSearch}>
            <View style={styles.notebookPickerSearchBox}>
              <Search color="#64748b" size={18} />
              <TextInput
                autoCapitalize="none"
                autoCorrect={false}
                onChangeText={setSearchText}
                placeholder="搜索笔记本"
                placeholderTextColor="#94a3b8"
                style={styles.notebookPickerSearchInput}
                value={searchText}
              />
              {searchText ? (
                <Pressable hitSlop={6} onPress={() => setSearchText("")}>
                  <X color="#64748b" size={18} />
                </Pressable>
              ) : null}
            </View>
            {errorMessage ? (
              <View accessibilityLiveRegion="polite" style={styles.moveSelectionErrorBanner}>
                <Text style={styles.moveSelectionErrorText}>{errorMessage}</Text>
              </View>
            ) : null}
          </View>
          <ScrollView
            contentContainerStyle={styles.moveSelectionList}
            onLayout={selectedScroll.onViewportLayout}
            ref={selectedScroll.scrollRef}
            showsVerticalScrollIndicator={false}
            style={styles.listActionSheetScroll}
          >
            <NotebookTreeOptionRows
              collapsible={false}
              compact
              disabled={isMoving}
              emptyIconSize={28}
              notebooks={notebooks}
              onSelect={(notebookId) => {
                setPendingNotebookId(notebookId);
                onMove(notebookId);
              }}
              options={notebookOptions}
              pendingNotebookId={isMoving ? pendingNotebookId : null}
              searchText={searchText}
              showDepthPrefix={false}
              showMemoCount={false}
              selectedNotebookId={selectedNotebookId}
              onRowLayout={selectedScroll.onRowLayout}
            />
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
};

const NotebookTreeOptionRows = ({
  collapsible = true,
  compact = false,
  disabled = false,
  emptyIconSize,
  notebooks,
  onRowLayout,
  onSelect,
  options,
  pendingNotebookId = null,
  searchText,
  selectedNotebookId,
  showDepthPrefix = true,
  showMemoCount = true,
}: {
  collapsible?: boolean;
  compact?: boolean;
  disabled?: boolean;
  emptyIconSize: number;
  notebooks: Notebook[];
  onRowLayout?: (notebookId: string, event: LayoutChangeEvent) => void;
  onSelect: (notebookId: string) => void;
  options: NotebookOption[];
  pendingNotebookId?: string | null;
  searchText: string;
  selectedNotebookId: string;
  showDepthPrefix?: boolean;
  showMemoCount?: boolean;
}) => {
  const [collapsedNotebookIds, setCollapsedNotebookIds] = useState<Set<string>>(() => new Set());
  const searchQuery = searchText.trim();
  const childNotebookIds = getNotebookParentIdSet(notebooks);
  const visibleNotebookOptions = searchQuery
    ? filterNotebookOptions(options, searchText)
    : filterCollapsedNotebookOptions(options, collapsedNotebookIds);

  const toggleNotebookCollapsed = (notebookId: string) => {
    setCollapsedNotebookIds((current) => {
      const next = new Set(current);

      if (next.has(notebookId)) {
        next.delete(notebookId);
      } else {
        next.add(notebookId);
      }

      return next;
    });
  };

  if (visibleNotebookOptions.length === 0) {
    return (
      <View style={styles.emptyInlinePanel}>
        <Folder color="#94a3b8" size={emptyIconSize} />
        <Text style={styles.mutedText}>没有匹配的笔记本</Text>
      </View>
    );
  }

  return (
    <View style={[styles.notebookTreeRows, compact && styles.notebookTreeRowsCompact]}>
      {visibleNotebookOptions.map(({ depth, notebook }) => {
        const isPending = pendingNotebookId === notebook.id;
        const isSelected = selectedNotebookId === notebook.id;
        const isHighlighted = isPending || isSelected;
        return (
        <View
          key={notebook.id}
          onLayout={onRowLayout ? (event) => onRowLayout(notebook.id, event) : undefined}
          style={[
            styles.moveNotebookRow,
            compact && styles.moveNotebookRowCompact,
            isHighlighted && styles.moveNotebookRowActive,
            compact && isHighlighted && styles.moveNotebookRowCompactActive,
            depth > 0 && { marginLeft: Math.min(depth * 14, 42) },
          ]}
        >
          {collapsible && childNotebookIds.has(notebook.id) && !searchQuery ? (
            <Pressable accessibilityRole="button" onPress={() => toggleNotebookCollapsed(notebook.id)} style={styles.notebookTreeToggle}>
              {collapsedNotebookIds.has(notebook.id) ? <ChevronRight color="#64748b" size={17} /> : <ChevronDown color="#64748b" size={17} />}
            </Pressable>
          ) : !collapsible ? (
            <View style={styles.notebookTreeTogglePlaceholder}>
              <Folder color={isHighlighted ? "#2a3037" : "#64748b"} size={17} />
            </View>
          ) : (
            <View style={styles.notebookTreeTogglePlaceholder} />
          )}
          <Pressable disabled={disabled} onPress={() => onSelect(notebook.id)} style={[styles.moveNotebookSelectArea, disabled && !isPending && styles.buttonDisabled]}>
            <Text numberOfLines={1} style={[styles.panelValue, compact && isHighlighted && styles.moveNotebookTextCompactActive]}>
              {showDepthPrefix && depth > 0 ? `${"· ".repeat(depth)}${notebook.name}` : notebook.name}
            </Text>
            {showMemoCount ? <Text style={styles.panelLabel}>{notebook.memoCount} 条笔记</Text> : null}
          </Pressable>
          {isPending ? <ActivityIndicator color="#2a3037" size="small" /> : isSelected ? <Check color="#2a3037" size={18} /> : null}
        </View>
        );
      })}
    </View>
  );
};
