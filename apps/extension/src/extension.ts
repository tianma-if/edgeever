import { t } from "./i18n";

export type ExtensionSettings = {
  instanceUrl: string;
  token: string;
  notebookId: string;
  defaultCaptureMode: "clip" | "bookmark";
};

export type Notebook = {
  id: string;
  name: string;
  slug?: string | null;
};

export const DEFAULT_SETTINGS: ExtensionSettings = {
  instanceUrl: "",
  token: "",
  notebookId: "",
  defaultCaptureMode: "clip",
};

const isInboxNotebook = (notebook: { id: string; slug?: string | null }) =>
  notebook.slug === "inbox" || notebook.id === "nb_inbox" || notebook.id.endsWith("_inbox");

// An empty or stale choice means 等待分类. A notebook the user picked still wins.
export const clipNotebookId = (savedId: string, notebooks: { id: string; slug?: string | null }[]) => {
  const saved = savedId.trim();
  if (saved && notebooks.some((notebook) => notebook.id === saved)) return saved;
  return notebooks.find((notebook) => notebook.id.trim() && isInboxNotebook(notebook))?.id ?? "";
};

export const readSettings = (stored: Record<string, unknown>): ExtensionSettings => {
  return {
    instanceUrl: typeof stored.instanceUrl === "string" ? stored.instanceUrl : "",
    token: typeof stored.token === "string" ? stored.token : "",
    defaultCaptureMode: stored.defaultCaptureMode === "bookmark" ? "bookmark" : "clip",
    notebookId: typeof stored.notebookId === "string" ? stored.notebookId : "",
  };
};

export const getSettings = async () => readSettings(await chrome.storage.local.get(DEFAULT_SETTINGS));

export const saveSettings = async (settings: ExtensionSettings) => {
  await chrome.storage.local.set(settings);
};

export const normalizeInstanceUrl = (value: string) => {
  const trimmed = value.trim();
  if (!trimmed) {
    return "";
  }

  const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  return withProtocol.replace(/\/+$/, "");
};

export const getInstancePermissionPattern = (instanceUrl: string) => {
  const url = new URL(normalizeInstanceUrl(instanceUrl));
  // Firefox match patterns do not support ports; requests retain the configured URL.
  return `${url.protocol}//${url.hostname}/*`;
};

export const bookmarkPermissionInBackground = () => Boolean(chrome.runtime.getManifest().background.service_worker);

export const isManagedCloudInstanceUrl = (value: string) => {
  const normalized = normalizeInstanceUrl(value);
  if (!normalized) return false;
  try {
    const host = new URL(normalized).hostname.toLowerCase();
    return host === "app.edgeever.app" || host.endsWith(".edgeever.app");
  } catch {
    return false;
  }
};

export const requestInstancePermission = async (instanceUrl: string) => {
  const pattern = getInstancePermissionPattern(instanceUrl);
  if (typeof chrome.permissions?.contains === "function") {
    const alreadyGranted = await chrome.permissions.contains({ origins: [pattern] }).catch(() => false);
    if (alreadyGranted) {
      return;
    }
  }
  const granted = await chrome.permissions.request({ origins: [pattern] });
  if (!granted) {
    throw new Error(t("instancePermissionRequired"));
  }
};

const resolveExtensionHttpErrorMessage = (
  status: number,
  body: { error?: { code?: string; message?: string } | string; message?: string } | null,
): string => {
  const errObj = body && typeof body.error === "object" && body.error ? body.error : null;
  const code = typeof errObj?.code === "string"
    ? errObj.code
    : typeof body?.error === "string"
      ? body.error
      : "";
  if (status === 401 || code === "unauthorized") {
    return t("sessionExpiredSignInAgain");
  }
  if (status === 402 || code === "tenant_suspended") {
    return t("workspaceSuspendedError");
  }
  if (code === "instance_read_only" || code === "maintenance_read_only") {
    return t("workspaceReadOnlyError");
  }
  if (status === 413 || code === "storage_quota_exceeded" || code === "upload_too_large") {
    return t("storageQuotaExceededError");
  }
  return errObj?.message || (typeof body?.message === "string" ? body.message : "") || t("requestFailed", String(status));
};

export const edgeEverRequest = async <T>(settings: ExtensionSettings, path: string, init?: RequestInit): Promise<T> => {
  const instanceUrl = normalizeInstanceUrl(settings.instanceUrl);
  if (!instanceUrl || !settings.token) {
    throw new Error(t("missingSettingsDetails"));
  }

  const response = await fetch(`${instanceUrl}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${settings.token}`,
      "Content-Type": "application/json",
      ...init?.headers,
    },
  });

  if (!response.ok) {
    const body = await response.json().catch(() => null) as { error?: { code?: string; message?: string } | string; message?: string } | null;
    throw new Error(resolveExtensionHttpErrorMessage(response.status, body));
  }

  return response.json() as Promise<T>;
};

export const edgeEverFormRequest = async <T>(
  settings: ExtensionSettings,
  path: string,
  form: FormData,
  signal?: AbortSignal,
): Promise<T> => {
  const instanceUrl = normalizeInstanceUrl(settings.instanceUrl);
  if (!instanceUrl || !settings.token) {
    throw new Error(t("missingSettingsDetails"));
  }

  const response = await fetch(`${instanceUrl}${path}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${settings.token}` },
    body: form,
    signal,
  });

  if (!response.ok) {
    const body = await response.json().catch(() => null) as { error?: { code?: string; message?: string } | string; message?: string } | null;
    throw new Error(resolveExtensionHttpErrorMessage(response.status, body));
  }

  return response.json() as Promise<T>;
};

export const uploadMemoImage = async (
  settings: ExtensionSettings,
  memoId: string,
  file: { bytes: Uint8Array; mimeType: string; filename: string },
  signal?: AbortSignal,
) => {
  const buffer = new ArrayBuffer(file.bytes.byteLength);
  new Uint8Array(buffer).set(file.bytes);
  const form = new FormData();
  form.append("file", new File([buffer], file.filename, { type: file.mimeType }));
  return edgeEverFormRequest<{ resource: { id: string } }>(
    settings,
    `/api/v1/memos/${encodeURIComponent(memoId)}/resources`,
    form,
    signal,
  );
};

export const listNotebooks = (settings: ExtensionSettings) =>
  edgeEverRequest<{ notebooks: Notebook[] }>(settings, "/api/v1/notebooks");

export const createNotebook = (settings: ExtensionSettings, name: string) =>
  edgeEverRequest<{ notebook: Notebook }>(settings, "/api/v1/notebooks", {
    method: "POST",
    body: JSON.stringify({ name }),
  });

export const testConnection = async (settings: ExtensionSettings) => {
  await requestInstancePermission(settings.instanceUrl);
  const result = await listNotebooks(settings);
  return result.notebooks;
};

export type SavedClip = {
  memoId: string;
  notebookId: string;
  tags: string[];
  instanceUrl: string;
};

export const updateClip = (settings: ExtensionSettings, clip: SavedClip, notebookId: string, tags: string[]) =>
  edgeEverRequest<{ memo: { notebookId: string; tags: string[] } }>(settings, `/api/v1/memos/${encodeURIComponent(clip.memoId)}`, {
    method: "PATCH",
    body: JSON.stringify({
      notebookId: notebookId !== clip.notebookId ? notebookId : undefined,
      tags: JSON.stringify(tags) !== JSON.stringify(clip.tags) ? tags : undefined,
    }),
  });
