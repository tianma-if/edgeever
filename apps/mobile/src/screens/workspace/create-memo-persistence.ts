import type { QueryClient } from "@tanstack/react-query";
import {
  DEFAULT_MEMO_TITLE,
  type MemoDetail,
  type TiptapDoc,
} from "@edgeever/shared/mobile-native";
import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import { hasPersistableMobileNewMemoContent } from "../../hooks/mobile-editor-close";
import { resolveLocalMemo, upsertLocalMemo } from "../../lib/local-mirror";
import type { MobileDraftWriteBarrier } from "../../lib/mobile-draft-write-barrier";
import { clearMobileMemoDraft, clearMobileNewMemoDraft } from "../../lib/mobile-drafts";
import { queueMobileMemoCreate, queueMobileMemoUpdate } from "../../lib/sync-queue";
import { createOptimisticMemo, type MobileMemoUpdatePayload } from "../workspace-memo-cache";
import { parseTags } from "../workspace-utils";
import { buildLocalCreatedMemo, type MobileMemoUpdateMutation } from "./editor-shared";

export type SaveMaterializedMemoOptions = {
  allowCreateLocal?: boolean;
  force?: boolean;
  localOnly?: boolean;
};

export type MaterializedMemoPersistenceDeps = {
  contentJsonRef: MutableRefObject<TiptapDoc>;
  contentMarkdownRef: MutableRefObject<string>;
  dataScope: string;
  dirtyRef: MutableRefObject<boolean>;
  draftVersionRef: MutableRefObject<number>;
  draftWriteBarrier: MobileDraftWriteBarrier;
  isWebClipDraft: boolean;
  materializedMemoRef: MutableRefObject<MemoDetail | null>;
  materializedSavePromiseRef: MutableRefObject<Promise<MemoDetail | null> | null>;
  onQueued: () => void | Promise<void>;
  queryClient: QueryClient;
  savingMaterializedRef: MutableRefObject<boolean>;
  setAutosaveGeneration: Dispatch<SetStateAction<number>>;
  setDirty: Dispatch<SetStateAction<boolean>>;
  setHasMaterializedMemo: Dispatch<SetStateAction<boolean>>;
  setHasServerMemo: Dispatch<SetStateAction<boolean>>;
  setMaterializedSaveError: Dispatch<SetStateAction<string | null>>;
  setSavingMaterialized: Dispatch<SetStateAction<boolean>>;
  syncQueueScope: string;
  tagsTextRef: MutableRefObject<string>;
  targetNotebookIdRef: MutableRefObject<string>;
  titleRef: MutableRefObject<string>;
  updateMutation?: MobileMemoUpdateMutation;
};

export async function runSaveMaterializedMemo(
  deps: MaterializedMemoPersistenceDeps,
  options?: SaveMaterializedMemoOptions,
): Promise<MemoDetail | null> {
  const {
    contentJsonRef,
    contentMarkdownRef,
    dataScope,
    dirtyRef,
    draftVersionRef,
    draftWriteBarrier,
    isWebClipDraft,
    materializedMemoRef,
    materializedSavePromiseRef,
    onQueued,
    queryClient,
    savingMaterializedRef,
    setAutosaveGeneration,
    setDirty,
    setHasMaterializedMemo,
    setHasServerMemo,
    setMaterializedSaveError,
    setSavingMaterialized,
    syncQueueScope,
    tagsTextRef,
    targetNotebookIdRef,
    titleRef,
    updateMutation,
  } = deps;

  if (options?.localOnly && materializedMemoRef.current && materializedSavePromiseRef.current) {
    // Do not wait on a slow foreground HTTP save before checkpointing the
    // latest edits to SQLite + outbox when the app is backgrounding.
    const nextNotebookId = targetNotebookIdRef.current;
    if (!nextNotebookId) {
      return null;
    }
    const existing = await resolveLocalMemo(dataScope, materializedMemoRef.current.id) ?? materializedMemoRef.current;
    const payload: MobileMemoUpdatePayload = {
      title: titleRef.current.trim() || DEFAULT_MEMO_TITLE,
      contentJson: contentJsonRef.current,
      contentMarkdown: contentMarkdownRef.current.trim(),
      notebookId: nextNotebookId,
      tags: parseTags(tagsTextRef.current),
    };
    const optimisticMemo = createOptimisticMemo(existing, payload);
    await upsertLocalMemo(dataScope, optimisticMemo);
    await queueMobileMemoUpdate(syncQueueScope, {
      memoId: existing.id,
      expectedRevision: existing.revision,
      expectedContentHash: existing.contentHash,
      title: optimisticMemo.title ?? DEFAULT_MEMO_TITLE,
      contentJson: optimisticMemo.contentJson,
      contentMarkdown: optimisticMemo.contentMarkdown,
      notebookId: optimisticMemo.notebookId,
      tags: optimisticMemo.tags,
    });
    materializedMemoRef.current = optimisticMemo;
    void onQueued();
    return optimisticMemo;
  }

  while (materializedSavePromiseRef.current) {
    const previous = await materializedSavePromiseRef.current.catch(() => null);
    if (
      !dirtyRef.current
      && !options?.force
      && !(options?.allowCreateLocal && !materializedMemoRef.current)
    ) {
      return materializedMemoRef.current ?? previous;
    }
  }

  if (!targetNotebookIdRef.current) {
    return null;
  }

  const canCreateLocal = Boolean(options?.allowCreateLocal || options?.force);
  if (!materializedMemoRef.current) {
    if (!canCreateLocal) {
      return null;
    }
    if (!options?.force && !hasPersistableMobileNewMemoContent({
      title: titleRef.current,
      defaultTitle: DEFAULT_MEMO_TITLE,
      contentMarkdown: contentMarkdownRef.current,
      contentJson: contentJsonRef.current,
      tags: parseTags(tagsTextRef.current),
    })) {
      return null;
    }
  }

  const versionAtStart = draftVersionRef.current;
  savingMaterializedRef.current = true;
  setSavingMaterialized(true);
  setMaterializedSaveError(null);

  const runPromise = (async () => {
    try {
      const nextTitle = titleRef.current.trim() || DEFAULT_MEMO_TITLE;
      const nextMarkdown = contentMarkdownRef.current.trim();
      const nextTags = parseTags(tagsTextRef.current);
      const nextNotebookId = targetNotebookIdRef.current;
      if (!nextNotebookId) {
        return null;
      }

      const existingRef = materializedMemoRef.current;
      const currentMemo = existingRef
        ? (await resolveLocalMemo(dataScope, existingRef.id) ?? existingRef)
        : null;

      if (!currentMemo) {
        if (!options?.force && !hasPersistableMobileNewMemoContent({
          title: titleRef.current,
          defaultTitle: DEFAULT_MEMO_TITLE,
          contentMarkdown: contentMarkdownRef.current,
          contentJson: contentJsonRef.current,
          tags: nextTags,
        })) {
          return null;
        }
        const now = new Date().toISOString();
        const memo = buildLocalCreatedMemo({
          contentJson: contentJsonRef.current,
          contentMarkdown: nextMarkdown,
          notebookId: nextNotebookId,
          now,
          tags: nextTags,
          title: titleRef.current,
        });
        await upsertLocalMemo(dataScope, memo);
        await queueMobileMemoCreate(syncQueueScope, {
          memoId: memo.id,
          notebookId: memo.notebookId,
          title: memo.title ?? DEFAULT_MEMO_TITLE,
          contentJson: memo.contentJson,
          contentMarkdown: memo.contentMarkdown,
          tags: memo.tags,
          createdAt: now,
        });
        materializedMemoRef.current = memo;
        setHasMaterializedMemo(true);
        setHasServerMemo(false);
        if (!isWebClipDraft) {
          void clearMobileNewMemoDraft(dataScope).catch(() => undefined);
        }
        void Promise.all([
          queryClient.invalidateQueries({ queryKey: ["mobile", "notebooks"] }),
          queryClient.invalidateQueries({ queryKey: ["mobile", "memos"] }),
        ]);
        void onQueued();
        if (draftVersionRef.current === versionAtStart) {
          dirtyRef.current = false;
          setDirty(false);
        } else {
          dirtyRef.current = true;
          setDirty(true);
          setAutosaveGeneration((current) => current + 1);
        }
        return memo;
      }

      materializedMemoRef.current = currentMemo;
      setHasMaterializedMemo(true);
      setHasServerMemo(!currentMemo.id.startsWith("local:"));

      const matchesCurrent =
        (currentMemo.title?.trim() || DEFAULT_MEMO_TITLE) === nextTitle
        && currentMemo.contentMarkdown.trim() === nextMarkdown
        && currentMemo.notebookId === nextNotebookId
        && JSON.stringify(currentMemo.tags) === JSON.stringify(nextTags);
      if (matchesCurrent && !dirtyRef.current) {
        return currentMemo;
      }
      if (matchesCurrent && !options?.force) {
        dirtyRef.current = false;
        setDirty(false);
        setMaterializedSaveError(null);
        return currentMemo;
      }

      const payload: MobileMemoUpdatePayload = {
        title: nextTitle,
        contentJson: contentJsonRef.current,
        contentMarkdown: nextMarkdown,
        notebookId: nextNotebookId,
        tags: nextTags,
      };
      let savedMemo: MemoDetail;
      if (updateMutation) {
        savedMemo = await updateMutation.mutateAsync({
          localOnly: Boolean(options?.localOnly),
          memo: currentMemo,
          payload,
        });
      } else {
        const optimisticMemo = createOptimisticMemo(currentMemo, payload);
        await upsertLocalMemo(dataScope, optimisticMemo);
        await queueMobileMemoUpdate(syncQueueScope, {
          memoId: currentMemo.id,
          expectedRevision: currentMemo.revision,
          expectedContentHash: currentMemo.contentHash,
          title: optimisticMemo.title ?? DEFAULT_MEMO_TITLE,
          contentJson: optimisticMemo.contentJson,
          contentMarkdown: optimisticMemo.contentMarkdown,
          notebookId: optimisticMemo.notebookId,
          tags: optimisticMemo.tags,
        });
        void onQueued();
        savedMemo = optimisticMemo;
      }
      materializedMemoRef.current = savedMemo;
      setHasMaterializedMemo(true);
      setHasServerMemo(!savedMemo.id.startsWith("local:"));
      if (options?.force) {
        await clearMobileMemoDraft(savedMemo.id);
      } else {
        await draftWriteBarrier.enqueue(() => clearMobileMemoDraft(savedMemo.id));
      }
      if (draftVersionRef.current === versionAtStart) {
        dirtyRef.current = false;
        setDirty(false);
      } else {
        dirtyRef.current = true;
        setDirty(true);
        setAutosaveGeneration((current) => current + 1);
      }
      return savedMemo;
    } catch (saveError) {
      setMaterializedSaveError(saveError instanceof Error ? saveError.message : "保存失败");
      if (options?.force) {
        throw saveError;
      }
      return null;
    } finally {
      savingMaterializedRef.current = false;
      setSavingMaterialized(false);
      materializedSavePromiseRef.current = null;
    }
  })();

  materializedSavePromiseRef.current = runPromise;
  return runPromise;
}

export async function createLocalMemoAndQueue({
  contentJson,
  contentMarkdown,
  dataScope,
  notebookId,
  syncQueueScope,
  tagsText,
  title,
}: {
  contentJson: TiptapDoc;
  contentMarkdown: string;
  dataScope: string;
  notebookId: string;
  syncQueueScope: string;
  tagsText: string;
  title: string;
}): Promise<MemoDetail> {
  const now = new Date().toISOString();
  const memo = buildLocalCreatedMemo({
    contentJson,
    contentMarkdown,
    notebookId,
    now,
    tags: parseTags(tagsText),
    title,
  });
  await upsertLocalMemo(dataScope, memo);
  await queueMobileMemoCreate(syncQueueScope, {
    memoId: memo.id,
    notebookId: memo.notebookId,
    title: memo.title ?? DEFAULT_MEMO_TITLE,
    contentJson: memo.contentJson,
    contentMarkdown: memo.contentMarkdown,
    tags: memo.tags,
    createdAt: now,
  });
  return memo;
}

export async function clearDraftsAndInvalidateAfterCreate({
  dataScope,
  draftWriteBarrier,
  isWebClipDraft,
  materializedMemoId,
  memoId,
  queryClient,
}: {
  dataScope: string;
  draftWriteBarrier: MobileDraftWriteBarrier;
  isWebClipDraft: boolean;
  materializedMemoId: string | null;
  memoId: string;
  queryClient: QueryClient;
}) {
  // Wait for any already-running AsyncStorage write before removing the
  // draft. Nothing queued after submit began is allowed to recreate it.
  await draftWriteBarrier.blockAndDrain();
  if (!isWebClipDraft) {
    await clearMobileNewMemoDraft(dataScope);
  }
  if (materializedMemoId) {
    await clearMobileMemoDraft(materializedMemoId);
  }
  if (memoId !== materializedMemoId) {
    await clearMobileMemoDraft(memoId);
  }
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: ["mobile", "notebooks"] }),
    queryClient.invalidateQueries({ queryKey: ["mobile", "memos"] }),
  ]);
}

