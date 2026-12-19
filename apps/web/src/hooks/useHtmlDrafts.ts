import { useEffect, useMemo } from "react";
import type { MemoDetail } from "@edgeever/shared";
import type { EdgeEverRepository } from "@/lib/repository";
import { subscribeRepositoryMutations } from "@/lib/repository-events";
import { advanceStructuredMemoSyncBase, retainNewerStructuredMemoSyncBase } from "@/lib/structured-memo-sync";
import { MEMO_ID_REMAPPED_EVENT, MEMO_SYNC_ACKNOWLEDGED_EVENT, NOTEBOOK_ID_REMAPPED_EVENT } from "@/lib/sync-events";

export type HtmlDraft = {
  base: Pick<MemoDetail, "notebookId" | "isDeleted" | "contentMarkdown" | "title" | "tags">;
  htmlSource: string;
  height: number;
  title: string;
  tagsText: string;
};

export const deleteHtmlDraftsForMemos = (drafts: Map<string, HtmlDraft>, memoIds: Iterable<string>) => {
  let deleted = false;
  for (const memoId of memoIds) {
    if (drafts.delete(memoId)) deleted = true;
  }
  return deleted;
};

export const deleteHtmlDraftsForNotebooks = (drafts: Map<string, HtmlDraft>, notebookIds: ReadonlySet<string>) => {
  let deleted = false;
  for (const [memoId, draft] of drafts) {
    if (!notebookIds.has(draft.base.notebookId)) continue;
    drafts.delete(memoId);
    deleted = true;
  }
  return deleted;
};

type HtmlSave = { memo: MemoDetail; pending: HtmlDraft; movedTo?: string };
type DraftEvent =
  | { type: "move"; memoIds?: ReadonlySet<string>; from?: string; notebookId: string }
  | { type: "saving"; id: string; saving: boolean }
  | { type: "saved"; memo: MemoDetail; clean: boolean; preview: boolean };

// The save belongs to the workspace. Its originating editor can disappear
// before the id mapping, sync receipt or write result arrives.
export class HtmlDrafts extends Map<string, HtmlDraft> {
  private readonly saves = new Map<string, HtmlSave>();
  private readonly listeners = new Set<(event: DraftEvent) => void>();

  async trashNotebook(repository: Pick<EdgeEverRepository, "trashNotebook">, id: string, subtree: Set<string>) {
    await repository.trashNotebook(id);
    deleteHtmlDraftsForNotebooks(this, subtree);
    return subtree;
  }

  subscribe(listener: (event: DraftEvent) => void) {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  private publish(event: DraftEvent) {
    for (const listener of this.listeners) listener(event);
  }

  isSaving(id: string) {
    return this.saves.has(id);
  }

  beginSave(memo: MemoDetail, pending: HtmlDraft) {
    if (this.isSaving(memo.id) || this.get(memo.id) !== pending) return;
    const save = { memo, pending };
    this.saves.set(memo.id, save);
    this.publish({ type: "saving", id: memo.id, saving: true });
    return save;
  }

  acceptResult(save: HtmlSave, result: MemoDetail) {
    const { id } = save.memo;
    if (this.saves.get(id) !== save) return;
    const notebookId = save.movedTo ?? result.notebookId;
    save.memo = retainNewerStructuredMemoSyncBase({ ...result, id, notebookId }, save.memo);
    return save.memo;
  }

  finishSave(save: HtmlSave, preview: boolean) {
    const { memo, pending } = save;
    const latest = this.get(memo.id);
    if (!latest || this.saves.get(memo.id) !== save) return false;
    const clean = latest === pending;
    if (clean) super.delete(memo.id);
    else this.set(memo.id, { ...latest, base: memo });
    this.publish({ type: "saved", memo, clean, preview });
    return clean;
  }

  endSave(save: HtmlSave) {
    const { id } = save.memo;
    if (this.saves.get(id) !== save) return;
    this.saves.delete(id);
    this.publish({ type: "saving", id, saving: false });
  }

  override delete(id: string) {
    const save = this.saves.get(id);
    if (save) this.endSave(save);
    return super.delete(id);
  }

  remap(localId: string, remoteId: string) {
    const draft = this.get(localId);
    if (!draft || this.has(remoteId)) return;
    this.set(remoteId, draft);
    super.delete(localId);
    const save = this.saves.get(localId);
    if (save) {
      this.saves.delete(localId);
      save.memo = { ...save.memo, id: remoteId };
      this.saves.set(remoteId, save);
    }
  }

  acknowledge(receipt: MemoDetail) {
    const save = this.saves.get(receipt.id);
    if (save) save.memo = advanceStructuredMemoSyncBase(save.memo, receipt);
  }

  move(notebookId: string, target: { memoIds: ReadonlySet<string> } | { from: string }) {
    for (const [id, draft] of this) {
      if ("memoIds" in target ? !target.memoIds.has(id) : draft.base.notebookId !== target.from) continue;
      const moved = { ...draft, base: { ...draft.base, notebookId } };
      this.set(id, moved);
      const save = this.saves.get(id);
      if (save) {
        save.movedTo = notebookId;
        save.memo = { ...save.memo, notebookId };
        if (save.pending === draft) save.pending = moved;
      }
    }
    this.publish({ type: "move", ...target, notebookId });
  }
}

// Keep unsaved source in this workspace only, including while search, routing
// or an id remap temporarily unmounts the editor. Never publish a draft here.
export const useHtmlDrafts = (scope: string) => {
  const drafts = useMemo(() => new HtmlDrafts(), [scope]);
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (!drafts.size) return;
      event.preventDefault();
      event.returnValue = "";
    };
    const remap = (event: Event) => {
      const mappings = (event as CustomEvent<ReadonlyMap<string, string>>).detail;
      if (!(mappings instanceof Map)) return;
      for (const [localId, remoteId] of mappings) {
        drafts.remap(localId, remoteId);
      }
    };
    const remapNotebook = (event: Event) => {
      const { temporaryId, remoteId } = (event as CustomEvent<{ temporaryId: string; remoteId: string }>).detail;
      drafts.move(remoteId, { from: temporaryId });
    };
    const acknowledge = (event: Event) => {
      const receipt = (event as CustomEvent<MemoDetail>).detail;
      if (receipt) drafts.acknowledge(receipt);
    };
    const unsubscribe = subscribeRepositoryMutations(scope, (event) => {
      if (event.type === "note.deleted") deleteHtmlDraftsForMemos(drafts, [event.noteId]);
      if (event.type === "note.updated" && event.restored) drafts.delete(event.note.id);
      if (event.type === "notes.moved") drafts.move(event.notebookId, { memoIds: new Set(event.memoIds) });
    });
    window.addEventListener("beforeunload", warn);
    window.addEventListener(MEMO_ID_REMAPPED_EVENT, remap);
    window.addEventListener(NOTEBOOK_ID_REMAPPED_EVENT, remapNotebook);
    window.addEventListener(MEMO_SYNC_ACKNOWLEDGED_EVENT, acknowledge);
    return () => {
      unsubscribe();
      window.removeEventListener("beforeunload", warn);
      window.removeEventListener(MEMO_ID_REMAPPED_EVENT, remap);
      window.removeEventListener(NOTEBOOK_ID_REMAPPED_EVENT, remapNotebook);
      window.removeEventListener(MEMO_SYNC_ACKNOWLEDGED_EVENT, acknowledge);
    };
  }, [drafts, scope]);
  return drafts;
};
