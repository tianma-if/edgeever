import { useEffect, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import { createClientUuid } from "@/lib/client-id";
import {
  AI_SIDEBAR_LOCAL_THREAD_KEY,
  AI_SIDEBAR_LOCAL_THREADS_KEY,
  AI_SIDEBAR_SELECTION_EVENT,
  desktopAcpNoteAccessErrorKey,
  prepareDesktopAcp,
  readAiSidebarAdapter,
  readAiSidebarSource,
  startsNewLocalAgentThread,
  subscribeDesktopAcp,
  type DesktopAcpEvent,
} from "@/lib/desktop-acp";
import { appendLocalAgentText } from "@/lib/local-agent-response";
import {
  parseLocalAgentTurns,
  resolveLocalAgentThreadId,
  saveLocalAgentTurns,
} from "@/lib/local-agent-threads";
import {
  localAgentImageStore,
  MAX_LOCAL_IMAGES,
  mergeReasoning,
  readStorage,
  writeStorage,
  type ActiveTurn,
  type LocalImage,
  type LocalTurn,
} from "./ai-sidebar-helpers";

export type UseAiSidebarLocalAgentOptions = {
  open: boolean;
  busy: boolean;
  setBusy: Dispatch<SetStateAction<boolean>>;
  setError: Dispatch<SetStateAction<string | null>>;
  aliveRef: MutableRefObject<boolean>;
  lockedRef: MutableRefObject<boolean>;
  activeRef: MutableRefObject<ActiveTurn | null>;
  onCompanionNotesChanged?: () => Promise<void>;
  t: (key: string) => string;
};

export function useAiSidebarLocalAgent({
  open,
  busy,
  setBusy,
  setError,
  aliveRef,
  lockedRef,
  activeRef,
  onCompanionNotesChanged,
  t,
}: UseAiSidebarLocalAgentOptions) {
  const [source, setSource] = useState<"builtin" | "local">(readAiSidebarSource);
  const [localAdapterId, setLocalAdapterId] = useState(() => readAiSidebarAdapter()?.id ?? null);
  const [localTurns, setLocalTurns] = useState<LocalTurn[]>(() =>
    parseLocalAgentTurns(readStorage(AI_SIDEBAR_LOCAL_THREADS_KEY)).map((turn) => ({
      ...turn,
      images: [],
    })),
  );
  const [localThreadId, setLocalThreadId] = useState(() => (
    resolveLocalAgentThreadId(
      readStorage(AI_SIDEBAR_LOCAL_THREAD_KEY),
      parseLocalAgentTurns(readStorage(AI_SIDEBAR_LOCAL_THREADS_KEY)),
    ) ?? createClientUuid()
  ));

  const previousAgentRef = useRef({ source, adapterId: localAdapterId });
  const acpTurnIdsRef = useRef(new Map<string, string>());
  const acpBufferRef = useRef<DesktopAcpEvent[]>([]);
  const localTurnsRef = useRef(localTurns);
  const localThreadIdRef = useRef(localThreadId);
  const localPersistTimerRef = useRef<number | null>(null);
  const imagesByTurnRef = useRef(new Map<string, Map<string, LocalImage>>());
  localTurnsRef.current = localTurns;
  localThreadIdRef.current = localThreadId;

  useEffect(() => {
    const turnIds = localTurnsRef.current.map((turn) => turn.id);
    if (!turnIds.length) return;
    void localAgentImageStore.list(turnIds).then((images) => {
      if (!aliveRef.current || !images.length) return;
      const byTurn = new Map<string, LocalImage[]>();
      for (const image of images) {
        const list = byTurn.get(image.turnId) ?? [];
        if (list.length < MAX_LOCAL_IMAGES) {
          list.push({ id: image.id, mediaType: image.mediaType, base64: image.base64 });
        }
        byTurn.set(image.turnId, list);
      }
      setLocalTurns((previous) => previous.map((turn) => {
        const saved = byTurn.get(turn.id);
        if (!saved?.length) return turn;
        const currentIds = new Set(turn.images.map((image) => image.id));
        const restored = [
          ...turn.images,
          ...saved.filter((image) => !currentIds.has(image.id)),
        ].slice(0, MAX_LOCAL_IMAGES);
        return { ...turn, images: restored };
      }));
    }).catch(() => {
      if (aliveRef.current) setError(t("aiAssistant.sidebar.imageSaveFailed"));
    });
  }, [aliveRef, setError, t]);

  useEffect(() => {
    if (!localTurns.length && !readStorage(AI_SIDEBAR_LOCAL_THREADS_KEY)) return;
    if (localPersistTimerRef.current != null) window.clearTimeout(localPersistTimerRef.current);
    localPersistTimerRef.current = window.setTimeout(() => {
      try {
        const saved = saveLocalAgentTurns(
          window.localStorage,
          AI_SIDEBAR_LOCAL_THREADS_KEY,
          localTurnsRef.current,
        );
        if (saved) void localAgentImageStore.prune(saved.map((turn) => turn.id)).catch(() => undefined);
      } catch {
        // Private mode can reject storage writes. The open chat still stays in memory.
      }
    }, 400);
    return () => {
      if (localPersistTimerRef.current != null) window.clearTimeout(localPersistTimerRef.current);
    };
  }, [localTurns]);

  useEffect(() => {
    const flush = () => {
      if (localPersistTimerRef.current != null) window.clearTimeout(localPersistTimerRef.current);
      if (!localTurnsRef.current.length && !readStorage(AI_SIDEBAR_LOCAL_THREADS_KEY)) return;
      try {
        const saved = saveLocalAgentTurns(
          window.localStorage,
          AI_SIDEBAR_LOCAL_THREADS_KEY,
          localTurnsRef.current,
        );
        if (saved) void localAgentImageStore.prune(saved.map((turn) => turn.id)).catch(() => undefined);
      } catch {
        // The in-memory chat remains available until the page closes.
      }
    };
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, []);

  const applyAcpEventRef = useRef<(event: DesktopAcpEvent) => void>(() => undefined);
  useEffect(() => subscribeDesktopAcp((event) => {
    if (!acpTurnIdsRef.current.has(event.requestId)) {
      acpBufferRef.current.push(event);
      return;
    }
    applyAcpEventRef.current(event);
  }), []);

  applyAcpEventRef.current = (event) => {
    const turnId = acpTurnIdsRef.current.get(event.requestId);
    if (!turnId || !aliveRef.current) return;
    if (event.type === "text-delta") {
      setLocalTurns((previous) => previous.map((turn) =>
        turn.id === turnId && turn.status !== "cancelled"
          ? appendLocalAgentText(turn, event.text, event.messageId, turn.adapterId === "codex")
          : turn,
      ));
      return;
    }
    if (event.type === "reasoning") {
      setLocalTurns((previous) => previous.map((turn) =>
        turn.id === turnId && turn.status !== "cancelled"
          ? { ...turn, reasoning: mergeReasoning(turn.reasoning, event.text) }
          : turn,
      ));
      return;
    }
    if (event.type === "tool") {
      setLocalTurns((previous) => previous.map((turn) => {
        if (turn.id !== turnId || turn.status === "cancelled") return turn;
        const row = { id: createClientUuid(), name: event.name, status: event.status, title: event.title };
        let index = -1;
        for (let toolIndex = turn.tools.length - 1; toolIndex >= 0; toolIndex -= 1) {
          const item = turn.tools[toolIndex];
          if (item.name === event.name && item.title === event.title && item.status !== "done") {
            index = toolIndex;
            break;
          }
        }
        if (index < 0) return { ...turn, tools: [...turn.tools, row] };
        const tools = turn.tools.slice();
        tools[index] = { ...tools[index], status: event.status, title: event.title };
        return { ...turn, tools };
      }));
      return;
    }
    if (event.type === "image") {
      const current = localTurnsRef.current.find((turn) => turn.id === turnId);
      if (current?.status === "cancelled") return;
      const known = imagesByTurnRef.current.get(turnId) ?? new Map(current?.images.map((image) => [image.id, image]) ?? []);
      if ([...known.values()].some((image) =>
        image.id !== event.id && image.mediaType === event.mediaType && image.base64 === event.base64,
      )) {
        return;
      }
      if (!known.has(event.id) && known.size >= MAX_LOCAL_IMAGES) return;
      known.set(event.id, { id: event.id, mediaType: event.mediaType, base64: event.base64 });
      imagesByTurnRef.current.set(turnId, known);
      void localAgentImageStore.put({
        turnId,
        id: event.id,
        mediaType: event.mediaType,
        base64: event.base64,
      }).catch(() => {
        if (aliveRef.current) setError(t("aiAssistant.sidebar.imageSaveFailed"));
      });
      setLocalTurns((previous) => previous.map((turn) => {
        if (turn.id !== turnId || turn.status === "cancelled") return turn;
        if (turn.images.some((image) => image.mediaType === event.mediaType && image.base64 === event.base64)) {
          return turn;
        }
        const index = turn.images.findIndex((image) => image.id === event.id);
        const next = { id: event.id, mediaType: event.mediaType, base64: event.base64 };
        if (index >= 0) {
          const images = turn.images.slice();
          images[index] = next;
          return { ...turn, images };
        }
        if (turn.images.length >= MAX_LOCAL_IMAGES) return turn;
        return { ...turn, images: [...turn.images, next] };
      }));
      return;
    }
    if (event.type === "error" || event.type === "done") {
      setLocalTurns((previous) => previous.map((turn) =>
        turn.id === turnId && turn.status === "running"
          ? { ...turn, status: event.type === "error" ? "failed" : "completed" }
          : turn,
      ));
      if (event.type === "error" && event.message) {
        const noteAccessErrorKey = desktopAcpNoteAccessErrorKey(event.message);
        setError(
          noteAccessErrorKey
            ? t(noteAccessErrorKey)
            : event.message === "workbuddy_credentials_unavailable"
              ? t("aiAssistant.agentSource.workbuddyCredentialsUnavailable")
              : event.message === "identity_status_unavailable"
                ? t("aiAssistant.agentSource.identityStatusUnavailable")
                : event.message === "node_missing" && localAdapterId === "codebuddy"
                  ? t("aiAssistant.agentSource.codebuddyNodeMissingHint")
                  : event.message === "needs_login" && localAdapterId === "claudeCode"
                    ? t("aiAssistant.agentSource.claudeCodeLoginHint")
                    : event.message === "needs_login"
                      ? t(
                        localAdapterId === "workbuddyCn" || localAdapterId === "workbuddyIntl"
                          ? "aiAssistant.sidebar.workbuddyLoginRequired"
                          : "aiAssistant.sidebar.localLoginRequired",
                      )
                      : event.message === "agent_refused"
                        ? t("aiAssistant.sidebar.agentRefused")
                        : event.message === "connection_timeout"
                          ? t("aiAssistant.sidebar.localConnectionTimeout")
                          : event.message === "connection_failed"
                            ? t("aiAssistant.sidebar.localConnectionFailed")
                            : event.message,
        );
      }
      if (activeRef.current?.requestId === event.requestId) {
        activeRef.current = null;
        lockedRef.current = false;
        setBusy(false);
        // Local agents write through MCP, outside the renderer's query cache.
        // Also refresh failed runs, which may have completed some writes.
        void onCompanionNotesChanged?.().catch(() => undefined);
      }
    }
  };

  useEffect(() => {
    const syncSource = () => {
      if (lockedRef.current) return;
      const nextSource = readAiSidebarSource();
      const nextAdapter = readAiSidebarAdapter()?.id ?? null;
      const previous = previousAgentRef.current;
      if (startsNewLocalAgentThread(previous, { source: nextSource, adapterId: nextAdapter })) {
        const id = createClientUuid();
        setLocalThreadId(id);
        localThreadIdRef.current = id;
        writeStorage(AI_SIDEBAR_LOCAL_THREAD_KEY, id);
      }
      previousAgentRef.current = { source: nextSource, adapterId: nextAdapter };
      setSource(nextSource);
      setLocalAdapterId(nextAdapter);
      if (previous.source !== nextSource || previous.adapterId !== nextAdapter) setError(null);
    };
    syncSource();
    if (!open) return;
    window.addEventListener("focus", syncSource);
    window.addEventListener("storage", syncSource);
    window.addEventListener(AI_SIDEBAR_SELECTION_EVENT, syncSource);
    return () => {
      window.removeEventListener("focus", syncSource);
      window.removeEventListener("storage", syncSource);
      window.removeEventListener(AI_SIDEBAR_SELECTION_EVENT, syncSource);
    };
  }, [open, busy, lockedRef, setError]);

  useEffect(() => {
    if (!open || source !== "local") return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (cancelled || lockedRef.current) return;
      const adapter = readAiSidebarAdapter();
      if (!adapter) return;
      void prepareDesktopAcp({
        adapterId: adapter.id,
        ...(adapter.path ? { path: adapter.path } : {}),
        sessionKey: localThreadId,
      }).catch(() => undefined);
    }, 400);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, source, localAdapterId, localThreadId, lockedRef]);

  const selectLocalThread = (id: string) => {
    setLocalThreadId(id);
    setError(null);
    writeStorage(AI_SIDEBAR_LOCAL_THREAD_KEY, id);
  };

  return {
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
  };
}
