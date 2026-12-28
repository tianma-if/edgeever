import { STARTUP_NOTEBOOK_MODES, type Notebook, type StartupNotebookPreference } from "@edgeever/shared/mobile-native";
import { useEffect, useState, type ReactNode } from "react";
import { Modal, ScrollView, StyleSheet, Switch, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ActivityIndicator, Check, ChevronRight } from "../components/icons";
import { Alert, Pressable, Text } from "../components/LocalizedText";
import {
  clearMobileAttachmentCache,
  formatMobileAttachmentCacheSize,
  getMobileAttachmentCacheBytes,
} from "../lib/mobile-attachments";
import { getMobileCatalog, useMobileLocale } from "../lib/mobile-locale";
import { resolveMobileThemeStyles, useMobileTheme, type MobileResolvedTheme } from "../lib/mobile-theme";
import type { MobileLocalePreference, MobileThemePreference } from "../lib/preferences";
import { NotebookPickerModal } from "./WorkspacePickers";

const MOBILE_THEME_OPTIONS: Array<{ label: string; value: MobileThemePreference }> = [
  { label: "跟随系统", value: "system" },
  { label: "浅色", value: "light" },
  { label: "深色", value: "dark" },
];

const MOBILE_LOCALE_OPTIONS: Array<{ label: string; value: MobileLocalePreference }> = [
  { label: "跟随系统", value: "system" },
  { label: "简体中文", value: "zh-CN" },
  { label: "繁體中文", value: "zh-TW" },
  { label: "English", value: "en-US" },
  { label: "Español", value: "es" },
  { label: "Deutsch", value: "de" },
  { label: "Français", value: "fr" },
  { label: "日本語", value: "ja" },
  { label: "Polski", value: "pl" },
  { label: "Русский", value: "ru" },
];

type PickerSheetKind = "theme" | "locale" | "startupMode" | "startupNotebook" | null;

export type GeneralSettingsPanelProps = {
  active: boolean;
  clipboardUrlDetectionEnabled: boolean;
  imageCompressionEnabled: boolean;
  localePreference: MobileLocalePreference;
  onClipboardUrlDetectionChange: (enabled: boolean) => void;
  onImageCompressionChange: (enabled: boolean) => void;
  onLocalePreferenceChange: (locale: MobileLocalePreference) => void;
  onShowDescendantNotesChange: (enabled: boolean) => void;
  onTapBodyToEditChange: (enabled: boolean) => void;
  showDescendantNotes: boolean;
  showDescendantNotesSaveFailed: boolean;
  startupNotebook: {
    preference: StartupNotebookPreference | null;
    notebooks: Notebook[] | undefined;
    onChange: (preference: StartupNotebookPreference) => void;
    saveFailed: boolean;
    saving: boolean;
  };
  tapBodyToEditEnabled: boolean;
};

export const GeneralSettingsPanel = ({
  active,
  clipboardUrlDetectionEnabled,
  imageCompressionEnabled,
  localePreference,
  onClipboardUrlDetectionChange,
  onImageCompressionChange,
  onLocalePreferenceChange,
  onShowDescendantNotesChange,
  onTapBodyToEditChange,
  showDescendantNotes,
  showDescendantNotesSaveFailed,
  startupNotebook,
  tapBodyToEditEnabled,
}: GeneralSettingsPanelProps) => {
  const { preference: themePreference, resolvedTheme, setPreference: setThemePreference } = useMobileTheme();
  refreshGeneralSettingsThemeStyles(resolvedTheme);
  const { resolvedLocale, translate } = useMobileLocale();
  const startupCopy = getMobileCatalog(resolvedLocale).settings.startupNotebook;
  const [activeSheet, setActiveSheet] = useState<PickerSheetKind>(null);
  const [attachmentCacheBytes, setAttachmentCacheBytes] = useState<number>(0);
  const [clearingAttachmentCache, setClearingAttachmentCache] = useState(false);

  const startupPreference = startupNotebook.preference;
  const startupNotebookOptions = startupNotebook.notebooks ?? [];
  const fixedNotebook = startupNotebookOptions.find(({ id }) => id === startupPreference?.notebookId);
  const activeThemeLabel = MOBILE_THEME_OPTIONS.find((option) => option.value === themePreference)?.label ?? "跟随系统";
  const activeLocaleLabel = MOBILE_LOCALE_OPTIONS.find((option) => option.value === localePreference)?.label ?? "跟随系统";
  const checkIconColor = resolvedTheme === "dark" ? "#f2f2f2" : "#2a3037";
  const chevronColor = "#94a3b8";
  const switchTrackColor = resolvedTheme === "dark"
    ? { false: "#383a3d", true: "#64748b" }
    : { false: "#cbd5e1", true: "#363c44" };
  const switchThumbColor = resolvedTheme === "dark" ? "#f2f2f2" : "#ffffff";
  const switchIosBg = resolvedTheme === "dark" ? "#383a3d" : "#cbd5e1";

  useEffect(() => {
    if (!active) return;
    let mounted = true;
    void getMobileAttachmentCacheBytes()
      .then((bytes) => {
        if (mounted) setAttachmentCacheBytes(bytes);
      })
      .catch(() => undefined);
    return () => {
      mounted = false;
    };
  }, [active]);

  const handleClearAttachmentCache = async () => {
    if (clearingAttachmentCache) return;
    setClearingAttachmentCache(true);
    try {
      await clearMobileAttachmentCache();
      setAttachmentCacheBytes(await getMobileAttachmentCacheBytes().catch(() => 0));
      Alert.alert("附件缓存已清理");
    } catch {
      Alert.alert("操作失败，请稍后再试");
    } finally {
      setClearingAttachmentCache(false);
    }
  };

  return (
    <View style={styles.root}>
      <SettingsSection title="外观与语言">
        <SelectRow
          chevronColor={chevronColor}
          label="外观"
          onPress={() => setActiveSheet("theme")}
          value={activeThemeLabel}
        />
        <RowDivider />
        <SelectRow
          chevronColor={chevronColor}
          label="界面语言"
          onPress={() => setActiveSheet("locale")}
          value={activeLocaleLabel}
        />
      </SettingsSection>

      <SettingsSection title="浏览与编辑">
        <SelectRow
          chevronColor={chevronColor}
          disabled={!startupPreference || startupNotebook.saving}
          errorText={startupNotebook.saveFailed ? startupCopy.saveFailed : undefined}
          label={startupCopy.title}
          onPress={() => setActiveSheet("startupMode")}
          value={startupCopy[startupPreference?.mode ?? "all"]}
        />
        {startupPreference?.mode === "specific" ? (
          <>
            <RowDivider />
            <SelectRow
              chevronColor={chevronColor}
              disabled={!startupNotebookOptions.length || startupNotebook.saving}
              label={startupCopy.chooseNotebook}
              onPress={() => setActiveSheet("startupNotebook")}
              subtitle={startupNotebook.notebooks && startupPreference.notebookId && !fixedNotebook ? startupCopy.missing : undefined}
              value={fixedNotebook?.name ?? startupCopy.chooseNotebook}
            />
          </>
        ) : null}
        <RowDivider />
        <SwitchRow
          accessibilityLabel={translate("是否在父笔记本中显示子笔记本中的笔记")}
          errorText={showDescendantNotesSaveFailed ? "无法保存“父笔记本中显示子笔记本笔记”设置，请稍后重试" : undefined}
          iosBg={switchIosBg}
          onValueChange={onShowDescendantNotesChange}
          subtitle="查看父笔记本时，一并列出子笔记本中的笔记。"
          thumbColor={switchThumbColor}
          title="父笔记本中显示子笔记本笔记"
          trackColor={switchTrackColor}
          value={showDescendantNotes}
        />
        <RowDivider />
        <SwitchRow
          accessibilityLabel={translate("是否在阅读页点击正文直接进入编辑")}
          iosBg={switchIosBg}
          onValueChange={onTapBodyToEditChange}
          subtitle="阅读时轻点正文即可落光标编辑；关闭时需双击或点编辑按钮。"
          thumbColor={switchThumbColor}
          title="点击正文直接进入编辑"
          trackColor={switchTrackColor}
          value={tapBodyToEditEnabled}
        />
        <RowDivider />
        <SwitchRow
          accessibilityLabel={translate("是否在切回应用时识别剪贴板链接")}
          iosBg={switchIosBg}
          onValueChange={onClipboardUrlDetectionChange}
          subtitle="切回应用时检测网页链接并提示剪藏；关闭可减少系统读取提示。"
          thumbColor={switchThumbColor}
          title="切回应用时识别剪贴板链接"
          trackColor={switchTrackColor}
          value={clipboardUrlDetectionEnabled}
        />
      </SettingsSection>

      <SettingsSection title="媒体与存储">
        <SwitchRow
          accessibilityLabel={translate("是否压缩笔记内图片")}
          iosBg={switchIosBg}
          onValueChange={onImageCompressionChange}
          subtitle="上传前将大图转为 WebP，保留长截图清晰度并跳过小图与动图。"
          thumbColor={switchThumbColor}
          title="压缩笔记内图片"
          trackColor={switchTrackColor}
          value={imageCompressionEnabled}
        />
        <RowDivider />
        <View style={styles.listRow}>
          <View style={styles.rowCopy}>
            <Text style={styles.rowTitle}>附件缓存</Text>
            <Text style={styles.rowSubtitle}>
              {`已缓存 ${formatMobileAttachmentCacheSize(attachmentCacheBytes)}（上限 500 MB）`}
            </Text>
          </View>
          <Pressable
            accessibilityLabel={translate("清理附件缓存")}
            accessibilityRole="button"
            disabled={clearingAttachmentCache || attachmentCacheBytes === 0}
            hitSlop={6}
            onPress={() => void handleClearAttachmentCache()}
            style={({ pressed }) => [
              styles.inlineActionButton,
              (clearingAttachmentCache || attachmentCacheBytes === 0) && styles.disabled,
              pressed && styles.pressed,
            ]}
          >
            {clearingAttachmentCache ? (
              <ActivityIndicator color={checkIconColor} size="small" />
            ) : (
              <Text style={styles.inlineActionButtonText}>清理</Text>
            )}
          </Pressable>
        </View>
      </SettingsSection>

      <OptionPickerSheet
        checkColor={checkIconColor}
        onClose={() => setActiveSheet(null)}
        onSelect={(value) => {
          setThemePreference(value);
          setActiveSheet(null);
        }}
        options={MOBILE_THEME_OPTIONS}
        selectedValue={themePreference}
        title="外观"
        visible={activeSheet === "theme"}
      />

      <OptionPickerSheet
        checkColor={checkIconColor}
        onClose={() => setActiveSheet(null)}
        onSelect={(value) => {
          onLocalePreferenceChange(value);
          setActiveSheet(null);
        }}
        options={MOBILE_LOCALE_OPTIONS}
        scrollable
        selectedValue={localePreference}
        title="界面语言"
        visible={activeSheet === "locale"}
      />

      {startupPreference ? (
        <OptionPickerSheet
          checkColor={checkIconColor}
          onClose={() => setActiveSheet(null)}
          onSelect={(mode) => {
            setActiveSheet(null);
            startupNotebook.onChange({ ...startupPreference, mode });
          }}
          options={STARTUP_NOTEBOOK_MODES.map((mode) => ({ label: startupCopy[mode], value: mode }))}
          selectedValue={startupPreference.mode}
          title={startupCopy.title}
          visible={activeSheet === "startupMode"}
        />
      ) : null}

      {activeSheet === "startupNotebook" && startupPreference ? (
        <NotebookPickerModal
          activeNotebookId={fixedNotebook?.id ?? ""}
          includeAllNotes={false}
          notebooks={startupNotebookOptions}
          onClose={() => setActiveSheet(null)}
          onSelect={(notebookId) => {
            setActiveSheet(null);
            startupNotebook.onChange({ ...startupPreference, notebookId });
          }}
          title={startupCopy.chooseNotebook}
          visible
        />
      ) : null}
    </View>
  );
};

const SettingsSection = ({ children, title }: { children: ReactNode; title: string }) => (
  <View style={styles.sectionBlock}>
    <Text style={styles.sectionEyebrow}>{title}</Text>
    <View style={styles.groupedCard}>{children}</View>
  </View>
);

const RowDivider = () => <View style={styles.rowDivider} />;

const SelectRow = ({
  chevronColor,
  disabled = false,
  errorText,
  label,
  onPress,
  subtitle,
  value,
}: {
  chevronColor: string;
  disabled?: boolean;
  errorText?: string;
  label: string;
  onPress: () => void;
  subtitle?: string;
  value: string;
}) => (
  <Pressable
    accessibilityLabel={label}
    accessibilityRole="button"
    disabled={disabled}
    onPress={onPress}
    style={({ pressed }) => [
      styles.selectRow,
      disabled && styles.disabled,
      pressed && styles.pressed,
    ]}
  >
    <View style={styles.rowCopy}>
      <Text style={styles.rowTitle}>{label}</Text>
      {subtitle ? <Text style={styles.rowSubtitle}>{subtitle}</Text> : null}
      {errorText ? <Text accessibilityRole="alert" style={styles.errorText}>{errorText}</Text> : null}
    </View>
    <View style={styles.rowTrailing}>
      <Text numberOfLines={1} style={styles.rowValue}>{value}</Text>
      <ChevronRight color={chevronColor} size={16} />
    </View>
  </Pressable>
);

const SwitchRow = ({
  accessibilityLabel,
  errorText,
  iosBg,
  onValueChange,
  subtitle,
  thumbColor,
  title,
  trackColor,
  value,
}: {
  accessibilityLabel: string;
  errorText?: string;
  iosBg: string;
  onValueChange: (next: boolean) => void;
  subtitle?: string;
  thumbColor: string;
  title: string;
  trackColor: { false: string; true: string };
  value: boolean;
}) => (
  <View style={styles.listRow}>
    <Pressable
      accessibilityRole="switch"
      accessibilityState={{ checked: value }}
      onPress={() => onValueChange(!value)}
      style={({ pressed }) => [styles.rowCopyPressable, pressed && styles.pressed]}
    >
      <Text style={styles.rowTitle}>{title}</Text>
      {subtitle ? <Text style={styles.rowSubtitle}>{subtitle}</Text> : null}
      {errorText ? <Text accessibilityRole="alert" style={styles.errorText}>{errorText}</Text> : null}
    </Pressable>
    <View style={styles.switchWrap}>
      <Switch
        accessibilityLabel={accessibilityLabel}
        ios_backgroundColor={iosBg}
        onValueChange={onValueChange}
        thumbColor={thumbColor}
        trackColor={trackColor}
        value={value}
      />
    </View>
  </View>
);

const OptionPickerSheet = <T extends string>({
  checkColor,
  onClose,
  onSelect,
  options,
  scrollable = false,
  selectedValue,
  title,
  visible,
}: {
  checkColor: string;
  onClose: () => void;
  onSelect: (value: T) => void;
  options: Array<{ label: string; value: T }>;
  scrollable?: boolean;
  selectedValue: T;
  title: string;
  visible: boolean;
}) => {
  const insets = useSafeAreaInsets();
  const list = options.map((option) => {
    const active = option.value === selectedValue;
    return (
      <Pressable
        accessibilityRole="radio"
        accessibilityState={{ checked: active }}
        key={option.value}
        onPress={() => onSelect(option.value)}
        style={({ pressed }) => [
          styles.sheetOption,
          active && styles.sheetOptionActive,
          pressed && styles.pressed,
        ]}
      >
        <Text style={[styles.sheetOptionText, active && styles.sheetOptionTextActive]}>{option.label}</Text>
        {active ? <Check color={checkColor} size={17} /> : null}
      </Pressable>
    );
  });

  return (
    <Modal animationType="fade" onRequestClose={onClose} statusBarTranslucent transparent visible={visible}>
      <Pressable onPress={onClose} style={styles.sheetBackdrop}>
        <Pressable
          onPress={(event) => event.stopPropagation()}
          style={[styles.sheetCard, { paddingBottom: Math.max(24, insets.bottom + 12) }]}
        >
          <View style={styles.sheetHandle} />
          <Text style={styles.sheetTitle}>{title}</Text>
          {scrollable ? (
            <ScrollView style={styles.sheetScroll} showsVerticalScrollIndicator={false}>
              <View style={styles.sheetOptionList}>{list}</View>
            </ScrollView>
          ) : (
            <View style={styles.sheetOptionList}>{list}</View>
          )}
        </Pressable>
      </Pressable>
    </Modal>
  );
};

const baseGeneralSettingsStyles = StyleSheet.create({
  root: { gap: 20 },
  sectionBlock: { gap: 0 },
  sectionEyebrow: {
    color: "#64748b",
    fontSize: 12,
    fontWeight: "600",
    marginBottom: 8,
    paddingHorizontal: 6,
  },
  groupedCard: {
    backgroundColor: "#ffffff",
    borderColor: "#e2e8f0",
    borderRadius: 16,
    borderWidth: 1,
    elevation: 1,
    overflow: "hidden",
    shadowColor: "#2a3037",
    shadowOffset: { height: 1, width: 0 },
    shadowOpacity: 0.04,
    shadowRadius: 3,
  },
  rowDivider: {
    backgroundColor: "#f1f5f9",
    height: 1,
    marginLeft: 16,
  },
  selectRow: {
    alignItems: "center",
    borderRadius: 8,
    flexDirection: "row",
    gap: 12,
    justifyContent: "space-between",
    minHeight: 54,
    paddingHorizontal: 16,
    paddingVertical: 13,
  },
  listRow: {
    alignItems: "center",
    flexDirection: "row",
    gap: 14,
    justifyContent: "space-between",
    minHeight: 58,
    paddingHorizontal: 16,
    paddingVertical: 13,
  },
  rowCopy: {
    flex: 1,
    gap: 3,
    minWidth: 0,
  },
  rowCopyPressable: {
    borderRadius: 8,
    flex: 1,
    gap: 3,
    minWidth: 0,
  },
  switchWrap: {
    alignItems: "center",
    justifyContent: "center",
  },
  rowTitle: {
    color: "#2a3037",
    fontSize: 14,
    fontWeight: "600",
  },
  rowSubtitle: {
    color: "#64748b",
    fontSize: 12,
    lineHeight: 17,
  },
  rowTrailing: {
    alignItems: "center",
    flexDirection: "row",
    flexShrink: 1,
    gap: 4,
    maxWidth: "50%",
  },
  rowValue: {
    color: "#64748b",
    flexShrink: 1,
    fontSize: 14,
  },
  errorText: {
    color: "#dc2626",
    fontSize: 12,
    fontWeight: "500",
    lineHeight: 17,
    marginTop: 2,
  },
  inlineActionButton: {
    alignItems: "center",
    backgroundColor: "#f1f5f9",
    borderColor: "#e2e8f0",
    borderRadius: 9,
    borderWidth: 1,
    justifyContent: "center",
    minHeight: 36,
    minWidth: 58,
    paddingHorizontal: 12,
  },
  inlineActionButtonText: {
    color: "#363c44",
    fontSize: 13,
    fontWeight: "600",
  },
  sheetBackdrop: {
    backgroundColor: "rgba(15, 23, 42, 0.36)",
    flex: 1,
    justifyContent: "flex-end",
  },
  sheetCard: {
    backgroundColor: "#ffffff",
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingBottom: 24,
    paddingHorizontal: 16,
    paddingTop: 10,
  },
  sheetHandle: {
    alignSelf: "center",
    backgroundColor: "#cbd5e1",
    borderRadius: 999,
    height: 4,
    marginBottom: 10,
    width: 36,
  },
  sheetTitle: {
    color: "#2a3037",
    fontSize: 15,
    fontWeight: "700",
    marginBottom: 8,
    paddingHorizontal: 4,
  },
  sheetScroll: {
    maxHeight: 380,
  },
  sheetOptionList: {
    gap: 2,
  },
  sheetOption: {
    alignItems: "center",
    borderRadius: 10,
    flexDirection: "row",
    justifyContent: "space-between",
    minHeight: 46,
    paddingHorizontal: 12,
  },
  sheetOptionActive: {
    backgroundColor: "#f1f5f9",
  },
  sheetOptionText: {
    color: "#363c44",
    flex: 1,
    fontSize: 15,
  },
  sheetOptionTextActive: {
    color: "#2a3037",
    fontWeight: "600",
  },
  disabled: { opacity: 0.42 },
  pressed: { opacity: 0.72 },
});

let styles = baseGeneralSettingsStyles;
let generalSettingsStylesTheme: MobileResolvedTheme = "light";

const refreshGeneralSettingsThemeStyles = (theme: MobileResolvedTheme) => {
  if (generalSettingsStylesTheme !== theme) {
    styles = resolveMobileThemeStyles(baseGeneralSettingsStyles, theme);
    generalSettingsStylesTheme = theme;
  }
};
