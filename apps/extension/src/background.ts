import { articlePlatform, substackPaywall } from "./article-platform";
import { bossLoginRequired } from "./boss-clip";
import { clipperErrorMessage } from "./clipper-errors";
import { getSettings, listNotebooks, type SavedClip } from "./extension";
import { type GithubRepoFacts } from "./github-repo";
import { t } from "./i18n";
import { PLATFORM_MENUS, platformTarget, socialPlatform } from "./platform-clip";
import { VIDEO_DOCUMENT_PATTERNS } from "./video/patterns";
import {
  handleEnsureBookmarkTableMessage,
  handleManualBookmarkTableSyncMessage,
  handleUpdateBookmarkTableRowMessage,
  registerBookmarkDaemonLifecycle,
} from "./background/bookmark-daemon";
import { saveDownloadedImage, saveImageFromMenu } from "./background/image-archive";
import {
  createMemo,
  currentPageCaptureRoute,
  describePlatformError,
  describeSelectionError,
  performPlatformSave,
  performVideoSave,
  readCapturedPage,
  savePlatformFromMenu,
  saveSelectionFromMenu,
  saveVideoFromMenu,
} from "./background/page-platform-video";
import {
  createGithubRepoMemo,
  describeCaptureError,
  describeImageError,
  describeSaveError,
  enqueueClip,
  ensureClipperReady,
  GITHUB_REPO_MENU_ID,
  IMAGE_MENU_ID,
  IMAGE_SAVE_WINDOW_KEY,
  isCapturedPage,
  PENDING_TWEET_KEY,
  PENDING_XHS_KEY,
  PENDING_ZHIHU_KEY,
  pendingReads,
  readPendingImageSave,
  REDDIT_LINK_MENU_ID,
  REDDIT_MENU_ID,
  SELECTION_MENU_ID,
  saveBookmark,
  showFeedback,
  TWEET_MENU_ID,
  TWEET_WINDOW_KEY,
  VIDEO_MENU_ID,
  XHS_MENU_ID,
  XHS_WINDOW_KEY,
  ZHIHU_MENU_ID,
  ZHIHU_WINDOW_KEY,
} from "./background/shared";
import {
  injectTweetTarget,
  injectXhsTarget,
  injectZhihuTarget,
  readGithubRepoFromPage,
  readZhihuLocate,
  saveGithubRepoFromMenu,
  saveLocatedZhihu,
  saveRedditFromMenu,
  saveTweetFromMenu,
  saveXhsFromMenu,
  saveZhihuFromMenu,
} from "./background/social-clips";

const TWEET_DOCUMENT_PATTERNS = [
  "https://x.com/*",
  "https://www.x.com/*",
  "https://twitter.com/*",
  "https://www.twitter.com/*",
  "https://mobile.twitter.com/*",
];
const GITHUB_DOCUMENT_PATTERNS = [
  "https://github.com/*",
  "https://www.github.com/*",
];
const XHS_DOCUMENT_PATTERNS = [
  "https://www.xiaohongshu.com/*",
  "https://xiaohongshu.com/*",
];
const ZHIHU_DOCUMENT_PATTERNS = [
  "https://www.zhihu.com/*",
  "https://zhihu.com/*",
  "https://zhuanlan.zhihu.com/*",
  "https://www.zhuanlan.zhihu.com/*",
];
const REDDIT_DOCUMENT_PATTERNS = [
  "https://reddit.com/*",
  "https://www.reddit.com/*",
  "https://old.reddit.com/*",
  "https://new.reddit.com/*",
  "https://sh.reddit.com/*",
];

let completingImageSave = false;

const registerClipMenus = () => {
  if (!chrome.contextMenus) return;
  // Chrome and Firefox fold an extension into a submenu when more than one of
  // its items is visible. These contexts stay disjoint so each command remains
  // on the top-level menu: a photo saves the image, selected words save the
  // passage, the rest of an X post saves the post, a GitHub repository page
  // saves the repository, the rest of a Xiaohongshu note saves the note, the
  // rest of a Zhihu answer or article or Reddit post saves that item, and a
  // YouTube or Bilibili watch page saves the video. The video patterns do not
  // share a host with those page commands. The Reddit title-link command is
  // limited to Reddit post permalinks, so linked photos keep the image command.
  // Recreate from scratch so a previous registration cannot keep an overlapping
  // item. Context menus persist across service worker and event page restarts;
  // removing them at module startup can leave the browser with no menus while
  // the background is waking up.
  chrome.contextMenus.removeAll(() => {
    void chrome.runtime.lastError;
    createClipMenus();
  });
};

const createClipMenus = () => {
  chrome.contextMenus.create({
    id: SELECTION_MENU_ID,
    title: t("saveSelectionToEdgeEver"),
    contexts: ["selection"],
    documentUrlPatterns: ["http://*/*", "https://*/*"],
  }, () => {
    void chrome.runtime.lastError;
  });
  chrome.contextMenus.create({
    id: IMAGE_MENU_ID,
    title: t("saveImageToEdgeEver"),
    contexts: ["image"],
    documentUrlPatterns: ["http://*/*", "https://*/*"],
  }, () => {
    void chrome.runtime.lastError;
  });
  chrome.contextMenus.create({
    id: TWEET_MENU_ID,
    title: t("saveTweetToEdgeEver"),
    contexts: ["page", "video", "link"],
    documentUrlPatterns: TWEET_DOCUMENT_PATTERNS,
  }, () => {
    void chrome.runtime.lastError;
  });
  chrome.contextMenus.create({
    id: GITHUB_REPO_MENU_ID,
    title: t("saveGithubRepoToEdgeEver"),
    contexts: ["page"],
    documentUrlPatterns: GITHUB_DOCUMENT_PATTERNS,
  }, () => {
    void chrome.runtime.lastError;
  });
  chrome.contextMenus.create({
    id: XHS_MENU_ID,
    title: t("saveXhsToEdgeEver"),
    contexts: ["page", "video"],
    documentUrlPatterns: XHS_DOCUMENT_PATTERNS,
  }, () => {
    void chrome.runtime.lastError;
  });
  chrome.contextMenus.create({
    id: ZHIHU_MENU_ID,
    title: t("saveZhihuToEdgeEver"),
    contexts: ["page", "video"],
    documentUrlPatterns: ZHIHU_DOCUMENT_PATTERNS,
  }, () => {
    void chrome.runtime.lastError;
  });
  chrome.contextMenus.create({
    id: REDDIT_MENU_ID,
    title: t("saveRedditToEdgeEver"),
    contexts: ["page", "video"],
    documentUrlPatterns: REDDIT_DOCUMENT_PATTERNS,
  }, () => {
    void chrome.runtime.lastError;
  });
  chrome.contextMenus.create({
    id: REDDIT_LINK_MENU_ID,
    title: t("saveRedditToEdgeEver"),
    contexts: ["link"],
    documentUrlPatterns: REDDIT_DOCUMENT_PATTERNS,
    targetUrlPatterns: REDDIT_DOCUMENT_PATTERNS.map((pattern) => pattern.replace("/*", "/*/comments/*")),
  }, () => {
    void chrome.runtime.lastError;
  });
  chrome.contextMenus.create({
    id: VIDEO_MENU_ID,
    title: t("saveVideoNoteToEdgeEver"),
    contexts: ["page", "video"],
    documentUrlPatterns: VIDEO_DOCUMENT_PATTERNS,
  }, () => {
    void chrome.runtime.lastError;
  });
  for (const menu of PLATFORM_MENUS) {
    chrome.contextMenus.create({
      id: menu.id,
      title: t(menu.title),
      contexts: ["page"],
      documentUrlPatterns: [...menu.patterns],
    }, () => { void chrome.runtime.lastError; });
  }
};

chrome.runtime.onInstalled.addListener(() => {
  registerClipMenus();
});
registerBookmarkDaemonLifecycle();

chrome.contextMenus?.onClicked.addListener((info: { menuItemId?: string | number; srcUrl?: string; pageUrl?: string; frameUrl?: string; linkUrl?: string; frameId?: number; selectionText?: string }, tab?: { id?: number; url?: string; title?: string }) => {
  if (PLATFORM_MENUS.some((menu) => menu.id === info.menuItemId)) {
    void savePlatformFromMenu(info, tab);
    return;
  }
  if (info.menuItemId === SELECTION_MENU_ID) {
    void enqueueClip(() => saveSelectionFromMenu(info, tab));
    return;
  }
  if (info.menuItemId === IMAGE_MENU_ID) {
    void enqueueClip(() => saveImageFromMenu(info, tab));
    return;
  }
  if (info.menuItemId === TWEET_MENU_ID) {
    void enqueueClip(() => saveTweetFromMenu(info, tab));
    return;
  }
  if (info.menuItemId === GITHUB_REPO_MENU_ID) {
    void enqueueClip(() => saveGithubRepoFromMenu(info, tab));
    return;
  }
  if (info.menuItemId === XHS_MENU_ID) {
    void enqueueClip(() => saveXhsFromMenu(info, tab));
    return;
  }
  if (info.menuItemId === ZHIHU_MENU_ID) {
    void enqueueClip(() => saveZhihuFromMenu(info, tab));
    return;
  }
  if (info.menuItemId === REDDIT_MENU_ID || info.menuItemId === REDDIT_LINK_MENU_ID) {
    void enqueueClip(() => saveRedditFromMenu(info, tab));
    return;
  }
  if (info.menuItemId === VIDEO_MENU_ID) {
    void enqueueClip(() => saveVideoFromMenu(info, tab));
  }
});

chrome.windows?.onRemoved.addListener((windowId: number) => {
  void chrome.storage.session.get([IMAGE_SAVE_WINDOW_KEY, TWEET_WINDOW_KEY, XHS_WINDOW_KEY, ZHIHU_WINDOW_KEY]).then((stored: Record<string, unknown>) => {
    if (stored[IMAGE_SAVE_WINDOW_KEY] === windowId) {
      void chrome.storage.session.remove(IMAGE_SAVE_WINDOW_KEY);
    }
    if (stored[TWEET_WINDOW_KEY] === windowId) {
      void chrome.storage.session.remove(TWEET_WINDOW_KEY);
    }
    if (stored[XHS_WINDOW_KEY] === windowId) {
      void chrome.storage.session.remove(XHS_WINDOW_KEY);
    }
    if (stored[ZHIHU_WINDOW_KEY] === windowId) {
      void chrome.storage.session.remove(ZHIHU_WINDOW_KEY);
    }
  }).catch(() => undefined);
});

chrome.runtime.onMessage.addListener((message: { type?: string; instanceUrl?: string; clip?: SavedClip; page?: unknown; requestId?: string; result?: unknown }, _sender: { id?: string; tab?: { id?: number }; frameId?: number; url?: string }, sendResponse: (response: unknown) => void) => {
  if (message.type === "organizeClip" && _sender.id === chrome.runtime.id && message.clip) {
    const fragment = encodeURIComponent(JSON.stringify(message.clip));
    void chrome.windows.create({ url: chrome.runtime.getURL(`popup.html#${fragment}`), type: "popup", width: 400, height: 420 })
      .then(() => sendResponse({ ok: true }), () => sendResponse({ ok: false }));
    return true;
  }
  if (message.type === "startRegionClip") {
    void (async () => {
      try {
        await ensureClipperReady();
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (!tab?.id) throw new Error(t("currentPageNotFound"));
        if (!/^https?:\/\//i.test(tab.url || "")) throw new Error(t("pageAccessDenied"));
        try { await chrome.scripting.executeScript({ target: { tabId: tab.id, frameIds: [0] }, files: ["assets/region-clip.js"] }); }
        catch (error) { throw new Error(describeCaptureError(error)); }
        sendResponse({ ok: true });
      } catch (error) { sendResponse({ ok: false, message: clipperErrorMessage(error) ?? (error instanceof Error ? error.message : t("saveFailed")) }); }
    })();
    return true;
  }
  if (message.type === "saveRegionClip") {
    void (async () => {
      try {
        const tabId = _sender.tab?.id;
        const page = message.page;
        if (_sender.id !== chrome.runtime.id || _sender.frameId !== 0 || typeof tabId !== "number"
          || !isCapturedPage(page) || page.kind !== "region" || !page.markdown.trim()
          || page.url !== _sender.url || !/^https?:\/\//i.test(page.url)) throw new Error(t("regionEmpty"));
        const settings = await ensureClipperReady();
        let showImmediate!: () => void;
        const immediateReady = new Promise<void>((resolve) => { showImmediate = resolve; });
        try {
          const saved = await enqueueClip(() => createMemo(settings, page, tabId, page.url, async (_images, message, clip) => {
            await immediateReady;
            await showFeedback(tabId, 0, message, "success", clip);
          }));
          await showFeedback(tabId, 0, saved.message, "success", saved.clip);
          sendResponse({ ok: true, message: saved.message, clip: saved.clip });
        } finally {
          showImmediate();
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : "";
        sendResponse({ ok: false, message: message === t("regionEmpty") || message === t("platformPageChanged") ? message : describeSelectionError(error) });
      }
    })();
    return true;
  }
  if (message.type === "getCurrentPageCaptureMode") {
    void (async () => {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      const route = currentPageCaptureRoute(tab?.url || "");
      if (tab?.id && platformTarget(tab.url || "")?.platform === "boss") {
        try {
          const [read] = await chrome.scripting.executeScript({ target: { tabId: tab.id, frameIds: [0] }, func: bossLoginRequired });
          if ((await chrome.tabs.get(tab.id)).url !== tab.url || typeof read?.result !== "boolean") {
            sendResponse({ kind: "unknown" }); return;
          }
          sendResponse(read.result ? { ...route, access: "login-required" } : route); return;
        } catch { sendResponse({ kind: "unknown" }); return; }
      }
      if (route.kind === "page" && tab?.id) {
        try {
          const [read] = await chrome.scripting.executeScript({ target: { tabId: tab.id, frameIds: [0] }, func: articlePlatform });
          if (read?.result) {
            let restricted = false;
            if (read.result === "Substack") {
              const [gate] = await chrome.scripting.executeScript({ target: { tabId: tab.id, frameIds: [0] }, func: substackPaywall });
              if (typeof gate?.result !== "boolean") { sendResponse({ kind: "unknown" }); return; }
              restricted = gate.result;
            }
            if ((await chrome.tabs.get(tab.id)).url !== tab.url) { sendResponse({ kind: "unknown" }); return; }
            sendResponse({ kind: "page", platform: read.result, ...(restricted ? { access: "content-restricted" } : {}) }); return;
          }
        } catch { /* The URL still uses the generic page capture route. */ }
      }
      sendResponse(route);
    })().catch(() => sendResponse({ kind: "unknown" }));
    return true;
  }
  if (message.type === "pagePlatformRead" && message.requestId) {
    const pending = pendingReads.platform.get(message.requestId);
    const sender = _sender as { id?: string; tab?: { id?: number }; frameId?: number; url?: string } | undefined;
    if (pending && sender && sender.id === chrome.runtime.id && sender.tab?.id === pending.tabId && sender.frameId === 0) {
      // sender.url can retain the original document URL after SPA navigation.
      // The page reader checks its live URL; performPlatformSave checks the tab again before creation.
      pending.resolve(message.result);
    }
    return false;
  }
  if (message.type === "capturedPage" && message.page) {
    if (pendingReads.capture && pendingReads.capture.requestId === message.requestId) {
      const pending = pendingReads.capture;
      pendingReads.capture = null;
      pending.resolve(message.page);
    }
    return false;
  }

  if (message.type === "pageImageRead" && message.requestId) {
    pendingReads.image.get(message.requestId)?.(message.result);
    pendingReads.image.delete(message.requestId);
    return false;
  }

  if (message.type === "pageTweetRead" && message.requestId) {
    pendingReads.tweet.get(message.requestId)?.(message.result);
    pendingReads.tweet.delete(message.requestId);
    return false;
  }

  if (message.type === "pageGithubRead" && message.requestId) {
    pendingReads.github.get(message.requestId)?.(message.result);
    pendingReads.github.delete(message.requestId);
    return false;
  }

  if (message.type === "pageXhsRead" && message.requestId) {
    pendingReads.xhs.get(message.requestId)?.(message.result);
    pendingReads.xhs.delete(message.requestId);
    return false;
  }

  if (message.type === "pageZhihuRead" && message.requestId) {
    pendingReads.zhihu.get(message.requestId)?.(message.result);
    pendingReads.zhihu.delete(message.requestId);
    return false;
  }

  if (message.type === "pageRedditRead" && message.requestId) {
    pendingReads.reddit.get(message.requestId)?.(message.result);
    pendingReads.reddit.delete(message.requestId);
    return false;
  }

  if (message.type === "activateTweetTarget") {
    void (async () => {
      const stored = await chrome.storage.session.get(PENDING_TWEET_KEY);
      const pending = stored[PENDING_TWEET_KEY] as { tabId?: number | null } | undefined;
      if (typeof pending?.tabId === "number") {
        try {
          await injectTweetTarget(pending.tabId);
        } catch {
          // The tab can be saved on the next right-click after it reloads.
        }
      }
      await chrome.storage.session.remove(PENDING_TWEET_KEY);
      sendResponse({ ok: true });
    })().catch(() => sendResponse({ ok: false }));
    return true;
  }

  if (message.type === "activateXhsTarget") {
    void (async () => {
      const stored = await chrome.storage.session.get(PENDING_XHS_KEY);
      const pending = stored[PENDING_XHS_KEY] as { tabId?: number | null } | undefined;
      if (typeof pending?.tabId === "number") {
        try {
          await injectXhsTarget(pending.tabId);
        } catch {
          // The tab can be saved on the next right-click after it reloads.
        }
      }
      await chrome.storage.session.remove(PENDING_XHS_KEY);
      sendResponse({ ok: true });
    })().catch(() => sendResponse({ ok: false }));
    return true;
  }

  if (message.type === "activateZhihuTarget") {
    void (async () => {
      const stored = await chrome.storage.session.get(PENDING_ZHIHU_KEY);
      const pending = stored[PENDING_ZHIHU_KEY] as { tabId?: number | null } | undefined;
      if (typeof pending?.tabId === "number") {
        try {
          await injectZhihuTarget(pending.tabId);
        } catch {
          // The tab can be saved on the next right-click after it reloads.
        }
      }
      await chrome.storage.session.remove(PENDING_ZHIHU_KEY);
      sendResponse({ ok: true });
    })().catch(() => sendResponse({ ok: false }));
    return true;
  }

  if (message.type === "getPendingImageSave") {
    void readPendingImageSave().then((pending) => {
      sendResponse(pending ? { originPattern: pending.originPattern, host: pending.host } : null);
    }, () => sendResponse(null));
    return true;
  }

  if (message.type === "completePendingImageSave") {
    if (completingImageSave) {
      sendResponse({ ok: false, message: t("savingImage") });
      return false;
    }
    completingImageSave = true;
    void (async () => {
      const pending = await readPendingImageSave();
      if (!pending) {
        sendResponse({ ok: false, message: t("imageSaveExpired") });
        return;
      }
      try {
        await showFeedback(pending.tabId, pending.frameId, t("savingImage"), "normal");
        await saveDownloadedImage(pending, "");
        sendResponse({ ok: true });
      } catch (error) {
        const message = describeImageError(error);
        await showFeedback(pending.tabId, pending.frameId, message, "error");
        sendResponse({ ok: false, message });
      }
    })().catch((error: unknown) => {
      sendResponse({ ok: false, message: describeImageError(error) });
    }).finally(() => {
      completingImageSave = false;
    });
    return true;
  }

  if (message.type === "testConnection") {
    void (async () => {
      try {
        const settings = await getSettings();
        const notebooks = await listNotebooks(settings);
        sendResponse({ ok: true, notebooks: notebooks.notebooks });
      } catch (error) {
        sendResponse({ ok: false, message: error instanceof Error ? error.message : t("connectionFailed") });
      }
    })();
    return true;
  }

  if (message.type === "saveBookmark" && _sender.url === chrome.runtime.getURL("popup.html") && message.instanceUrl) {
    void saveBookmark(message.instanceUrl).then(
      outcome => sendResponse(
        outcome.kind === "bookmark-table-row"
          ? { ok: true, bookmarkRow: outcome.bookmarkRow, message: outcome.message }
          : { ok: true, clip: outcome.clip, message: outcome.message },
      ),
      error => sendResponse({ ok: false, message: describeSaveError(error) }),
    );
    return true;
  }

  if (message.type === "ensureBookmarkTable" && _sender.id === chrome.runtime.id) {
    const forceCreateNew = Boolean((message as { forceCreateNew?: boolean }).forceCreateNew);
    void handleEnsureBookmarkTableMessage({ forceCreateNew }).then(
      result => sendResponse(result),
      error => sendResponse({ ok: false, message: describeSaveError(error) }),
    );
    return true;
  }

  if (message.type === "syncBookmarkTableNow" && _sender.id === chrome.runtime.id) {
    void handleManualBookmarkTableSyncMessage().then(
      result => sendResponse(result),
      error => sendResponse({ ok: false, message: describeSaveError(error) }),
    );
    return true;
  }

  if (message.type === "updateBookmarkTableRow" && _sender.id === chrome.runtime.id) {
    const payload = message as {
      tableMemoId?: string;
      recordId?: string;
      categoryKey?: import("./bookmark").BookmarkCategoryKey;
      summary?: string;
    };
    if (!payload.tableMemoId || !payload.recordId || !payload.categoryKey) {
      sendResponse({ ok: false, message: t("saveFailed") });
      return false;
    }
    void handleUpdateBookmarkTableRowMessage({
      tableMemoId: payload.tableMemoId,
      recordId: payload.recordId,
      categoryKey: payload.categoryKey,
      summary: typeof payload.summary === "string" ? payload.summary : "",
    }).then(
      result => sendResponse(result),
      error => sendResponse({ ok: false, message: describeSaveError(error) }),
    );
    return true;
  }

  if (message.type === "captureCurrentPage") {
    void (async () => {
      try {
        const settings = await getSettings();
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (!tab?.id) {
          throw new Error(t("currentPageNotFound"));
        }

        const tabId = tab.id;
        const pageUrl = tab.url || "";
        const route = currentPageCaptureRoute(pageUrl);
        // Read the selection before queueing. Later edits to the source page
        // must not change this click from whole-page to selection or A to B.
        let selectionText: string | undefined;
        if (["platform", "page", "social-feed", "login-required"].includes(route.kind)) {
          try {
            const [read] = await chrome.scripting.executeScript({ target: { tabId, frameIds: [0] }, func: () => ({ url: location.href, text: window.getSelection()?.toString().replace(/\u00a0/g, " ").trim() || "" }) });
            if (read?.result?.url !== pageUrl) throw new Error(t("platformPageChanged"));
            selectionText = read.result.text;
          } catch (error) {
            if (error instanceof Error && error.message === t("platformPageChanged")) throw error;
            throw new Error(describeCaptureError(error));
          }
        }
        await enqueueClip(async () => {
          if ((await chrome.tabs.get(tabId)).url !== pageUrl) throw new Error(t("platformPageChanged"));
          if (route.kind === "login-required" || route.kind === "social-feed") {
            try {
              const emptyMessage = route.kind === "login-required" ? t("platformUnreadable")
                : t(socialPlatform(pageUrl) === "douban" ? "doubanSelectComment" : "socialSelectPost");
              const selection = selectionText;
              if (!selection) { sendResponse({ ok: false, message: emptyMessage }); return; }
              const page = await readCapturedPage(tabId, null, "selection", selectionText);
              if (page.url !== pageUrl) throw new Error(t("platformPageChanged"));
              if (page.kind !== "selection" || !page.markdown.trim()) { sendResponse({ ok: false, message: emptyMessage }); return; }
              const saved = await createMemo(settings, page, tabId, pageUrl);
              sendResponse({ ok: true, message: saved.message, clip: saved.clip });
            } catch (error) {
              sendResponse({ ok: false, message: describePlatformError(error) });
            }
            return;
          }
          if (route.kind === "platform") {
            try {
              sendResponse(await performPlatformSave(tabId, pageUrl, true, pageUrl, selectionText));
            } catch (error) {
              sendResponse({ ok: false, message: describePlatformError(error) });
            }
            return;
          }
          if (route.kind === "video") {
            const result = await performVideoSave(settings, tabId, null, pageUrl);
            sendResponse(result.created ? { ok: true, message: result.message, clip: result.clip } : { ok: false, message: result.message });
            return;
          }

          if (route.kind === "github") {
            let facts: GithubRepoFacts | null = null;
            try {
              facts = await readGithubRepoFromPage(tabId, null);
            } catch {
              // The repository card is unavailable. Save the page as an article.
            }
            if (facts) {
              const clip = await createGithubRepoMemo(settings, facts);
              sendResponse({ ok: true, clip });
              return;
            }
          }

          if (route.kind === "zhihu") {
            const located = await readZhihuLocate(tabId, null);
            if (!located.ok) throw new Error(t("zhihuNotFound"));
            const clip = await saveLocatedZhihu(settings, tabId, null, located);
            sendResponse({ ok: true, clip });
            return;
          }

          const page = await readCapturedPage(tabId, null, "page", selectionText, pageUrl);
          if (page.url !== pageUrl) throw new Error(t("platformPageChanged"));
          const saved = await createMemo(settings, page, tabId, pageUrl);
          sendResponse({ ok: true, message: saved.message, clip: saved.clip });
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : "";
        sendResponse({
          ok: false,
          message: message === t("zhihuNotFound") || message === t("zhihuUnreadable") || message === t("pageAccessDenied") || message === t("platformPageChanged") || message === t("pageCaptureRestrictedHint")
            ? message
            : message === t("captureTimeout") || message.startsWith(t("captureScriptFailed", ""))
              ? describeCaptureError(error)
              : describeSaveError(error),
        });
      }
    })();
    return true;
  }

  return false;
});
