export type ReferencedMemo = {
  id: string;
  title: string | null;
  notebookId: string;
};

export type ResourceInUseDetails = {
  resourceId: string;
  memoReferences: ReferencedMemo[];
};

const asRecord = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === "object" ? value as Record<string, unknown> : null;

export const isResourceInUseError = (error: unknown): boolean =>
  asRecord(error)?.code === "resource_in_use";

export const parseResourceInUseError = (error: unknown): ResourceInUseDetails | null => {
  const errorRecord = asRecord(error);
  if (errorRecord?.code !== "resource_in_use") return null;

  const details = asRecord(errorRecord.details);
  if (!details || typeof details.resourceId !== "string" || !Array.isArray(details.memoReferences)) {
    return null;
  }

  const seen = new Set<string>();
  const memoReferences: ReferencedMemo[] = [];
  for (const value of details.memoReferences) {
    const memo = asRecord(value);
    if (
      !memo
      || typeof memo.id !== "string"
      || (memo.title !== null && typeof memo.title !== "string")
      || typeof memo.notebookId !== "string"
      || seen.has(memo.id)
    ) {
      continue;
    }
    seen.add(memo.id);
    memoReferences.push({
      id: memo.id,
      title: memo.title,
      notebookId: memo.notebookId,
    });
  }

  return memoReferences.length > 0
    ? { resourceId: details.resourceId, memoReferences }
    : null;
};