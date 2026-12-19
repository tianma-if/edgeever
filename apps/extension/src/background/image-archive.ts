import { ClipperError } from "../clipper-errors";
import { type ExtensionSettings } from "../extension";
import { isFeishuDocument } from "../feishu-document-url";
import { t } from "../i18n";
import {
  filenameForImage,
  imageFromBase64,
  imageFromBytes,
  imageFromDataUrl,
  imageHostName,
  imageOriginPattern,
  isPageImageRead,
  MAX_IMAGE_BYTES,
  noteTitleForImage,
  preferredImageUrls,
  saveCapturedImageNote,
  type PageImageRead,
  type StoredImage,
  type StoredImageFailure,
} from "../image-clip";
import {
  embedPageImages,
  pageImageRefs,
  readBodyWithLimit,
  readPageImageInPage,
  type PageImageDownload,
} from "../page-images";
import { clipDateTimeText } from "../platform-clip";
import { configurePlatformImageRequests, isPlatformImageUrl } from "../platform-image-requests";
import {
  describeImageError,
  ensureClipperReady,
  hasImagePermission,
  imageFailureMessage,
  imageNoteClient,
  injectImageHelper,
  notebookForClip,
  openImagePermissionWindow,
  PENDING_IMAGE_SAVE_KEY,
  pendingReads,
  reportClipFailure,
  savedClip,
  scriptTarget,
  showFeedback,
  type ClipImageProgress,
  type ClipImageUpdate,
  type CreatedClipMemo,
  type PendingImageSave,
} from "./shared";

const requestSignal = (timeoutMs: number, signal?: AbortSignal) => {
  if (!signal) return AbortSignal.timeout(timeoutMs);
  const controller = new AbortController();
  const abort = () => controller.abort();
  const timer = setTimeout(abort, timeoutMs);
  controller.signal.addEventListener("abort", () => clearTimeout(timer), { once: true });
  if (signal.aborted) abort();
  else signal.addEventListener("abort", abort, { once: true });
  return controller.signal;
};

let platformImageRulesReady: Promise<void> | undefined;

export const downloadImage = async (
  urls: string[],
  { maxBytes = MAX_IMAGE_BYTES, timeoutMs = 15000, signal }: { maxBytes?: number; timeoutMs?: number; signal?: AbortSignal } = {},
): Promise<StoredImage | StoredImageFailure> => {
  const matchUrl = urls[urls.length - 1] ?? "";
  let matchError: StoredImageFailure["error"] | "" = "";
  for (const url of urls) {
    if (!/^https?:/i.test(url)) continue;
    if (isPlatformImageUrl(url)) {
      platformImageRulesReady ??= configurePlatformImageRequests().catch(() => undefined);
      await platformImageRulesReady;
    }
    for (const credentials of ["omit", "include"] as const) {
      if (signal?.aborted) return { error: "unreadable" };
      try {
        const response = await fetch(url, { credentials, signal: requestSignal(timeoutMs, signal) });
        if (!response.ok) continue;
        const bytes = await readBodyWithLimit(response, maxBytes);
        if (!bytes) {
          if (url === matchUrl) matchError = "too-large";
          continue;
        }
        const image = imageFromBytes(bytes, response.headers.get("content-type") ?? "");
        if (!("error" in image)) return image;
        if (url === matchUrl) matchError = image.error;
      } catch {
        if (url === matchUrl) matchError = matchError || "unreadable";
      }
    }
  }
  if (matchError === "too-large" || matchError === "unsupported") return { error: matchError };
  return { error: "unreadable" };
};

const isTabOnPage = async (tabId: number | null, pageUrl: string) => {
  if (tabId === null) return true;
  try { return (await chrome.tabs.get(tabId)).url === pageUrl; } catch { return false; }
};

const downloadPageImage = (tabId: number | null, frameId: number | null, pageUrl: string): PageImageDownload =>
  async (image, { maxBytes, timeoutMs, signal }) => {
    if (!isFeishuDocument(pageUrl)) {
      const file = await downloadImage([image.url], { maxBytes, timeoutMs, signal });
      if (!("error" in file)) return file;
    }
    if (tabId === null || signal.aborted || !await isTabOnPage(tabId, pageUrl)) return null;
    try {
      const [injection] = await chrome.scripting.executeScript({
        target: scriptTarget(tabId, frameId),
        func: readPageImageInPage,
        args: [image.url, maxBytes, timeoutMs],
      });
      const read: unknown = injection?.result;
      if (!read || typeof read !== "object") return null;
      const { base64, type } = read as { base64?: unknown; type?: unknown };
      if (typeof base64 !== "string") return null;
      const fromPage = imageFromBase64(base64, typeof type === "string" ? type : "");
      return "error" in fromPage ? null : fromPage;
    } catch {
      // The page cannot be scripted; this image keeps its remote address.
      return null;
    }
  };

const embedClipImages = async (
  settings: ExtensionSettings,
  memo: CreatedClipMemo | undefined,
  markdown: string,
  pageUrl: string,
  tabId: number | null,
  frameId: number | null,
) => {
  // Count all remote images, including those beyond the transfer cap. The new
  // platform path uses this result to report partial archival honestly.
  const images = pageImageRefs(markdown, pageUrl, Number.POSITIVE_INFINITY);
  const unchanged = { embedded: 0, total: images.length };
  if (!memo?.id || typeof memo.revision !== "number" || typeof memo.contentHash !== "string" || images.length === 0) return unchanged;
  try {
    return await embedPageImages(imageNoteClient(settings), {
      memoId: memo.id,
      markdown,
      created: { revision: memo.revision, contentHash: memo.contentHash },
      images,
      download: downloadPageImage(tabId, frameId, pageUrl),
    });
  } catch {
    // The note is already saved; reporting a failure here would invite a
    // duplicate save. Its images keep their remote addresses.
    return unchanged;
  }
};

let activeClipArchives = 0;
let clipArchiveTimer: ReturnType<typeof setInterval> | undefined;

const beginClipArchive = () => {
  activeClipArchives += 1;
  if (clipArchiveTimer) return;
  clipArchiveTimer = setInterval(() => {
    // Continue image archival after the popup has already received its response.
    try { void chrome.runtime.getPlatformInfo?.()?.catch?.(() => undefined); } catch { /* Restricted test contexts. */ }
  }, 20_000);
};

const endClipArchive = () => {
  activeClipArchives = Math.max(0, activeClipArchives - 1);
  if (activeClipArchives > 0 || !clipArchiveTimer) return;
  clearInterval(clipArchiveTimer);
  clipArchiveTimer = undefined;
};

export const notifyClipImagesUpdated = async (update: ClipImageUpdate) => {
  try {
    await chrome.runtime.sendMessage({ type: "clipImagesUpdated", ...update });
  } catch {
    // The popup has already closed.
  }
};

const watchTabForOriginalPage = (tabId: number | null, pageUrl: string) => {
  if (tabId === null) return () => true;
  let allowed = true;
  const listeners: Array<() => void> = [];
  const stop = () => { for (const remove of listeners.splice(0)) remove(); };
  try {
    const onUpdated = (updatedTabId: number, changeInfo: { url?: string }) => {
      if (updatedTabId === tabId && changeInfo.url && changeInfo.url !== pageUrl) { allowed = false; stop(); }
    };
    const onRemoved = (removedTabId: number) => {
      if (removedTabId === tabId) { allowed = false; stop(); }
    };
    chrome.tabs.onUpdated?.addListener(onUpdated);
    chrome.tabs.onRemoved?.addListener(onRemoved);
    listeners.push(() => chrome.tabs.onUpdated?.removeListener?.(onUpdated));
    listeners.push(() => chrome.tabs.onRemoved?.removeListener?.(onRemoved));
  } catch { allowed = false; }
  return () => { stop(); return allowed; };
};

export const archiveClipImages = (
  settings: ExtensionSettings,
  memo: CreatedClipMemo | undefined,
  markdown: string,
  pageUrl: string,
  tabId: number | null,
  frameId: number | null,
  onDone?: (images: ClipImageProgress) => void | Promise<void>,
) => {
  beginClipArchive();
  const canSendFeedback = watchTabForOriginalPage(tabId, pageUrl);
  void (async () => {
    let images: ClipImageProgress = {
      embedded: 0,
      total: pageImageRefs(markdown, pageUrl, Number.POSITIVE_INFINITY).length,
    };
    try {
      images = await embedClipImages(settings, memo, markdown, pageUrl, tabId, frameId);
    } catch {
      // Keep the saved note with its remote image addresses.
    }
    try {
      // Background archival can outlive the original tab. Never inject a
      // feedback toast into a page the user navigated to afterwards.
      if (canSendFeedback()) await onDone?.(images);
    } catch {
      // Feedback or notification failure must not leave the keepalive running.
    }
  })().finally(endClipArchive);
};

export const readImageFromPage = async (
  tabId: number,
  frameId: number | null,
  urls: string[],
  matchUrl: string,
) => {
  const requestId = crypto.randomUUID();
  const result = await new Promise<unknown>((resolve, reject) => {
    const timeout = setTimeout(() => {
      pendingReads.image.delete(requestId);
      reject(new Error("timeout"));
    }, 20_000);
    pendingReads.image.set(requestId, (value) => {
      clearTimeout(timeout);
      resolve(value);
    });
    void injectImageHelper(tabId, frameId, {
      action: "read",
      requestId,
      urls,
      matchUrl,
      maxBytes: MAX_IMAGE_BYTES,
    }).catch((error: unknown) => {
      clearTimeout(timeout);
      pendingReads.image.delete(requestId);
      reject(error);
    });
  });
  return isPageImageRead(result) ? result : { ok: false as const, reason: "unreadable" as const };
};

export const readTweetImage = async (tabId: number, frameId: number | null, url: string, alt: string) => {
  const urls = preferredImageUrls(url);
  try {
    const pageRead = await readImageFromPage(tabId, frameId, urls, url);
    if (pageRead.ok) {
      const image = imageFromBase64(pageRead.base64, pageRead.mimeType, pageRead.byteSize);
      if (!("error" in image)) {
        return { ...image, filename: filenameForImage(url, image.mimeType), alt: alt || pageRead.alt };
      }
    }
  } catch {
    // The page could not hand over this photo. Try a permitted download below.
  }
  if (await hasImagePermission(urls)) {
    const downloaded = await downloadImage(urls);
    if (!("error" in downloaded)) {
      return { ...downloaded, filename: filenameForImage(url, downloaded.mimeType), alt };
    }
  }
  return null;
};

const persistImage = async (
  settings: ExtensionSettings,
  image: StoredImage,
  context: { srcUrl: string; pageUrl: string; pageTitle: string; alt: string },
) => {
  try {
    const notebookId = await notebookForClip(settings);
    const { memoId } = await saveCapturedImageNote(imageNoteClient(settings), {
      notebookId,
      title: noteTitleForImage(context.pageTitle, context.alt, t("imageNoteFallbackTitle")),
      alt: context.alt,
      filename: filenameForImage(context.srcUrl, image.mimeType),
      mimeType: image.mimeType,
      bytes: image.bytes,
      pageUrl: context.pageUrl,
      capturedAt: clipDateTimeText(new Date().toISOString()),
      sourceLabel: t("sourceLabel"),
      capturedAtLabel: t("capturedAtLabel"),
      googleSearchLabel: t("googleSearchLabel"),
      keywordLabel: t("searchKeywordLabel"),
      altFallback: t("imageAltFallback"),
    });
    return savedClip(settings, memoId, notebookId);
  } catch (error) {
    if (error instanceof Error && error.message === "no-notebook") {
      throw new ClipperError("noAvailableNotebooks");
    }
    throw error;
  }
};

export const saveDownloadedImage = async (
  pending: Pick<PendingImageSave, "urls" | "srcUrl" | "pageUrl" | "pageTitle" | "tabId" | "frameId">,
  alt: string,
) => {
  const settings = await ensureClipperReady();
  const downloaded = await downloadImage(pending.urls);
  if ("error" in downloaded) throw new Error(imageFailureMessage(downloaded.error));
  const clip = await persistImage(settings, downloaded, {
    srcUrl: pending.srcUrl,
    pageUrl: pending.pageUrl,
    pageTitle: pending.pageTitle,
    alt,
  });
  await chrome.storage.session.remove(PENDING_IMAGE_SAVE_KEY);
  await showFeedback(pending.tabId, pending.frameId, t("imageSaved"), "success", clip);
};

export const saveImageFromMenu = async (
  info: { srcUrl?: string; pageUrl?: string; frameId?: number },
  tab?: { id?: number; url?: string; title?: string },
) => {
  const tabId = typeof tab?.id === "number" ? tab.id : null;
  const frameId = typeof info.frameId === "number" ? info.frameId : null;
  const srcUrl = info.srcUrl ?? "";
  const pageUrl = tab?.url || info.pageUrl || "";
  const pageTitle = tab?.title || "";
  try {
    await ensureClipperReady();
    if (!srcUrl) throw new Error(t("imageUnreadable"));
    await showFeedback(tabId, frameId, t("savingImage"), "normal");
    const inlineImage = imageFromDataUrl(srcUrl);
    if (inlineImage && !("error" in inlineImage)) {
      const settings = await ensureClipperReady();
      const clip = await persistImage(settings, inlineImage, { srcUrl, pageUrl, pageTitle, alt: "" });
      await chrome.storage.session.remove(PENDING_IMAGE_SAVE_KEY);
      await showFeedback(tabId, frameId, t("imageSaved"), "success", clip);
      return;
    }
    if (inlineImage && "error" in inlineImage) throw new Error(imageFailureMessage(inlineImage.error));
    const urls = preferredImageUrls(srcUrl);
    let pageRead: PageImageRead | null = null;
    if (tabId) {
      try {
        pageRead = await readImageFromPage(tabId, frameId, urls, srcUrl);
      } catch {
        pageRead = null;
      }
    }
    if (pageRead?.ok) {
      const image = imageFromBase64(pageRead.base64, pageRead.mimeType, pageRead.byteSize);
      if ("error" in image) throw new Error(imageFailureMessage(image.error));
      const settings = await ensureClipperReady();
      const clip = await persistImage(settings, image, { srcUrl, pageUrl, pageTitle, alt: pageRead.alt });
      await chrome.storage.session.remove(PENDING_IMAGE_SAVE_KEY);
      await showFeedback(tabId, frameId, t("imageSaved"), "success", clip);
      return;
    }
    if (pageRead && !pageRead.ok && (pageRead.reason === "too-large" || pageRead.reason === "unsupported")) {
      throw new Error(imageFailureMessage(pageRead.reason));
    }
    if (await hasImagePermission(urls)) {
      await saveDownloadedImage({ urls, srcUrl, pageUrl, pageTitle, tabId, frameId }, "");
      return;
    }
    const originPattern = imageOriginPattern(srcUrl);
    const host = imageHostName(srcUrl);
    if (!originPattern || !host) throw new Error(t("imageUnreadable"));
    await openImagePermissionWindow({
      urls,
      srcUrl,
      pageUrl,
      pageTitle,
      tabId,
      frameId,
      originPattern,
      host,
    });
    await showFeedback(tabId, frameId, t("imagePermissionToast"), "normal");
  } catch (error) {
    await reportClipFailure(tabId, frameId, error, describeImageError);
  }
};
