import { useMemo, useRef, useSyncExternalStore, type MutableRefObject } from "react";
import type { i18n as I18nInstance, TFunction } from "i18next";
import type { MemoDetail, MemoSummary } from "@edgeever/shared";
import { createEdgeEverMathematics } from "@edgeever/shared/mathematics";
import { api } from "@/lib/api";
import { readNumericInlineMath } from "@/lib/numeric-inline-math";
import type { EdgeEverPluginHost } from "@/lib/plugins/plugin-host";
import type { EdgeEverRepository } from "@/lib/repository";
import { createInlineFieldExtension } from "./InlineField";
import { createPluginEmbedExtension } from "./PluginEmbed";
import { createVideoEmbedExtension } from "./VideoEmbedNode";
import { createBookmarkCardExtension } from "./BookmarkCardNode";
import { createEmbeddedCanvasExtension } from "./EmbeddedCanvasNode";
import {
  createSlashCommandExtension,
  type SlashCommandActions,
  type SlashCommandLabels,
} from "./SlashCommandMenu";
import type { LoadTargetMemoHeadings } from "./note-link-headings";
import {
  createNoteLinkSuggestionExtension,
  type NoteLinkSuggestionLabels,
} from "./NoteLinkSuggestion";
import type { NoteReferenceCardLabels } from "./NoteReferenceCardExtension";
import { useNoteReferenceCardExtension } from "./useNoteReferenceCards";

type UseEditorExtensionSetupParams = {
  t: TFunction;
  i18n: I18nInstance;
  repository: EdgeEverRepository;
  pluginHost: EdgeEverPluginHost;
  memoId: string | null;
  memoRef: MutableRefObject<MemoDetail | null>;
  openAiAssistantRef: MutableRefObject<() => void>;
  fileInputRef: MutableRefObject<HTMLInputElement | null>;
  openExternalLinkDialogRef: MutableRefObject<() => void>;
  openMathFormulaRef: MutableRefObject<(kind?: "inline" | "block", range?: { from: number; to: number }) => void>;
  mathClickRef: MutableRefObject<(node: { attrs: Record<string, unknown> }, pos: number, kind: "inline" | "block") => void>;
  openNoteLinkPickerRef: MutableRefObject<() => void>;
};

export function useEditorExtensionSetup({
  t,
  i18n,
  repository,
  pluginHost,
  memoId,
  memoRef,
  openAiAssistantRef,
  fileInputRef,
  openExternalLinkDialogRef,
  openMathFormulaRef,
  mathClickRef,
  openNoteLinkPickerRef,
}: UseEditorExtensionSetupParams) {
  const mathematicsExtensionsRef = useRef(createEdgeEverMathematics({
    numericInlineMath: readNumericInlineMath,
    onInlineClick: (node, pos) => mathClickRef.current(node, pos, "inline"),
    onBlockClick: (node, pos) => mathClickRef.current(node, pos, "block"),
  }));

  const slashCommandLabelsRef = useRef<SlashCommandLabels>({
    menu: "",
    empty: "",
    close: "",
    groups: { suggested: "", basic: "", insert: "" },
    items: {
      ai: "",
      paragraph: "",
      "heading-1": "",
      "heading-2": "",
      "heading-3": "",
      "heading-4": "",
      "heading-5": "",
      "heading-6": "",
      "bullet-list": "",
      "ordered-list": "",
      "task-list": "",
      blockquote: "",
      "code-block": "",
      divider: "",
      fold: "",
      table: "",
      "inline-math": "",
      "block-math": "",
      "current-date": "",
      "current-time": "",
      "current-date-time": "",
      attachment: "",
      "voice-recording": "",
      "note-link": "",
      "external-link": "",
      "bookmark-card": "",
      "embedded-whiteboard": "",
    },
  });
  slashCommandLabelsRef.current = {
    menu: t("slashMenu.menu"),
    empty: t("slashMenu.empty"),
    close: t("slashMenu.close"),
    groups: {
      suggested: t("slashMenu.groups.suggested"),
      basic: t("slashMenu.groups.basic"),
      insert: t("slashMenu.groups.insert"),
    },
    items: {
      ai: t("slashMenu.items.ai"),
      paragraph: t("editorToolbar.paragraph"),
      "heading-1": t("editorToolbar.heading1"),
      "heading-2": t("editorToolbar.heading2"),
      "heading-3": t("editorToolbar.heading3"),
      "heading-4": t("editorToolbar.heading4"),
      "heading-5": t("editorToolbar.heading5"),
      "heading-6": t("editorToolbar.heading6"),
      "bullet-list": t("editorToolbar.bulletList"),
      "ordered-list": t("editorToolbar.orderedList"),
      "task-list": t("editorToolbar.taskList"),
      blockquote: t("editorToolbar.quote"),
      "code-block": t("editorToolbar.codeBlock"),
      divider: t("editorToolbar.horizontalRule"),
      fold: t("editorToolbar.fold"),
      table: t("editorToolbar.table"),
      "inline-math": t("editorToolbar.math"),
      "block-math": t("editorToolbar.blockMath"),
      "current-date": t("slashMenu.items.currentDate"),
      "current-time": t("slashMenu.items.currentTime"),
      "current-date-time": t("slashMenu.items.currentDateTime"),
      attachment: t("editorToolbar.attachment"),
      "voice-recording": t("editorToolbar.voiceRecording"),
      "note-link": t("editorToolbar.noteLink"),
      "external-link": t("editorToolbar.externalLink"),
      "bookmark-card": t("slashMenu.items.bookmarkCard"),
      "embedded-whiteboard": t("editorToolbar.embeddedWhiteboard"),
    },
  };

  const insertEmbeddedWhiteboardRef = useRef<() => void>(() => undefined);
  const startVoiceRecordingRef = useRef<() => void>(() => undefined);
  const slashCommandActionsRef = useRef<SlashCommandActions | null>(null);
  if (!slashCommandActionsRef.current) {
    slashCommandActionsRef.current = {
      openAi: () => openAiAssistantRef.current(),
      openAttachmentPicker: () => fileInputRef.current?.click(),
      startVoiceRecording: () => startVoiceRecordingRef.current(),
      openExternalLinkPicker: () => openExternalLinkDialogRef.current(),
      openNoteLinkPicker: () => openNoteLinkPickerRef.current(),
      openMathFormula: (kind, range) => openMathFormulaRef.current(kind, range),
      insertEmbeddedWhiteboard: () => insertEmbeddedWhiteboardRef.current(),
    };
  }
  const slashCommandExtensionRef = useRef<ReturnType<typeof createSlashCommandExtension> | null>(null);
  if (!slashCommandExtensionRef.current) {
    slashCommandExtensionRef.current = createSlashCommandExtension({
      actions: slashCommandActionsRef.current,
      getLabels: () => slashCommandLabelsRef.current,
    });
  }

  const noteLinkSuggestionLabelsRef = useRef<NoteLinkSuggestionLabels>({
    menu: "",
    empty: "",
    close: "",
    untitled: "",
    locale: "",
  });
  noteLinkSuggestionLabelsRef.current = {
    menu: t("noteLinkPicker.title"),
    empty: t("noteLinkPicker.empty"),
    close: t("noteLinkPicker.close"),
    untitled: t("common.untitledMemo"),
    locale: i18n.resolvedLanguage ?? i18n.language,
    chooseSection: t("noteLinkPicker.chooseSection"),
    searchSectionPlaceholder: t("noteLinkPicker.searchSectionPlaceholder"),
    wholeNote: t("noteLinkPicker.wholeNote"),
    wholeNoteHint: t("noteLinkPicker.wholeNoteHint"),
    loadingHeadings: t("noteLinkPicker.loadingHeadings"),
    noHeadings: t("noteLinkPicker.noHeadings"),
    emptyHeadings: t("noteLinkPicker.emptyHeadings"),
    backToNotes: t("noteLinkPicker.backToNotes"),
  };

  const repositoryRef = useRef(repository);
  repositoryRef.current = repository;
  const validateSuggestedNoteTargetRef = useRef<(item: MemoSummary) => Promise<boolean>>(async () => true);
  const loadTargetMemoHeadingsRef = useRef<LoadTargetMemoHeadings>(async () => ({ ok: true, headings: [] }));
  const noteReferenceCardLabels = useMemo<NoteReferenceCardLabels>(() => ({
    linkedNoteFallback: t("noteLinkPicker.cardFallback"),
    loading: t("noteLinkPicker.cardLoading"),
    unavailable: t("noteLinkPicker.cardUnavailable"),
    deleted: t("noteLinkPicker.cardDeleted"),
    forbidden: t("noteLinkPicker.cardForbidden"),
    offline: t("noteLinkPicker.cardOffline"),
    retry: t("noteLinkPicker.cardRetry"),
    remove: t("noteLinkPicker.cardRemove"),
  }), [t]);

  const {
    extension: noteReferenceCardExtension,
    snapshotRef: noteReferenceCardSnapshotRef,
  } = useNoteReferenceCardExtension(noteReferenceCardLabels);

  const noteLinkSuggestionExtensionRef = useRef<ReturnType<typeof createNoteLinkSuggestionExtension> | null>(null);
  if (!noteLinkSuggestionExtensionRef.current) {
    noteLinkSuggestionExtensionRef.current = createNoteLinkSuggestionExtension({
      getCurrentMemoId: () => memoRef.current?.id ?? null,
      getLabels: () => noteLinkSuggestionLabelsRef.current,
      searchMemos: async (query) => {
        const result = await repositoryRef.current.listMemos({ q: query, limit: 20, includeTotal: false });
        return result.memos;
      },
      validateTarget: (item) => validateSuggestedNoteTargetRef.current(item),
      loadTargetHeadings: (item) => loadTargetMemoHeadingsRef.current(item),
    });
  }

  const pluginSnapshot = useSyncExternalStore(pluginHost.subscribe, pluginHost.getSnapshot, pluginHost.getSnapshot);
  const pluginTaskActions = useMemo(
    () => pluginSnapshot.editorActions
      .filter((action) => action.scope === "task-item")
      .map((action) => ({
        key: `${action.pluginId}:${action.id}`,
        title: action.title,
        icon: action.icon,
        onRun: () => {
          void pluginHost.runEditorAction(action.pluginId, action.id).catch((error) => {
            console.error("Plugin editor action failed", error);
          });
        },
      })),
    [pluginHost, pluginSnapshot.editorActions],
  );

  const currentNoteIdRef = useRef<string | null>(memoId);
  currentNoteIdRef.current = memoId;
  const pluginEmbedExtension = useMemo(() => createPluginEmbedExtension(pluginHost), [pluginHost]);
  const videoEmbedExtension = useMemo(
    () => createVideoEmbedExtension({ resolveShortUrl: (url) => api.resolveVideoShortUrl(url) }),
    [],
  );
  const bookmarkCardExtension = useMemo(
    () => createBookmarkCardExtension({ fetchLinkPreview: (url) => api.fetchLinkPreview(url) }),
    [],
  );
  const embeddedCanvasExtension = useMemo(
    () => createEmbeddedCanvasExtension({
      getMemoId: () => currentNoteIdRef.current,
      repository,
    }),
    [repository],
  );
  const inlineFieldExtension = useMemo(
    () => createInlineFieldExtension(i18n.getFixedT(i18n.language), {
      pluginHost,
      getNoteId: () => currentNoteIdRef.current,
    }),
    [i18n, i18n.language, pluginHost],
  );

  return {
    mathematicsExtensions: mathematicsExtensionsRef.current,
    slashCommandExtension: slashCommandExtensionRef.current,
    noteLinkSuggestionExtension: noteLinkSuggestionExtensionRef.current,
    noteReferenceCardExtension,
    noteReferenceCardSnapshotRef,
    noteReferenceCardLabels,
    pluginTaskActions,
    pluginEmbedExtension,
    videoEmbedExtension,
    bookmarkCardExtension,
    embeddedCanvasExtension,
    inlineFieldExtension,
    repositoryRef,
    insertEmbeddedWhiteboardRef,
    startVoiceRecordingRef,
    validateSuggestedNoteTargetRef,
    loadTargetMemoHeadingsRef,
  };
}
