import { useCallback, useEffect, useRef, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import type { MemoFilterMode } from "@edgeever/client/mobile";
import type { useSession } from "../../lib/session";
import { hasDiagramDocumentMarker, markdownToDoc, type MemoDetail } from "@edgeever/shared/mobile-native";
import { BackHandler, InteractionManager } from "react-native";
import { Alert } from "../../components/LocalizedText";
import {
  deleteMobileResourceFromDoc,
  getMobileResourceUpdatePayload,
  renameMobileResourceInDoc,
  type MobileResourceTarget,
} from "../../lib/mobile-attachments";
import { readMobileMemoDraft, type MobileMemoDraft } from "../../lib/mobile-drafts";
import { getMobileCatalog, type MobileLocale } from "../../lib/mobile-locale";
import { rememberMobileNotebook } from "../../lib/preferences";
import { beginEditorStartup, markStartup } from "../../lib/startup-performance";
import type { MobileMemoUpdatePayload } from "../workspace-memo-cache";
import { ALL_NOTES_ID } from "./useWorkspacePreferences";

export type RichEditingSession = {
  draft: MobileMemoDraft | null;
  initialFocus: "body" | "title";
  initialBodyTargetJson?: string | null;
  memo: MemoDetail;
};

export function useWorkspaceNavigationAndEditors({
  activeView,
  autoSelectedDemoNotebookRef,
  clearSelection,
  client,
  dataScope,
  localUpdateMemoMutateAsync,
  memoView,
  notebookDrawerHandleHardwareBack,
  resolvedLocale,
  richEditingSession,
  searchText,
  selectedMemo,
  selectedMemoId,
  selectedTag,
  selectionMode,
  setActiveNotebookId,
  setActiveView,
  setImageShareFromList,
  setMemoFilterMode,
  setMemoView,
  setRichEditingSession,
  setSearchText,
  setSelectedMemoId,
  setSelectedTag,
  setStartupNotebookPending,
  toggleSelectedMemo,
}: {
  activeView: "notes" | "settings";
  autoSelectedDemoNotebookRef: MutableRefObject<boolean>;
  clearSelection: () => void;
  client: ReturnType<typeof useSession>["client"];
  dataScope: string;
  localUpdateMemoMutateAsync: (input: { localOnly?: boolean; memo: MemoDetail; payload: MobileMemoUpdatePayload }) => Promise<MemoDetail>;
  memoView: "notebook" | "trash";
  notebookDrawerHandleHardwareBack: () => boolean;
  resolvedLocale: MobileLocale;
  richEditingSession: RichEditingSession | null;
  searchText: string;
  selectedMemo: MemoDetail | null;
  selectedMemoId: string | null;
  selectedTag: string | null;
  selectionMode: boolean;
  setActiveNotebookId: Dispatch<SetStateAction<string>>;
  setActiveView: Dispatch<SetStateAction<"notes" | "settings">>;
  setImageShareFromList: Dispatch<SetStateAction<boolean>>;
  setMemoFilterMode: Dispatch<SetStateAction<MemoFilterMode>>;
  setMemoView: Dispatch<SetStateAction<"notebook" | "trash">>;
  setRichEditingSession: Dispatch<SetStateAction<RichEditingSession | null>>;
  setSearchText: Dispatch<SetStateAction<string>>;
  setSelectedMemoId: Dispatch<SetStateAction<string | null>>;
  setSelectedTag: Dispatch<SetStateAction<string | null>>;
  setStartupNotebookPending: Dispatch<SetStateAction<boolean>>;
  toggleSelectedMemo: (memoId: string) => void;
}) {
  const memoDraftPrefetchRef = useRef(new Map<string, Promise<MobileMemoDraft | null>>());
  const memoDraftValueRef = useRef(new Map<string, MobileMemoDraft | null>());

  useEffect(() => {
    markStartup("workspace-first-commit");
    const task = InteractionManager.runAfterInteractions(() => markStartup("workspace-interactive"));
    return () => task.cancel();
  }, []);

  useEffect(() => {
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      if (selectedMemoId) {
        setSelectedMemoId(null);
        return true;
      }
      if (notebookDrawerHandleHardwareBack()) {
        return true;
      }
      if (selectionMode) {
        clearSelection();
        return true;
      }
      if (searchText.trim()) {
        setSearchText("");
        return true;
      }
      if (activeView !== "notes") {
        setActiveView("notes");
        if (memoView === "trash") {
          setMemoView("notebook");
          setActiveNotebookId(ALL_NOTES_ID);
        }
        return true;
      }
      if (selectedTag) {
        setSelectedTag(null);
        setMemoFilterMode("all");
        return true;
      }
      if (memoView === "trash") {
        setMemoView("notebook");
        return true;
      }
      return false;
    });
    return () => subscription.remove();
  }, [
    activeView,
    clearSelection,
    memoView,
    notebookDrawerHandleHardwareBack,
    searchText,
    selectedMemoId,
    selectedTag,
    selectionMode,
    setActiveNotebookId,
    setActiveView,
    setMemoFilterMode,
    setMemoView,
    setSearchText,
    setSelectedMemoId,
    setSelectedTag,
  ]);

  const loadMemoDraft = useCallback((memoId: string) => {
    const cached = memoDraftPrefetchRef.current.get(memoId);
    if (cached) {
      return cached;
    }
    const pending = readMobileMemoDraft(memoId).then((draft) => {
      memoDraftValueRef.current.set(memoId, draft);
      return draft;
    });
    memoDraftPrefetchRef.current.set(memoId, pending);
    return pending;
  }, []);

  useEffect(() => {
    if (selectedMemo && !selectedMemo.isDeleted) {
      void loadMemoDraft(selectedMemo.id);
    }
  }, [loadMemoDraft, selectedMemo]);

  const handleMemoPress = (memoId: string) => {
    if (selectionMode) {
      toggleSelectedMemo(memoId);
      return;
    }

    setImageShareFromList(false);
    setSelectedMemoId(memoId);
  };

  const showAllNotes = () => {
    setStartupNotebookPending(false);
    autoSelectedDemoNotebookRef.current = true;
    if (memoView === "notebook" && !selectedTag) void rememberMobileNotebook(dataScope, null);
    setActiveView("notes");
    setMemoView("notebook");
    setActiveNotebookId(ALL_NOTES_ID);
    setSelectedTag(null);
    setSearchText("");
    clearSelection();
  };

  const clearTagFilter = () => {
    setSelectedTag(null);
    setMemoFilterMode("all");
    clearSelection();
  };

  const handleMemoFilterModeChange = (nextFilterMode: MemoFilterMode) => {
    if (nextFilterMode !== "all") {
      setSelectedTag(null);
    }
    setMemoFilterMode(nextFilterMode);
  };

  const showTrash = () => {
    setMemoView("trash");
    setActiveNotebookId(ALL_NOTES_ID);
    setSelectedTag(null);
    setSearchText("");
    clearSelection();
  };

  const openSettings = () => {
    setSearchText("");
    setActiveView("settings");
  };

  const closeSettings = () => {
    setActiveView("notes");
    if (memoView === "trash") {
      setMemoView("notebook");
      setActiveNotebookId(ALL_NOTES_ID);
    }
  };

  const closeDetail = () => {
    setSelectedMemoId(null);
    setImageShareFromList(false);
  };

  const closeRichEditor = () => {
    const memoId = richEditingSession?.memo.id ?? null;
    setRichEditingSession(null);
    setSelectedMemoId(null);
    if (memoId) {
      memoDraftPrefetchRef.current.delete(memoId);
      void loadMemoDraft(memoId);
    }
  };

  const openRichEditor = useCallback((
    memo: MemoDetail,
    initialFocus: "body" | "title" = "body",
    initialBodyTargetJson: string | null = null,
  ) => {
    if (hasDiagramDocumentMarker(memo.contentMarkdown)) {
      Alert.alert(
        getMobileCatalog(resolvedLocale).mobile.workspace.diagramReadOnly,
        getMobileCatalog(resolvedLocale).mobile.workspace.diagramReadOnlyHint,
      );
      return;
    }
    // Keep the detail DomWebView mounted and switch it in place. Remounting the
    // editor costs ~1s, and waiting on a network refresh made tap-to-edit feel like 2-3s.
    beginEditorStartup();
    const open = (draft: MobileMemoDraft | null) => {
      memoDraftPrefetchRef.current.delete(memo.id);
      setRichEditingSession({ draft, initialFocus, initialBodyTargetJson, memo });
    };
    if (memoDraftValueRef.current.has(memo.id)) {
      open(memoDraftValueRef.current.get(memo.id) ?? null);
      return;
    }
    void loadMemoDraft(memo.id).then(open);
  }, [loadMemoDraft, resolvedLocale, setRichEditingSession]);

  const applyAiDraftToMemo = async (memo: MemoDetail, draft: string, mode: "append" | "replace") => {
    const normalizedDraft = draft.trim();
    const contentMarkdown = mode === "append"
      ? [memo.contentMarkdown.trimEnd(), normalizedDraft].filter(Boolean).join("\n\n")
      : normalizedDraft;
    await localUpdateMemoMutateAsync({
      memo,
      payload: {
        contentMarkdown,
        contentJson: markdownToDoc(contentMarkdown),
      },
    });
  };

  const handleRenameResource = async (memo: MemoDetail, target: MobileResourceTarget, filename: string) => {
    if (!client) throw new Error("当前无法连接实例，请稍后重试");
    const { resource } = await client.renameResource(target.resourceId, filename);
    const contentJson = renameMobileResourceInDoc(
      memo.contentJson,
      target,
      resource.filename || filename,
      getMobileCatalog(resolvedLocale).mobile.common.attachmentPrefix,
    );
    await localUpdateMemoMutateAsync({
      memo,
      payload: getMobileResourceUpdatePayload(contentJson),
    });
  };

  const handleDeleteResource = async (memo: MemoDetail, target: MobileResourceTarget) => {
    if (!client) throw new Error("当前无法连接实例，请稍后重试");
    await client.deleteResource(target.resourceId);
    const contentJson = deleteMobileResourceFromDoc(memo.contentJson, target);
    await localUpdateMemoMutateAsync({
      memo,
      payload: getMobileResourceUpdatePayload(contentJson),
    });
  };

  return {
    handleMemoPress,
    showAllNotes,
    clearTagFilter,
    handleMemoFilterModeChange,
    showTrash,
    openSettings,
    closeSettings,
    closeDetail,
    closeRichEditor,
    openRichEditor,
    applyAiDraftToMemo,
    handleRenameResource,
    handleDeleteResource,
  };
}
