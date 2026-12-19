import { useCallback, useEffect, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import type { Editor } from "@tiptap/react";
import type { MemoDetail } from "@edgeever/shared";
import { EDITOR_LOCAL_SAVE_DELAY_MS } from "@/lib/app-helpers";
import { getWritableEditorMemoFields, type EditorMemoFields } from "./editor-draft-state";
import {
  MOBILE_DRAFT_PERSIST_DELAY_MS,
  setMobilePlainTextElementValue,
  type MobilePlainTextElement,
} from "./editor-pane-helpers";
import { shouldLeaveEditorAfterSaveError } from "./editor-save-failure";
import type { EditorSavePhase } from "./useEditorSaveStatus";

type SaveMutationLike = {
  mutate: (
    variables: undefined,
    options?: {
      onSuccess?: () => void;
      onError?: (error: unknown) => void;
    },
  ) => void;
};

type UseEditorMobilePlainTextOptions = {
  editor: Editor | null;
  readOnly: boolean;
  useMobilePlainTextEditor: boolean;
  memoFields: EditorMemoFields;
  title: string;
  tagsText: string;
  hasUnsavedChanges: boolean;
  saveMutationPending: boolean;
  saveState: EditorSavePhase;
  memoRef: MutableRefObject<MemoDetail | null>;
  hydratingRef: MutableRefObject<boolean>;
  hydratedMemoIdRef: MutableRefObject<string | null>;
  hasUnsavedChangesRef: MutableRefObject<boolean>;
  mobileTextAreaRef: MutableRefObject<MobilePlainTextElement | null>;
  mobileDraftTimerRef: MutableRefObject<number | null>;
  mobileSaveTimerRef: MutableRefObject<number | null>;
  getMobilePlainTextValue: () => string;
  persistCurrentDraft: (title: string, tagsText: string, mobilePlainText: string) => void;
  focusMobileInputTarget: () => void;
  mutateSave: () => void;
  saveMutation: SaveMutationLike;
  setMobilePlainText: Dispatch<SetStateAction<string>>;
  setHasUnsavedChanges: Dispatch<SetStateAction<boolean>>;
  setSaveState: Dispatch<SetStateAction<EditorSavePhase>>;
  setIsMobileEditing: Dispatch<SetStateAction<boolean>>;
  setMobileToolbarOpen: Dispatch<SetStateAction<boolean>>;
  onMobileDefaultEditConsumed: () => void;
  onBackToList: () => void;
  t: (key: string) => string;
};

export const useEditorMobilePlainText = ({
  editor,
  readOnly,
  useMobilePlainTextEditor,
  memoFields,
  title,
  tagsText,
  hasUnsavedChanges,
  saveMutationPending,
  saveState,
  memoRef,
  hydratingRef,
  hydratedMemoIdRef,
  hasUnsavedChangesRef,
  mobileTextAreaRef,
  mobileDraftTimerRef,
  mobileSaveTimerRef,
  getMobilePlainTextValue,
  persistCurrentDraft,
  focusMobileInputTarget,
  mutateSave,
  saveMutation,
  setMobilePlainText,
  setHasUnsavedChanges,
  setSaveState,
  setIsMobileEditing,
  setMobileToolbarOpen,
  onMobileDefaultEditConsumed,
  onBackToList,
  t,
}: UseEditorMobilePlainTextOptions) => {
  const clearMobileEditorTimers = useCallback(() => {
    if (mobileDraftTimerRef.current !== null) {
      window.clearTimeout(mobileDraftTimerRef.current);
      mobileDraftTimerRef.current = null;
    }

    if (mobileSaveTimerRef.current !== null) {
      window.clearTimeout(mobileSaveTimerRef.current);
      mobileSaveTimerRef.current = null;
    }
  }, [mobileDraftTimerRef, mobileSaveTimerRef]);

  const markMobilePlainTextDirty = useCallback(() => {
    const currentMemo = memoRef.current;
    if (hydratingRef.current || currentMemo?.isDeleted ||
      !getWritableEditorMemoFields(memoFields, currentMemo?.id ?? null, hydratedMemoIdRef.current, hydratingRef.current)) {
      return;
    }

    if (!hasUnsavedChangesRef.current) {
      setHasUnsavedChanges(true);
      setSaveState((current) => (current === "conflict" ? current : "idle"));
    } else if (saveState === "saved" || saveState === "error") {
      setSaveState("idle");
    }

    if (mobileDraftTimerRef.current !== null) {
      window.clearTimeout(mobileDraftTimerRef.current);
    }
    mobileDraftTimerRef.current = window.setTimeout(() => {
      mobileDraftTimerRef.current = null;
      persistCurrentDraft(title, tagsText, getMobilePlainTextValue());
    }, MOBILE_DRAFT_PERSIST_DELAY_MS);

    if (mobileSaveTimerRef.current !== null) {
      window.clearTimeout(mobileSaveTimerRef.current);
    }
    mobileSaveTimerRef.current = window.setTimeout(() => {
      mobileSaveTimerRef.current = null;
      if (
        !memoRef.current ||
        memoRef.current.isDeleted ||
        !hasUnsavedChangesRef.current ||
        saveMutationPending ||
        saveState === "conflict" ||
        saveState === "error"
      ) {
        return;
      }

      mutateSave();
    }, EDITOR_LOCAL_SAVE_DELAY_MS);
  }, [
    getMobilePlainTextValue,
    hasUnsavedChangesRef,
    hydratedMemoIdRef,
    hydratingRef,
    memoFields,
    memoRef,
    mobileDraftTimerRef,
    mobileSaveTimerRef,
    mutateSave,
    persistCurrentDraft,
    saveMutationPending,
    saveState,
    setHasUnsavedChanges,
    setSaveState,
    tagsText,
    title,
  ]);

  useEffect(() => {
    if (!useMobilePlainTextEditor) {
      return;
    }

    const plainTextElement = mobileTextAreaRef.current;
    if (!plainTextElement) {
      return;
    }

    const handleNativeInput = () => markMobilePlainTextDirty();
    plainTextElement.addEventListener("input", handleNativeInput);

    return () => {
      plainTextElement.removeEventListener("input", handleNativeInput);
    };
  }, [markMobilePlainTextDirty, mobileTextAreaRef, useMobilePlainTextEditor]);

  useEffect(() => () => clearMobileEditorTimers(), [clearMobileEditorTimers]);

  useEffect(() => {
    if (!useMobilePlainTextEditor) {
      clearMobileEditorTimers();
    }
  }, [clearMobileEditorTimers, useMobilePlainTextEditor]);

  const appendMobilePlainText = (nextText: string) => {
    const currentText = getMobilePlainTextValue();
    const nextValue = `${currentText}${currentText ? "\n" : ""}${nextText}`;
    setMobilePlainText(nextValue);
    setMobilePlainTextElementValue(mobileTextAreaRef.current, nextValue);
    markMobilePlainTextDirty();
    window.requestAnimationFrame(() => focusMobileInputTarget());
  };

  const handleMobilePromptInput = () => {
    const nextText = window.prompt(t("editor.typeInput"));
    if (!nextText) {
      focusMobileInputTarget();
      return;
    }

    appendMobilePlainText(nextText);
  };

  const handleMobileClipboardInput = async () => {
    try {
      const nextText = await navigator.clipboard?.readText();
      if (!nextText?.trim()) {
        focusMobileInputTarget();
        return;
      }

      appendMobilePlainText(nextText);
    } catch {
      window.alert(t("editor.clipboardReadFailed"));
      focusMobileInputTarget();
    }
  };

  const handleMobileBack = () => {
    if (readOnly || !editor || !hasUnsavedChanges) {
      onMobileDefaultEditConsumed();
      onBackToList();
      return;
    }

    saveMutation.mutate(undefined, {
      onSuccess: () => {
        onMobileDefaultEditConsumed();
        onBackToList();
      },
      onError: (error) => {
        if (shouldLeaveEditorAfterSaveError(error)) {
          onMobileDefaultEditConsumed();
          onBackToList();
        }
      },
    });
  };

  const handleMobileDone = () => {
    if (readOnly || !editor || !hasUnsavedChanges) {
      onMobileDefaultEditConsumed();
      setIsMobileEditing(false);
      setMobileToolbarOpen(false);
      return;
    }

    saveMutation.mutate(undefined, {
      onSuccess: () => {
        onMobileDefaultEditConsumed();
        setIsMobileEditing(false);
        setMobileToolbarOpen(false);
      },
      onError: (error) => {
        if (shouldLeaveEditorAfterSaveError(error)) {
          onMobileDefaultEditConsumed();
          setIsMobileEditing(false);
          setMobileToolbarOpen(false);
        }
      },
    });
  };

  return {
    clearMobileEditorTimers,
    markMobilePlainTextDirty,
    handleMobilePromptInput,
    handleMobileClipboardInput,
    handleMobileBack,
    handleMobileDone,
  };
};
