import type { Editor } from "@tiptap/react";
import {
  docToMarkdown,
  getAiDocumentFingerprint,
  getDefaultAiTargetLanguage,
  getRichTextAiSelectionContext,
  getRichTextAiSelectionReplacement,
  isAiSelectionSnapshotCurrent,
  markdownToDoc,
  normalizeAiSelectionReplacement,
  readStoredAiAssistantLastActionPreference,
  resolveAiAssistantOpenAction,
  type AiPromptTemplate,
} from "@edgeever/shared";
import { getMobileEditorCopy, type MobileEditorLocale } from "@edgeever/shared/mobile-editor";
import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject } from "react";
import { getMobileAiSourceRange } from "../../lib/mobile-ai-selection";
import { getPersistableEditorDoc, resolveImageSources } from "./resource-helpers";
import {
  fallbackPromptParameterKind,
  fallbackPromptResultMode,
  type DOMValue,
  type EditorDoc,
  type MobileAiBridgePayload,
  type MobileAiPanelState,
} from "./types";

const ignoreAiRequest = async () => undefined;

export function useLocalTiptapAiSelection({
  aiPromptsJson,
  baseUrl,
  editor,
  isViewer,
  locale,
  onAiCancelRef,
  onAiRequestRef,
}: {
  aiPromptsJson: string;
  baseUrl: string;
  editor: Editor | null;
  isViewer: boolean;
  locale: MobileEditorLocale;
  onAiCancelRef: MutableRefObject<((requestId: string) => Promise<void>) | undefined>;
  onAiRequestRef: MutableRefObject<((requestJson: string) => Promise<void>) | undefined>;
}) {
  const aiPrompts = useMemo(() => {
    try {
      const parsed = JSON.parse(aiPromptsJson) as unknown;
      if (!Array.isArray(parsed)) return [];
      return parsed.filter((prompt): prompt is AiPromptTemplate =>
        Boolean(prompt)
        && typeof prompt === "object"
        && typeof (prompt as Partial<AiPromptTemplate>).id === "string"
        && typeof (prompt as Partial<AiPromptTemplate>).name === "string"
        && typeof (prompt as Partial<AiPromptTemplate>).action === "string");
    } catch {
      return [];
    }
  }, [aiPromptsJson]);

  const [aiPanel, setAiPanel] = useState<MobileAiPanelState | null>(null);
  const [aiSelectionHint, setAiSelectionHint] = useState(false);
  const aiSelectionHintTimerRef = useRef<number | null>(null);
  const [aiUndoFingerprint, setAiUndoFingerprint] = useState<string | null>(null);
  const aiUndoTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setAiPanel((current) => {
      if (!current) return current;
      if (current.promptId) {
        const selected = aiPrompts.find((prompt) => prompt.id === current.promptId);
        if (!selected) {
          return {
            ...current,
            action: "custom",
            promptId: null,
            parameterKind: "none",
            resultMode: "both",
            output: "",
            incomplete: null,
            error: getMobileEditorCopy(locale).ai.promptMissing,
          };
        }
        return {
          ...current,
          action: selected.action,
          parameterKind: selected.parameterKind,
          resultMode: selected.resultMode,
        };
      }
      if (current.action === "custom" || aiPrompts.length === 0) return current;
      const preferred = aiPrompts.find((prompt) => prompt.seedKey === current.action)
        ?? aiPrompts[0];
      return preferred ? {
        ...current,
        action: preferred.action,
        promptId: preferred.id,
        parameterKind: preferred.parameterKind,
        resultMode: preferred.resultMode,
      } : current;
    });
  }, [aiPrompts, locale]);

  useEffect(() => () => {
    if (aiSelectionHintTimerRef.current !== null) {
      window.clearTimeout(aiSelectionHintTimerRef.current);
    }
    if (aiUndoTimerRef.current !== null) {
      window.clearTimeout(aiUndoTimerRef.current);
    }
  }, []);

  const openAiForSelection = useCallback(() => {
    if (isViewer || !editor || editor.isDestroyed || !onAiRequestRef.current) return false;
    const sourceRange = getMobileAiSourceRange(editor.state.selection, editor.state.doc.content.size);
    if (!sourceRange) return false;
    const { from: sourceFrom, to: sourceTo, wholeNote } = sourceRange;
    const richSelection = wholeNote
      ? null
      : getRichTextAiSelectionContext(editor.state.doc, editor.state.selection);
    if (!wholeNote && !richSelection) return false;
    const from = richSelection?.from ?? sourceFrom;
    const to = richSelection?.to ?? sourceTo;
    const markdown = richSelection?.contentMarkdown ?? docToMarkdown(getPersistableEditorDoc({
      type: "doc",
      content: editor.state.doc.slice(from, to).content.toJSON(),
    } as EditorDoc, baseUrl)).trim();
    if (!markdown) return false;
    const resolved = resolveAiAssistantOpenAction({
      hasSelection: !wholeNote,
      preference: readStoredAiAssistantLastActionPreference(wholeNote ? "wholeNote" : "selected"),
      prompts: aiPrompts,
    });
    const preferredPrompt = resolved.selectedPromptId
      ? aiPrompts.find((prompt) => prompt.id === resolved.selectedPromptId) ?? null
      : null;
    const initialAction = preferredPrompt?.action ?? resolved.action;
    setAiPanel({
      selection: {
        from,
        to,
        wholeNote,
        isInline: richSelection?.isInline ?? false,
        markdown,
        documentFingerprint: getAiDocumentFingerprint(getPersistableEditorDoc(editor.getJSON() as EditorDoc, baseUrl)),
      },
      action: initialAction,
      promptId: preferredPrompt?.id ?? null,
      parameterKind: preferredPrompt?.parameterKind ?? fallbackPromptParameterKind(initialAction),
      resultMode: preferredPrompt?.resultMode ?? fallbackPromptResultMode(initialAction),
      targetLanguage: resolved.targetLanguage ?? getDefaultAiTargetLanguage(locale),
      tone: resolved.tone ?? "professional",
      customInstruction: "",
      refineInstruction: "",
      output: "",
      incomplete: null,
      error: null,
      generating: false,
      requestId: null,
    });
    editor.commands.blur();
    return true;
  }, [aiPrompts, baseUrl, editor, isViewer, locale, onAiRequestRef]);

  const closeAiPanel = useCallback(() => {
    if (!aiPanel || !editor) return;
    if (aiPanel.requestId) void (onAiCancelRef.current ?? ignoreAiRequest)(aiPanel.requestId);
    const { from, to } = aiPanel.selection;
    setAiPanel(null);
    window.requestAnimationFrame(() => {
      if (editor.isDestroyed) return;
      if (aiPanel.selection.wholeNote) {
        editor.chain().focus().selectAll().run();
      } else {
        editor.chain().focus().setTextSelection({ from, to }).run();
      }
    });
  }, [aiPanel, editor, onAiCancelRef]);

  const runAiSelectionRequest = useCallback((refinement?: string) => {
    if (!aiPanel || !onAiRequestRef.current) return;
    const instruction = refinement?.trim();
    const requestId = globalThis.crypto?.randomUUID?.() ?? `ai-${Date.now()}-${Math.random().toString(16).slice(2)}`;
    const source = instruction ? aiPanel.output : aiPanel.selection.markdown;
    const action = instruction ? "custom" : aiPanel.action;
    const promptId = instruction ? null : aiPanel.promptId;
    setAiPanel((current) => (current ? {
      ...current,
      output: "",
      incomplete: "interrupted",
      progress: null,
      incompleteParts: [],
      error: null,
      generating: true,
      requestId,
      refineInstruction: instruction ? "" : current.refineInstruction,
    } : current));
    void onAiRequestRef.current(JSON.stringify({
      requestId,
      action,
      locale,
      ...(promptId ? { promptId } : {}),
      contentMarkdown: source,
      ...(aiPanel.parameterKind === "target-language" && !instruction ? { targetLanguage: aiPanel.targetLanguage } : {}),
      ...(aiPanel.parameterKind === "tone" && !instruction ? { tone: aiPanel.tone } : {}),
      ...(!promptId && action === "custom" ? { instruction: instruction ?? aiPanel.customInstruction.trim() } : {}),
    })).catch((requestError) => {
      setAiPanel((current) => (current?.requestId === requestId ? {
        ...current,
        generating: false,
        requestId: null,
        incomplete: current.incomplete === "stopped" ? "stopped" : "interrupted",
        error: requestError instanceof Error ? requestError.message : getMobileEditorCopy(locale).ai.generationFailed,
      } : current));
    });
  }, [aiPanel, locale, onAiRequestRef]);

  const pushAiStreamEvent = useCallback((payloadJsonValue: DOMValue) => {
    if (typeof payloadJsonValue !== "string") return;
    try {
      const payload = JSON.parse(payloadJsonValue) as MobileAiBridgePayload;
      if (!payload.requestId || !payload.event) return;
      setAiPanel((current) => {
        if (!current || current.requestId !== payload.requestId) return current;
        if (payload.event.type === "text-delta") {
          return { ...current, output: current.output + payload.event.text };
        }
        if (payload.event.type === "text-reset") {
          return { ...current, output: payload.event.text };
        }
        if (payload.event.type === "progress") {
          return { ...current, progress: { part: payload.event.part, parts: payload.event.parts } };
        }
        if (payload.event.type === "error") {
          // Text that arrived before the error stays an incomplete draft.
          return {
            ...current,
            generating: false,
            requestId: null,
            incomplete: "interrupted",
            // An interrupted stream is explained by the incomplete notice instead.
            error: payload.event.code === "ai_stream_interrupted" ? null : payload.event.message,
          };
        }
        if (payload.event.type === "finish") {
          const incompleteParts = payload.event.incompleteParts ?? [];
          return {
            ...current,
            generating: false,
            requestId: null,
            progress: null,
            incompleteParts,
            incomplete: payload.event.truncated || incompleteParts.length ? "truncated" : null,
          };
        }
        return current;
      });
    } catch {
      // Ignore malformed native bridge payloads.
    }
  }, []);

  const stopAiSelectionRequest = useCallback(() => {
    if (!aiPanel?.requestId) return;
    void (onAiCancelRef.current ?? ignoreAiRequest)(aiPanel.requestId);
    setAiPanel((current) => (current ? {
      ...current,
      generating: false,
      requestId: null,
      incomplete: current.output ? "stopped" : null,
    } : current));
  }, [aiPanel?.requestId, onAiCancelRef]);

  const applyAiSelectionDraft = useCallback((mode: "append" | "replace") => {
    if (!aiPanel?.output || !editor || editor.isDestroyed) return;
    const currentDocument = getPersistableEditorDoc(editor.getJSON() as EditorDoc, baseUrl);
    if (!isAiSelectionSnapshotCurrent(aiPanel.selection, currentDocument, editor.state.doc.content.size)) {
      setAiPanel((current) => (current ? {
        ...current,
        error: getMobileEditorCopy(locale).ai.selectionExpired,
      } : current));
      return;
    }
    if (mode === "append" && aiPanel.resultMode === "replace") return;
    if (mode === "replace" && aiPanel.resultMode === "append") return;
    if (mode === "replace" && aiPanel.incomplete) return;
    const replacementDraft = mode === "replace"
      ? normalizeAiSelectionReplacement(aiPanel.output)
      : aiPanel.output;
    if (!replacementDraft) return;
    const replacementDoc = mode === "replace"
      ? { type: "doc", content: getRichTextAiSelectionReplacement(replacementDraft, aiPanel.selection.isInline) } as EditorDoc
      : markdownToDoc(replacementDraft);
    const parsed = resolveImageSources(replacementDoc, baseUrl);
    const content = parsed.content ?? [];
    const range = mode === "append"
      ? { from: aiPanel.selection.to, to: aiPanel.selection.to }
      : { from: aiPanel.selection.from, to: aiPanel.selection.to };
    editor.chain().focus().insertContentAt(range, content).run();
    setAiUndoFingerprint(getAiDocumentFingerprint(getPersistableEditorDoc(editor.getJSON() as EditorDoc, baseUrl)));
    if (aiUndoTimerRef.current !== null) window.clearTimeout(aiUndoTimerRef.current);
    aiUndoTimerRef.current = window.setTimeout(() => {
      aiUndoTimerRef.current = null;
      setAiUndoFingerprint(null);
    }, 6500);
    setAiPanel(null);
  }, [aiPanel, baseUrl, editor, locale]);

  const undoAiSelectionDraft = useCallback(() => {
    if (!aiUndoFingerprint || !editor || editor.isDestroyed) return;
    const currentFingerprint = getAiDocumentFingerprint(getPersistableEditorDoc(editor.getJSON() as EditorDoc, baseUrl));
    if (currentFingerprint === aiUndoFingerprint) editor.chain().focus().undo().run();
    setAiUndoFingerprint(null);
    if (aiUndoTimerRef.current !== null) {
      window.clearTimeout(aiUndoTimerRef.current);
      aiUndoTimerRef.current = null;
    }
  }, [aiUndoFingerprint, baseUrl, editor]);

  const requestOpenAiForSelection = useCallback(() => {
    if (openAiForSelection()) {
      setAiSelectionHint(false);
      if (aiSelectionHintTimerRef.current !== null) {
        window.clearTimeout(aiSelectionHintTimerRef.current);
        aiSelectionHintTimerRef.current = null;
      }
      return;
    }
    setAiSelectionHint(true);
    if (aiSelectionHintTimerRef.current !== null) window.clearTimeout(aiSelectionHintTimerRef.current);
    aiSelectionHintTimerRef.current = window.setTimeout(() => {
      aiSelectionHintTimerRef.current = null;
      setAiSelectionHint(false);
    }, 2200);
  }, [openAiForSelection]);

  return {
    aiPrompts,
    aiPanel,
    setAiPanel,
    aiSelectionHint,
    aiUndoFingerprint,
    closeAiPanel,
    runAiSelectionRequest,
    pushAiStreamEvent,
    stopAiSelectionRequest,
    applyAiSelectionDraft,
    undoAiSelectionDraft,
    requestOpenAiForSelection,
  };
}
