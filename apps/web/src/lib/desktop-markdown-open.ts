import { markdownToDoc, type MemoDetail, type TiptapDoc } from "@edgeever/shared";
import {
  computeMarkdownContentDigest,
  getDesktopMarkdownAssociation,
  removeDesktopMarkdownAssociation,
  setDesktopMarkdownAssociation,
} from "./desktop-markdown-associations";
import { parseMarkdownFileContent } from "./markdown-file-import";

export type DesktopMarkdownOpenPayload = {
  name: string;
  content: string;
  filePath?: string;
};

export type DesktopMarkdownOpenConflict = {
  fileName: string;
  filePath: string;
  existingMemo: MemoDetail;
  parsed: ReturnType<typeof parseMarkdownFileContent>;
  contentHash: string;
};

export type DesktopMarkdownConflictAction = "open-existing" | "update-existing" | "save-as-new";

export type DesktopMarkdownOpenDeps = {
  scope: string;
  storage?: Pick<Storage, "getItem" | "setItem"> | null;
  resolveMappedMemoId?: (memoId: string) => Promise<string>;
  getMemo: (memoId: string) => Promise<MemoDetail | null>;
  resolveNotebookId: () => Promise<string | null>;
  createMemo: (input: {
    notebookId: string;
    title: string;
    contentMarkdown: string;
    tags: string[];
  }) => Promise<MemoDetail>;
  updateMemo: (
    memo: MemoDetail,
    input: {
      title: string;
      contentMarkdown: string;
      contentJson: TiptapDoc;
      tags: string[];
    },
  ) => Promise<MemoDetail>;
  openExistingMemo: (memo: MemoDetail) => Promise<void> | void;
};

export type DesktopMarkdownOpenOutcome =
  | { action: "opened-existing"; memo: MemoDetail }
  | { action: "created"; memo: MemoDetail }
  | { action: "conflict"; conflict: DesktopMarkdownOpenConflict }
  | { action: "skipped" };

export const resolveDesktopMarkdownOpen = async (
  payload: DesktopMarkdownOpenPayload,
  deps: DesktopMarkdownOpenDeps,
): Promise<DesktopMarkdownOpenOutcome> => {
  const parsed = parseMarkdownFileContent(payload.name, payload.content);
  const contentHash = computeMarkdownContentDigest(parsed.contentMarkdown);
  const filePath = typeof payload.filePath === "string" && payload.filePath.trim() ? payload.filePath : undefined;

  if (filePath) {
    const existingAssociation = getDesktopMarkdownAssociation(deps.scope, filePath, deps.storage);
    if (existingAssociation) {
      const resolvedMemoId = deps.resolveMappedMemoId
        ? await deps.resolveMappedMemoId(existingAssociation.memoId)
        : existingAssociation.memoId;
      const existingMemo = await deps.getMemo(resolvedMemoId).catch(() => null);
      if (existingMemo && !existingMemo.isDeleted) {
        if (existingAssociation.contentHash === contentHash) {
          if (existingMemo.id !== existingAssociation.memoId) {
            setDesktopMarkdownAssociation(deps.scope, filePath, {
              memoId: existingMemo.id,
              contentHash,
            }, deps.storage);
          }
          await deps.openExistingMemo(existingMemo);
          return { action: "opened-existing", memo: existingMemo };
        }
        return {
          action: "conflict",
          conflict: {
            fileName: payload.name,
            filePath,
            existingMemo,
            parsed,
            contentHash,
          },
        };
      }
      removeDesktopMarkdownAssociation(deps.scope, filePath, deps.storage);
    }
  }

  const notebookId = await deps.resolveNotebookId();
  if (!notebookId) return { action: "skipped" };
  const created = await deps.createMemo({
    notebookId,
    title: parsed.title,
    contentMarkdown: parsed.contentMarkdown,
    tags: parsed.tags ?? [],
  });
  if (filePath) {
    setDesktopMarkdownAssociation(deps.scope, filePath, {
      memoId: created.id,
      contentHash,
    }, deps.storage);
  }
  return { action: "created", memo: created };
};

export const applyDesktopMarkdownConflictAction = async (
  conflict: DesktopMarkdownOpenConflict,
  action: DesktopMarkdownConflictAction,
  deps: DesktopMarkdownOpenDeps,
) => {
  if (action === "open-existing") {
    await deps.openExistingMemo(conflict.existingMemo);
    return conflict.existingMemo;
  }
  if (action === "update-existing") {
    const latestMemo = await deps.getMemo(conflict.existingMemo.id).catch(() => null);
    const targetMemo = latestMemo && !latestMemo.isDeleted ? latestMemo : conflict.existingMemo;
    const updated = await deps.updateMemo(targetMemo, {
      title: conflict.parsed.title,
      contentMarkdown: conflict.parsed.contentMarkdown,
      contentJson: markdownToDoc(conflict.parsed.contentMarkdown),
      tags: conflict.parsed.tags ?? [],
    });
    setDesktopMarkdownAssociation(deps.scope, conflict.filePath, {
      memoId: updated.id,
      contentHash: conflict.contentHash,
    }, deps.storage);
    await deps.openExistingMemo(updated);
    return updated;
  }
  const notebookId = await deps.resolveNotebookId();
  if (!notebookId) return null;
  const created = await deps.createMemo({
    notebookId,
    title: conflict.parsed.title,
    contentMarkdown: conflict.parsed.contentMarkdown,
    tags: conflict.parsed.tags ?? [],
  });
  setDesktopMarkdownAssociation(deps.scope, conflict.filePath, {
    memoId: created.id,
    contentHash: conflict.contentHash,
  }, deps.storage);
  return created;
};
