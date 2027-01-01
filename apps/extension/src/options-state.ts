import { normalizeInstanceUrl } from "./extension";

export const OFFICIAL_INSTANCE_URL = "https://app.edgeever.app";

export const isSelfHostedInstanceUrl = (instanceUrl: string): boolean => {
  const normalized = normalizeInstanceUrl(instanceUrl);
  if (!normalized) return false;
  return normalized.toLowerCase() !== OFFICIAL_INSTANCE_URL;
};

export const resolveEffectiveInstanceUrl = (input: {
  useSelfHosted: boolean;
  customInstanceUrl: string;
}): string => {
  if (!input.useSelfHosted) {
    return OFFICIAL_INSTANCE_URL;
  }
  return input.customInstanceUrl.trim();
};

export const getApiTokensUrl = (instanceUrl: string): string => {
  const trimmed = instanceUrl.trim();
  if (trimmed && !/^[a-z][a-z0-9+.-]*:(?!\/\/|\d+(?:\/|$))/i.test(trimmed)) {
    const normalized = normalizeInstanceUrl(trimmed);
    if (normalized) {
      try {
        const parsed = new URL(normalized);
        if (parsed.protocol === "http:" || parsed.protocol === "https:") {
          return `${normalized}/settings?tab=mcp`;
        }
      } catch {
        // Fall back to the official hosted instance URL below.
      }
    }
  }
  return `${OFFICIAL_INSTANCE_URL}/settings?tab=mcp`;
};

export const resolveNotebookIdOnConnectionChange = (input: {
  currentInstanceUrl: string;
  nextInstanceUrl: string;
  currentNotebookId: string;
  loadedNotebooksInstanceUrl: string;
  loadedNotebooks: readonly { id: string }[];
}): string => {
  const currentNotebookId = input.currentNotebookId.trim();
  if (!currentNotebookId) return "";
  const currentOrigin = normalizeInstanceUrl(input.currentInstanceUrl);
  const nextOrigin = normalizeInstanceUrl(input.nextInstanceUrl);
  if (currentOrigin && currentOrigin === nextOrigin) {
    return currentNotebookId;
  }
  if (
    nextOrigin &&
    normalizeInstanceUrl(input.loadedNotebooksInstanceUrl) === nextOrigin &&
    input.loadedNotebooks.some((book) => book.id === currentNotebookId)
  ) {
    return currentNotebookId;
  }
  return "";
};
