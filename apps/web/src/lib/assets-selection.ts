export type BatchResourceDeleteResult = {
  deletedIds: string[];
  failed: Array<{ id: string; error: string }>;
};

export const toggleSelectedResourceId = (
  selectedIds: ReadonlySet<string>,
  resourceId: string,
): Set<string> => {
  const next = new Set(selectedIds);
  if (next.has(resourceId)) {
    next.delete(resourceId);
  } else {
    next.add(resourceId);
  }
  return next;
};

export const reconcileSelectedResourceIds = (
  selectedIds: ReadonlySet<string>,
  visibleResources: readonly { id: string }[],
): Set<string> => {
  if (selectedIds.size === 0) return new Set();
  const visible = new Set(visibleResources.map((item) => item.id));
  const next = new Set<string>();
  for (const id of selectedIds) {
    if (visible.has(id)) next.add(id);
  }
  return next;
};

export const areAllFilteredResourcesSelected = (
  selectedIds: ReadonlySet<string>,
  filteredResources: readonly { id: string }[],
): boolean =>
  filteredResources.length > 0 && filteredResources.every((item) => selectedIds.has(item.id));

export const toggleSelectAllFilteredResources = (
  selectedIds: ReadonlySet<string>,
  filteredResources: readonly { id: string }[],
): Set<string> => {
  if (filteredResources.length === 0) return new Set();
  if (areAllFilteredResourcesSelected(selectedIds, filteredResources)) {
    return new Set();
  }
  return new Set(filteredResources.map((item) => item.id));
};

const BATCH_DELETE_CONCURRENCY = 3;

export const deleteSelectedResources = async ({
  resourceIds,
  deleteResource,
}: {
  resourceIds: readonly string[];
  deleteResource: (resourceId: string) => Promise<unknown>;
}): Promise<BatchResourceDeleteResult> => {
  const uniqueIds = [...new Set(resourceIds.filter(Boolean))];
  const deletedIds: string[] = [];
  const failed: Array<{ id: string; error: string }> = [];

  for (let index = 0; index < uniqueIds.length; index += BATCH_DELETE_CONCURRENCY) {
    const batch = uniqueIds.slice(index, index + BATCH_DELETE_CONCURRENCY);
    const settled = await Promise.allSettled(
      batch.map(async (id) => {
        await deleteResource(id);
        return id;
      }),
    );
    for (let offset = 0; offset < settled.length; offset += 1) {
      const outcome = settled[offset];
      const id = batch[offset]!;
      if (outcome.status === "fulfilled") {
        deletedIds.push(id);
      } else {
        failed.push({
          id,
          error: outcome.reason instanceof Error ? outcome.reason.message : String(outcome.reason),
        });
      }
    }
  }

  return { deletedIds, failed };
};
