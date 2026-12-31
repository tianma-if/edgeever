import {
  isManagedCloudInstanceUrl,
  normalizeInstanceUrl,
  type ExtensionSettings,
} from "./extension";

export type ConnectionMode = "cloud" | "self-hosted";
export type ActiveConnectionMode = ConnectionMode | "none";

export type SelfHostedDraft = {
  instanceUrl: string;
  token: string;
};

export const getActiveConnectionMode = (
  settings: Pick<ExtensionSettings, "instanceUrl" | "token">,
): ActiveConnectionMode => {
  const url = settings.instanceUrl.trim();
  const token = settings.token.trim();
  if (!url || !token) return "none";
  return isManagedCloudInstanceUrl(url) ? "cloud" : "self-hosted";
};

export const getInitialConnectionMode = (
  settings: Pick<ExtensionSettings, "instanceUrl" | "token">,
): ConnectionMode => {
  const url = settings.instanceUrl.trim();
  if (url && !isManagedCloudInstanceUrl(url)) {
    return "self-hosted";
  }
  return "cloud";
};

export const getInitialSelfHostedDraft = (
  settings: Pick<ExtensionSettings, "instanceUrl" | "token">,
): SelfHostedDraft => {
  const url = settings.instanceUrl.trim();
  if (url && !isManagedCloudInstanceUrl(url)) {
    return {
      instanceUrl: settings.instanceUrl,
      token: settings.token,
    };
  }
  return { instanceUrl: "", token: "" };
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
