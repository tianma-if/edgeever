import { linkCardMemo } from "../bookmark";
import {
  getBookmarkTableSettings,
  saveTabToBookmarkTable,
  type SavedBookmarkTableRow,
} from "../bookmark-table-sync";
import { clipMemoTitle } from "../clip-title";
import { ClipperError, clipperErrorMessage, needsClipperSettings } from "../clipper-errors";
import {
  bookmarkPermissionInBackground,
  clipNotebookId,
  edgeEverFormRequest,
  edgeEverRequest,
  getInstancePermissionPattern,
  getSettings,
  listNotebooks,
  requestInstancePermission,
  uploadMemoImage,
  type ExtensionSettings,
  type SavedClip,
} from "../extension";
import {
  githubRepoNoteMarkdown,
  githubRepoNoteTitle,
  type GithubRepoFacts,
} from "../github-repo";
import { t } from "../i18n";
import {
  imageOriginPattern,
  type ImageNoteClient,
  type StoredImageFailure,
} from "../image-clip";
import {
  clipDateTimeText,
  markdownText,
  markdownUrl,
  publishedTimeText,
  type PublishedTime,
} from "../platform-clip";

export type CapturedPage = {
  title: string;
  url: string;
  markdown: string;
  plainText?: string;
  kind?: "page" | "selection" | "region";
  platform?: "medium" | "substack" | "discourse";
  author?: string;
  publishedAt?: PublishedTime;
};

export type PendingImageSave = {
  urls: string[];
  srcUrl: string;
  pageUrl: string;
  pageTitle: string;
  tabId: number | null;
  frameId: number | null;
  originPattern: string;
  host: string;
};

export type CreatedClipMemo = { id?: string; revision?: number; contentHash?: string };
export type ClipImageProgress = { embedded: number; total: number };
export type ClipImageUpdate = ClipImageProgress & { memoId?: string; message: string };

export const IMAGE_MENU_ID = "save-image";
export const SELECTION_MENU_ID = "save-selection";
export const TWEET_MENU_ID = "save-tweet";
export const GITHUB_REPO_MENU_ID = "save-github-repo";
export const PENDING_IMAGE_SAVE_KEY = "pendingImageSave";
export const IMAGE_SAVE_WINDOW_KEY = "imageSaveWindowId";
export const PENDING_TWEET_KEY = "pendingTweetPermission";
export const TWEET_WINDOW_KEY = "tweetSaveWindowId";
export const XHS_MENU_ID = "save-xhs";
export const PENDING_XHS_KEY = "pendingXhsPermission";
export const XHS_WINDOW_KEY = "xhsSaveWindowId";
export const ZHIHU_MENU_ID = "save-zhihu";
export const PENDING_ZHIHU_KEY = "pendingZhihuPermission";
export const ZHIHU_WINDOW_KEY = "zhihuSaveWindowId";
export const VIDEO_MENU_ID = "save-video";
export const REDDIT_MENU_ID = "save-reddit";
export const REDDIT_LINK_MENU_ID = "save-reddit-link";

export const pendingReads = {
  capture: null as { requestId: string; resolve: (page: unknown) => void } | null,
  image: new Map<string, (result: unknown) => void>(),
  tweet: new Map<string, (result: unknown) => void>(),
  github: new Map<string, (result: unknown) => void>(),
  platform: new Map<string, { tabId: number; resolve: (result: unknown) => void }>(),
  xhs: new Map<string, (result: unknown) => void>(),
  zhihu: new Map<string, (result: unknown) => void>(),
  reddit: new Map<string, (result: unknown) => void>(),
};

let clipQueue = Promise.resolve();

export const enqueueClip = <T>(job: () => Promise<T>): Promise<T> => {
  const run = clipQueue.then(job, job);
  clipQueue = run.then(() => undefined, () => undefined);
  return run;
};

export const toMarkdown = (page: CapturedPage) => {
  const capturedAt = clipDateTimeText(new Date().toISOString());
  const metadata = page.platform ? [
    page.author ? `${t("platformAuthorLabel")}: ${markdownText(page.author)}` : "",
    page.publishedAt ? `${t("platformPublishedAtLabel")}: ${markdownText(publishedTimeText(page.publishedAt, t("platformRelativeTimeLabel")))}` : "",
  ].filter(Boolean).map((value) => `${value}\n\n`).join("") : "";
  return `# ${markdownText(page.title)}\n\n${t("sourceLabel")}: [${markdownText(page.url)}](${markdownUrl(page.url)})\n\n${metadata}${t("capturedAtLabel")}: ${capturedAt}\n\n---\n\n${page.markdown}`;
};

export const isCapturedPage = (value: unknown): value is CapturedPage => {
  if (!value || typeof value !== "object") return false;
  const record = value as Partial<CapturedPage>;
  return typeof record.title === "string"
    && typeof record.url === "string"
    && typeof record.markdown === "string"
    && (record.platform === undefined || record.platform === "medium" || record.platform === "substack" || record.platform === "discourse")
    && (record.author === undefined || typeof record.author === "string")
    && (record.publishedAt === undefined || (Boolean(record.publishedAt) && typeof record.publishedAt.value === "string" && ["datetime", "date", "relative"].includes(record.publishedAt.precision)));
};

const compactError = (error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  return message.replace(/\s+/g, " ").trim().slice(0, 180);
};

export const describeCaptureError = (error: unknown) => {
  const message = compactError(error);
  if (message === t("captureTimeout")) {
    return message;
  }
  if (/cannot access (contents|a page)|missing host permission|extensions gallery|chrome:\/\/|edge:\/\/|about:\/\//i.test(message)) {
    return t("pageAccessDenied");
  }
  return t("captureScriptFailed", message || t("captureUnknownError"));
};

export const describeSaveError = (error: unknown) => {
  const known = clipperErrorMessage(error);
  if (known) return known;
  const message = compactError(error);
  if (/write:resources/i.test(message)) {
    return t("imageResourceScopeRequired");
  }
  if (/failed to fetch|networkerror|load failed|network request/i.test(message)) {
    return t("instanceNetworkFailed");
  }
  return t("saveFailedWithReason", message || t("saveFailed"));
};

export const imageFailureMessage = (reason: StoredImageFailure["error"]) => {
  if (reason === "too-large") return t("imageTooLarge");
  if (reason === "unsupported") return t("imageUnsupportedType");
  return t("imageUnreadable");
};

export const describeImageError = (error: unknown) => {
  const message = error instanceof Error ? error.message : "";
  if (
    message === t("imageTooLarge")
    || message === t("imageUnsupportedType")
    || message === t("imageUnreadable")
  ) {
    return message;
  }
  return describeSaveError(error);
};

export const notebookForClip = async (settings: ExtensionSettings) => {
  const notebooks = await listNotebooks(settings);
  const notebookId = clipNotebookId(settings.notebookId, notebooks.notebooks);
  if (!notebookId) throw new ClipperError("noAvailableNotebooks");
  return notebookId;
};

export const clipImageFeedback = (images: { embedded: number; total: number }) =>
  images.embedded < images.total ? t("platformImagesPartial")
    : images.total > 0 ? t("platformSavedWithImages") : t("savedToEdgeEver");

export const savedClip = (
  settings: ExtensionSettings,
  memoId: string | undefined,
  notebookId: string,
  tags = ["web-clip"],
): SavedClip | undefined =>
  memoId ? { memoId, notebookId, tags, instanceUrl: settings.instanceUrl } : undefined;

export type BookmarkSaveOutcome =
  | { kind: "clip"; clip: SavedClip | undefined; message: string }
  | { kind: "bookmark-table-row"; bookmarkRow: SavedBookmarkTableRow; message: string };

export const saveBookmark = async (instanceUrl: string): Promise<BookmarkSaveOutcome> => {
  // Chrome closes the popup during its prompt. Start the request in the same
  // user gesture and retain the tab and settings from before the decision.
  const worker = bookmarkPermissionInBackground();
  const [[tab], settings, btSettings, hadAccess] = await Promise.all([
    chrome.tabs.query({ active: true, currentWindow: true }),
    getSettings(),
    getBookmarkTableSettings(),
    worker ? chrome.permissions.contains({ origins: [getInstancePermissionPattern(instanceUrl)] }) : true,
    worker ? requestInstancePermission(instanceUrl) : undefined,
  ]);
  if (!tab?.id) throw new Error(t("currentPageNotFound"));
  if (settings.instanceUrl !== instanceUrl) throw new Error(t("clipInstanceChanged"));

  const executeSave = async (): Promise<BookmarkSaveOutcome> => {
    if (btSettings.enabled) {
      const bookmarkRow = await saveTabToBookmarkTable({
        settings,
        btSettings,
        tab,
      });
      return {
        kind: "bookmark-table-row",
        bookmarkRow,
        message: t(bookmarkRow.isNew ? "savedToBookmarkTableToast" : "updatedInBookmarkTableToast"),
      };
    }
    const clip = await createBookmarkMemo(settings, tab);
    return {
      kind: "clip",
      clip,
      message: t("savedToEdgeEver"),
    };
  };

  if (hadAccess) return executeSave();

  const outcome = await executeSave().catch(async error => {
    await showFeedback(tab.id, 0, describeSaveError(error), "error");
    throw error;
  });
  await showFeedback(
    tab.id,
    0,
    outcome.message,
    "success",
    outcome.kind === "clip" ? outcome.clip : undefined,
  );
  return outcome;
};

const createBookmarkMemo = async (settings: ExtensionSettings, tab: { title?: string; url?: string }) => {
  const bookmark = linkCardMemo(tab);
  if (!bookmark) throw new Error(t("pageCaptureUnavailable"));
  const notebookId = await notebookForClip(settings);
  const created = await edgeEverRequest<{ memo: CreatedClipMemo }>(settings, "/api/v1/memos", {
    method: "POST",
    body: JSON.stringify({ notebookId, ...bookmark }),
  });
  return savedClip(settings, created.memo.id, notebookId, bookmark.tags);
};

export const createGithubRepoMemo = async (settings: ExtensionSettings, facts: GithubRepoFacts) => {
  const notebookId = await notebookForClip(settings);
  const created = await edgeEverRequest<{ memo: CreatedClipMemo }>(settings, "/api/v1/memos", {
    method: "POST",
    body: JSON.stringify({
      notebookId,
      title: githubRepoNoteTitle(facts.owner, facts.name),
      contentMarkdown: githubRepoNoteMarkdown({
        canonicalUrl: facts.canonicalUrl,
        intro: facts.intro,
        homepage: facts.homepage,
        language: facts.language,
        license: facts.license,
        topics: facts.topics,
        capturedAt: clipDateTimeText(new Date().toISOString()),
        sourceLabel: t("sourceLabel"),
        capturedAtLabel: t("capturedAtLabel"),
        homepageLabel: t("githubRepoHomepageLabel"),
        languageLabel: t("githubRepoLanguageLabel"),
        licenseLabel: t("githubRepoLicenseLabel"),
        topicsLabel: t("githubRepoTopicsLabel"),
      }),
      tags: ["web-clip"],
    }),
  });
  return savedClip(settings, created.memo?.id, notebookId);
};

export const imageNoteClient = (settings: ExtensionSettings): ImageNoteClient => ({
  listNotebooks: () => listNotebooks(settings),
  createMemo: (body) => edgeEverRequest(settings, "/api/v1/memos", {
    method: "POST",
    body: JSON.stringify({ ...body, title: clipMemoTitle(body.title) }),
  }),
  uploadImage: async (memoId, file, signal) => {
    const uploaded = await uploadMemoImage(settings, memoId, file, signal);
    return uploaded.resource;
  },
  createEditSession: (memoId) => edgeEverRequest(
    settings,
    `/api/v1/memos/${encodeURIComponent(memoId)}/edit-sessions`,
    { method: "POST" },
  ),
  saveMemo: (memoId, body) => edgeEverRequest(
    settings,
    `/api/v1/memos/${encodeURIComponent(memoId)}/save`,
    { method: "POST", body: JSON.stringify(body) },
  ),
  deleteMemo: (memoId) => edgeEverRequest(
    settings,
    `/api/v1/memos/${encodeURIComponent(memoId)}?permanent=1`,
    { method: "DELETE" },
  ),
  createWithImage: async (body) => {
    const buffer = new ArrayBuffer(body.bytes.byteLength);
    new Uint8Array(buffer).set(body.bytes);
    const form = new FormData();
    form.append("notebookId", body.notebookId);
    form.append("title", clipMemoTitle(body.title));
    form.append("contentMarkdown", body.contentMarkdown);
    form.append("tags", JSON.stringify(body.tags));
    form.append("file", new File([buffer], body.filename, { type: body.mimeType }));
    const created = await edgeEverFormRequest<{ memo: { id: string }; resourceId: string }>(
      settings,
      "/api/v1/memos/with-image",
      form,
    );
    if (!created.memo?.id || !created.resourceId) throw new Error("create-missing-id");
    return { memoId: created.memo.id, resourceId: created.resourceId };
  },
});

export const scriptTarget = (tabId: number, frameId: number | null) =>
  typeof frameId === "number" ? { tabId, frameIds: [frameId] } : { tabId };

export const injectImageHelper = async (
  tabId: number,
  frameId: number | null,
  payload: { action: string; [key: string]: unknown },
) => {
  const target = scriptTarget(tabId, frameId);
  await chrome.scripting.executeScript({
    target,
    func: (value: unknown) => {
      (globalThis as { __edgeeverImageClipPayload?: unknown }).__edgeeverImageClipPayload = value;
    },
    args: [payload],
  });
  await chrome.scripting.executeScript({
    target,
    files: [payload.action === "toast" ? "assets/clip-feedback.js" : "assets/capture-image.js"],
  });
};

export const showFeedback = async (
  tabId: number | null,
  frameId: number | null,
  message: string,
  kind: "normal" | "success" | "error",
  clip?: SavedClip,
) => {
  if (tabId) {
    try {
      await injectImageHelper(tabId, frameId, {
        action: "toast",
        message,
        kind,
        clip,
        closeLabel: t("closeNotification"),
        regionLabel: t("clipNotifications"),
      });
      return;
    } catch {
      // Restricted pages cannot host the toast. The toolbar badge still reports the result.
    }
  }
  await chrome.action.setBadgeBackgroundColor({ color: kind === "error" ? "#b91c1c" : "#171717" });
  await chrome.action.setBadgeText({ text: kind === "error" ? "!" : "✓" });
  setTimeout(() => {
    void chrome.action.setBadgeText({ text: "" });
  }, 4000);
};

export const ensureClipperReady = async () => {
  const settings = await getSettings();
  if (!settings.instanceUrl || !settings.token) {
    throw new ClipperError("completePluginConfiguration");
  }
  const granted = await chrome.permissions.contains({ origins: [getInstancePermissionPattern(settings.instanceUrl)] });
  if (!granted) throw new ClipperError("instancePermissionRequired");
  return settings;
};

export const reportClipFailure = async (
  tabId: number | null,
  frameId: number | null,
  error: unknown,
  describeError: (error: unknown) => string,
) => {
  if (needsClipperSettings(error)) await chrome.runtime.openOptionsPage();
  await showFeedback(tabId, frameId, clipperErrorMessage(error) ?? describeError(error), "error");
};

export const hasImagePermission = async (urls: string[]) => {
  const patterns = [...new Set(urls.map(imageOriginPattern).filter((pattern): pattern is string => Boolean(pattern)))];
  for (const pattern of patterns) {
    if (await chrome.permissions.contains({ origins: [pattern] })) return true;
  }
  return false;
};

export const hasTweetSitePermission = async (pageUrl: string) => {
  const pattern = imageOriginPattern(pageUrl);
  if (!pattern) return false;
  return chrome.permissions.contains({ origins: [pattern] });
};

const isPendingImageSave = (value: unknown): value is PendingImageSave => {
  if (!value || typeof value !== "object") return false;
  const record = value as Partial<PendingImageSave>;
  return Array.isArray(record.urls)
    && record.urls.every((url) => typeof url === "string")
    && typeof record.srcUrl === "string"
    && typeof record.pageUrl === "string"
    && typeof record.pageTitle === "string"
    && typeof record.originPattern === "string"
    && typeof record.host === "string";
};

export const readPendingImageSave = async () => {
  const stored = await chrome.storage.session.get(PENDING_IMAGE_SAVE_KEY);
  return isPendingImageSave(stored[PENDING_IMAGE_SAVE_KEY]) ? stored[PENDING_IMAGE_SAVE_KEY] : null;
};

const focusExtensionWindow = async (path: string, windowKey: string, height: number) => {
  const stored = await chrome.storage.session.get(windowKey);
  const existingId = stored[windowKey];
  const url = chrome.runtime.getURL(path);
  if (typeof existingId === "number") {
    try {
      const existing = await chrome.windows.get(existingId, { populate: true });
      const existingTabId = existing.tabs?.[0]?.id;
      if (existingTabId) {
        await chrome.tabs.update(existingTabId, { url });
        await chrome.windows.update(existingId, { focused: true });
        return;
      }
    } catch {
      // The previous window has already closed.
    }
  }
  const created = await chrome.windows.create({
    url,
    type: "popup",
    width: 440,
    height,
    focused: true,
  });
  if (created.id) await chrome.storage.session.set({ [windowKey]: created.id });
};

export const openImagePermissionWindow = async (pending: PendingImageSave) => {
  await chrome.storage.session.set({ [PENDING_IMAGE_SAVE_KEY]: pending });
  await focusExtensionWindow("image-save.html", IMAGE_SAVE_WINDOW_KEY, 640);
};

export const openTweetPermissionWindow = async (tabId: number | null) => {
  await chrome.storage.session.set({ [PENDING_TWEET_KEY]: { tabId } });
  await focusExtensionWindow("tweet-save.html", TWEET_WINDOW_KEY, 560);
};

export const openXhsPermissionWindow = async (tabId: number | null) => {
  await chrome.storage.session.set({ [PENDING_XHS_KEY]: { tabId } });
  await focusExtensionWindow("xhs-save.html", XHS_WINDOW_KEY, 560);
};

export const openZhihuPermissionWindow = async (tabId: number | null) => {
  await chrome.storage.session.set({ [PENDING_ZHIHU_KEY]: { tabId } });
  await focusExtensionWindow("zhihu-save.html", ZHIHU_WINDOW_KEY, 560);
};
