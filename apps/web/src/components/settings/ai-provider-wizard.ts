export type AiWizardDiscoveredModel = { modelId: string; displayName: string };

export type AiWizardModelAdd = { modelId: string; displayName?: string };

export type AiWizardTestState =
  | { state: "testing" }
  | { state: "pass" }
  | { state: "fail"; error: unknown };

/**
 * The create-provider API answers with the whole settings document, so the
 * freshly created provider is the one whose id was absent before the call.
 */
export const pickCreatedProviderId = (
  previousIds: readonly string[],
  settings: { providers: readonly { id: string }[] } | null | undefined,
): string | null => {
  if (!settings) return null;
  const previous = new Set(previousIds);
  return settings.providers.find((provider) => !previous.has(provider.id))?.id ?? null;
};

/** The main model follows the selection: it falls back to the first checked model. */
export const nextMainModelId = (selectedIds: readonly string[], current: string | null): string | null =>
  current && selectedIds.includes(current) ? current : selectedIds[0] ?? null;

/** Turn the checked model ids into add payloads, reusing discovered display names. */
export const planModelAdds = (
  selectedIds: readonly string[],
  discovered: readonly AiWizardDiscoveredModel[],
): AiWizardModelAdd[] =>
  selectedIds.map((modelId) => {
    const discoveredModel = discovered.find((item) => item.modelId === modelId);
    return { modelId, ...(discoveredModel ? { displayName: discoveredModel.displayName } : {}) };
  });

/**
 * Probe the checked models one by one, reporting each outcome as it settles.
 * `isCancelled` stops the queue (dialog closed) without pending requests being aborted.
 */
export const runSequentialModelTests = async ({
  modelIds,
  runTest,
  onResult,
  isCancelled,
}: {
  modelIds: readonly string[];
  runTest: (modelId: string) => Promise<unknown>;
  onResult: (modelId: string, result: AiWizardTestState) => void;
  isCancelled: () => boolean;
}): Promise<void> => {
  for (const modelId of modelIds) {
    if (isCancelled()) return;
    onResult(modelId, { state: "testing" });
    try {
      await runTest(modelId);
      if (isCancelled()) return;
      onResult(modelId, { state: "pass" });
    } catch (error) {
      if (isCancelled()) return;
      onResult(modelId, { state: "fail", error });
    }
  }
};
