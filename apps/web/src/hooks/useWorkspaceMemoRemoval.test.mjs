import { afterEach, describe, expect, test } from "bun:test";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { parseHTML } from "linkedom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useWorkspaceMemoRemoval } from "./useWorkspaceMemoRemoval.ts";

const globals = ["window", "document", "IS_REACT_ACT_ENVIRONMENT"];
const originals = new Map(globals.map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
let root;
let queryClient;

afterEach(async () => {
  if (root) await act(async () => root.unmount());
  root = undefined;
  queryClient?.clear();
  queryClient = undefined;
  for (const [key, descriptor] of originals) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else delete globalThis[key];
  }
});

const draft = (notebookId, isDeleted = false) => ({
  base: { notebookId, isDeleted, contentMarkdown: "", title: "", tags: [] },
  htmlSource: "<p>x</p>",
  height: 720,
  title: "",
  tagsText: "",
});

const mount = async ({ repository, drafts, memos = [], selectedMemoId = null }) => {
  const { window } = parseHTML("<html><body><div id='root'></div></body></html>");
  globalThis.window = window;
  globalThis.document = window.document;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  queryClient = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  root = createRoot(window.document.getElementById("root"));
  let removal;
  function Harness() {
    removal = useWorkspaceMemoRemoval({
      activePane: "memos",
      clearMemoSelection: () => {},
      htmlDrafts: drafts,
      memos,
      queryClient,
      repository,
      selectedMemoId,
      setActivePane: () => {},
      setAppNoticeDialog: () => {},
      setEmptyTrashConfirmationOpen: () => {},
      setSelectedMemoId: () => {},
      t: (key) => key,
    });
    return null;
  }
  await act(async () => {
    root.render(createElement(QueryClientProvider, { client: queryClient }, createElement(Harness)));
  });
  return {
    removal: () => removal,
    client: queryClient,
  };
};

const succeeds = () => ({ ok: true, deleted: 1, updated: 1, moved: 1 });
const succeedsMemos = () => ({ ok: true, deleted: 1 });
const runMutation = async (mutate, failure) => act(async () => {
  if (failure) await expect(mutate()).rejects.toThrow(failure);
  else await mutate();
  // Flush TanStack's deferred observer notifications inside this act.
  await new Promise(resolve => setTimeout(resolve, 0));
});

describe("useWorkspaceMemoRemoval clears HTML drafts only after successful removal", () => {
  test("bulk delete success drops the deleted drafts and keeps unrelated ones", async () => {
    const drafts = new Map([["m1", draft("nb1")], ["m2", draft("nb1")]]);
    const h = await mount({ repository: { deleteMemos: async () => succeedsMemos(), deleteMemo: async () => ({ ok: true }), emptyTrash: async () => succeeds() }, drafts });
    await runMutation(() => h.removal().deleteMemosMutation.mutateAsync({ memoIds: ["m1"], permanent: false }));
    expect(drafts.has("m1")).toBe(false);
    expect(drafts.has("m2")).toBe(true);
  });

  test("bulk delete failure leaves all drafts in place", async () => {
    const drafts = new Map([["m1", draft("nb1")], ["m2", draft("nb1")]]);
    const h = await mount({
      repository: {
        deleteMemos: async () => { throw new Error("network down"); },
        deleteMemo: async () => ({ ok: true }),
        emptyTrash: async () => succeeds(),
      },
      drafts,
    });
    await runMutation(() => h.removal().deleteMemosMutation.mutateAsync({ memoIds: ["m1"], permanent: false }), "network down");
    expect(drafts.has("m1")).toBe(true);
    expect(drafts.has("m2")).toBe(true);
  });

  test("single delete success drops only that draft; a failure keeps it for retry", async () => {
    const drafts = new Map([["m1", draft("nb1")], ["m2", draft("nb1")]]);
    let fail = true;
    const h = await mount({
      repository: {
        deleteMemos: async () => succeedsMemos(),
        deleteMemo: async () => { if (fail) throw new Error("no"); return { ok: true }; },
        emptyTrash: async () => succeeds(),
      },
      drafts,
    });
    await runMutation(() => h.removal().deleteMemoMutation.mutateAsync({ memoId: "m1", permanent: false }), "no");
    expect(drafts.has("m1")).toBe(true);
    fail = false;
    await runMutation(() => h.removal().deleteMemoMutation.mutateAsync({ memoId: "m1", permanent: true }));
    expect(drafts.has("m1")).toBe(false);
    expect(drafts.has("m2")).toBe(true);
  });

  test("empty trash uses the committed IDs even with stale search hits and unloaded pages", async () => {
    const drafts = new Map([
      ["t1", draft("nb1")],
      ["t2", draft("nb1")],
      ["t3", draft("nb1")],
      ["stale", draft("nb1", true)],
      ["a1", draft("nb1")],
    ]);
    const h = await mount({
      repository: {
        deleteMemos: async () => succeedsMemos(),
        deleteMemo: async () => ({ ok: true }),
        emptyTrash: async () => ({ ok: true, deleted: 3, deletedMemoIds: ["t1", "t2", "t3"] }),
      },
      drafts,
    });
    await act(async () => {
      h.client.setQueryData(["memos", "trash", null, "old search"], {
        pages: [{ memos: [{ id: "a1", isDeleted: true }] }],
      });
      h.client.setQueryData(["memo", "a1", "notebook"], { memo: { id: "a1", isDeleted: false } });
      h.client.setQueryData(["memos", "trash"], {
        pages: [{ memos: [{ id: "t1", isDeleted: true, notebookId: "nb1", title: "t" }, { id: "a1", isDeleted: false, notebookId: "nb1", title: "a" }], totalCount: 2, nextCursor: null }],
      });
      h.client.setQueryData(["memo", "t2", "trash"], { memo: { id: "t2", isDeleted: true, notebookId: "nb1", title: "t" } });
    });
    await runMutation(() => h.removal().emptyTrashMutation.mutateAsync());
    expect(drafts.has("t1")).toBe(false);
    expect(drafts.has("t2")).toBe(false);
    expect(drafts.has("t3")).toBe(false);
    expect(drafts.has("a1")).toBe(true);
    expect(drafts.has("stale")).toBe(true);
  });

  test("empty trash failure restores the cache and leaves every draft in place", async () => {
    const drafts = new Map([["t1", draft("nb1", true)], ["t2", draft("nb1", true)]]);
    const h = await mount({
      repository: {
        deleteMemos: async () => succeedsMemos(),
        deleteMemo: async () => ({ ok: true }),
        emptyTrash: async () => { throw new Error("down"); },
      },
      drafts,
    });
    const listData = { pages: [{ memos: [{ id: "t1", isDeleted: true, notebookId: "nb1", title: "t" }], totalCount: 1, nextCursor: null }] };
    await act(async () => {
      h.client.setQueryData(["memos", "trash"], listData);
      h.client.setQueryData(["memo", "t2", "trash"], { memo: { id: "t2", isDeleted: true, notebookId: "nb1", title: "t" } });
    });
    await runMutation(() => h.removal().emptyTrashMutation.mutateAsync(), "down");
    expect(drafts.has("t1")).toBe(true);
    expect(drafts.has("t2")).toBe(true);
    expect(h.client.getQueryData(["memos", "trash"])).toEqual(listData);
  });
});
