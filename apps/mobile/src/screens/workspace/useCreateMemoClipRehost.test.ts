import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { docToMarkdown, markdownToDoc, type MemoDetail, type TiptapDoc } from "@edgeever/shared/mobile-native";
import {
  replaceClipImageUrlsInDoc,
  replaceClipImageUrlsInMarkdown,
} from "../../lib/mobile-wechat-clip-images";

const hookSource = readFileSync(new URL("./useCreateMemoClipRehost.ts", import.meta.url), "utf8");
const hookCode = new Bun.Transpiler({ loader: "ts" })
  .transformSync(hookSource)
  .replace(/^import .* from [^;]+;\n/gm, "")
  .replace(/import\s*\{[\s\S]*?\}\s*from\s*["'][^"']+["'];?\n?/gm, "")
  .replace("export function useCreateMemoClipRehost", "function useCreateMemoClipRehost");

type EffectEntry = {
  deps: unknown[] | undefined;
  cleanup: void | (() => void);
};

function createHookHarness({
  alertSpy,
  rehostSpy,
}: {
  alertSpy: Array<{ title: string; message?: string }>;
  rehostSpy: (args: { memoId: string; urls: string[] }) => Promise<{
    failedUrls: string[];
    replacements: Map<string, string>;
    uploadedEntries: unknown[];
  }>;
}) {
  const refs: Array<{ current: unknown }> = [];
  const effects: Array<EffectEntry | undefined> = [];
  let pendingEffects: Array<{ index: number; effect: () => void | (() => void); deps: unknown[] | undefined }> = [];
  let refCursor = 0;
  let effectCursor = 0;

  const useRef = <T>(initial: T) => {
    const idx = refCursor++;
    if (!(idx in refs)) refs[idx] = { current: initial };
    return refs[idx] as { current: T };
  };

  const useEffect = (effect: () => void | (() => void), deps?: unknown[]) => {
    const idx = effectCursor++;
    pendingEffects.push({ index: idx, effect, deps });
  };

  const depsChanged = (prev: unknown[] | undefined, next: unknown[] | undefined) => {
    if (!prev || !next || prev.length !== next.length) return true;
    return next.some((value, i) => !Object.is(value, prev[i]));
  };

  const hook = new Function(
    "useEffect",
    "useRef",
    "docToMarkdown",
    "markdownToDoc",
    "Alert",
    "formatMobileCopy",
    "uploadMobileResource",
    "rehostWeChatClipImages",
    "replaceClipImageUrlsInDoc",
    "replaceClipImageUrlsInMarkdown",
    `${hookCode}\nreturn useCreateMemoClipRehost;`,
  )(
    useEffect,
    useRef,
    docToMarkdown,
    markdownToDoc,
    { alert: (title: string, message?: string) => alertSpy.push({ title, message }) },
    (template: string, params: Record<string, string | number>) =>
      Object.entries(params).reduce((acc, [key, value]) => acc.replaceAll(`{${key}}`, String(value)), template),
    async () => ({}),
    async (args: { memoId: string; urls: string[] }) => rehostSpy(args),
    replaceClipImageUrlsInDoc,
    replaceClipImageUrlsInMarkdown,
  );

  return {
    render(props: unknown) {
      refCursor = 0;
      effectCursor = 0;
      pendingEffects = [];
      hook(props);
      for (const pending of pendingEffects) {
        const prev = effects[pending.index];
        if (!prev || depsChanged(prev.deps, pending.deps)) {
          if (typeof prev?.cleanup === "function") {
            prev.cleanup();
          }
          const cleanup = pending.effect();
          effects[pending.index] = { deps: pending.deps, cleanup };
        }
      }
    },
    unmount() {
      for (const entry of effects) {
        if (typeof entry?.cleanup === "function") {
          entry.cleanup();
        }
      }
    },
  };
}

const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

describe("useCreateMemoClipRehost", () => {
  test("completes rehost and resets imageOperation to idle even when callbacks change identity mid-creation", async () => {
    const url = "https://mmbiz.qpic.cn/mmbiz_jpg/sample/0";
    const initialMarkdown = `![图片](${url})`;
    const contentJsonRef = { current: markdownToDoc(initialMarkdown) as TiptapDoc };
    const contentMarkdownRef = { current: initialMarkdown };
    const contentSnapshotRef = { current: JSON.stringify(contentJsonRef.current) };
    const dirtyRef = { current: false };
    const draftVersionRef = { current: 0 };
    const clipImagesHandledRef = { current: false };

    const imageOps: Array<"idle" | "creating" | "uploading"> = [];
    const importingStates: boolean[] = [];
    let saveCalls = 0;
    const alertSpy: Array<{ title: string; message?: string }> = [];
    const materializeDeferred = deferred<MemoDetail>();

    const harness = createHookHarness({
      alertSpy,
      rehostSpy: async () => ({
        failedUrls: [],
        replacements: new Map([[url, "/api/v1/resources/res_1/blob"]]),
        uploadedEntries: [],
      }),
    });

    const baseProps = () => ({
      client: {} as never,
      clipImagesHandledRef,
      contentJsonRef,
      contentMarkdownRef,
      contentSnapshotRef,
      dirtyRef,
      draftVersionRef,
      editorReady: true,
      flushEditor: async () => {},
      imageCompressionEnabled: true,
      initialRehostUrls: [url],
      materializeMemoForImage: () => {
        imageOps.push("creating");
        return materializeDeferred.promise;
      },
      pushBodyToEditor: () => {},
      saveMaterializedMemo: async () => {
        saveCalls += 1;
        return null;
      },
      setContentMarkdown: (next: string | ((prev: string) => string)) => {
        contentMarkdownRef.current = typeof next === "function" ? next(contentMarkdownRef.current) : next;
      },
      setDirty: (next: boolean | ((prev: boolean) => boolean)) => {
        dirtyRef.current = typeof next === "function" ? next(dirtyRef.current) : next;
      },
      setImageOperation: (next: "idle" | "creating" | "uploading" | ((prev: "idle" | "creating" | "uploading") => "idle" | "creating" | "uploading")) => {
        const value = typeof next === "function" ? next(imageOps.at(-1) ?? "idle") : next;
        imageOps.push(value);
      },
      setImportingSharedImages: (next: boolean | ((prev: boolean) => boolean)) => {
        const value = typeof next === "function" ? next(importingStates.at(-1) ?? true) : next;
        importingStates.push(value);
      },
      translate: (text: string) => text,
    });

    harness.render(baseProps());
    expect(imageOps).toEqual(["creating"]);

    // Simulate WorkspaceScreen re-rendering (e.g. after queryClient.invalidateQueries)
    // and passing fresh callback identities while materializeMemoForImage is still pending.
    harness.render(baseProps());

    materializeDeferred.resolve({
      id: "memo_1",
      notebookId: "nb_1",
      title: "微信文章",
      contentMarkdown: initialMarkdown,
      contentJson: contentJsonRef.current,
      tags: ["web-clip", "wechat"],
      revision: 1,
      contentHash: "hash_1",
      createdAt: "2026-12-20T07:57:00.000Z",
      updatedAt: "2026-12-20T07:57:00.000Z",
    } as unknown as MemoDetail);

    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(imageOps).toEqual(["creating", "uploading", "idle"]);
    expect(importingStates).toEqual([false]);
    expect(saveCalls).toBe(1);
    expect(contentMarkdownRef.current).toContain("/api/v1/resources/res_1/blob");
    expect(alertSpy).toEqual([]);
    harness.unmount();
  });

  test("resets imageOperation to idle if materializeMemoForImage rejects", async () => {
    const url = "https://mmbiz.qpic.cn/mmbiz_jpg/sample/0";
    const imageOps: Array<"idle" | "creating" | "uploading"> = [];
    const importingStates: boolean[] = [];
    const alertSpy: Array<{ title: string; message?: string }> = [];

    const harness = createHookHarness({
      alertSpy,
      rehostSpy: async () => ({ failedUrls: [], replacements: new Map(), uploadedEntries: [] }),
    });

    harness.render({
      client: {} as never,
      clipImagesHandledRef: { current: false },
      contentJsonRef: { current: markdownToDoc("") },
      contentMarkdownRef: { current: "" },
      contentSnapshotRef: { current: "" },
      dirtyRef: { current: false },
      draftVersionRef: { current: 0 },
      editorReady: true,
      flushEditor: async () => {},
      imageCompressionEnabled: true,
      initialRehostUrls: [url],
      materializeMemoForImage: async () => {
        imageOps.push("creating");
        throw new Error("network down");
      },
      pushBodyToEditor: () => {},
      saveMaterializedMemo: async () => null,
      setContentMarkdown: () => {},
      setDirty: () => {},
      setImageOperation: (next: "idle" | "creating" | "uploading") => {
        if (typeof next === "string") imageOps.push(next);
      },
      setImportingSharedImages: (next: boolean) => {
        if (typeof next === "boolean") importingStates.push(next);
      },
      translate: (text: string) => text,
    });

    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(imageOps).toEqual(["creating", "idle"]);
    expect(importingStates).toEqual([false]);
    expect(alertSpy).toHaveLength(1);
    expect(alertSpy[0]?.title).toBe("图片转存失败");
    harness.unmount();
  });
});
