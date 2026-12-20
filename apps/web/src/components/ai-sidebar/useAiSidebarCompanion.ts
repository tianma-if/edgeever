import { useCallback, useEffect, useState, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import type {
  CompanionAction,
  CompanionAnswer,
  CompanionEvent,
  CompanionTurn,
} from "@edgeever/shared";
import { api, ApiRequestError } from "@/lib/api";
import { createClientUuid } from "@/lib/client-id";
import {
  attachmentServerCode,
  explainCompanionDiagnostics,
  explainCompanionError,
  readAiSidebarThread,
  writeAiSidebarThread,
  type ActiveTurn,
  type PendingAttachment,
} from "./ai-sidebar-helpers";

export type UseAiSidebarCompanionOptions = {
  companionAvailable: boolean;
  source: "builtin" | "local";
  aliveRef: MutableRefObject<boolean>;
  lockedRef: MutableRefObject<boolean>;
  activeRef: MutableRefObject<ActiveTurn | null>;
  attachmentSnapshotRef: MutableRefObject<PendingAttachment[]>;
  setBusy: Dispatch<SetStateAction<boolean>>;
  setError: Dispatch<SetStateAction<string | null>>;
  restoreAttachments: (snapshot: PendingAttachment[]) => void;
  beforeCompanionApply?: () => Promise<void>;
  onCompanionNotesChanged?: () => Promise<void>;
  t: (key: string) => string;
};

export function useAiSidebarCompanion({
  companionAvailable,
  source,
  aliveRef,
  lockedRef,
  activeRef,
  attachmentSnapshotRef,
  setBusy,
  setError,
  restoreAttachments,
  beforeCompanionApply,
  onCompanionNotesChanged,
  t,
}: UseAiSidebarCompanionOptions) {
  const [turns, setTurns] = useState<CompanionTurn[]>([]);
  const [actions, setActions] = useState<CompanionAction[]>([]);
  const [threadId, setThreadId] = useState<string>(() => readAiSidebarThread() ?? createClientUuid());
  const [conflicts, setConflicts] = useState<Record<string, string>>({});
  const [acting, setActing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [turnFailures, setTurnFailures] = useState<Record<string, string>>({});
  const [useMemory, setUseMemory] = useState(false);
  const [threadPinnedState, setThreadPinnedState] = useState(false);

  const explainDiagnostics = useCallback(
    (diagnostics?: Parameters<typeof explainCompanionDiagnostics>[1]) =>
      explainCompanionDiagnostics(t, diagnostics),
    [t],
  );

  const explainError = useCallback(
    (cause: unknown) => explainCompanionError(t, cause),
    [t],
  );

  const reloadCompanion = useCallback(async () => {
    const [turnResult, actionResult] = await Promise.all([
      api.listCompanionTurns(),
      api.listCompanionActions(),
    ]);
    if (!aliveRef.current) return;
    setTurns(turnResult.turns);
    setActions(actionResult.actions);
    setThreadId((current) => {
      if (threadPinnedState) return current;
      const stored = readAiSidebarThread();
      const ids = new Set(turnResult.turns.map((turn) => turn.threadId));
      if (stored && ids.has(stored)) return stored;
      return turnResult.turns[0]?.threadId ?? current;
    });
  }, [aliveRef, threadPinnedState]);

  useEffect(() => {
    if (!companionAvailable || source === "local") {
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    void Promise.all([
      reloadCompanion(),
      api.getCompanionDiscoverySettings().then((result) => {
        if (!cancelled && aliveRef.current) setUseMemory(result.settings.useMemory === true);
      }),
    ]).catch((cause) => {
      if (!cancelled && aliveRef.current) setError(explainError(cause));
    }).finally(() => {
      if (!cancelled && aliveRef.current) setLoading(false);
    });
    return () => { cancelled = true; };
  }, [aliveRef, companionAvailable, explainError, reloadCompanion, setError, source]);

  const applyStreamEvent = useCallback((id: string, event: CompanionEvent) => {
    if (!aliveRef.current) return;
    if (event.type === "text-delta") {
      setTurns((previous) => previous.map((turn) => (
        turn.id === id ? { ...turn, response: turn.response + event.text } : turn
      )));
    }
    if (event.type === "process") {
      setTurns((previous) => previous.map((turn) => (
        turn.id === id ? { ...turn, process: event.text, response: "" } : turn
      )));
    }
    if (event.type === "tools") {
      setTurns((previous) => previous.map((turn) => (
        turn.id === id ? { ...turn, tools: event.tools, todos: event.todos, questions: event.questions } : turn
      )));
    }
    if (event.type === "done") {
      setTurns((previous) => previous.map((turn) => (turn.id === id ? event.turn : turn)));
    }
    if (event.type === "error") {
      const detail = explainDiagnostics(event.diagnostics);
      const explanation = explainError(new ApiRequestError(event.code, 0, event.code));
      const message = event.code === "companion_generation_failed"
        ? detail || explanation
        : [explanation, detail].filter(Boolean).join(" ");
      setError(message);
      setTurnFailures((previous) => ({ ...previous, [id]: message }));
      if (attachmentServerCode(event.code)) restoreAttachments(attachmentSnapshotRef.current);
    }
  }, [aliveRef, attachmentSnapshotRef, explainDiagnostics, explainError, restoreAttachments, setError]);

  const recoverTurn = useCallback(async (id: string) => {
    try {
      const { turn } = await api.getCompanionTurn(id);
      if (aliveRef.current) setTurns((previous) => previous.map((item) => (item.id === id ? turn : item)));
    } catch {
      if (aliveRef.current) {
        setTurns((previous) => previous.map((item) => (
          item.id === id && item.status === "running" ? { ...item, status: "failed" } : item
        )));
      }
    }
    if (aliveRef.current) await reloadCompanion().catch(() => undefined);
    await onCompanionNotesChanged?.()?.catch(() => undefined);
  }, [aliveRef, onCompanionNotesChanged, reloadCompanion]);

  const resume = (turn: CompanionTurn, answers?: CompanionAnswer[]) => {
    if (lockedRef.current) return;
    const controller = new AbortController();
    lockedRef.current = true;
    setBusy(true);
    setError(null);
    activeRef.current = { id: turn.id, kind: "companion", controller, started: true };
    setTurns((previous) => previous.map((item) => (
      item.id === turn.id ? { ...item, status: "running" } : item
    )));
    void (async () => {
      let completed = false;
      try {
        await api.resumeCompanionTurn(turn.id, answers ? { answers } : {}, {
          signal: controller.signal,
          onEvent: (event) => {
            if (event.type === "done") completed = true;
            applyStreamEvent(turn.id, event);
          },
        });
      } catch (cause) {
        if (aliveRef.current && !controller.signal.aborted && !completed) {
          const message = explainError(cause);
          setError(message);
          setTurnFailures((previous) => ({ ...previous, [turn.id]: message }));
        }
      } finally {
        if (activeRef.current?.id === turn.id) activeRef.current = null;
        lockedRef.current = false;
        if (aliveRef.current) setBusy(false);
        if (aliveRef.current) await recoverTurn(turn.id);
      }
    })();
  };

  const applyAction = async (action: CompanionAction) => {
    if (lockedRef.current) return;
    lockedRef.current = true;
    setActing(true);
    setError(null);
    try {
      await beforeCompanionApply?.();
      const result = await api.applyCompanionAction(action.id);
      if (aliveRef.current) {
        setConflicts((current) => {
          const next = { ...current };
          delete next[action.id];
          return next;
        });
        setActions((previous) => previous.map((item) => (item.id === action.id ? result.action : item)));
      }
      try {
        await onCompanionNotesChanged?.();
      } catch {
        if (aliveRef.current) setError(t("companion.actions.syncFailed"));
      }
      await reloadCompanion().catch(() => undefined);
    } catch (cause) {
      if (cause instanceof ApiRequestError && (cause.status === 409 || cause.code === "companion_action_conflict")) {
        if (aliveRef.current) {
          setConflicts((current) => ({ ...current, [action.id]: t("aiAssistant.sidebar.proposalConflict") }));
        }
        return;
      }
      if (aliveRef.current) setError(explainError(cause));
    } finally {
      lockedRef.current = false;
      if (aliveRef.current) setActing(false);
    }
  };

  const dismissAction = async (action: CompanionAction) => {
    if (lockedRef.current) return;
    lockedRef.current = true;
    setActing(true);
    try {
      await api.dismissCompanionAction(action.id);
      await reloadCompanion();
    } catch (cause) {
      if (aliveRef.current) setError(explainError(cause));
    } finally {
      lockedRef.current = false;
      if (aliveRef.current) setActing(false);
    }
  };

  const rememberThread = (id: string) => {
    setThreadPinnedState(true);
    setThreadId(id);
    setError(null);
    writeAiSidebarThread(id);
  };

  return {
    turns,
    setTurns,
    actions,
    threadId,
    rememberThread,
    pinThread: () => setThreadPinnedState(true),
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
  };
}
