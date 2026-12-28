import { useMemo } from "react";
import {
  NOTE_IMAGE_BACKGROUND_COLORS,
  NOTE_IMAGE_THEMES,
  getNoteImageTemplates,
} from "@edgeever/shared/note-image-card";
import { Image as RNImage, Modal, Platform, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ActivityIndicator, ChevronDown, ChevronLeft, Download, Share2, X } from "../../components/icons";
import { Pressable, Text } from "../../components/LocalizedText";
import MobileNoteImageFontPicker from "../../components/MobileNoteImageFontPicker";
import type { NoteImagePreferences } from "@edgeever/shared/note-image-preferences";
import { SAFE_DOM_WEBVIEW_PROPS } from "../../lib/mobile-dom";
import { formatMobileCopy, getMobileCatalog, type MobileLocale } from "../../lib/mobile-locale";
import { resolveMobileThemeStyles } from "../../lib/mobile-theme";
import { getMobileNoteImageFontLabel } from "../../lib/note-image-font-options";
import { styles } from "../workspace-styles";
import type { ExportMemoImageOptions, MobilePreparedNoteImage } from "./useMemoImageExport";

const ANDROID_SYSTEM_NAVIGATION_FALLBACK = 48;

const MOBILE_THEME_OPTIONS = getNoteImageTemplates({ includePro: false }).map(({ id }) => ({
  id,
  previewBg: NOTE_IMAGE_BACKGROUND_COLORS[id],
}));

export const MemoDetailImageShareModal = ({
  closeImagePreview,
  closeImageShareOptions,
  exportMemoImage,
  imageExportStage,
  imageFontStatus,
  imageSavePickerOpen,
  imageShareFontPickerOpen,
  imageShareOptionsOpen,
  imageSharePreferences,
  imageSharePreferencesReady,
  isExportingImage,
  preparedNoteImage,
  resolvedLocale,
  resolvedTheme,
  retryFontExport,
  safeAreaBottom,
  savePreparedNoteImage,
  savedImagePath,
  setImageShareFontPickerOpen,
  setImageSharePreference,
  sharePreparedNoteImage,
  viewerReady,
}: {
  closeImagePreview: () => void;
  closeImageShareOptions: () => void;
  exportMemoImage: (format: "jpeg" | "png", options?: ExportMemoImageOptions) => void;
  imageExportStage: "prepare" | "render" | "transfer";
  imageFontStatus: "loading" | "fallback" | "ready";
  imageSavePickerOpen: boolean;
  imageShareFontPickerOpen: boolean;
  imageShareOptionsOpen: boolean;
  imageSharePreferences: NoteImagePreferences;
  imageSharePreferencesReady: boolean;
  isExportingImage: boolean;
  preparedNoteImage: MobilePreparedNoteImage | null;
  resolvedLocale: MobileLocale;
  resolvedTheme: "light" | "dark";
  retryFontExport: () => void;
  safeAreaBottom: number;
  savePreparedNoteImage: (prepared: MobilePreparedNoteImage) => Promise<void>;
  savedImagePath: string | null;
  setImageShareFontPickerOpen: (open: boolean) => void;
  setImageSharePreference: <K extends keyof NoteImagePreferences>(key: K, value: NoteImagePreferences[K]) => void;
  sharePreparedNoteImage: (prepared: MobilePreparedNoteImage) => Promise<void>;
  viewerReady: boolean;
}) => {
  const imageShareStyles = useMemo(() => resolveMobileThemeStyles(baseImageShareStyles, resolvedTheme), [resolvedTheme]);
  const {
    format: imageShareFormat,
    theme: imageShareTheme,
    fontStyle: imageShareFontStyle,
    fontSize: imageShareFontSize,
    cardWidth: imageShareCardWidth,
    showTitle: imageShareTitle,
    showNotebook: imageShareNotebook,
    showTags: imageShareTags,
    showUpdatedAt: imageShareUpdatedAt,
    showBranding: imageShareBranding,
  } = imageSharePreferences;
  const imageShareFontLabel = getMobileNoteImageFontLabel(
    imageShareFontStyle,
    imageShareTheme,
    getMobileCatalog(resolvedLocale).editor.imageShare,
  );

  return (
    <Modal
      animationType="fade"
      onRequestClose={preparedNoteImage ? closeImagePreview : imageShareFontPickerOpen ? () => setImageShareFontPickerOpen(false) : closeImageShareOptions}
      transparent
      visible={!imageSavePickerOpen && (imageShareOptionsOpen || Boolean(preparedNoteImage))}
    >
      {preparedNoteImage ? (
        <SafeAreaView style={imageShareStyles.previewSafeArea}>
          <View style={imageShareStyles.previewHeader}>
            <Text style={imageShareStyles.previewTitle}>{getMobileCatalog(resolvedLocale).mobile.imageShare.preview}</Text>
            <Pressable accessibilityLabel={getMobileCatalog(resolvedLocale).mobile.imageShare.closePreview} accessibilityRole="button" onPress={closeImagePreview} style={imageShareStyles.previewCloseButton}>
              <X color="#2a3037" size={22} />
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={imageShareStyles.previewScrollContent} style={imageShareStyles.previewScroll}>
            {/* The exporter caps images at 12 MP / 15,000 px. Keep those pixels:
                Android's default decoder downsamples tall images into unreadable text. */}
            <RNImage
              resizeMethod="none"
              resizeMode="contain"
              source={{ uri: preparedNoteImage.uri }}
              style={[
                imageShareStyles.previewImage,
                preparedNoteImage.width > 0 && preparedNoteImage.height > 0
                  ? { aspectRatio: preparedNoteImage.width / preparedNoteImage.height, minHeight: 0 }
                  : null,
              ]}
            />
            {preparedNoteImage.fontFallback || isExportingImage ? (
              <View accessibilityLiveRegion="polite">
                <Text style={imageShareStyles.previewWarning}>{isExportingImage
                  ? getMobileCatalog(resolvedLocale).fontLoad.templateLoading
                  : getMobileCatalog(resolvedLocale).fontLoad.templateFallback}</Text>
                {!isExportingImage ? (
                  <Pressable accessibilityRole="button" onPress={retryFontExport} style={imageShareStyles.previewSecondaryButton}>
                    <Text style={imageShareStyles.previewSecondaryButtonText}>{getMobileCatalog(resolvedLocale).fontLoad.retry}</Text>
                  </Pressable>
                ) : null}
              </View>
            ) : null}
            {preparedNoteImage.failedImages > 0 ? (
              <Text style={imageShareStyles.previewWarning}>
                {formatMobileCopy(getMobileCatalog(resolvedLocale).mobile.imageShare.imagesOmitted, { failed: preparedNoteImage.failedImages, total: preparedNoteImage.totalImages })}
              </Text>
            ) : null}
            {preparedNoteImage.height > 12_000 ? (
              <Text style={imageShareStyles.previewWarning}>
                {getMobileCatalog(resolvedLocale).mobile.imageShare.longImageWarning}
              </Text>
            ) : null}
          </ScrollView>
          <View style={imageShareStyles.previewActions}>
            <Pressable accessibilityRole="button" onPress={() => void savePreparedNoteImage(preparedNoteImage)} style={imageShareStyles.previewSecondaryButton}>
              <Download color="#2a3037" size={18} />
              <Text style={imageShareStyles.previewSecondaryButtonText}>{getMobileCatalog(resolvedLocale).mobile.imageShare.save}</Text>
            </Pressable>
            <Pressable accessibilityRole="button" onPress={() => void sharePreparedNoteImage(preparedNoteImage)} style={imageShareStyles.previewPrimaryButton}>
              <Share2 color="#ffffff" size={18} />
              <Text style={imageShareStyles.previewPrimaryButtonText}>{getMobileCatalog(resolvedLocale).mobile.imageShare.share}</Text>
            </Pressable>
          </View>
          {savedImagePath ? (
            <View accessibilityLiveRegion="polite" pointerEvents="none" style={imageShareStyles.savedImageTipContainer}>
              <View style={imageShareStyles.savedImageTip}>
                <Text style={imageShareStyles.savedImageTipTitle}>{getMobileCatalog(resolvedLocale).mobile.imageShare.savedTo}</Text>
                <Text style={imageShareStyles.savedImageTipPath}>{savedImagePath}</Text>
              </View>
            </View>
          ) : null}
        </SafeAreaView>
      ) : (
        <Pressable
          onPress={imageShareFontPickerOpen ? () => setImageShareFontPickerOpen(false) : closeImageShareOptions}
          style={[
            styles.actionSheetBackdrop,
            { paddingBottom: Math.max(safeAreaBottom, Platform.OS === "android" ? ANDROID_SYSTEM_NAVIGATION_FALLBACK : 0) },
          ]}
        >
          <Pressable onPress={(event) => event.stopPropagation()} style={[styles.actionSheet, imageShareStyles.sheetContainer]}>
            <View style={styles.actionSheetHandle} />
            {imageShareFontPickerOpen ? (
              <View style={imageShareStyles.fontPicker}>
                <View style={imageShareStyles.fontPickerHeader}>
                  <Pressable accessibilityRole="button" accessibilityLabel={getMobileCatalog(resolvedLocale).mobile.imageShare.backToSettings} onPress={() => setImageShareFontPickerOpen(false)} style={imageShareStyles.previewCloseButton}>
                    <ChevronLeft color="#2a3037" size={22} />
                  </Pressable>
                  <Text style={imageShareStyles.previewTitle}>{getMobileCatalog(resolvedLocale).editor.imageShare.fontStyle}</Text>
                </View>
                <MobileNoteImageFontPicker
                  selected={imageShareFontStyle}
                  theme={imageShareTheme}
                  chinese={resolvedLocale === "zh-CN"}
                  copy={{
                    fontStyles: getMobileCatalog(resolvedLocale).editor.imageShare.fontStyles,
                    templateFonts: getMobileCatalog(resolvedLocale).editor.imageShare.templateFonts,
                    title: getMobileCatalog(resolvedLocale).editor.imageShare.fontStyle,
                    loadingPreview: getMobileCatalog(resolvedLocale).mobile.imageShare.loadingPreview,
                    previewUnavailable: getMobileCatalog(resolvedLocale).mobile.imageShare.previewUnavailable,
                  }}
                  onSelect={async (font) => {
                    setImageSharePreference("fontStyle", font);
                    setImageShareFontPickerOpen(false);
                  }}
                  dom={{ ...SAFE_DOM_WEBVIEW_PROPS, scrollEnabled: false, style: { flex: 1 } }}
                />
              </View>
            ) : null}
            <View style={[imageShareStyles.settingsContent, imageShareFontPickerOpen && imageShareStyles.hidden]}>
              <Text style={styles.actionSheetTitle}>{getMobileCatalog(resolvedLocale).editor.imageShare.title}</Text>
              <ScrollView contentContainerStyle={imageShareStyles.optionsContent} showsVerticalScrollIndicator={false} style={imageShareStyles.optionsScroll}>
                {imageSharePreferencesReady ? <>
                  <Text style={styles.actionSheetSectionTitle}>{getMobileCatalog(resolvedLocale).editor.imageShare.theme}</Text>
                  <View style={imageShareStyles.themeGrid}>
                    {MOBILE_THEME_OPTIONS.map((item) => {
                      const isSelected = imageShareTheme === item.id;
                      const label = getMobileCatalog(resolvedLocale).editor.imageShare.themes[item.id];
                      return (
                        <Pressable
                          key={item.id}
                          accessibilityRole="button"
                          accessibilityState={{ selected: isSelected }}
                          onPress={() => setImageSharePreference("theme", item.id)}
                          style={[
                            imageShareStyles.themeCard,
                            { backgroundColor: item.previewBg },
                            isSelected && imageShareStyles.themeCardActive,
                          ]}
                        >
                          <View accessibilityElementsHidden style={{ width: 46, padding: 5, borderRadius: 3, backgroundColor: NOTE_IMAGE_THEMES[item.id].cardBg, borderWidth: 1, borderColor: NOTE_IMAGE_THEMES[item.id].dividerColor }}>
                            <View style={{ height: 3, width: 28, backgroundColor: NOTE_IMAGE_THEMES[item.id].headingColor, marginBottom: 4 }} />
                            <View style={{ height: 2, width: 32, backgroundColor: NOTE_IMAGE_THEMES[item.id].textColor, marginBottom: 4 }} />
                            <View style={{ height: 6, borderLeftWidth: 2, borderLeftColor: NOTE_IMAGE_THEMES[item.id].quoteBorder, backgroundColor: NOTE_IMAGE_THEMES[item.id].quoteBg }} />
                          </View>
                          <Text numberOfLines={1} style={[imageShareStyles.themeLabel, { color: item.id === "black-sun" ? "#f8fafc" : "#1f2937" }, isSelected && imageShareStyles.themeLabelActive]}>
                            {label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>

                  <Text style={styles.actionSheetSectionTitle}>{getMobileCatalog(resolvedLocale).mobile.imageShare.fontSize}</Text>
                  <View style={imageShareStyles.choiceRow}>
                    {([
                      ["sm", getMobileCatalog(resolvedLocale).editor.imageShare.fontSizes.sm],
                      ["md", getMobileCatalog(resolvedLocale).editor.imageShare.fontSizes.md],
                      ["lg", getMobileCatalog(resolvedLocale).editor.imageShare.fontSizes.lg],
                    ] as const).map(([value, label]) => (
                      <Pressable key={value} accessibilityRole="button" onPress={() => setImageSharePreference("fontSize", value)} style={[imageShareStyles.choice, imageShareFontSize === value && imageShareStyles.choiceActive]}>
                        <Text style={[imageShareStyles.choiceText, imageShareFontSize === value && imageShareStyles.choiceTextActive]}>{label}</Text>
                      </Pressable>
                    ))}
                  </View>

                  <Text style={styles.actionSheetSectionTitle}>{getMobileCatalog(resolvedLocale).mobile.imageShare.cardWidth}</Text>
                  <View style={imageShareStyles.choiceRow}>
                    {([
                      ["compact", getMobileCatalog(resolvedLocale).editor.imageShare.fontSizes.sm],
                      ["standard", getMobileCatalog(resolvedLocale).editor.imageShare.fontSizes.md],
                      ["wide", getMobileCatalog(resolvedLocale).mobile.imageShare.wide],
                    ] as const).map(([value, label]) => (
                      <Pressable key={value} accessibilityRole="button" onPress={() => setImageSharePreference("cardWidth", value)} style={[imageShareStyles.choice, imageShareCardWidth === value && imageShareStyles.choiceActive]}>
                        <Text style={[imageShareStyles.choiceText, imageShareCardWidth === value && imageShareStyles.choiceTextActive]}>{label}</Text>
                      </Pressable>
                    ))}
                  </View>

                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`${getMobileCatalog(resolvedLocale).editor.imageShare.fontStyle}: ${imageShareFontLabel}`}
                    accessibilityHint={getMobileCatalog(resolvedLocale).mobile.imageShare.openFontPicker}
                    onPress={() => setImageShareFontPickerOpen(true)}
                    style={imageShareStyles.fontSelector}
                  >
                    <Text style={imageShareStyles.optionLabel}>{getMobileCatalog(resolvedLocale).editor.imageShare.fontStyle}</Text>
                    <Text style={imageShareStyles.fontSelectorValue}>
                      {imageShareFontLabel}
                    </Text>
                    <ChevronDown color="#64748b" size={18} />
                  </Pressable>

                  <Text style={imageShareStyles.choiceText}>{getMobileCatalog(resolvedLocale).mobile.imageShare.fontDownloadNotice}</Text>

                  <Text style={styles.actionSheetSectionTitle}>{getMobileCatalog(resolvedLocale).editor.imageShare.metadata}</Text>
                  {([
                    [getMobileCatalog(resolvedLocale).editor.imageShare.fields.title, imageShareTitle, "showTitle"],
                    [getMobileCatalog(resolvedLocale).editor.imageShare.fields.notebook, imageShareNotebook, "showNotebook"],
                    [getMobileCatalog(resolvedLocale).mobile.imageShare.tags, imageShareTags, "showTags"],
                    [getMobileCatalog(resolvedLocale).editor.imageShare.fields.updatedAt, imageShareUpdatedAt, "showUpdatedAt"],
                    [getMobileCatalog(resolvedLocale).editor.imageShare.fields.branding, imageShareBranding, "showBranding"],
                  ] as const).map(([label, selected, preferenceKey]) => (
                    <Pressable key={label} accessibilityRole="checkbox" accessibilityState={{ checked: selected }} onPress={() => setImageSharePreference(preferenceKey, !selected)} style={imageShareStyles.optionRow}>
                      <Text style={imageShareStyles.optionLabel}>{label}</Text>
                      <Text style={imageShareStyles.optionCheck}>{selected ? "✓" : ""}</Text>
                    </Pressable>
                  ))}

                  <Text style={styles.actionSheetSectionTitle}>{getMobileCatalog(resolvedLocale).mobile.imageShare.format}</Text>
                  <View style={imageShareStyles.choiceRow}>
                    {(["png", "jpeg"] as const).map((value) => (
                      <Pressable key={value} accessibilityRole="button" onPress={() => setImageSharePreference("format", value)} style={[imageShareStyles.formatChoice, imageShareFormat === value && imageShareStyles.choiceActive]}>
                        <Text style={[imageShareStyles.choiceText, imageShareFormat === value && imageShareStyles.choiceTextActive]}>
                          {value === "png"
                            ? getMobileCatalog(resolvedLocale).mobile.imageShare.pngOption
                            : getMobileCatalog(resolvedLocale).mobile.imageShare.jpegOption}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                </> : <ActivityIndicator />}
              </ScrollView>
              <View style={imageShareStyles.sheetFooter}>
                <Pressable
                  accessibilityRole="button"
                  disabled={isExportingImage || !viewerReady || !imageSharePreferencesReady}
                  onPress={() => {
                    exportMemoImage(imageShareFormat, {
                      theme: imageShareTheme,
                      fontStyle: imageShareFontStyle,
                      fontSize: imageShareFontSize,
                      cardWidth: imageShareCardWidth,
                      showTitle: imageShareTitle,
                      showNotebook: imageShareNotebook,
                      showTags: imageShareTags,
                      showUpdatedAt: imageShareUpdatedAt,
                      showBranding: imageShareBranding,
                      intent: "preview",
                    });
                  }}
                  style={[imageShareStyles.shareButton, (isExportingImage || !viewerReady || !imageSharePreferencesReady) && styles.buttonDisabled]}
                >
                  {isExportingImage ? <ActivityIndicator color="#ffffff" size="small" /> : <Share2 color="#ffffff" size={18} />}
                  <Text style={imageShareStyles.shareButtonText}>
                    {isExportingImage
                      ? (imageFontStatus === "loading" ? getMobileCatalog(resolvedLocale).mobile.imageShare.loadingFont : imageExportStage === "render"
                        ? getMobileCatalog(resolvedLocale).mobile.imageShare.rendering
                        : imageExportStage === "transfer"
                          ? getMobileCatalog(resolvedLocale).mobile.imageShare.savingPreview
                          : getMobileCatalog(resolvedLocale).mobile.imageShare.preparingImage)
                      : !viewerReady
                        ? getMobileCatalog(resolvedLocale).mobile.imageShare.preparingNote
                        : getMobileCatalog(resolvedLocale).mobile.imageShare.generatePreview}
                  </Text>
                </Pressable>
              </View>
            </View>
          </Pressable>
        </Pressable>
      )}
    </Modal>
  );
};

const baseImageShareStyles = StyleSheet.create({
  sheetContainer: {
    height: "85%",
    paddingBottom: 16,
  },
  optionsContent: {
    paddingBottom: 16,
  },
  optionsScroll: {
    flex: 1,
  },
  sheetFooter: {
    borderTopColor: "#e2e8f0",
    borderTopWidth: 1,
    paddingTop: 12,
  },
  themeGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  themeCard: {
    width: "47%",
    minWidth: 120,
    flexGrow: 1,
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 9,
    paddingHorizontal: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#e2e8f0",
  },
  themeCardActive: {
    borderColor: "#2a3037",
    borderWidth: 2,
  },
  themeLabel: {
    color: "#334155",
    fontSize: 12,
    fontWeight: "600",
  },
  themeLabelActive: {
    fontWeight: "700",
  },
  choice: {
    alignItems: "center",
    borderColor: "#cbd5e1",
    borderRadius: 8,
    borderWidth: 1,
    flex: 1,
    justifyContent: "center",
    minHeight: 40,
    paddingHorizontal: 8,
    backgroundColor: "#f8fafc",
  },
  choiceActive: {
    borderColor: "#2a3037",
    borderWidth: 2,
    backgroundColor: "#ffffff",
  },
  choiceRow: {
    flexDirection: "row",
    gap: 8,
  },
  settingsContent: {
    flex: 1,
  },
  hidden: {
    display: "none",
  },
  fontPicker: {
    flex: 1,
  },
  fontPickerHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingBottom: 12,
  },
  fontSelector: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 52,
    marginTop: 16,
    marginBottom: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: "#cbd5e1",
    borderRadius: 8,
    backgroundColor: "#f8fafc",
  },
  fontSelectorValue: {
    color: "#64748b",
    fontSize: 14,
    flexShrink: 1,
    textAlign: "right",
  },
  choiceText: {
    color: "#64748b",
    fontSize: 13,
    fontWeight: "600",
  },
  choiceTextActive: {
    color: "#2a3037",
    fontWeight: "700",
  },
  formatChoice: {
    alignItems: "center",
    borderColor: "#cbd5e1",
    borderRadius: 8,
    borderWidth: 1,
    flex: 1,
    justifyContent: "center",
    minHeight: 42,
    paddingHorizontal: 8,
    backgroundColor: "#f8fafc",
  },
  optionCheck: {
    color: "#2a3037",
    fontSize: 18,
    fontWeight: "800",
    width: 24,
  },
  optionLabel: {
    color: "#2a3037",
    flex: 1,
    fontSize: 14,
    fontWeight: "600",
  },
  optionRow: {
    alignItems: "center",
    flexDirection: "row",
    minHeight: 38,
    paddingHorizontal: 8,
  },
  shareButton: {
    alignItems: "center",
    backgroundColor: "#2a3037",
    borderRadius: 10,
    flexDirection: "row",
    gap: 8,
    justifyContent: "center",
    minHeight: 48,
  },
  shareButtonText: {
    color: "#ffffff",
    fontSize: 15,
    fontWeight: "800",
  },
  previewSafeArea: {
    backgroundColor: "#f1f5f9",
    flex: 1,
  },
  previewHeader: {
    alignItems: "center",
    backgroundColor: "#ffffff",
    borderBottomColor: "#e2e8f0",
    borderBottomWidth: 1,
    flexDirection: "row",
    justifyContent: "space-between",
    minHeight: 52,
    paddingHorizontal: 16,
  },
  previewTitle: {
    color: "#2a3037",
    fontSize: 17,
    fontWeight: "800",
  },
  previewCloseButton: {
    alignItems: "center",
    height: 40,
    justifyContent: "center",
    width: 40,
  },
  previewScroll: {
    flex: 1,
  },
  previewScrollContent: {
    padding: 16,
  },
  previewImage: {
    alignSelf: "stretch",
    backgroundColor: "#ffffff",
    borderRadius: 12,
    minHeight: 240,
    width: "100%",
  },
  previewWarning: {
    backgroundColor: "#fffbeb",
    borderRadius: 8,
    color: "#92400e",
    fontSize: 13,
    lineHeight: 20,
    marginTop: 12,
    padding: 10,
  },
  previewActions: {
    backgroundColor: "#ffffff",
    borderTopColor: "#e2e8f0",
    borderTopWidth: 1,
    flexDirection: "row",
    gap: 8,
    padding: 12,
  },
  previewSecondaryButton: {
    alignItems: "center",
    borderColor: "#cbd5e1",
    borderRadius: 9,
    borderWidth: 1,
    flex: 1,
    flexDirection: "row",
    gap: 6,
    justifyContent: "center",
    minHeight: 44,
  },
  previewSecondaryButtonText: {
    color: "#2a3037",
    fontSize: 13,
    fontWeight: "700",
  },
  previewPrimaryButton: {
    alignItems: "center",
    backgroundColor: "#2a3037",
    borderRadius: 9,
    flex: 1,
    flexDirection: "row",
    gap: 6,
    justifyContent: "center",
    minHeight: 44,
  },
  previewPrimaryButtonText: {
    color: "#ffffff",
    fontSize: 13,
    fontWeight: "800",
  },
  savedImageTipContainer: {
    alignItems: "center",
    bottom: 100,
    left: 16,
    position: "absolute",
    right: 16,
  },
  savedImageTip: {
    backgroundColor: "#2a3037",
    borderRadius: 12,
    maxWidth: 520,
    paddingHorizontal: 16,
    paddingVertical: 12,
    width: "100%",
  },
  savedImageTipTitle: {
    color: "#ffffff",
    fontSize: 14,
    fontWeight: "700",
  },
  savedImageTipPath: {
    color: "#cbd5e1",
    fontSize: 12,
    lineHeight: 18,
    marginTop: 4,
  },
});
