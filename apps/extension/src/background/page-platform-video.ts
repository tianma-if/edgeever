import { clipMemoTitle } from "../clip-title";
import { edgeEverRequest, type ExtensionSettings, type SavedClip } from "../extension";
import { isFeishuDocument } from "../feishu-document-url";
import { githubRepoTarget } from "../github-repo";
import { t } from "../i18n";
import { jikeLoginPost } from "../jike-clip";
import { readJikeWebStateInPage } from "../jike-web-state";
import { pageImageRefs } from "../page-images";
import {
  clipDateTimeText,
  isPlatformClip,
  markdownText,
  markdownUrl,
  platformTarget,
  publishedTimeText,
  socialPlatform,
  type PlatformTarget,
} from "../platform-clip";
import {
  selectionNoteMarkdown,
  selectionNoteTitle,
  selectionTextMarkdown,
} from "../selection-clip";
import { bilibiliCaptureFromRead, bilibiliTargetFromUrl } from "../video/bilibili";
import { isBilibiliPageRead, readBilibiliVideoInPage } from "../video/read-bilibili-in-page";
import { isYouTubePageRead, readYouTubeVideoInPage } from "../video/read-youtube-in-page";
import type { OutlineAttempt, VideoNoteToast } from "../video/types";
import {
  persistVideoNote,
  postVideoOutline,
  videoOutlineRequestBody,
  type VideoNoteLabels,
} from "../video/video-note";
import { youtubeCaptureFromRead, youtubeTargetFromUrl } from "../video/youtube";
import { readWechatPictureStateInPage } from "../wechat-picture-state";
import { readXiaoyuzhouStateInPage } from "../xiaoyuzhou-clip";
import { zhihuTargetFromPageUrl } from "../zhihu-clip";
import { archiveClipImages, notifyClipImagesUpdated } from "./image-archive";
import {
  clipImageFeedback,
  describeCaptureError,
  describeSaveError,
  enqueueClip,
  ensureClipperReady,
  imageNoteClient,
  isCapturedPage,
  notebookForClip,
  pendingReads,
  reportClipFailure,
  savedClip,
  scriptTarget,
  showFeedback,
  toMarkdown,
  type CapturedPage,
  type ClipImageProgress,
  type CreatedClipMemo,
} from "./shared";
import { describeGithubError } from "./social-clips";

export const createMemo = async (
  settings: ExtensionSettings,
  page: CapturedPage,
  tabId: number | null,
  expectedUrl?: string,
  onImagesDone?: (images: ClipImageProgress, message: string, clip: SavedClip | undefined) => void | Promise<void>,
) => {
  const contentMarkdown = toMarkdown(page);
  const tags = page.platform ? ["web-clip", page.platform] : ["web-clip"];
  const notebookId = await notebookForClip(settings);
  if (expectedUrl && (tabId === null || (await chrome.tabs.get(tabId)).url !== expectedUrl)) {
    throw new Error(t("platformPageChanged"));
  }
  const created = await edgeEverRequest<{ memo?: CreatedClipMemo }>(settings, "/api/v1/memos", {
    method: "POST",
    body: JSON.stringify({
      notebookId,
      title: clipMemoTitle(page.title, page.url),
      contentMarkdown,
      tags,
    }),
  });
  const clip = savedClip(settings, created.memo?.id, notebookId, tags);
  const hasImages = pageImageRefs(contentMarkdown, page.url, Number.POSITIVE_INFINITY).length > 0;
  archiveClipImages(settings, created.memo, contentMarkdown, page.url, tabId, null, async (images) => {
    const message = clipImageFeedback(images);
    if (clip) await notifyClipImagesUpdated({ memoId: clip.memoId, message, ...images });
    if (images.total > 0) await onImagesDone?.(images, message, clip);
  });
  return { clip, message: hasImages ? t("savedImagesInBackground") : t("savedToEdgeEver") };
};

const platformReadErrors = {
  "not-target": "platformNotDetail",
  unreadable: "platformUnreadable",
  changed: "platformPageChanged",
  incomplete: "platformIncomplete",
} as const;

export const describePlatformError = (error: unknown) => {
  const message = error instanceof Error ? error.message : "";
  if (Object.values(platformReadErrors).some((key) => message === t(key))) return message;
  return describeGithubError(error);
};

const isJikeWebFeed = (url: string) => url.startsWith("https://web.okjike.com/") && !platformTarget(url);
const usesJikeWebState = (url: string) => isJikeWebFeed(url)
  || /^https:\/\/web\.okjike\.com\/u\/[^/]+\/post\/[a-f0-9]{24}\/?(?:[?#]|$)/.test(url);
const readJikeWebState = async (tabId: number, id?: string) => (await chrome.scripting.executeScript({
  target: { tabId, frameIds: [0] }, world: "MAIN", func: readJikeWebStateInPage, args: id ? [id] : [],
}))[0]?.result;

const readPlatformFromPage = async (
  tabId: number,
  target: PlatformTarget,
  selectionFirst: boolean,
  sourceUrl: string,
  selectionText?: string,
) => {
  const requestId = crypto.randomUUID();
  return new Promise<unknown>((resolve, reject) => {
    const timeout = setTimeout(() => {
      pendingReads.platform.delete(requestId);
      reject(new Error(t("captureTimeout")));
    }, 10_000);
    pendingReads.platform.set(requestId, {
      tabId,
      resolve: (result) => {
        clearTimeout(timeout);
        pendingReads.platform.delete(requestId);
        resolve(result);
      },
    });
    const inject = async () => {
      const xiaoyuzhouState = target.platform === "xiaoyuzhou"
        ? (await chrome.scripting.executeScript({ target: { tabId, frameIds: [0] }, world: "MAIN", func: readXiaoyuzhouStateInPage }))[0]?.result
        : undefined;
      const jikeState = target.platform === "jike" && usesJikeWebState(sourceUrl) ? await readJikeWebState(tabId, target.id) : undefined;
      const wechatPictureState = target.platform === "wechat"
        ? (await chrome.scripting.executeScript({ target: { tabId, frameIds: [0] }, world: "MAIN", func: readWechatPictureStateInPage }))[0]?.result
        : undefined;
      await chrome.scripting.executeScript({
        target: { tabId, frameIds: [0] },
        func: (payload: unknown) => {
          (globalThis as { __edgeeverPlatformClipPayload?: unknown }).__edgeeverPlatformClipPayload = payload;
        },
        args: [{ requestId, url: target.url, sourceUrl, selectionFirst, selectionText, xiaoyuzhouState, jikeState, wechatPictureState }],
      });
      await chrome.scripting.executeScript({ target: { tabId, frameIds: [0] }, files: ["assets/capture-platform.js"] });
    };
    void inject().catch((error: unknown) => {
      clearTimeout(timeout);
      pendingReads.platform.delete(requestId);
      reject(new Error(describeCaptureError(error)));
    });
  });
};

export const performPlatformSave = async (
  tabId: number,
  pageUrl: string,
  selectionFirst: boolean,
  selectedUrl = pageUrl,
  selectionText?: string,
  onImagesDone?: (images: ClipImageProgress, message: string, clip: SavedClip | undefined) => void | Promise<void>,
) => {
  const target = platformTarget(selectedUrl);
  if (!target) throw new Error(t("platformNotDetail"));
  const settings = await ensureClipperReady();
  const result = await readPlatformFromPage(tabId, target, selectionFirst, pageUrl, selectionText);
  if (!result || typeof result !== "object") throw new Error(t("platformUnreadable"));
  const record = result as { ok?: unknown; reason?: unknown; clip?: unknown; selection?: unknown };
  if (record.ok !== true) {
    const key = typeof record.reason === "string" && Object.hasOwn(platformReadErrors, record.reason)
      ? platformReadErrors[record.reason as keyof typeof platformReadErrors] : "platformUnreadable";
    throw new Error(t(key));
  }
  const clip = isPlatformClip(record.clip, target) ? record.clip : null;
  const selection = selectionFirst && isCapturedPage(record.selection) && record.selection.kind === "selection"
    && record.selection.url === target.url && record.selection.markdown.trim() ? record.selection : null;
  if (!clip && !selection) throw new Error(t("platformUnreadable"));
  const capturedAt = clipDateTimeText(new Date().toISOString());
  const contentMarkdown = clip ? [
    `# ${markdownText(clip.title)}`,
    clip.author ? `${t("platformAuthorLabel")}: ${[clip.author, clip.authorHeadline].filter(Boolean).map((value) => markdownText(value!)).join(" · ")}` : "",
    clip.publishedAt ? `${t("platformPublishedAtLabel")}: ${markdownText(publishedTimeText(clip.publishedAt, t("platformRelativeTimeLabel")))}` : "",
    `${t("sourceLabel")}: [${markdownText(clip.url)}](${markdownUrl(clip.url)})`,
    `${t("capturedAtLabel")}: ${capturedAt}`,
    "---", clip.markdown,
  ].filter(Boolean).join("\n\n") : toMarkdown(selection!);
  const notebookId = await notebookForClip(settings);
  if (target.platform === "jike" && usesJikeWebState(pageUrl) && clip) {
    const live = await readJikeWebState(tabId, target.id);
    if (live?.pageUrl !== pageUrl || live.post.id !== target.id) throw new Error(t("platformPageChanged"));
  }
  // Notebook lookup and capture can both outlive a navigation. Bind the save
  // to the detail page the user clicked, not the next active tab or episode.
  const current = await chrome.tabs.get(tabId);
  if (current.url !== pageUrl) throw new Error(t("platformPageChanged"));
  const created = await edgeEverRequest<{ memo?: CreatedClipMemo }>(settings, "/api/v1/memos", {
    method: "POST",
    body: JSON.stringify({ notebookId, title: clipMemoTitle(clip?.title || selection!.title, "", 120), contentMarkdown, tags: clip?.tags || ["web-clip"] }),
  });
  const saved = savedClip(settings, created.memo?.id, notebookId, clip?.tags);
  const finalMessage = (images: ClipImageProgress) => {
    const message = clipImageFeedback(images);
    return clip?.completeness === "no-shownotes" ? `${message} ${t("platformNoShowNotes")}` : message;
  };
  const hasImages = pageImageRefs(contentMarkdown, target.url, Number.POSITIVE_INFINITY).length > 0;
  archiveClipImages(settings, created.memo, contentMarkdown, target.url, tabId, 0, async (images) => {
    const message = finalMessage(images);
    if (saved) await notifyClipImagesUpdated({ memoId: saved.memoId, message, ...images });
    if (images.total > 0) await onImagesDone?.(images, message, saved);
  });
  const initial = hasImages ? t("savedImagesInBackground") : t("savedToEdgeEver");
  return { ok: true, clip: saved, message: clip?.completeness === "no-shownotes" ? `${initial} ${t("platformNoShowNotes")}` : initial };
};

export const savePlatformFromMenu = async (info: { pageUrl?: string; frameId?: number }, tab?: { id?: number; url?: string }) => {
  const tabId = typeof tab?.id === "number" ? tab.id : null;
  try {
    if (tabId === null || (info.frameId ?? 0) !== 0) throw new Error(t("platformNotDetail"));
    const pageUrl = info.pageUrl || tab?.url || "";
    let selectedUrl = pageUrl;
    if (socialPlatform(pageUrl)) {
      if (isJikeWebFeed(pageUrl)) {
        const state = await readJikeWebState(tabId);
        if (state?.pageUrl === pageUrl) selectedUrl = `https://m.okjike.com/originalPosts/${state.post.id}`;
      } else {
        const located = (await chrome.scripting.executeScript({
          target: { tabId, frameIds: [0] },
          func: () => document.querySelector("[data-edgeever-social-target]")?.getAttribute("data-edgeever-social-target") || "",
        }))[0]?.result;
        if (typeof located === "string" && platformTarget(located)?.platform === socialPlatform(pageUrl)) selectedUrl = located;
      }
      if (!platformTarget(selectedUrl)) {
        await chrome.scripting.executeScript({ target: { tabId, frameIds: [0] }, files: ["assets/social-target.js"] });
        throw new Error(t(socialPlatform(pageUrl) === "douban" ? "doubanSelectComment" : "socialSelectPost"));
      }
    }
    await showFeedback(tabId, 0, t("savingPlatformClip"), "normal");
    let showImmediate!: () => void;
    const immediateReady = new Promise<void>((resolve) => { showImmediate = resolve; });
    try {
      const result = await enqueueClip(() => performPlatformSave(tabId, pageUrl, false, selectedUrl, undefined, async (_images, message, clip) => {
        await immediateReady;
        await showFeedback(tabId, 0, message, "success", clip);
      }));
      await showFeedback(tabId, 0, result.message, "success", result.clip);
    } finally {
      showImmediate();
    }
  } catch (error) {
    await reportClipFailure(tabId, 0, error, describePlatformError);
  }
};

export const readCapturedPage = async (
  tabId: number,
  frameId: number | null,
  mode: "page" | "selection",
  selectionText?: string,
  pageUrl = "",
) => {
  const requestId = crypto.randomUUID();
  const result = await new Promise<unknown>((resolve, reject) => {
    const timeout = setTimeout(() => {
      if (pendingReads.capture?.requestId === requestId) pendingReads.capture = null;
      reject(new Error(t("captureTimeout")));
    }, isFeishuDocument(pageUrl) ? 60_000 : 15_000);
    pendingReads.capture = {
      requestId,
      resolve: (page) => {
        clearTimeout(timeout);
        resolve(page);
      },
    };
    const target = scriptTarget(tabId, frameId);
    const inject = async () => {
      await chrome.scripting.executeScript({
        target,
        func: (value: unknown) => {
          (globalThis as { __edgeeverPageClipPayload?: unknown }).__edgeeverPageClipPayload = value;
        },
        args: [{ mode, requestId, selectionText }],
      });
      await chrome.scripting.executeScript({
        target,
        files: ["assets/capture.js"],
      });
    };
    void inject().catch((error: unknown) => {
      clearTimeout(timeout);
      if (pendingReads.capture?.requestId === requestId) pendingReads.capture = null;
      reject(new Error(describeCaptureError(error)));
    });
  });
  if (result && typeof result === "object" && "error" in result && result.error === "unreadable") throw new Error(t("platformUnreadable"));
  if (result && typeof result === "object" && "error" in result && result.error === "restricted") throw new Error(t("pageCaptureRestrictedHint"));
  if (!isCapturedPage(result)) throw new Error(t("captureScriptFailed", t("captureUnknownError")));
  return result;
};

export const describeSelectionError = (error: unknown) => {
  const message = error instanceof Error ? error.message : "";
  if (
    message === t("selectionEmpty")
    || message === t("captureTimeout")
    || message === t("pageAccessDenied")
  ) {
    return message;
  }
  const captureScriptPrefix = t("captureScriptFailed", "\u0000").split("\u0000")[0] ?? "";
  if (captureScriptPrefix && message.startsWith(captureScriptPrefix)) return message;
  return describeSaveError(error);
};

export const saveSelectionFromMenu = async (
  info: { pageUrl?: string; frameUrl?: string; frameId?: number; selectionText?: string },
  tab?: { id?: number; url?: string; title?: string },
) => {
  const tabId = typeof tab?.id === "number" ? tab.id : null;
  const frameId = typeof info.frameId === "number" ? info.frameId : null;
  const pageUrl = tab?.url || info.pageUrl || "";
  const frameUrl = frameId && frameId > 0 ? info.frameUrl : pageUrl;
  const pageTitle = tab?.title || "";
  const browserSelection = (info.selectionText || "").replace(/\u00a0/g, " ").trim();
  try {
    const settings = await ensureClipperReady();
    if (!tabId) throw new Error(t("selectionEmpty"));
    const checkPage = async () => {
      if (pageUrl && (await chrome.tabs.get(tabId)).url !== pageUrl) throw new Error(t("platformPageChanged"));
    };
    await checkPage();
    await showFeedback(tabId, frameId, t("savingSelection"), "normal");

    let captured: CapturedPage | null = null;
    try {
      captured = await readCapturedPage(tabId, frameId, "selection", browserSelection || undefined);
    } catch (error) {
      if (!browserSelection) throw error;
    }
    await checkPage();
    if (captured && frameUrl && captured.url !== frameUrl) throw new Error(t("platformPageChanged"));
    const fromSelection = captured?.kind === "selection"
      && (!browserSelection || captured.plainText?.replace(/\u00a0/g, " ").trim() === browserSelection) ? captured : null;
    const markdown = fromSelection?.markdown.trim() || selectionTextMarkdown(browserSelection);
    const plain = fromSelection?.plainText?.trim() || browserSelection || markdown;
    if (!markdown.trim()) throw new Error(t("selectionEmpty"));
    const sourceUrl = fromSelection?.url || frameUrl || pageUrl;
    const contentMarkdown = selectionNoteMarkdown({
      markdown,
      pageUrl: sourceUrl,
      capturedAt: clipDateTimeText(new Date().toISOString()),
      sourceLabel: t("sourceLabel"),
      capturedAtLabel: t("capturedAtLabel"),
    });
    const notebookId = await notebookForClip(settings);
    await checkPage();
    const created = await edgeEverRequest<{ memo?: CreatedClipMemo }>(settings, "/api/v1/memos", {
      method: "POST",
      body: JSON.stringify({
        notebookId,
        title: selectionNoteTitle(plain, pageTitle, t("selectionNoteFallbackTitle")),
        contentMarkdown,
        tags: ["web-clip"],
      }),
    });
    const saved = savedClip(settings, created.memo?.id, notebookId);
    const hasImages = pageImageRefs(contentMarkdown, sourceUrl, Number.POSITIVE_INFINITY).length > 0;
    await showFeedback(tabId, frameId, hasImages ? t("savedImagesInBackground") : t("selectionSaved"), "success", saved);
    archiveClipImages(settings, created.memo, contentMarkdown, sourceUrl, tabId, frameId, async (images) => {
      const message = images.total ? clipImageFeedback(images) : t("selectionSaved");
      if (saved) await notifyClipImagesUpdated({ memoId: saved.memoId, message, ...images });
      if (images.total > 0) await showFeedback(tabId, frameId, message, "success", saved);
    });
  } catch (error) {
    await reportClipFailure(tabId, frameId, error, describeSelectionError);
  }
};

const videoLabels = (): VideoNoteLabels => ({
  source: t("videoSourceLabel"),
  platform: t("videoPlatformLabel"),
  captions: t("videoCaptionsLabel"),
  capturedAt: t("videoCapturedAtLabel"),
  summary: t("videoSummaryHeading"),
  outline: t("videoOutlineHeading"),
  takeaways: t("videoTakeawaysHeading"),
  transcript: t("videoTranscriptHeading"),
  coverAlt: t("videoCoverAlt"),
  youtube: t("videoPlatformYouTube"),
  bilibili: t("videoPlatformBilibili"),
  captionsAuto: t("videoCaptionsAuto"),
  captionsCreator: t("videoCaptionsCreator"),
  noCaptions: t("videoNoCaptions"),
  fallbackTitle: t("videoNoteFallbackTitle"),
});

const videoToastMessage = (toast: VideoNoteToast) => {
  switch (toast) {
    case "saved": return t("videoNoteSaved");
    case "transcript": return t("videoTranscriptSaved");
    case "transcript-scope": return t("videoTranscriptNeedScope");
    case "transcript-model": return t("videoTranscriptNeedModel");
    case "transcript-too-long": return t("videoTranscriptTooLong");
    case "info": return t("videoInfoSaved");
    case "unsupported": return t("videoPageUnsupported");
    default: return t("videoNotRead");
  }
};

const capturedOnDate = () => {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
};

const readVideoCapture = async (tabId: number, frameId: number | null, pageUrl: string) => {
  const uiLanguage = typeof chrome.i18n.getUILanguage === "function" ? chrome.i18n.getUILanguage() : "en";
  try {
    if (youtubeTargetFromUrl(pageUrl)) {
      const [injected] = await chrome.scripting.executeScript({
        target: scriptTarget(tabId, frameId),
        world: "MAIN",
        func: readYouTubeVideoInPage,
        args: [uiLanguage],
      });
      const read = injected?.result;
      if (!isYouTubePageRead(read)) return { ok: false as const, reason: "not-found" as const };
      if (!read.ok) return read;
      return youtubeCaptureFromRead(pageUrl, read);
    }
    if (bilibiliTargetFromUrl(pageUrl)) {
      const [injected] = await chrome.scripting.executeScript({
        target: scriptTarget(tabId, frameId),
        world: "MAIN",
        func: readBilibiliVideoInPage,
        args: [uiLanguage],
      });
      const read = injected?.result;
      if (!isBilibiliPageRead(read)) return { ok: false as const, reason: "not-found" as const };
      if (!read.ok) return read;
      return bilibiliCaptureFromRead(pageUrl, read);
    }
  } catch {
    return { ok: false as const, reason: "not-found" as const };
  }
  return { ok: false as const, reason: "unsupported" as const };
};

export const performVideoSave = async (
  settings: ExtensionSettings,
  tabId: number,
  frameId: number | null,
  pageUrl: string,
) => {
  const read = await readVideoCapture(tabId, frameId, pageUrl);
  if (!read.ok) return { created: false, message: videoToastMessage(read.reason) };
  let attempt: OutlineAttempt | null = null;
  if (read.capture.cues.length > 0) {
    attempt = await postVideoOutline(settings, videoOutlineRequestBody(read.capture));
  }
  const notebookId = await notebookForClip(settings);
  const saved = await persistVideoNote({
    notebookId,
    capture: read.capture,
    labels: videoLabels(),
    capturedOn: capturedOnDate(),
    attempt,
    createMemo: (body) => edgeEverRequest(settings, "/api/v1/memos", {
      method: "POST",
      body: JSON.stringify(body),
    }),
    createWithImage: (body) => imageNoteClient(settings).createWithImage(body),
  });
  return { created: true, message: videoToastMessage(saved.toast), clip: savedClip(settings, saved.memoId, notebookId) };
};

export const saveVideoFromMenu = async (
  info: { pageUrl?: string; frameId?: number },
  tab?: { id?: number; url?: string },
) => {
  const tabId = typeof tab?.id === "number" ? tab.id : null;
  const frameId = typeof info.frameId === "number" ? info.frameId : null;
  const pageUrl = tab?.url || info.pageUrl || "";
  try {
    const settings = await ensureClipperReady();
    if (!tabId) throw new Error(t("videoNotRead"));
    await showFeedback(tabId, frameId, t("savingVideoNote"), "normal");
    const result = await performVideoSave(settings, tabId, frameId, pageUrl);
    await showFeedback(tabId, frameId, result.message, result.created ? "success" : "error", result.clip);
  } catch (error) {
    await reportClipFailure(tabId, frameId, error, (failure) =>
      failure instanceof Error && failure.message === t("videoNotRead")
        ? failure.message
        : describeSaveError(failure));
  }
};

export const currentPageCaptureRoute = (pageUrl: string) => {
  if (jikeLoginPost(pageUrl)) return { kind: "login-required", platform: t("platformJike"), access: "login-required" };
  const platform = platformTarget(pageUrl);
  if (platform) {
    return {
      kind: "platform",
      platform: ({
        "hacker-news": "Hacker News",
        v2ex: "V2EX",
        xiaoyuzhou: t("platformXiaoyuzhou"),
        boss: t("platformBoss"),
        xueqiu: t("platformXueqiu"),
        wechat: t("platformWechat"),
        jike: t("platformJike"),
        sspai: t("platformSspai"),
        juejin: t("platformJuejin"),
        douban: t("platformDouban"),
        facebook: "Facebook",
        instagram: "Instagram",
        linkedin: "LinkedIn",
        threads: "Threads",
        bluesky: "Bluesky",
        "substack-note": "Substack",
      })[platform.platform],
    };
  }
  if (socialPlatform(pageUrl)) return { kind: "social-feed" };
  if (youtubeTargetFromUrl(pageUrl)) return { kind: "video", platform: "YouTube" };
  if (bilibiliTargetFromUrl(pageUrl)) return { kind: "video", platform: "Bilibili" };
  if (githubRepoTarget(pageUrl)) return { kind: "github", platform: "GitHub" };
  if (zhihuTargetFromPageUrl(pageUrl)) return { kind: "zhihu", platform: t("platformZhihu") };
  return { kind: /^https?:\/\//i.test(pageUrl) ? "page" : "unavailable" };
};
