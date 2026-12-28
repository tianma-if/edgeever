import type { ReactNode } from "react";
import type { useSession } from "../../lib/session";
import { DEFAULT_MEMO_TITLE, type Notebook } from "@edgeever/shared/mobile-native";
import { View } from "react-native";
import { ActivityIndicator, ChevronDown, ChevronLeft } from "../../components/icons";
import { Pressable, Text, TextInput } from "../../components/LocalizedText";
import { MobileResourceActions } from "../../components/MobileResourceActions";
import { MobileTemplatePickerModal } from "../../components/MobileTemplatePicker";
import { MobileVideoPlayerModal } from "../../components/MobileVideoPlayerModal";
import { getMobileCreateEditorStatusLabel } from "../../hooks/mobile-editor-save-chrome";
import type { MobileResourceTarget, MobileResourceTransferHooks } from "../../lib/mobile-attachments";
import type { MobileCreateMemoSeed } from "../../lib/mobile-templates";
import { styles } from "../workspace-styles";
import { parseTags } from "../workspace-utils";
import { NotebookPickerModal, SmartTagButton, TagPickerModal } from "../WorkspacePickers";
import { MobileEditorStartupOverlay } from "./editor-shared";

export const CreateMemoHeader = ({
  canSubmitCreateMemo,
  canUseTemplate,
  createPending,
  dirty,
  editorReady,
  hasMaterializedMemo,
  imageOperation,
  importingSharedImages,
  materializedSaveError,
  onBack,
  onOpenTemplates,
  onSubmit,
  savingMaterialized,
  sharedImageImportFailed,
  submitStarted,
  translate,
}: {
  canSubmitCreateMemo: boolean;
  canUseTemplate: boolean;
  createPending: boolean;
  dirty: boolean;
  editorReady: boolean;
  hasMaterializedMemo: boolean;
  imageOperation: "idle" | "creating" | "uploading";
  importingSharedImages: boolean;
  materializedSaveError: string | null;
  onBack: () => void;
  onOpenTemplates: () => void;
  onSubmit: () => void;
  savingMaterialized: boolean;
  sharedImageImportFailed: boolean;
  submitStarted: boolean;
  translate: (text: string) => string;
}) => (
  <View style={styles.createMemoHeader}>
    <Pressable accessibilityLabel="返回" accessibilityRole="button" disabled={submitStarted || createPending || imageOperation !== "idle"} hitSlop={6} onPress={onBack} style={styles.createMemoBackButton}>
      <ChevronLeft color={submitStarted || createPending || imageOperation !== "idle" ? "#cbd5e1" : "#2a3037"} size={30} />
    </Pressable>
    <View style={styles.createMemoHeaderActions}>
      <Text style={[styles.createMemoStatus, (submitStarted || createPending || savingMaterialized) && styles.createMemoStatusActive]}>
        {getMobileCreateEditorStatusLabel({
          createPending,
          dirty,
          editorReady,
          imageOperation,
          importingSharedImages,
          materialized: hasMaterializedMemo,
          saveError: Boolean(materializedSaveError),
          saving: savingMaterialized,
          sharedImageImportFailed,
          submitStarted,
        })}
      </Text>
      <Pressable
        accessibilityLabel={translate("模板")}
        accessibilityRole="button"
        disabled={!canUseTemplate}
        onPress={onOpenTemplates}
        style={[styles.createMemoTemplateButton, !canUseTemplate && styles.createMemoDoneButtonDisabled]}
      >
        <Text style={[styles.createMemoTemplateButtonText, !canUseTemplate && styles.createMemoDoneTextDisabled]}>{translate("模板")}</Text>
      </Pressable>
      <Pressable
        accessibilityLabel="完成新建笔记"
        disabled={!canSubmitCreateMemo}
        onPress={onSubmit}
        style={[styles.createMemoDoneButton, !canSubmitCreateMemo && styles.createMemoDoneButtonDisabled]}
      >
        {submitStarted || createPending ? <ActivityIndicator color="#64748b" size="small" /> : <Text style={[styles.createMemoDoneText, !canSubmitCreateMemo && styles.createMemoDoneTextDisabled]}>完成</Text>}
      </Pressable>
    </View>
  </View>
);

export const CreateMemoBodyAndOverlays = ({
  baseUrl,
  client,
  contentMarkdown,
  createError,
  dataScope,
  deleteResource,
  downloadResource,
  editorElement,
  editorReady,
  editorStartupTimedOut,
  hasServerMemo,
  markDirty,
  materializedSaveError,
  notebookPickerOpen,
  notebooks,
  onChangeTags,
  onChangeTitle,
  onCloseTemplatePicker,
  onRetryEditorStartup,
  onSelectNotebook,
  onSelectTemplate,
  openResourceWithApp,
  renameResource,
  resourceTarget,
  saveResourceAs,
  selectedNotebookName,
  setNotebookPickerOpen,
  setResourceTarget,
  setTagPickerOpen,
  setVideoTarget,
  tagPickerOpen,
  tagsText,
  targetNotebookId,
  templatePickerOpen,
  title,
  token,
  uploadSourcePicker,
  videoTarget,
}: {
  baseUrl: string;
  client: ReturnType<typeof useSession>["client"];
  contentMarkdown: string;
  createError: unknown;
  dataScope: string;
  deleteResource: (target: MobileResourceTarget) => Promise<void>;
  downloadResource: (target: MobileResourceTarget, hooks?: MobileResourceTransferHooks) => Promise<void>;
  editorElement: ReactNode;
  editorReady: boolean;
  editorStartupTimedOut: boolean;
  hasServerMemo: boolean;
  markDirty: () => void;
  materializedSaveError: string | null;
  notebookPickerOpen: boolean;
  notebooks: Notebook[];
  onChangeTags: (tagsText: string) => void;
  onChangeTitle: (value: string) => void;
  onCloseTemplatePicker: () => void;
  onRetryEditorStartup: () => void;
  onSelectNotebook: (nextNotebookId: string) => void;
  onSelectTemplate: (seed: MobileCreateMemoSeed) => void;
  openResourceWithApp: (target: MobileResourceTarget, hooks?: MobileResourceTransferHooks) => Promise<void>;
  renameResource: (target: MobileResourceTarget, filename: string) => Promise<void>;
  resourceTarget: MobileResourceTarget | null;
  saveResourceAs: (target: MobileResourceTarget, hooks?: MobileResourceTransferHooks) => Promise<void>;
  selectedNotebookName: string;
  setNotebookPickerOpen: (open: boolean) => void;
  setResourceTarget: (target: MobileResourceTarget | null) => void;
  setTagPickerOpen: (open: boolean) => void;
  setVideoTarget: (updater: MobileResourceTarget | null | ((current: MobileResourceTarget | null) => MobileResourceTarget | null)) => void;
  tagPickerOpen: boolean;
  tagsText: string;
  targetNotebookId: string;
  templatePickerOpen: boolean;
  title: string;
  token?: string;
  uploadSourcePicker: ReactNode;
  videoTarget: MobileResourceTarget | null;
}) => (
  <>
    <View style={styles.createMemoMain}>
      <TextInput
        autoCorrect
        accessibilityLabel="笔记标题"
        blurOnSubmit
        multiline
        onChangeText={(value) => {
          const normalized = value.replace(/[\r\n]+/g, " ");
          if (normalized === title) return;
          onChangeTitle(normalized);
          markDirty();
        }}
        placeholder={DEFAULT_MEMO_TITLE}
        placeholderTextColor="#94a3b8"
        returnKeyType="done"
        scrollEnabled={false}
        style={styles.createMemoTitleInput}
        value={title}
      />

      <View style={styles.createMemoMetaRow}>
        <Pressable accessibilityLabel="所在笔记本" accessibilityRole="button" hitSlop={6} onPress={() => setNotebookPickerOpen(true)} style={styles.createMemoNotebookButton}>
          <Text numberOfLines={1} style={styles.createMemoNotebookText}>{selectedNotebookName}</Text>
          <ChevronDown color="#64748b" size={14} />
        </Pressable>
        <Pressable accessibilityLabel="选择笔记标签" accessibilityRole="button" hitSlop={6} onPress={() => setTagPickerOpen(true)} style={styles.createMemoTagsButton}>
          <Text numberOfLines={1} style={[styles.createMemoTagsInput, !tagsText && styles.createMemoTagsPlaceholder]}>
            {tagsText || "添加标签"}
          </Text>
          <ChevronDown color="#94a3b8" size={14} />
        </Pressable>
        <SmartTagButton
          client={client}
          contentMarkdown={contentMarkdown}
          onChange={(nextTags) => {
            onChangeTags(nextTags.join(", "));
            markDirty();
          }}
          selectedTags={parseTags(tagsText)}
          title={title}
        />
      </View>

      <View style={styles.createMemoEditorFrame}>
        {editorElement}
        {!editorReady ? <MobileEditorStartupOverlay onRetry={onRetryEditorStartup} timedOut={editorStartupTimedOut} /> : null}
      </View>

      {createError || materializedSaveError ? (
        <Text style={styles.errorText}>{createError instanceof Error ? createError.message : materializedSaveError ?? "创建失败"}</Text>
      ) : null}
    </View>
    <NotebookPickerModal
      activeNotebookId={targetNotebookId}
      includeAllNotes={false}
      notebooks={notebooks}
      onClose={() => setNotebookPickerOpen(false)}
      onSelect={onSelectNotebook}
      visible={notebookPickerOpen}
    />
    <TagPickerModal
      dataScope={dataScope}
      onChange={(nextTags) => {
        onChangeTags(nextTags.join(", "));
        markDirty();
      }}
      onClose={() => setTagPickerOpen(false)}
      selectedTags={parseTags(tagsText)}
      visible={tagPickerOpen}
    />
    <MobileVideoPlayerModal
      baseUrl={baseUrl}
      client={client}
      onClose={() => setVideoTarget(null)}
      onOpenActions={(target) => setResourceTarget(target)}
      paused={Boolean(resourceTarget)}
      target={videoTarget}
      token={token}
    />
    <MobileResourceActions
      canMutate={hasServerMemo}
      onClose={() => setResourceTarget(null)}
      onDelete={async (target) => {
        await deleteResource(target);
        setVideoTarget((current) => (current?.resourceId === target.resourceId ? null : current));
      }}
      onDownload={downloadResource}
      onOpenWith={openResourceWithApp}
      onPlay={(target) => setVideoTarget(target)}
      onRename={async (target, filename) => {
        await renameResource(target, filename);
        setVideoTarget((current) => (current?.resourceId === target.resourceId ? { ...current, filename } : current));
      }}
      onSaveAs={saveResourceAs}
      target={resourceTarget}
    />
    <MobileTemplatePickerModal
      client={client}
      onClose={onCloseTemplatePicker}
      onSelect={onSelectTemplate}
      presentation="overlay"
      visible={templatePickerOpen}
    />
    {uploadSourcePicker}
  </>
);
