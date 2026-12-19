import type { MemoView } from "@/lib/app-helpers";
import { MOBILE_EDITOR_RETURN_PARAM } from "@/lib/mobile-editor";

export const WORKSPACE_HOME_PATH = "/";
export const WORKSPACE_WORKBENCH_PATH = "/workbench";
const WORKSPACE_NOTES_PREFIX = "/notes/";
export const WORKSPACE_SETTINGS_PATH = "/settings";
export const WORKSPACE_PLUGINS_PATH = "/plugins";
export const WORKSPACE_TEMPLATES_PATH = "/templates";
export const WORKSPACE_AI_PROMPTS_PATH = "/ai-prompts";
export const WORKSPACE_EXECUTION_CENTER_PATH = "/execution-center";
export const WORKSPACE_ASSETS_PATH = "/assets";
export const WORKSPACE_TAGS_PATH = "/tags";

const WORKSPACE_VIEW_PARAM = "view";
const WORKSPACE_NOTEBOOK_PARAM = "notebook";
const WORKSPACE_SHARED_NOTEBOOK_PARAM = "sharedNotebook";
const WORKSPACE_TAG_PARAM = "tag";
const WORKSPACE_TABLE_VIEW_PARAM = "v";

export type WorkspaceEditorLocation = {
  memoId: string | null;
  memoView: MemoView;
  notebookId: string | null;
  sharedNotebookId: string | null;
  tag: string | null;
  tableViewId: string | null;
};

export type WorkspaceRouteState = {
  pathname: string;
  search: string;
  rawUrl: string;
  isSettings: boolean;
  isPlugins: boolean;
  isTemplates: boolean;
  isAiPrompts: boolean;
  isExecutionCenter: boolean;
  isAssets: boolean;
  isTags: boolean;
  isWorkbench: boolean;
  isToolRoute: boolean;
  isEditorRoute: boolean;
  isTrash: boolean;
  isShared: boolean;
  memoView: MemoView;
  memoId: string | null;
  notebookId: string | null;
  sharedNotebookId: string | null;
  tag: string | null;
  tableViewId: string | null;
  hasExplicitWorkspaceState: boolean;
  mobileEditorReturnMemoId: string | null;
};

const normalizeNonEmpty = (value: string | null | undefined): string | null => {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
};

export const parseNotePathMemoId = (pathname: string): string | null => {
  if (!pathname.startsWith(WORKSPACE_NOTES_PREFIX)) return null;
  const raw = pathname.slice(WORKSPACE_NOTES_PREFIX.length).replace(/\/+$/, "");
  if (!raw || raw.includes("/")) return null;
  try {
    return normalizeNonEmpty(decodeURIComponent(raw));
  } catch {
    return null;
  }
};

export function initialWorkspaceSelection(
  route: Pick<WorkspaceRouteState, "memoId" | "notebookId" | "hasExplicitWorkspaceState">,
  mobileReturn: boolean,
  restored: { selectedMemoId?: string | null; selectedNotebookId?: string | null } | null,
) {
  if (route.hasExplicitWorkspaceState && !mobileReturn) return { selectedMemoId: route.memoId, selectedNotebookId: route.notebookId };
  return restored;
}

export const resolveWorkspaceRoute = (pathname: string, search: string): WorkspaceRouteState => {
  const normalizedPathname = pathname || WORKSPACE_HOME_PATH;
  const normalizedSearch = search || "";
  const isSettings = normalizedPathname === WORKSPACE_SETTINGS_PATH;
  const isPlugins =
    normalizedPathname === WORKSPACE_PLUGINS_PATH || normalizedPathname.startsWith(`${WORKSPACE_PLUGINS_PATH}/`);
  const isTemplates = normalizedPathname === WORKSPACE_TEMPLATES_PATH;
  const isAiPrompts = normalizedPathname === WORKSPACE_AI_PROMPTS_PATH;
  const isExecutionCenter = normalizedPathname === WORKSPACE_EXECUTION_CENTER_PATH;
  const isAssets = normalizedPathname === WORKSPACE_ASSETS_PATH;
  const isTags = normalizedPathname === WORKSPACE_TAGS_PATH;
  const isWorkbench = normalizedPathname === WORKSPACE_WORKBENCH_PATH;
  const isToolRoute =
    isSettings || isPlugins || isTemplates || isAiPrompts || isExecutionCenter || isAssets || isTags || isWorkbench;

  const pathMemoId = parseNotePathMemoId(normalizedPathname);
  const isEditorRoute = normalizedPathname === WORKSPACE_HOME_PATH || pathMemoId !== null;
  const params = new URLSearchParams(normalizedSearch);
  const mobileEditorReturnMemoId = normalizeNonEmpty(params.get(MOBILE_EDITOR_RETURN_PARAM));

  const rawView = isEditorRoute ? params.get(WORKSPACE_VIEW_PARAM) : null;
  const memoView: MemoView =
    rawView === "trash" ? "trash" : rawView === "shared" ? "shared" : "notebook";
  const isTrash = isEditorRoute && memoView === "trash";
  const isShared = isEditorRoute && memoView === "shared";

  const memoId = isEditorRoute ? pathMemoId : null;
  const tag = isEditorRoute && memoView === "notebook" ? normalizeNonEmpty(params.get(WORKSPACE_TAG_PARAM)) : null;
  const notebookId =
    isEditorRoute && memoView === "notebook" && !tag
      ? normalizeNonEmpty(params.get(WORKSPACE_NOTEBOOK_PARAM))
      : null;
  const sharedNotebookId =
    isEditorRoute && memoView === "shared" ? normalizeNonEmpty(params.get(WORKSPACE_SHARED_NOTEBOOK_PARAM)) : null;
  const tableViewId =
    isEditorRoute && memoId ? normalizeNonEmpty(params.get(WORKSPACE_TABLE_VIEW_PARAM)) : null;

  const hasExplicitWorkspaceState =
    isEditorRoute &&
    (memoId !== null ||
      memoView !== "notebook" ||
      notebookId !== null ||
      sharedNotebookId !== null ||
      tag !== null);

  return {
    pathname: normalizedPathname,
    search: normalizedSearch,
    rawUrl: `${normalizedPathname}${normalizedSearch}`,
    isSettings,
    isPlugins,
    isTemplates,
    isAiPrompts,
    isExecutionCenter,
    isAssets,
    isTags,
    isWorkbench,
    isToolRoute,
    isEditorRoute,
    isTrash,
    isShared,
    memoView,
    memoId,
    notebookId,
    sharedNotebookId,
    tag,
    tableViewId,
    hasExplicitWorkspaceState,
    mobileEditorReturnMemoId,
  };
};

export type WorkspaceUrlSyncTracker = {
  lastSyncedUrl: string;
  applyingRouteUrl: string | null;
  pendingUrls: string[];
};

export const createWorkspaceUrlSyncTracker = (initialUrl: string): WorkspaceUrlSyncTracker => ({
  lastSyncedUrl: initialUrl,
  applyingRouteUrl: null,
  pendingUrls: [],
});

/**
 * Record an outgoing programmatic navigation triggered by workspace state so
 * delayed router transitions for earlier in-flight URLs are not misread as
 * external browser Back/Forward navigations.
 */
export const recordProgrammaticWorkspaceUrl = (
  tracker: WorkspaceUrlSyncTracker,
  currentRouteUrl: string,
  targetUrl: string,
): boolean => {
  tracker.lastSyncedUrl = targetUrl;
  tracker.applyingRouteUrl = null;
  if (tracker.pendingUrls.length > 0 && tracker.pendingUrls[tracker.pendingUrls.length - 1] === targetUrl) {
    return false;
  }
  if (targetUrl === currentRouteUrl) {
    return false;
  }
  tracker.pendingUrls.push(targetUrl);
  return true;
};

/**
 * Reconcile an incoming router URL against pending programmatic navigations.
 * Returns true only when the URL change originated outside workspace state
 * sync (such as browser Back/Forward or direct route navigation).
 */
export const consumeIncomingWorkspaceRouteUrl = (
  tracker: WorkspaceUrlSyncTracker,
  incomingUrl: string,
): boolean => {
  const pendingIndex = tracker.pendingUrls.indexOf(incomingUrl);
  if (pendingIndex !== -1) {
    tracker.pendingUrls.splice(0, pendingIndex + 1);
    if (tracker.pendingUrls.length === 0) {
      tracker.lastSyncedUrl = incomingUrl;
    }
    return false;
  }
  if (tracker.pendingUrls.length === 0 && incomingUrl === tracker.lastSyncedUrl) {
    return false;
  }
  tracker.pendingUrls = [];
  tracker.lastSyncedUrl = incomingUrl;
  tracker.applyingRouteUrl = incomingUrl;
  return true;
};

export const buildWorkspaceEditorUrl = (location: Partial<WorkspaceEditorLocation>): string => {
  const memoId = normalizeNonEmpty(location.memoId);
  const memoView: MemoView =
    location.memoView === "trash" || location.memoView === "shared" ? location.memoView : "notebook";
  const tag = memoView === "notebook" ? normalizeNonEmpty(location.tag) : null;
  const notebookId = memoView === "notebook" && !tag ? normalizeNonEmpty(location.notebookId) : null;
  const sharedNotebookId = memoView === "shared" ? normalizeNonEmpty(location.sharedNotebookId) : null;
  const tableViewId = memoId ? normalizeNonEmpty(location.tableViewId) : null;

  const pathname = memoId ? `${WORKSPACE_NOTES_PREFIX}${encodeURIComponent(memoId)}` : WORKSPACE_HOME_PATH;
  const params = new URLSearchParams();

  if (memoView === "trash") {
    params.set(WORKSPACE_VIEW_PARAM, "trash");
  } else if (memoView === "shared") {
    params.set(WORKSPACE_VIEW_PARAM, "shared");
    if (sharedNotebookId) params.set(WORKSPACE_SHARED_NOTEBOOK_PARAM, sharedNotebookId);
  } else if (tag) {
    params.set(WORKSPACE_TAG_PARAM, tag);
  } else if (notebookId) {
    params.set(WORKSPACE_NOTEBOOK_PARAM, notebookId);
  }

  if (tableViewId) {
    params.set(WORKSPACE_TABLE_VIEW_PARAM, tableViewId);
  }

  const query = params.toString();
  return query ? `${pathname}?${query}` : pathname;
};
