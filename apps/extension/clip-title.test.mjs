import { expect, test } from "bun:test";
import { MemoCreateSchema } from "@edgeever/shared";
import { clipMemoTitle, MEMO_TITLE_MAX_LENGTH } from "./src/clip-title.ts";
import { saveCapturedRedditPost } from "./src/reddit-clip.ts";
import { tweetNoteTitle } from "./src/tweet-clip.ts";

test("clipMemoTitle normalizes whitespace, uses fallback, and clamps without splitting surrogate pairs", () => {
  expect(clipMemoTitle("  Hello \n  world  ")).toBe("Hello world");
  expect(clipMemoTitle("   ", "  https://x.com/poteto/status/1  ")).toBe("https://x.com/poteto/status/1");

  const longTitle = `poteto on X: "${"a".repeat(200)}" / X`;
  const clamped = clipMemoTitle(longTitle);
  expect(clamped).toHaveLength(MEMO_TITLE_MAX_LENGTH);
  expect(MemoCreateSchema.safeParse({ notebookId: "nb_inbox", title: clamped }).success).toBe(true);

  const emojiBoundary = `${"a".repeat(159)}🚀tail`;
  const emojiClamped = clipMemoTitle(emojiBoundary);
  expect(emojiClamped).toBe("a".repeat(159));
  expect(emojiClamped.length).toBeLessThanOrEqual(MEMO_TITLE_MAX_LENGTH);
});

test("tweetNoteTitle avoids splitting a surrogate pair at the 160-character boundary", () => {
  const title = tweetNoteTitle({
    displayName: "poteto",
    handle: "poteto",
    text: `${"x".repeat(151)}🚀more`,
    fallback: "Tweet",
  });
  expect(title).toBe(`poteto: ${"x".repeat(151)}`);
  expect(title.length).toBeLessThanOrEqual(MEMO_TITLE_MAX_LENGTH);
});

test("saveCapturedRedditPost clamps long post titles to 160 characters", async () => {
  const createdPayloads = [];
  const longTitle = `Reddit post ${"r".repeat(220)}`;
  const client = {
    listNotebooks: async () => ({ notebooks: [{ id: "nb_inbox" }] }),
    createMemo: async (body) => {
      createdPayloads.push(body);
      return { memo: { id: "memo_1" } };
    },
    uploadImage: async () => ({ id: "res_1" }),
    createEditSession: async () => ({ editSession: { id: "es_1", baseRevision: 1, baseContentHash: "h" } }),
    saveMemo: async () => {},
    deleteMemo: async () => {},
    createWithImage: async () => ({ memoId: "memo_1", resourceId: "res_1" }),
  };

  await saveCapturedRedditPost(client, {
    id: "abc",
    url: "https://www.reddit.com/r/test/comments/abc/",
    title: longTitle,
    author: "alice",
    subreddit: "r/test",
    body: "Body text",
    externalUrl: "",
    datetime: "",
    images: [],
  }, {
    notebookId: "",
    sourceLabel: "Source",
    capturedAtLabel: "Captured",
    timeLabel: "Time",
    authorLabel: "Author",
    communityLabel: "Community",
    linkLabel: "Linked page",
    capturedAt: "2026-12-04T09:00:00.000Z",
    images: [],
  });

  expect(createdPayloads).toHaveLength(1);
  expect(createdPayloads[0].title).toHaveLength(MEMO_TITLE_MAX_LENGTH);
  expect(createdPayloads[0].contentMarkdown).toContain(longTitle);
  expect(MemoCreateSchema.safeParse(createdPayloads[0]).success).toBe(true);
});

test("background page and region capture clamp >160-character X titles in API payloads while keeping full Markdown heading", async () => {
  const messageListeners = [];
  const xUrl = "https://x.com/poteto/status/2128595523787431957";
  const longXTitle = `poteto on X: "${"Very long tweet content ".repeat(10).trim()}" / X`;
  expect(longXTitle.length).toBeGreaterThan(200);

  const postedBodies = [];
  const previousChrome = globalThis.chrome;
  const previousFetch = globalThis.fetch;

  let pendingRequestId = "";
  globalThis.chrome = {
    i18n: { getMessage: (key) => key },
    runtime: {
      id: "ext-test-id",
      onInstalled: { addListener: () => {} },
      onMessage: { addListener: (listener) => messageListeners.push(listener) },
      lastError: undefined,
    },
    contextMenus: {
      onClicked: { addListener: () => {} },
      removeAll: (cb) => cb?.(),
      create: (_opts, cb) => cb?.(),
    },
    windows: { onRemoved: { addListener: () => {} } },
    storage: {
      local: {
        get: async () => ({
          instanceUrl: "https://edgeever.example",
          token: "tok_test",
          notebookId: "nb_inbox",
        }),
      },
    },
    permissions: { contains: async () => true },
    tabs: {
      query: async () => [{ id: 7, url: xUrl, title: longXTitle }],
      get: async () => ({ id: 7, url: xUrl, title: longXTitle }),
    },
    action: {
      setBadgeBackgroundColor: async () => {},
      setBadgeText: async () => {},
    },
    scripting: {
      executeScript: async ({ func, args, files }) => {
        if (typeof func === "function" && (!args || args.length === 0)) {
          return [{ result: { url: xUrl, text: "" } }];
        }
        if (typeof func === "function" && args?.[0]?.requestId) {
          pendingRequestId = args[0].requestId;
          return [];
        }
        if (files?.includes("assets/capture.js")) {
          const onMessage = messageListeners[0];
          onMessage(
            {
              type: "capturedPage",
              requestId: pendingRequestId,
              page: {
                title: longXTitle,
                url: xUrl,
                markdown: "Post body",
                kind: "page",
              },
            },
            { id: "ext-test-id" },
            () => {},
          );
          return [];
        }
        return [];
      },
    },
  };

  globalThis.fetch = async (url, init) => {
    const target = String(url);
    if (target.endsWith("/api/v1/notebooks")) {
      return Response.json({ notebooks: [{ id: "nb_inbox", slug: "inbox", name: "Inbox" }] });
    }
    if (target.endsWith("/api/v1/memos")) {
      const parsed = JSON.parse(String(init?.body ?? "{}"));
      postedBodies.push(parsed);
      const checked = MemoCreateSchema.safeParse(parsed);
      if (!checked.success) {
        return Response.json({ error: { message: JSON.stringify(checked.error.issues) } }, { status: 400 });
      }
      return Response.json({ memo: { id: "memo_x_1", notebookId: parsed.notebookId, tags: parsed.tags } });
    }
    throw new Error(`Unexpected fetch: ${target}`);
  };

  try {
    await import(`./src/background.ts?clip-title-test=${Date.now()}`);
    const onMessage = messageListeners[0];
    expect(typeof onMessage).toBe("function");

    const pageReply = await new Promise((resolve) => {
      onMessage({ type: "captureCurrentPage" }, { id: "ext-test-id" }, resolve);
    });
    expect(pageReply.ok).toBe(true);
    expect(pageReply.clip?.memoId).toBe("memo_x_1");

    const regionReply = await new Promise((resolve) => {
      onMessage(
        {
          type: "saveRegionClip",
          page: { title: longXTitle, url: xUrl, markdown: "Region body", kind: "region" },
        },
        { id: "ext-test-id", frameId: 0, url: xUrl, tab: { id: 7 } },
        resolve,
      );
    });
    expect(regionReply.ok).toBe(true);

    expect(postedBodies).toHaveLength(2);
    for (const body of postedBodies) {
      expect(body.title).toHaveLength(MEMO_TITLE_MAX_LENGTH);
      expect(body.contentMarkdown).toContain(`# ${longXTitle}`);
      expect(MemoCreateSchema.safeParse(body).success).toBe(true);
    }
  } finally {
    globalThis.chrome = previousChrome;
    globalThis.fetch = previousFetch;
  }
});
