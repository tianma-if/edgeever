import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject } from "react";
import type { Editor } from "@tiptap/react";
import type { MemoSummary, Notebook } from "@edgeever/shared";
import type { EdgeEverRepository } from "@/lib/repository";
import { subscribeRepositoryMutations } from "@/lib/repository-events";
import { MEMO_ID_REMAPPED_EVENT } from "@/lib/sync-events";
import {
  clearNoteLinkValidationCache,
  resolveMemoLinksWithRepository,
  type NoteLinkResolution,
} from "@/lib/note-link-validation";
import {
  collectStandaloneNoteCardIds,
  createNoteReferenceCardExtension,
  NOTE_REFERENCE_CARD_REFRESH_META,
  type NoteReferenceCardLabels,
  type NoteReferenceCardStateSnapshot,
} from "./NoteReferenceCardExtension";
import { isEditorReady } from "./editor-pane-helpers";

const isSameResolution = (a: NoteLinkResolution | undefined, b: NoteLinkResolution | undefined): boolean => {
  if (a === b) return true;
  if (!a || !b || a.status !== b.status) return false;
  if (a.status === "offline" && b.status === "offline") return true;
  if (a.status === "invalid" && b.status === "invalid") return a.reason === b.reason;
  if (a.status === "valid" && b.status === "valid") {
    return a.memo.id === b.memo.id
      && a.memo.notebookId === b.memo.notebookId
      && a.memo.title === b.memo.title
      && a.memo.excerpt === b.memo.excerpt
      && a.memo.updatedAt === b.memo.updatedAt
      && a.memo.diagramKind === b.memo.diagramKind
      && a.memo.structuredTable === b.memo.structuredTable
      && a.memo.infographic === b.memo.infographic
      && a.memo.poster === b.memo.poster
      && a.memo.whiteboard === b.memo.whiteboard
      && a.memo.html === b.memo.html
      && a.memo.videoNote === b.memo.videoNote;
  }
  return false;
};

const EMPTY_NOTEBOOK_NAMES: ReadonlyMap<string, string> = new Map();

export const useNoteReferenceCardExtension = (labels: NoteReferenceCardLabels) => {
  const snapshotRef = useRef<NoteReferenceCardStateSnapshot>({
    resolutions: {},
    notebookNames: EMPTY_NOTEBOOK_NAMES,
    labels,
    editable: false,
    validationEnabled: true,
  });

  const extensionRef = useRef<ReturnType<typeof createNoteReferenceCardExtension> | null>(null);
  if (!extensionRef.current) {
    extensionRef.current = createNoteReferenceCardExtension({
      getState: () => snapshotRef.current,
    });
  }

  return {
    extension: extensionRef.current,
    snapshotRef,
  };
};

export const useNoteReferenceCardSync = ({
  editor,
  snapshotRef,
  memoId,
  hydratedEditorMemoId,
  editorStateVersion,
  repository,
  localDataScope,
  notebooks,
  editable,
  validationEnabled = true,
  labels,
}: {
  editor: Editor | null;
  snapshotRef: MutableRefObject<NoteReferenceCardStateSnapshot>;
  memoId: string | null;
  hydratedEditorMemoId: string | null;
  editorStateVersion: number;
  repository: EdgeEverRepository;
  localDataScope: string;
  notebooks: Notebook[];
  editable: boolean;
  validationEnabled?: boolean;
  labels: NoteReferenceCardLabels;
}) => {
  const [resolutions, setResolutions] = useState<Record<string, NoteLinkResolution>>({});
  const [refreshTick, setRefreshTick] = useState(0);
  const resolutionsRef = useRef(resolutions);
  resolutionsRef.current = resolutions;

  const repositoryRef = useRef(repository);
  repositoryRef.current = repository;

  const notebookNames = useMemo(() => {
    const map = new Map<string, string>();
    for (const notebook of notebooks) {
      map.set(notebook.id, notebook.name);
    }
    return map;
  }, [notebooks]);

  snapshotRef.current = {
    resolutions,
    notebookNames,
    labels,
    editable,
    validationEnabled,
  };

  const refreshEditorDecorations = useCallback(() => {
    if (!isEditorReady(editor)) return;
    editor.view.dispatch(
      editor.state.tr
        .setMeta(NOTE_REFERENCE_CARD_REFRESH_META, true)
        .setMeta("addToHistory", false),
    );
  }, [editor]);

  // Clear local component resolution map when switching workspace scope.
  useEffect(() => {
    setResolutions({});
  }, [localDataScope]);

  // Refresh decorations whenever visual metadata changes.
  useEffect(() => {
    refreshEditorDecorations();
  }, [resolutions, notebookNames, labels, editable, validationEnabled, refreshEditorDecorations]);

  const referencedIdsKey = useMemo(() => {
    if (!validationEnabled || !isEditorReady(editor)) return "";
    void memoId;
    void hydratedEditorMemoId;
    void editorStateVersion;
    return collectStandaloneNoteCardIds(editor.state.doc).join("\0");
  }, [editor, editorStateVersion, hydratedEditorMemoId, memoId, validationEnabled]);

  const referencedIdsRef = useRef<string[]>([]);
  const referencedIds = useMemo(
    () => (referencedIdsKey ? referencedIdsKey.split("\0") : []),
    [referencedIdsKey],
  );
  referencedIdsRef.current = referencedIds;

  // Async render-time validity check for all deduplicated standalone note cards.
  useEffect(() => {
    if (!validationEnabled || referencedIds.length === 0) return;
    let cancelled = false;

    void resolveMemoLinksWithRepository(repositoryRef.current, referencedIds)
      .then((nextBatch) => {
        if (cancelled) return;
        setResolutions((previous) => {
          let changed = false;
          const merged = { ...previous };
          for (const id of referencedIds) {
            const nextValue = nextBatch[id];
            if (nextValue && !isSameResolution(previous[id], nextValue)) {
              merged[id] = nextValue;
              changed = true;
            }
          }
          return changed ? merged : previous;
        });
      })
      .catch(() => {
        // Keep previous or loading state on unexpected lookup failures.
      });

    return () => {
      cancelled = true;
    };
  }, [referencedIds, referencedIdsKey, localDataScope, validationEnabled, refreshTick]);

  // Invalidate and re-verify when memos change, sync completes, or browser comes back online.
  useEffect(() => {
    if (!validationEnabled) return;

    const unsubscribe = subscribeRepositoryMutations(localDataScope, (event) => {
      if (event.type === "note.deleted") {
        clearNoteLinkValidationCache(localDataScope, event.noteId);
        if (referencedIdsRef.current.includes(event.noteId)) {
          setRefreshTick((tick) => tick + 1);
        }
        return;
      }
      if (event.type === "note.updated" || event.type === "note.created") {
        clearNoteLinkValidationCache(localDataScope, event.note.id);
        if (referencedIdsRef.current.includes(event.note.id)) {
          setRefreshTick((tick) => tick + 1);
        }
        return;
      }
      if (event.type === "workspace.synced") {
        clearNoteLinkValidationCache(localDataScope);
        if (referencedIdsRef.current.length > 0) {
          setRefreshTick((tick) => tick + 1);
        }
      }
    });

    const handleOnline = () => {
      const hasOfflineCard = referencedIdsRef.current.some(
        (id) => resolutionsRef.current[id]?.status === "offline",
      );
      if (hasOfflineCard) {
        clearNoteLinkValidationCache(localDataScope);
        setRefreshTick((tick) => tick + 1);
      }
    };

    const handleIdRemapped = () => {
      if (referencedIdsRef.current.length > 0) {
        clearNoteLinkValidationCache(localDataScope);
        setRefreshTick((tick) => tick + 1);
      }
    };

    window.addEventListener("online", handleOnline);
    window.addEventListener(MEMO_ID_REMAPPED_EVENT, handleIdRemapped);
    return () => {
      unsubscribe();
      window.removeEventListener("online", handleOnline);
      window.removeEventListener(MEMO_ID_REMAPPED_EVENT, handleIdRemapped);
    };
  }, [localDataScope, validationEnabled]);

  const retryNoteCard = useCallback(async (targetMemoId: string) => {
    clearNoteLinkValidationCache(localDataScope, targetMemoId);
    setResolutions((previous) => {
      if (!(targetMemoId in previous)) return previous;
      const next = { ...previous };
      delete next[targetMemoId];
      return next;
    });
    const resolved = await resolveMemoLinksWithRepository(
      repositoryRef.current,
      [targetMemoId],
      { fresh: true },
    );
    const result = resolved[targetMemoId];
    if (result) {
      setResolutions((previous) => ({ ...previous, [targetMemoId]: result }));
    }
  }, [localDataScope]);

  const validateTargetForInsert = useCallback(async (target: MemoSummary): Promise<NoteLinkResolution> => {
    if (target.isDeleted) {
      return { status: "invalid", reason: "deleted" };
    }
    const resolved = await resolveMemoLinksWithRepository(
      repositoryRef.current,
      [target.id],
      { fresh: true },
    );
    const result = resolved[target.id] ?? { status: "offline" as const };
    if (result.status !== "offline") {
      setResolutions((previous) => ({ ...previous, [target.id]: result }));
    }
    return result;
  }, []);

  return {
    resolutionsRef,
    retryNoteCard,
    validateTargetForInsert,
  };
};
