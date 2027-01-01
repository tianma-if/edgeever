import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from "react";
import { AnimatePresence } from "motion/react";
import * as m from "motion/react-m";
import { useTranslation } from "react-i18next";
import { PanelRightClose, X } from "lucide-react";
import type { CompanionTurnInput } from "@edgeever/shared";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { PromptInputProvider } from "@/components/ai-elements/prompt-input";
import { api, ApiRequestError } from "@/lib/api";
import { sidebarCompanionFocus, sidebarLocalContextText } from "@/lib/ai-sidebar-context";
import { createClientUuid } from "@/lib/client-id";
import {
  AiAttachmentError,
  prepareAiAttachments,
  type PreparedAiAttachment,
} from "@/lib/ai-attachments";
import { resolveAiBodyCommand } from "@/lib/ai-body-commands";
import { companionLocale } from "@/lib/companion-locale";
import {
  AI_SIDEBAR_LOCAL_THREAD_KEY,
  AI_SIDEBAR_WIDTH_KEY,
  cancelDesktopAcp,
  promptDesktopAcp,
  readAiSidebarAdapter,
  readAiSidebarSource,
} from "@/lib/desktop-acp";
import { chatThreadsFromTurns, localAgentTranscript } from "@/lib/local-agent-threads";
import { sidebarRevealTransition } from "@/lib/motion";
import { selectionAiUserMessage, type SelectionAiLanguage } from "@/lib/selection-ai";
import { cn } from "@/lib/utils";
import { AiAgentSelector } from "./AiAgentSelector";
import { AiBodyDraftTurn } from "./AiBodyDraftTurn";
import { SidebarComposer } from "./AiSidebarComposer";
import { AiSidebarConversationList } from "./AiSidebarConversationList";
import { AiSidebarThreadMenu } from "./AiSidebarThreadMenu";
import { InfographicSidebarSession } from "./InfographicSidebarSession";
import { memoTargetFromSidebarLinkEvent } from "./sidebar-note-links";
import { useAiBodyDraft } from "./useAiBodyDraft";
import { useAiSidebarCompanion } from "./useAiSidebarCompanion";
import { useAiSidebarLocalAgent } from "./useAiSidebarLocalAgent";
import {
  attachmentServerCode,
  clampSidebarWidth,
  emptyCompanionTurn,
  isAbortError,
  NARROW_QUERY,
  readAiSidebarOpen,
  readAiSidebarWidth,
  readSelectionTurnKinds,
  SELECTION_TURN_STORAGE,
  selectionPinSnapshot,
  SIDEBAR_MAX_WIDTH,
  SIDEBAR_MIN_WIDTH,
  SIDEBAR_USER_MESSAGE_CLASS_NAME,
  SKILLS,
  uploadCompanionAttachment,
  writeAiSidebarOpen,
  writeAiSidebarThread,
  writeStorage,
  type ActiveTurn,
  type AiSidebarFocus,
  type AiSidebarProps,
  type PendingAttachment,
  type SkillId,
  type UploadedCompanionAttachment,
} from "./ai-sidebar-helpers";

export type { AiSidebarFocus };
export { readAiSidebarOpen, writeAiSidebarOpen, readAiSidebarWidth };

// The editor hides this session with CSS. Closing must not unmount it or abort a turn.
function AiSidebarSession({
  open,
  onOpenChange,
  companionAvailable,
  selectionMarkdown,
  selectionPin,
  selectionRequest,
  onDismissSelectionPin,
  onReplaceSelection,
  aiDraftEditor,
  localDataScope,
  contentMarkdown,
  memoId,
  notebookId,
  notebookTitle,
  noteTitle,
  beforeCompanionApply,
  onCompanionNotesChanged,
  onOpenCompanionNote,
  infographic,
  addFilesRef,
  onStopReady,
}: AiSidebarProps & {
  addFilesRef: RefObject<(files: File[]) => void>;
  onStopReady: RefObject<() => void>;
}) {
  const { t, i18n } = useTranslation();
  const graphicAvailable = Boolean(infographic);
  const [graphicOpen, setGraphicOpen] = useState(graphicAvailable);
  const [attachments, setAttachments] = useState<PendingAttachment[]>([]);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [selectionPending, setSelectionPending] = useState(false);
  const selectionPendingRef = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [includeCurrentNote, setIncludeCurrentNote] = useState(false);
  const [composerFocusToken, setComposerFocusToken] = useState(0);
  const [selectionTurnKinds, setSelectionTurnKinds] = useState<Record<string, "explain" | "translate">>(readSelectionTurnKinds);

  const alive = useRef(true);
  const handledSelectionRequestId = useRef<string | null>(null);
  const locked = useRef(false);
  const active = useRef<ActiveTurn | null>(null);
  const attachmentSnapshot = useRef<PendingAttachment[]>([]);
  const focusRef = useRef({
    selectionMarkdown,
    contentMarkdown,
    memoId,
    notebookId,
    notebookTitle,
    noteTitle,
    companionAvailable,
  });
  focusRef.current = {
    selectionMarkdown,
    contentMarkdown,
    memoId,
    notebookId,
    notebookTitle,
    noteTitle,
    companionAvailable,
  };

  const {
    source,
    setSource,
    localAdapterId,
    localTurns,
    setLocalTurns,
    localTurnsRef,
    localThreadId,
    localThreadIdRef,
    selectLocalThread,
    acpTurnIdsRef,
    acpBufferRef,
    applyAcpEventRef,
  } = useAiSidebarLocalAgent({
    open,
    busy,
    setBusy,
    setError,
    aliveRef: alive,
    lockedRef: locked,
    activeRef: active,
    onCompanionNotesChanged,
    t,
  });

  // `/translate`, `/improve` and selection Translate run as body drafts on the instance model (#652 PR B).
  const bodyDraft = useAiBodyDraft({ scope: localDataScope, memoId, noteTitle, editor: aiDraftEditor });
  const bodyDraftEnabled = Boolean(aiDraftEditor && memoId && companionAvailable);
  const startBodyDraft = bodyDraft.start;
  const runBodySkill = useCallback((id: SkillId, rest: string, message: string) => {
    if (!bodyDraftEnabled) return false;
    const command = resolveAiBodyCommand(id, rest);
    if (!command) return false;
    const pin = selectionPin && selectionPin.memoId === memoId ? selectionPin : null;
    void startBodyDraft(
      command,
      pin ? { kind: "selection", snapshot: selectionPinSnapshot(pin) } : { kind: "note" },
      message,
    );
    // The draft quotes the selection and keeps its own target, so the pinned quote is no longer needed.
    if (pin) onDismissSelectionPin?.();
    return true;
  }, [bodyDraftEnabled, memoId, onDismissSelectionPin, selectionPin, startBodyDraft]);

  useEffect(() => {
    setIncludeCurrentNote(false);
    setGraphicOpen(graphicAvailable);
  }, [graphicAvailable, memoId]);

  const restoreAttachments = useCallback((snapshot: PendingAttachment[]) => {
    setAttachments((current) => (current.length > 0 ? current : snapshot));
  }, []);

  const {
    turns,
    setTurns,
    actions,
    threadId,
    rememberThread,
    pinThread,
    conflicts,
    acting,
    loading,
    turnFailures,
    setTurnFailures,
    useMemory,
    explainError,
    reloadCompanion,
    applyStreamEvent,
    recoverTurn,
    resume,
    applyAction,
    dismissAction,
  } = useAiSidebarCompanion({
    companionAvailable,
    source,
    aliveRef: alive,
    lockedRef: locked,
    activeRef: active,
    attachmentSnapshotRef: attachmentSnapshot,
    setBusy,
    setError,
    restoreAttachments,
    beforeCompanionApply,
    onCompanionNotesChanged,
    t,
  });

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      const current = active.current;
      current?.controller.abort();
      if (current?.kind === "acp" && current.requestId) {
        void cancelDesktopAcp(current.requestId).catch(() => undefined);
      }
    };
  }, []);

  const skillPrompt = useCallback((id: SkillId, rest = "") => {
    const prompt = t(`aiAssistant.sidebar.skillPrompts.${id}`);
    return rest ? `${prompt}\n\n${rest}` : prompt;
  }, [t]);

  const stop = useCallback(async () => {
    const current = active.current;
    if (!current) {
      const runningTurn = turns.find((turn) => turn.threadId === threadId && turn.status === "running");
      if (!runningTurn || readAiSidebarSource() === "local") return;
      try { await api.cancelCompanionTurn(runningTurn.id); }
      catch (cause) { if (alive.current) setError(explainError(cause)); }
      await reloadCompanion().catch(() => undefined);
      return;
    }
    current.controller.abort();
    if (current.kind === "acp") {
      setLocalTurns((previous) => previous.map((turn) => (
        turn.id === current.id && turn.status === "running" ? { ...turn, status: "cancelled" } : turn
      )));
      if (!current.requestId) return;
      await cancelDesktopAcp(current.requestId).catch(() => undefined);
      active.current = null;
      locked.current = false;
      setBusy(false);
      return;
    }
    if (current.started) {
      try { await api.cancelCompanionTurn(current.id); }
      catch (cause) { if (alive.current) setError(explainError(cause)); }
    }
  }, [explainError, reloadCompanion, setLocalTurns, threadId, turns]);

  useEffect(() => {
    onStopReady.current = () => { void stop(); };
  }, [onStopReady, stop]);

  const launch = useCallback(async (
    message: string,
    options?: { includeCurrentNote?: boolean; readOnly?: boolean },
  ): Promise<string> => {
    const text = message.trim();
    if (!text || locked.current || selectionPendingRef.current) throw new Error("busy");
    const useCurrentNote = options?.includeCurrentNote ?? includeCurrentNote;
    const focusAtSend = focusRef.current;
    const mode = readAiSidebarSource();
    setSource(mode);
    if (mode === "builtin" && !focusAtSend.companionAvailable) {
      setError(t("aiAssistant.sidebar.unavailable"));
      throw new Error("unavailable");
    }
    const controller = new AbortController();
    const id = createClientUuid();
    const snapshot = attachments;
    attachmentSnapshot.current = snapshot;
    locked.current = true;
    setBusy(true);
    setError(null);
    setAttachmentError(null);
    active.current = { id, kind: mode === "local" ? "acp" : "companion", controller, started: false };
    try {
      if (mode === "local") {
        const adapter = readAiSidebarAdapter();
        if (!adapter) {
          setError(t("aiAssistant.sidebar.localMissing"));
          throw new Error("local-missing");
        }
        if (controller.signal.aborted) throw new DOMException("aborted", "AbortError");
        const localAttachments = snapshot.map((item) => ({
          id: item.localId,
          filename: item.filename,
          mediaType: item.mediaType,
          byteLength: item.byteLength,
        }));
        const activeLocalThreadId = localThreadIdRef.current;
        const transcript = localAgentTranscript(localTurnsRef.current, activeLocalThreadId);
        const recentUserMessages = localTurnsRef.current
          .filter((turn) => turn.threadId === activeLocalThreadId && turn.status === "completed")
          .sort((left, right) => right.createdAt.localeCompare(left.createdAt))
          .slice(0, 6)
          .map((turn) => turn.message);
        const noteContext = sidebarLocalContextText(focusAtSend, useCurrentNote, {
          message: text,
          recentUserMessages,
          fallbackLocale: companionLocale(i18n.resolvedLanguage),
        });
        writeStorage(AI_SIDEBAR_LOCAL_THREAD_KEY, activeLocalThreadId);
        setLocalTurns((previous) => [...previous, {
          id,
          threadId: activeLocalThreadId,
          message: text,
          response: "",
          adapterId: adapter.id,
          reasoning: "",
          tools: [],
          images: [],
          attachments: localAttachments,
          status: "running",
          createdAt: new Date().toISOString(),
        }]);
        const result = await promptDesktopAcp({
          adapterId: adapter.id,
          ...(adapter.path ? { path: adapter.path } : {}),
          prompt: text,
          ...(options?.readOnly ? { noteAccess: false } : {}),
          sessionKey: activeLocalThreadId,
          ...(noteContext ? { contextText: noteContext } : {}),
          ...(transcript ? { historyText: transcript } : {}),
          ...(snapshot.length ? {
            attachments: snapshot.map((item) => ({
              filename: item.filename,
              mediaType: item.mediaType,
              dataBase64: item.base64Data,
            })),
          } : {}),
        });
        if (controller.signal.aborted) {
          await cancelDesktopAcp(result.requestId).catch(() => undefined);
          setLocalTurns((previous) => previous.map((turn) => (
            turn.id === id ? { ...turn, status: "cancelled" } : turn
          )));
          throw new DOMException("aborted", "AbortError");
        }
        const rejected = new Set((result.rejectedAttachments ?? []).map((item) => item.filename));
        if (rejected.size) {
          setAttachments(snapshot.filter((item) => rejected.has(item.filename)));
          setError(t("aiAssistant.sidebar.localRejected", { names: [...rejected].join(", ") }));
        } else {
          setAttachments([]);
        }
        acpTurnIdsRef.current.set(result.requestId, id);
        if (active.current?.id === id) active.current.requestId = result.requestId;
        active.current = active.current?.id === id
          ? { ...active.current, requestId: result.requestId, started: true }
          : active.current;
        const queued = acpBufferRef.current.filter((event) => event.requestId === result.requestId);
        acpBufferRef.current = acpBufferRef.current.filter((event) => event.requestId !== result.requestId);
        for (const event of queued) applyAcpEventRef.current(event);
        setIncludeCurrentNote(false);
        return id;
      }

      const uploaded: UploadedCompanionAttachment[] = [];
      pinThread();
      const activeThreadId = threadId;
      writeAiSidebarThread(activeThreadId);
      for (const item of snapshot) {
        if (controller.signal.aborted) throw new DOMException("aborted", "AbortError");
        const result = await uploadCompanionAttachment({
          filename: item.filename,
          mediaType: item.mediaType,
          base64Data: item.base64Data,
        });
        if (controller.signal.aborted) throw new DOMException("aborted", "AbortError");
        uploaded.push(result.attachment);
      }
      if (controller.signal.aborted) throw new DOMException("aborted", "AbortError");
      setAttachments([]);
      setTurns((previous) => [{
        ...emptyCompanionTurn({ id, threadId: activeThreadId, message: text }),
        attachments: uploaded.map((item) => ({
          id: item.id,
          filename: item.filename,
          mediaType: item.mediaType,
          byteLength: item.byteLength,
        })),
      }, ...previous]);
      if (active.current?.id === id) active.current.started = true;
      const focus = sidebarCompanionFocus(focusAtSend, useCurrentNote);
      const payload: CompanionTurnInput = {
        id,
        threadId: activeThreadId,
        message: text,
        useMemory,
        allowNotes: true,
        allowWrites: !options?.readOnly,
        locale: companionLocale(i18n.resolvedLanguage),
        ...(uploaded.length ? { attachmentIds: uploaded.map((item) => item.id) } : {}),
        ...(focus ? { focus } : {}),
      };
      setIncludeCurrentNote(false);
      void (async () => {
        let completed = false;
        try {
          await api.streamCompanion(payload, {
            signal: controller.signal,
            onEvent: (event) => {
              if (event.type === "done") completed = true;
              applyStreamEvent(id, event);
            },
          });
        } catch (cause) {
          if (attachmentServerCode(cause instanceof ApiRequestError ? cause.code : undefined)) {
            restoreAttachments(snapshot);
          }
          if (alive.current && !controller.signal.aborted && !completed) {
            const msg = explainError(cause);
            setError(msg);
            setTurnFailures((previous) => ({ ...previous, [id]: msg }));
          }
        } finally {
          if (active.current?.id === id) active.current = null;
          locked.current = false;
          if (alive.current) {
            setBusy(false);
            await recoverTurn(id);
          }
        }
      })();
      return id;
    } catch (cause) {
      if (active.current?.id === id) active.current = null;
      locked.current = false;
      setBusy(false);
      if (!isAbortError(cause)) {
        setLocalTurns((previous) => previous.map((turn) => (
          turn.id === id && turn.status === "running" ? { ...turn, status: "failed" } : turn
        )));
      }
      if (isAbortError(cause)) throw cause;
      const code = cause instanceof ApiRequestError ? attachmentServerCode(cause.code) : null;
      if (code) {
        setError(explainError(cause));
        throw cause;
      }
      if (cause instanceof Error && cause.message === "desktop_acp_unavailable") {
        setError(t("aiAssistant.sidebar.localMissing"));
        throw cause;
      }
      if (cause instanceof Error && (cause.message === "unavailable" || cause.message === "local-missing")) {
        throw cause;
      }
      setError(explainError(cause));
      throw cause;
    }
  }, [
    acpBufferRef,
    acpTurnIdsRef,
    applyAcpEventRef,
    applyStreamEvent,
    attachments,
    explainError,
    i18n.resolvedLanguage,
    includeCurrentNote,
    localThreadIdRef,
    localTurnsRef,
    pinThread,
    recoverTurn,
    restoreAttachments,
    setLocalTurns,
    setSource,
    setTurnFailures,
    setTurns,
    t,
    threadId,
    useMemory,
  ]);

  const rememberSelectionTurn = useCallback((id: string, kind: "explain" | "translate") => {
    setSelectionTurnKinds((current) => {
      const next = { ...current, [id]: kind };
      const ids = Object.keys(next);
      if (ids.length > 80) {
        for (const oldId of ids.slice(0, ids.length - 80)) delete next[oldId];
      }
      try {
        window.sessionStorage.setItem(SELECTION_TURN_STORAGE, JSON.stringify(next));
      } catch {
        // Session storage can be unavailable in private mode.
      }
      return next;
    });
  }, []);

  const selectionMessage = useCallback((kind: "explain" | "translate", language?: SelectionAiLanguage) => {
    if (!selectionPin) return "";
    const quote = selectionPin.displayText || selectionPin.sentText;
    const notice = selectionPin.truncated
      ? t("aiAssistant.sidebar.selection.truncated", { count: Array.from(quote).length })
      : "";
    const instruction = kind === "explain"
      ? t("aiAssistant.sidebar.selection.explainPrompt")
      : language
        ? t("aiAssistant.sidebar.selection.translateLanguagePrompt", {
            language: t(`aiAssistant.sidebar.selection.languageNames.${language}`),
          })
        : t("aiAssistant.sidebar.selection.translatePrompt");
    return selectionAiUserMessage({ instruction, notice, quote });
  }, [selectionPin, t]);

  const retranslateSelection = useCallback((language: SelectionAiLanguage) => {
    const message = selectionMessage("translate", language);
    if (!message || locked.current) return;
    void launch(message, { readOnly: true }).then((id) => {
      rememberSelectionTurn(id, "translate");
    }).catch(() => undefined);
  }, [launch, rememberSelectionTurn, selectionMessage]);

  useEffect(() => {
    const request = selectionRequest;
    if (!request || handledSelectionRequestId.current === request.id) return;
    if (request.kind === "ask") {
      handledSelectionRequestId.current = request.id;
      setComposerFocusToken((current) => current + 1);
      return;
    }
    if (request.kind === "translate" && selectionPin && runBodySkill("translate", "", selectionAiUserMessage({
      instruction: t("aiAssistant.sidebar.selection.translate"),
      notice: "",
      quote: selectionPin.displayText || selectionPin.sentText,
    }))) {
      handledSelectionRequestId.current = request.id;
      return;
    }
    if (!selectionPin || locked.current || loading) return;
    const message = selectionMessage(request.kind);
    if (!message) return;
    handledSelectionRequestId.current = request.id;
    void launch(message, { readOnly: true }).then((id) => {
      rememberSelectionTurn(id, request.kind === "explain" ? "explain" : "translate");
    }).catch(() => undefined);
  }, [busy, launch, loading, rememberSelectionTurn, runBodySkill, selectionMessage, selectionPin, selectionRequest, t]);

  const addFiles = useCallback(async (files: File[]) => {
    if (!files.length) return;
    let existing: PreparedAiAttachment[] = attachments;
    const added: PendingAttachment[] = [];
    let nextError: string | null = null;
    for (const file of files) {
      try {
        const [prepared] = await prepareAiAttachments([file], existing);
        if (!prepared) continue;
        existing = [...existing, prepared];
        added.push({
          ...prepared,
          localId: createClientUuid(),
          previewUrl: prepared.mediaType.startsWith("image/")
            ? `data:${prepared.mediaType};base64,${prepared.base64Data}`
            : null,
        });
      } catch (cause) {
        const code = cause instanceof AiAttachmentError ? cause.code : "readFailed";
        nextError = t(`aiAssistant.attachmentErrors.${code}`);
      }
    }
    if (added.length) setAttachments((current) => [...current, ...added]);
    setAttachmentError(nextError);
  }, [attachments, t]);

  useEffect(() => {
    addFilesRef.current = (files) => { void addFiles(files); };
  }, [addFiles, addFilesRef]);

  const openLinkedNote = (event: MouseEvent<HTMLElement>, sources: Array<{ id: string; notebookId?: string }>) => {
    if (!onOpenCompanionNote) return;
    const linked = memoTargetFromSidebarLinkEvent(event);
    if (!linked) return;
    onOpenCompanionNote(
      linked.memoId,
      sources.find((item) => item.id === linked.memoId)?.notebookId ?? "",
      linked.heading ? { heading: linked.heading } : undefined,
    );
  };

  const companionThreads = useMemo(() => chatThreadsFromTurns(turns), [turns]);
  const localThreadList = useMemo(() => chatThreadsFromTurns(localTurns), [localTurns]);
  const menuThreads = source === "builtin" ? companionThreads : localThreadList;
  const menuThreadId = source === "builtin" ? threadId : localThreadId;
  const threadTitle = menuThreads.find((thread) => thread.id === menuThreadId)?.title || t("aiAssistant.sidebar.newThread");
  const graphicTitle = t("aiAssistant.sidebar.currentInfographic");
  const openAssistantThread = (id: string) => {
    setGraphicOpen(false);
    if (source === "local") selectLocalThread(id);
    else rememberThread(id);
  };
  const createAssistantThread = () => {
    setGraphicOpen(false);
    if (source === "local") {
      if (localTurns.some((turn) => turn.threadId === localThreadId)) selectLocalThread(createClientUuid());
      return;
    }
    if (companionThreads.some((thread) => thread.id === threadId)) rememberThread(createClientUuid());
  };
  const threadTurns = turns.filter((turn) => turn.threadId === threadId).slice().reverse();
  const localThreadTurns = localTurns.filter((turn) => turn.threadId === localThreadId);
  const visibleCompanion = source === "builtin";
  const visibleTurns = visibleCompanion ? threadTurns : localThreadTurns;
  const running = busy || visibleTurns.some((turn) => turn.status === "running");
  // The body draft is one turn of the conversation, placed by when it was generated (#652 PR B).
  const currentDraft = bodyDraft.draft;
  const draftSlot = currentDraft ? visibleTurns.filter((turn) => turn.createdAt <= currentDraft.createdAt).length : -1;
  const draftTurn = currentDraft ? (
    <AiBodyDraftTurn
      draft={currentDraft}
      userMessageClassName={SIDEBAR_USER_MESSAGE_CLASS_NAME}
      onStop={bodyDraft.stop}
      onDiscard={() => void bodyDraft.discard()}
      onRegenerate={bodyDraft.regenerate}
      onApply={bodyDraft.apply}
    />
  ) : null;

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-col bg-card">
      <div className="edgeever-win-caption-spacer" aria-hidden="true" />
      <div data-mac-window-header="ai-sidebar" className="flex h-12 shrink-0 items-center gap-2 border-b border-slate-200 px-2">
        <AiSidebarThreadMenu
          threads={menuThreads}
          threadId={graphicOpen ? "" : menuThreadId}
          title={graphicOpen ? (noteTitle?.trim() || graphicTitle) : threadTitle}
          pinned={graphicAvailable ? { id: "infographic", title: graphicTitle } : null}
          pinnedActive={graphicOpen}
          onSelectPinned={() => setGraphicOpen(true)}
          onSelect={openAssistantThread}
          onCreate={createAssistantThread}
        />
        <Button
          type="button"
          size="icon-sm"
          className="ml-auto shrink-0"
          variant="ghost"
          title={t("aiAssistant.sidebar.close")}
          aria-label={t("aiAssistant.sidebar.close")}
          onClick={() => onOpenChange(false)}
        >
          <PanelRightClose className="h-4 w-4" />
        </Button>
      </div>
      {graphicOpen && infographic ? (
        <InfographicSidebarSession
          session={infographic}
          onOpenNote={onOpenCompanionNote}
        />
      ) : (
        <>
          {error ? <p role="alert" className="shrink-0 px-3 pt-2 text-xs leading-5 text-rose-700">{error}</p> : null}
          <AiSidebarConversationList
            menuThreadId={menuThreadId}
            loading={loading}
            visibleCompanion={visibleCompanion}
            threadTurns={threadTurns}
            localThreadTurns={localThreadTurns}
            visibleTurnsLength={visibleTurns.length}
            hasCurrentDraft={Boolean(currentDraft)}
            draftSlot={draftSlot}
            draftTurn={draftTurn}
            running={running}
            busy={busy}
            acting={acting}
            actions={actions}
            conflicts={conflicts}
            turnFailures={turnFailures}
            selectionTurnKinds={selectionTurnKinds}
            selectionPinned={Boolean(selectionPin)}
            onOpenLinkedNote={openLinkedNote}
            onOpenCompanionNote={onOpenCompanionNote}
            onResumeTurn={resume}
            onApplyAction={(action) => void applyAction(action)}
            onDismissAction={(action) => void dismissAction(action)}
            onReplaceSelection={onReplaceSelection}
            onRetranslateSelection={retranslateSelection}
          />
          <div className="shrink-0 space-y-2 p-3">
            {selectionPin ? (
              <div className="flex items-start gap-2 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-2" data-selection-pin="">
                <div className="min-w-0 flex-1">
                  <p className="line-clamp-3 whitespace-pre-wrap break-words text-xs leading-5 text-slate-700">
                    {selectionPin.displayText || selectionPin.sentText}
                  </p>
                  {selectionPin.truncated ? (
                    <p className="mt-1 text-xs text-slate-500">
                      {t("aiAssistant.sidebar.selection.truncated", {
                        count: Array.from(selectionPin.displayText || selectionPin.sentText).length,
                      })}
                    </p>
                  ) : null}
                </div>
                <TooltipProvider delayDuration={300}>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        type="button"
                        size="icon-xs"
                        variant="ghost"
                        aria-label={t("aiAssistant.sidebar.selection.dismiss")}
                        onClick={() => onDismissSelectionPin?.()}
                      >
                        <X className="h-3.5 w-3.5" />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>{t("aiAssistant.sidebar.selection.dismiss")}</TooltipContent>
                  </Tooltip>
                </TooltipProvider>
              </div>
            ) : null}
            {!companionAvailable && source !== "local" ? (
              <p className="text-xs leading-5 text-slate-500">{t("aiAssistant.sidebar.unavailable")}</p>
            ) : null}
            <div className="flex flex-wrap gap-1.5">
              {SKILLS.map((skill) => (
                <Button
                  key={skill.id}
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={running || acting}
                  onClick={() => {
                    if (runBodySkill(skill.id, "", t(`aiAssistant.sidebar.skills.${skill.id}`))) return;
                    void launch(skillPrompt(skill.id), { includeCurrentNote: true }).catch(() => undefined);
                  }}
                >
                  {t(`aiAssistant.sidebar.skills.${skill.id}`)}
                </Button>
              ))}
            </div>
            <PromptInputProvider>
              <SidebarComposer
                attachments={attachments}
                attachmentError={attachmentError}
                busy={running}
                locked={acting || selectionPending}
                includeCurrentNote={includeCurrentNote}
                currentNoteAvailable={Boolean(noteTitle?.trim() || contentMarkdown?.trim())}
                onIncludeCurrentNoteChange={setIncludeCurrentNote}
                placeholder={t("aiAssistant.sidebar.placeholder")}
                onAddFiles={(files) => { void addFiles(files); }}
                onRemoveAttachment={(id) => setAttachments((current) => current.filter((item) => item.localId !== id))}
                onLaunch={launch}
                onStop={() => { void stop(); }}
                skillPrompt={skillPrompt}
                onBodySkill={runBodySkill}
                aiSelector={
                  <AiAgentSelector
                    source={source}
                    adapterId={localAdapterId}
                    sessionKey={localThreadId}
                    disabled={running || acting || loading}
                    onPendingChange={(pending) => {
                      selectionPendingRef.current = pending;
                      setSelectionPending(pending);
                    }}
                  />
                }
                focusToken={composerFocusToken}
              />
            </PromptInputProvider>
          </div>
        </>
      )}
    </div>
  );
}

export function AiSidebar(props: AiSidebarProps) {
  const { t } = useTranslation();
  const { open, onOpenChange } = props;
  const [width, setWidth] = useState(readAiSidebarWidth);
  const [resizing, setResizing] = useState(false);
  const [narrow, setNarrow] = useState(() => typeof window !== "undefined" && window.matchMedia(NARROW_QUERY).matches);
  const [viewportWidth, setViewportWidth] = useState(() => (typeof window === "undefined" ? 1024 : window.innerWidth));
  const addFilesRef = useRef<(files: File[]) => void>(() => undefined);
  const onStopReady = useRef<() => void>(() => undefined);

  useEffect(() => {
    const media = window.matchMedia(NARROW_QUERY);
    const sync = () => {
      setNarrow(media.matches);
      setViewportWidth(window.innerWidth);
    };
    sync();
    media.addEventListener("change", sync);
    window.addEventListener("resize", sync);
    return () => {
      media.removeEventListener("change", sync);
      window.removeEventListener("resize", sync);
    };
  }, []);

  const resize = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (narrow) return;
    event.preventDefault();
    setResizing(true);
    const handle = event.currentTarget;
    handle.setPointerCapture(event.pointerId);
    const startX = event.clientX;
    const startWidth = width;
    const move = (pointer: PointerEvent) => {
      setWidth(clampSidebarWidth(startWidth + startX - pointer.clientX));
    };
    const up = (pointer: PointerEvent) => {
      const next = clampSidebarWidth(startWidth + startX - pointer.clientX);
      setWidth(next);
      writeStorage(AI_SIDEBAR_WIDTH_KEY, String(next));
      setResizing(false);
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", up);
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up);
  };

  const panelWidth = narrow ? Math.min(viewportWidth, 384) : width;

  return (
    <>
      <AnimatePresence>
        {open && narrow ? (
          <m.button
            key="ai-sidebar-scrim"
            type="button"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={sidebarRevealTransition}
            className="fixed inset-0 z-40 bg-slate-950/25"
            aria-label={t("aiAssistant.sidebar.close")}
            onClick={() => onOpenChange(false)}
          />
        ) : null}
      </AnimatePresence>
      <m.aside
        initial={false}
        animate={narrow ? { x: open ? 0 : "100%", width: panelWidth } : { x: 0, width: open ? width : 0 }}
        transition={resizing ? { duration: 0 } : sidebarRevealTransition}
        aria-hidden={!open}
        aria-label={t("aiAssistant.sidebar.title")}
        data-desktop-ai-sidebar={open ? "open" : "closed"}
        data-ai-sidebar-docked={!narrow ? "true" : "false"}
        inert={open ? undefined : true}
        className={cn(
          "h-full min-h-0 min-w-0 shrink-0 overflow-hidden bg-card",
          narrow ? "fixed inset-y-0 right-0 z-50 shadow-xl" : "relative",
        )}
        onDragOverCapture={(event) => {
          if (event.dataTransfer?.types?.includes("Files")) event.preventDefault();
        }}
        onDropCapture={(event) => {
          const files = Array.from(event.dataTransfer?.files ?? []);
          if (!files.length) return;
          event.preventDefault();
          event.stopPropagation();
          addFilesRef.current(files);
        }}
      >
        <div
          className="absolute inset-y-0 right-0 flex min-h-0 flex-col border-l border-slate-200 bg-card"
          style={{ width: panelWidth }}
        >
          {open && !narrow ? (
            <TooltipProvider>
              <Tooltip>
                <TooltipTrigger asChild>
                  <div
                    role="separator"
                    aria-orientation="vertical"
                    aria-valuemin={SIDEBAR_MIN_WIDTH}
                    aria-valuemax={SIDEBAR_MAX_WIDTH}
                    aria-valuenow={width}
                    aria-label={t("aiAssistant.sidebar.resize")}
                    tabIndex={0}
                    className="absolute left-0 top-0 z-10 h-full w-1.5 -translate-x-1/2 cursor-col-resize"
                    onPointerDown={resize}
                    onKeyDown={(event) => {
                      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
                      event.preventDefault();
                      const next = clampSidebarWidth(width + (event.key === "ArrowLeft" ? 16 : -16));
                      setWidth(next);
                      writeStorage(AI_SIDEBAR_WIDTH_KEY, String(next));
                    }}
                  />
                </TooltipTrigger>
                <TooltipContent side="left">{t("aiAssistant.sidebar.resize")}</TooltipContent>
              </Tooltip>
            </TooltipProvider>
          ) : null}
          <AiSidebarSession {...props} addFilesRef={addFilesRef} onStopReady={onStopReady} />
        </div>
      </m.aside>
    </>
  );
}
