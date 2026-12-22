import { clipMemoTitle } from "../clip-title";
import { pageImageRefs } from "../page-images";
import { edgeEverRequest, type ExtensionSettings } from "../extension";
import {
  githubRepoFactsFromSource,
  githubRepoTarget,
  type GithubRepoPageSource,
} from "../github-repo";
import { t } from "../i18n";
import { clipDateTimeText, markdownText, markdownUrl } from "../platform-clip";
import {
  redditPostFromApi,
  redditPostFromDom,
  saveCapturedRedditPost,
} from "../reddit-clip";
import {
  canonicalStatusUrl,
  isCapturedTweet,
  saveCapturedTweetNote,
  statusIdFromPageUrl,
  tweetNoteTitle,
  tweetAuthorLine,
} from "../tweet-clip";
import {
  isXhsPageRead,
  noteIdFromPageUrl,
  readXhsStateInPage,
  resolveXhsNote,
  saveCapturedXhsNote,
  xhsNoteTitle,
} from "../xhs-clip";
import {
  fetchZhihuItemInPage,
  isZhihuApiRead,
  isZhihuLocate,
  resolveZhihuNote,
  saveCapturedZhihuNote,
  zhihuBodyFromHtml,
  zhihuNoteTitle,
  zhihuTimeIso,
  type ZhihuLocateSuccess,
} from "../zhihu-clip";
import { archiveClipImages, notifyClipImagesUpdated, readTweetImage } from "./image-archive";
import {
  type CreatedClipMemo,
  clipImageFeedback,
  createGithubRepoMemo,
  describeCaptureError,
  describeImageError,
  describeSaveError,
  ensureClipperReady,
  hasTweetSitePermission,
  imageNoteClient,
  notebookForClip,
  openTweetPermissionWindow,
  openXhsPermissionWindow,
  openZhihuPermissionWindow,
  pendingReads,
  reportClipFailure,
  savedClip,
  scriptTarget,
  showFeedback,
} from "./shared";

const injectTweetReader = async (tabId: number, frameId: number | null, payload: unknown) => {
  const target = scriptTarget(tabId, frameId);
  await chrome.scripting.executeScript({
    target,
    func: (value: unknown) => {
      (globalThis as { __edgeeverTweetClipPayload?: unknown }).__edgeeverTweetClipPayload = value;
    },
    args: [payload],
  });
  await chrome.scripting.executeScript({
    target,
    files: ["assets/capture-tweet.js"],
  });
};

export const injectTweetTarget = async (tabId: number) => {
  await chrome.scripting.executeScript({
    target: { tabId },
    files: ["assets/tweet-target.js"],
  });
};

const readTweetFromPage = async (tabId: number, frameId: number | null, statusId: string) => {
  const requestId = crypto.randomUUID();
  const result = await new Promise<unknown>((resolve, reject) => {
    const timeout = setTimeout(() => {
      pendingReads.tweet.delete(requestId);
      reject(new Error("timeout"));
    }, 10_000);
    pendingReads.tweet.set(requestId, (value) => {
      clearTimeout(timeout);
      resolve(value);
    });
    void injectTweetReader(tabId, frameId, { requestId, statusId }).catch((error: unknown) => {
      clearTimeout(timeout);
      pendingReads.tweet.delete(requestId);
      reject(error);
    });
  });
  return isCapturedTweet(result) ? result : { ok: false as const, reason: "not-found" as const };
};

const describeTweetError = (error: unknown) => {
  const message = error instanceof Error ? error.message : "";
  if (message === t("tweetNotFound") || message === t("platformUnreadable")) return message;
  return describeImageError(error);
};

export const saveTweetFromMenu = async (
  info: { pageUrl?: string; frameId?: number },
  tab?: { id?: number; url?: string },
) => {
  const tabId = typeof tab?.id === "number" ? tab.id : null;
  const frameId = typeof info.frameId === "number" ? info.frameId : null;
  const pageUrl = tab?.url || info.pageUrl || "";
  try {
    const settings = await ensureClipperReady();
    if (!tabId) throw new Error(t("tweetNotFound"));
    const statusId = statusIdFromPageUrl(pageUrl);
    if (!statusId && !await hasTweetSitePermission(pageUrl)) {
      await openTweetPermissionWindow(tabId);
      await showFeedback(tabId, frameId, t("tweetPermissionToast"), "normal");
      return;
    }

    await showFeedback(tabId, frameId, t("savingTweet"), "normal");
    const tweet = await readTweetFromPage(tabId, frameId, statusId);
    if (!tweet.ok && tweet.reason === "needs-listener") {
      await injectTweetTarget(tabId);
      await showFeedback(tabId, frameId, t("tweetRightClickAgain"), "normal");
      return;
    }
    if (!tweet.ok) throw new Error(t(tweet.reason === "article-unreadable" ? "platformUnreadable" : "tweetNotFound"));
    if (tweet.articleTitle) {
      const notebookId = await notebookForClip(settings);
      const contentMarkdown = [
        markdownText(tweetAuthorLine(tweet.displayName, tweet.handle)),
        tweet.datetime ? `${t("tweetTimeLabel")}: ${markdownText(clipDateTimeText(tweet.datetime))}` : "",
        `${t("sourceLabel")}: [${markdownText(tweet.statusUrl)}](${markdownUrl(tweet.statusUrl)})`,
        `${t("capturedAtLabel")}: ${clipDateTimeText(new Date().toISOString())}`,
        "---", tweet.text,
      ].filter(Boolean).join("\n\n");
      const created = await edgeEverRequest<{ memo: CreatedClipMemo }>(settings, "/api/v1/memos", {
        method: "POST",
        body: JSON.stringify({ notebookId, title: clipMemoTitle(tweet.articleTitle), contentMarkdown, tags: ["web-clip"] }),
      });
      const saved = savedClip(settings, created.memo.id, notebookId);
      const hasImages = pageImageRefs(contentMarkdown, pageUrl).length > 0;
      await showFeedback(tabId, frameId, hasImages ? t("savedImagesInBackground") : t("tweetSaved"), "success", saved);
      if (hasImages) archiveClipImages(settings, created.memo, contentMarkdown, pageUrl, tabId, frameId, async images => {
        const message = clipImageFeedback(images);
        if (saved) await notifyClipImagesUpdated({ memoId: saved.memoId, message, ...images });
        await showFeedback(tabId, frameId, message, "success", saved);
      });
      return;
    }

    const images = [];
    for (const image of tweet.images) {
      const stored = await readTweetImage(tabId, frameId, image.url, image.alt);
      if (stored) images.push({ ...stored, quoted: image.quoted });
    }
    const notebookId = await notebookForClip(settings);
    const { memoId } = await saveCapturedTweetNote(imageNoteClient(settings), {
      notebookId,
      title: tweetNoteTitle({ ...tweet, fallback: t("tweetNoteFallbackTitle") }),
      displayName: tweet.displayName,
      handle: tweet.handle,
      text: tweet.text,
      quotedDisplayName: tweet.quotedDisplayName,
      quotedHandle: tweet.quotedHandle,
      quotedText: tweet.quotedText,
      datetime: tweet.datetime,
      statusUrl: tweet.statusUrl || canonicalStatusUrl(pageUrl) || pageUrl,
      images,
      capturedAt: clipDateTimeText(new Date().toISOString()),
      sourceLabel: t("sourceLabel"),
      capturedAtLabel: t("capturedAtLabel"),
      timeLabel: t("tweetTimeLabel"),
      altFallback: t("imageAltFallback"),
    });
    await showFeedback(tabId, frameId, t("tweetSaved"), "success", savedClip(settings, memoId, notebookId));
  } catch (error) {
    await reportClipFailure(tabId, frameId, error, describeTweetError);
  }
};

const injectXhsReader = async (tabId: number, frameId: number | null, payload: unknown) => {
  const target = scriptTarget(tabId, frameId);
  await chrome.scripting.executeScript({
    target,
    func: (value: unknown) => {
      (globalThis as { __edgeeverXhsClipPayload?: unknown }).__edgeeverXhsClipPayload = value;
    },
    args: [payload],
  });
  await chrome.scripting.executeScript({
    target,
    files: ["assets/capture-xhs.js"],
  });
};

export const injectXhsTarget = async (tabId: number) => {
  await chrome.scripting.executeScript({
    target: { tabId },
    files: ["assets/xhs-target.js"],
  });
};

const readXhsStateFromPage = async (tabId: number, frameId: number | null) => {
  try {
    const [injected] = await chrome.scripting.executeScript({
      target: scriptTarget(tabId, frameId),
      world: "MAIN",
      func: readXhsStateInPage,
    });
    return isXhsPageRead(injected?.result) && injected.result.ok ? injected.result : null;
  } catch {
    // Older pages can block the main world. The DOM reader below still runs.
    return null;
  }
};

const readXhsFromPage = async (tabId: number, frameId: number | null) => {
  const requestId = crypto.randomUUID();
  const result = await new Promise<unknown>((resolve, reject) => {
    const timeout = setTimeout(() => {
      pendingReads.xhs.delete(requestId);
      reject(new Error("timeout"));
    }, 10_000);
    pendingReads.xhs.set(requestId, (value) => {
      clearTimeout(timeout);
      resolve(value);
    });
    void injectXhsReader(tabId, frameId, { requestId }).catch((error: unknown) => {
      clearTimeout(timeout);
      pendingReads.xhs.delete(requestId);
      reject(error);
    });
  });
  return isXhsPageRead(result) ? result : { ok: false as const, reason: "not-found" as const };
};

const describeXhsError = (error: unknown) => {
  const message = error instanceof Error ? error.message : "";
  if (message === t("xhsNotFound") || message === t("xhsNeedsOpen")) return message;
  return describeImageError(error);
};

export const saveXhsFromMenu = async (
  info: { pageUrl?: string; frameId?: number },
  tab?: { id?: number; url?: string },
) => {
  const tabId = typeof tab?.id === "number" ? tab.id : null;
  const frameId = typeof info.frameId === "number" ? info.frameId : null;
  const pageUrl = tab?.url || info.pageUrl || "";
  try {
    const settings = await ensureClipperReady();
    if (!tabId) throw new Error(t("xhsNotFound"));
    const noteId = noteIdFromPageUrl(pageUrl);
    if (!noteId && !await hasTweetSitePermission(pageUrl)) {
      await openXhsPermissionWindow(tabId);
      await showFeedback(tabId, frameId, t("xhsPermissionToast"), "normal");
      return;
    }

    await showFeedback(tabId, frameId, t("savingXhs"), "normal");
    const page = await readXhsStateFromPage(tabId, frameId) ?? await readXhsFromPage(tabId, frameId);
    if (!page.ok && page.reason === "needs-listener") {
      await injectXhsTarget(tabId);
      await showFeedback(tabId, frameId, t("xhsRightClickAgain"), "normal");
      return;
    }
    if (!page.ok && page.reason === "needs-open") throw new Error(t("xhsNeedsOpen"));
    if (!page.ok) throw new Error(t("xhsNotFound"));
    const note = resolveXhsNote(page, pageUrl);
    if (!note) throw new Error(t("xhsNotFound"));

    const images = [];
    const alt = note.title || t("imageAltFallback");
    for (const url of note.imageUrls) {
      const stored = await readTweetImage(tabId, frameId, url, alt);
      if (stored) images.push(stored);
    }
    const notebookId = await notebookForClip(settings);
    const { memoId } = await saveCapturedXhsNote(imageNoteClient(settings), {
      notebookId,
      title: xhsNoteTitle({ ...note, fallback: t("xhsNoteFallbackTitle") }),
      nickname: note.nickname,
      noteTitle: note.title,
      body: note.body,
      datetime: note.datetime,
      location: note.location,
      noteUrl: note.noteUrl,
      images,
      capturedAt: clipDateTimeText(new Date().toISOString()),
      sourceLabel: t("sourceLabel"),
      capturedAtLabel: t("capturedAtLabel"),
      timeLabel: t("tweetTimeLabel"),
      locationLabel: t("xhsLocationLabel"),
      altFallback: t("imageAltFallback"),
    });
    await showFeedback(tabId, frameId, t("xhsSaved"), "success", savedClip(settings, memoId, notebookId));
  } catch (error) {
    await reportClipFailure(tabId, frameId, error, describeXhsError);
  }
};

const injectZhihuReader = async (tabId: number, frameId: number | null, payload: unknown) => {
  const target = scriptTarget(tabId, frameId);
  await chrome.scripting.executeScript({
    target,
    func: (value: unknown) => {
      (globalThis as { __edgeeverZhihuClipPayload?: unknown }).__edgeeverZhihuClipPayload = value;
    },
    args: [payload],
  });
  await chrome.scripting.executeScript({
    target,
    files: ["assets/capture-zhihu.js"],
  });
};

export const injectZhihuTarget = async (tabId: number) => {
  await chrome.scripting.executeScript({
    target: { tabId },
    files: ["assets/zhihu-target.js"],
  });
};

export const readZhihuLocate = async (tabId: number, frameId: number | null) => {
  const requestId = crypto.randomUUID();
  const result = await new Promise<unknown>((resolve, reject) => {
    const timeout = setTimeout(() => {
      pendingReads.zhihu.delete(requestId);
      reject(new Error("timeout"));
    }, 10_000);
    pendingReads.zhihu.set(requestId, (value) => {
      clearTimeout(timeout);
      resolve(value);
    });
    void injectZhihuReader(tabId, frameId, { requestId }).catch((error: unknown) => {
      clearTimeout(timeout);
      pendingReads.zhihu.delete(requestId);
      reject(error);
    });
  });
  return isZhihuLocate(result) ? result : { ok: false as const, reason: "not-found" as const };
};

const readZhihuApi = async (tabId: number, frameId: number | null, located: ZhihuLocateSuccess) => {
  try {
    const [injected] = await chrome.scripting.executeScript({
      target: scriptTarget(tabId, frameId),
      world: "MAIN",
      func: fetchZhihuItemInPage,
      args: [{ kind: located.kind, id: located.id }],
    });
    return isZhihuApiRead(injected?.result) ? injected.result : null;
  } catch {
    return null;
  }
};

const describeZhihuError = (error: unknown) => {
  const message = error instanceof Error ? error.message : "";
  if (message === t("zhihuNotFound") || message === t("zhihuUnreadable")) return message;
  return describeImageError(error);
};

export const saveLocatedZhihu = async (
  settings: ExtensionSettings,
  tabId: number,
  frameId: number | null,
  located: ZhihuLocateSuccess,
) => {
  const api = await readZhihuApi(tabId, frameId, located);
  const note = resolveZhihuNote(located, api);
  if (!note) throw new Error(t("zhihuUnreadable"));
  const body = zhihuBodyFromHtml(note.html, t("imageAltFallback"));
  if (!body.markdown && body.images.length === 0) throw new Error(t("zhihuUnreadable"));
  const images = [];
  for (const image of body.images) {
    const stored = await readTweetImage(tabId, frameId, image.url, image.alt || note.title || t("imageAltFallback"));
    if (stored) images.push({ ...stored, sourceUrl: image.url });
  }
  const notebookId = await notebookForClip(settings);
  const { memoId } = await saveCapturedZhihuNote(imageNoteClient(settings), {
    kind: note.kind,
    notebookId,
    title: zhihuNoteTitle({
      title: note.title,
      author: note.author,
      body: body.markdown,
      fallback: t("zhihuNoteFallbackTitle"),
    }),
    author: note.author,
    noteTitle: note.title,
    body: body.markdown,
    noteUrl: note.noteUrl,
    datetime: zhihuTimeIso(note.timeSeconds),
    images,
    capturedAt: clipDateTimeText(new Date().toISOString()),
    sourceLabel: t("sourceLabel"),
    capturedAtLabel: t("capturedAtLabel"),
    timeLabel: t("tweetTimeLabel"),
    questionLabel: t("zhihuQuestionLabel"),
    articleLabel: t("zhihuArticleLabel"),
    authorLabel: t("zhihuAuthorLabel"),
    answerLabel: t("zhihuAnswerLabel"),
    articleBodyLabel: t("zhihuArticleBodyLabel"),
  });
  return savedClip(settings, memoId, notebookId);
};

export const saveZhihuFromMenu = async (
  info: { pageUrl?: string; frameId?: number },
  tab?: { id?: number; url?: string },
) => {
  const tabId = typeof tab?.id === "number" ? tab.id : null;
  const frameId = typeof info.frameId === "number" ? info.frameId : null;
  try {
    const settings = await ensureClipperReady();
    if (!tabId) throw new Error(t("zhihuNotFound"));
    let located: Awaited<ReturnType<typeof readZhihuLocate>>;
    try {
      located = await readZhihuLocate(tabId, frameId);
    } catch (error) {
      const raw = error instanceof Error ? error.message : String(error);
      if (/cannot access|missing host permission|permission/i.test(raw)) {
        await openZhihuPermissionWindow(tabId);
        await showFeedback(tabId, frameId, t("zhihuPermissionToast"), "normal");
        return;
      }
      throw error;
    }
    if (!located.ok && located.reason === "needs-listener") {
      try {
        await injectZhihuTarget(tabId);
        await showFeedback(tabId, frameId, t("zhihuRightClickAgain"), "normal");
      } catch {
        await openZhihuPermissionWindow(tabId);
        await showFeedback(tabId, frameId, t("zhihuPermissionToast"), "normal");
      }
      return;
    }
    if (!located.ok) throw new Error(t("zhihuNotFound"));
    await showFeedback(tabId, frameId, t("savingZhihu"), "normal");
    const clip = await saveLocatedZhihu(settings, tabId, frameId, located);
    await showFeedback(tabId, frameId, t("zhihuSaved"), "success", clip);
  } catch (error) {
    await reportClipFailure(tabId, frameId, error, describeZhihuError);
  }
};

const readRedditFromPage = async (tabId: number, frameId: number | null, pageUrl: string) => {
  const requestId = crypto.randomUUID();
  const result = await new Promise<unknown>((resolve, reject) => {
    const timeout = setTimeout(() => {
      pendingReads.reddit.delete(requestId);
      reject(new Error(t("captureTimeout")));
    }, 12_000);
    pendingReads.reddit.set(requestId, (value) => {
      clearTimeout(timeout);
      resolve(value);
    });
    const target = scriptTarget(tabId, frameId);
    const inject = async () => {
      await chrome.scripting.executeScript({
        target,
        func: (value: unknown) => {
          (globalThis as { __edgeeverRedditClipPayload?: unknown }).__edgeeverRedditClipPayload = value;
        },
        args: [{ requestId, pageUrl }],
      });
      await chrome.scripting.executeScript({ target, files: ["assets/capture-reddit.js"] });
    };
    void inject().catch((error: unknown) => {
      clearTimeout(timeout);
      pendingReads.reddit.delete(requestId);
      reject(new Error(describeCaptureError(error)));
    });
  });
  return result && typeof result === "object" ? result as Record<string, unknown> : {};
};

export const saveRedditFromMenu = async (
  info: { pageUrl?: string; linkUrl?: string; frameId?: number },
  tab?: { id?: number; url?: string },
) => {
  const tabId = typeof tab?.id === "number" ? tab.id : null;
  const frameId = typeof info.frameId === "number" ? info.frameId : null;
  try {
    const settings = await ensureClipperReady();
    if (!tabId) throw new Error(t("redditNotFound"));
    const result = await readRedditFromPage(tabId, frameId, info.linkUrl || tab?.url || info.pageUrl || "");
    if (result.ok === false && result.reason === "needs-listener") {
      await chrome.scripting.executeScript({ target: { tabId }, files: ["assets/reddit-target.js"] });
      await showFeedback(tabId, frameId, t("redditRightClickAgain"), "normal");
      return;
    }
    const id = typeof result.id === "string" ? result.id : "";
    const post = redditPostFromApi(result.api, id) ?? redditPostFromDom(result.dom, id);
    if (!post) throw new Error(t("redditNotFound"));
    await showFeedback(tabId, frameId, t("savingReddit"), "normal");
    const images = [];
    for (const image of post.images) {
      const stored = await readTweetImage(tabId, frameId, image.url, image.alt || post.title);
      if (stored) images.push({ ...stored, url: image.url });
    }
    const notebookId = await notebookForClip(settings);
    const { memoId } = await saveCapturedRedditPost(imageNoteClient(settings), post, {
      notebookId,
      sourceLabel: t("sourceLabel"),
      capturedAtLabel: t("capturedAtLabel"),
      timeLabel: t("tweetTimeLabel"),
      authorLabel: t("redditAuthorLabel"),
      communityLabel: t("redditCommunityLabel"),
      linkLabel: t("redditLinkLabel"),
      capturedAt: clipDateTimeText(new Date().toISOString()),
      images,
    });
    await showFeedback(tabId, frameId, t("redditSaved"), "success", savedClip(settings, memoId, notebookId));
  } catch (error) {
    await reportClipFailure(tabId, frameId, error, (failure) => {
      if (failure instanceof Error && failure.message === t("redditNotFound")) return failure.message;
      if (failure instanceof Error && failure.message === "no-notebook") return t("noAvailableNotebooks");
      return describeImageError(failure);
    });
  }
};

const isGithubRepoSource = (value: unknown): value is GithubRepoPageSource => {
  if (!value || typeof value !== "object") return false;
  const record = value as Partial<GithubRepoPageSource>;
  const strings = (items: unknown): items is string[] =>
    Array.isArray(items) && items.every((item) => typeof item === "string");
  return typeof record.pageUrl === "string"
    && (record.repositoryNwo === undefined || typeof record.repositoryNwo === "string")
    && typeof record.openGraphDescription === "string"
    && strings(record.embeddedJsonChunks)
    && typeof record.aboutText === "string"
    && typeof record.homepage === "string"
    && strings(record.topics)
    && typeof record.license === "string"
    && typeof record.language === "string"
    && strings(record.readmeParagraphs);
};

export const readGithubRepoFromPage = async (tabId: number, frameId: number | null) => {
  const requestId = crypto.randomUUID();
  const result = await new Promise<unknown>((resolve, reject) => {
    const timeout = setTimeout(() => {
      pendingReads.github.delete(requestId);
      reject(new Error(t("captureTimeout")));
    }, 10_000);
    pendingReads.github.set(requestId, (value) => {
      clearTimeout(timeout);
      resolve(value);
    });
    const target = scriptTarget(tabId, frameId);
    const inject = async () => {
      await chrome.scripting.executeScript({
        target,
        func: (value: unknown) => {
          (globalThis as { __edgeeverGithubClipPayload?: unknown }).__edgeeverGithubClipPayload = value;
        },
        args: [{ requestId }],
      });
      await chrome.scripting.executeScript({
        target,
        files: ["assets/capture-github.js"],
      });
    };
    void inject().catch((error: unknown) => {
      clearTimeout(timeout);
      pendingReads.github.delete(requestId);
      reject(new Error(describeCaptureError(error)));
    });
  });
  if (!result || typeof result !== "object") return null;
  const source = (result as { source?: unknown }).source;
  if (!isGithubRepoSource(source)) return null;
  return githubRepoFactsFromSource(source);
};

export const describeGithubError = (error: unknown) => {
  const message = error instanceof Error ? error.message : "";
  if (
    message === t("githubRepoNotPage")
    || message === t("githubRepoUnreadable")
    || message === t("captureTimeout")
    || message === t("pageAccessDenied")
  ) {
    return message;
  }
  const captureScriptPrefix = t("captureScriptFailed", "\u0000").split("\u0000")[0] ?? "";
  if (captureScriptPrefix && message.startsWith(captureScriptPrefix)) return message;
  return describeSaveError(error);
};

export const saveGithubRepoFromMenu = async (
  info: { pageUrl?: string; frameId?: number },
  tab?: { id?: number; url?: string },
) => {
  const tabId = typeof tab?.id === "number" ? tab.id : null;
  const frameId = typeof info.frameId === "number" ? info.frameId : null;
  const pageUrl = tab?.url || info.pageUrl || "";
  try {
    const settings = await ensureClipperReady();
    if (!githubRepoTarget(pageUrl)) {
      await showFeedback(tabId, frameId, t("githubRepoNotPage"), "error");
      return;
    }
    if (!tabId) throw new Error(t("githubRepoUnreadable"));
    const facts = await readGithubRepoFromPage(tabId, frameId);
    if (!facts) {
      await showFeedback(tabId, frameId, t("githubRepoUnreadable"), "error");
      return;
    }
    await showFeedback(tabId, frameId, t("savingGithubRepo"), "normal");
    const clip = await createGithubRepoMemo(settings, facts);
    await showFeedback(tabId, frameId, t("githubRepoSaved"), "success", clip);
  } catch (error) {
    await reportClipFailure(tabId, frameId, error, describeGithubError);
  }
};
