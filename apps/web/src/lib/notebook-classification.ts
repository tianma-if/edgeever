import type { NotebookMoveOption } from "./app-helpers";

export type NotebookClassificationCandidate = { id: string; name: string; path: string };

export const isInboxNotebookOption = (option: { id: string; name?: string; slug?: string | null }) => {
  const id = option.id.trim();
  return option.slug === "inbox" || id === "nb_inbox" || id.endsWith("_inbox") || option.name?.trim() === "等待分类";
};

export const buildNotebookClassificationCandidates = (
  options: readonly (Pick<NotebookMoveOption, "id" | "name" | "depth"> & { slug?: string | null })[],
): NotebookClassificationCandidate[] => {
  const stack: string[] = [];
  return options.flatMap((option) => {
    const id = option.id.trim();
    if (!id) return [];
    stack.length = Math.max(0, option.depth);
    stack[option.depth] = option.name;
    if (isInboxNotebookOption(option)) return [];
    const path = stack.slice(0, option.depth + 1).filter(Boolean).join(" / ");
    return [{ id, name: option.name, path: path || option.name }];
  });
};
