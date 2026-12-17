import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { markdownToDoc } from "@edgeever/shared/mobile-native";
import {
  applyMobileEditorUpload,
  cancelMobileEditorUpload,
  editorContentContainsResource,
  ensureUploadedResourcesInEditorContent,
  flushMobileEditor,
} from "./mobile-editor-controller";

const ref = <T>(current: T) => ({ current });

describe("mobile editor controller", () => {
  test("resolves a flush when the editor acknowledges it", async () => {
    const resolver = ref<(() => void) | null>(null);
    let flushCount = 0;
    const editor = ref({
      flush: () => {
        flushCount += 1;
        resolver.current?.();
      },
    } as never);

    await flushMobileEditor(editor, resolver, 50);
    expect(flushCount).toBe(1);
    expect(resolver.current).toBeNull();
  });

  test("times out a flush when the WebView does not acknowledge it", async () => {
    const resolver = ref<(() => void) | null>(null);
    const editor = ref({ flush: () => {} } as never);

    await flushMobileEditor(editor, resolver, 0);
    expect(resolver.current).toBeNull();
  });

  test("routes image and attachment uploads to the matching editor command", () => {
    const calls: string[] = [];
    const editor = ref({
      completeImageUpload: (id: string, url: string, name: string) => calls.push(`image:${id}:${url}:${name}`),
      appendAttachment: (url: string, name: string, mimeType: string, byteSize: number) =>
        calls.push(`attachment:${url}:${name}:${mimeType}:${byteSize}`),
      cancelImageUpload: (id: string) => calls.push(`cancel:${id}`),
    } as never);

    applyMobileEditorUpload(editor, { kind: "image", url: "/image", filename: "photo.jpg" }, "upload-1", "fallback");
    applyMobileEditorUpload(editor, { kind: "image", url: "/sniffed-image" }, null, "sniffed.jpg");
    applyMobileEditorUpload(editor, {
      kind: "file",
      url: "/file",
      mimeType: "application/pdf",
      byteSize: 2048,
    }, null, "document.pdf");
    cancelMobileEditorUpload(editor, "upload-2");
    cancelMobileEditorUpload(editor, null);

    expect(calls).toEqual([
      "image:upload-1:/image:photo.jpg",
      "image::/sniffed-image:sniffed.jpg",
      "attachment:/file:document.pdf:application/pdf:2048",
      "cancel:upload-2",
    ]);
  });

  test("keeps rich editor JSON untouched when uploaded resources already flushed", () => {
    const markdown = "![shared.jpg](/api/v1/resources/res_abc123/blob)";
    const doc = markdownToDoc(markdown);
    expect(editorContentContainsResource(doc, markdown, {
      id: "res_abc123",
      url: "https://notes.example.com/api/v1/resources/res_abc123/blob",
    })).toBe(true);

    const ensured = ensureUploadedResourcesInEditorContent({
      contentJson: doc,
      contentMarkdown: markdown,
      resources: [{
        fallbackFilename: "shared.jpg",
        resource: {
          id: "res_abc123",
          kind: "image",
          url: "/api/v1/resources/res_abc123/blob",
          filename: "shared.jpg",
        },
      }],
    });
    expect(ensured.changed).toBe(false);
    expect(ensured.contentJson).toBe(doc);
    expect(ensured.contentMarkdown).toBe(markdown);
  });

  test("recovers uploaded images and attachments when a backgrounded WebView flush times out empty", () => {
    const emptyDoc = markdownToDoc("");
    const ensured = ensureUploadedResourcesInEditorContent({
      attachmentPrefix: "附件：",
      contentJson: emptyDoc,
      contentMarkdown: "",
      resources: [
        {
          fallbackFilename: "wechat.jpg",
          resource: {
            id: "res_img_1",
            kind: "image",
            url: "/api/v1/resources/res_img_1/blob",
            filename: "wechat.jpg",
          },
        },
        {
          fallbackFilename: "report.pdf",
          resource: {
            id: "res_file_2",
            kind: "file",
            url: "/api/v1/resources/res_file_2/blob",
            filename: "report.pdf",
          },
        },
      ],
    });

    expect(ensured.changed).toBe(true);
    expect(ensured.contentMarkdown).toContain("![wechat.jpg](/api/v1/resources/res_img_1/blob)");
    expect(ensured.contentMarkdown).toContain("[附件：report.pdf](/api/v1/resources/res_file_2/blob)");
    expect(editorContentContainsResource(ensured.contentJson, ensured.contentMarkdown, {
      id: "res_img_1",
      url: "/api/v1/resources/res_img_1/blob",
    })).toBe(true);
    expect(editorContentContainsResource(ensured.contentJson, ensured.contentMarkdown, {
      id: "res_file_2",
      url: "/api/v1/resources/res_file_2/blob",
    })).toBe(true);
  });

  test("persists materialized create-note uploads immediately instead of marking AsyncStorage drafts as saved", () => {
    const editorsSource = readFileSync(new URL("../screens/WorkspaceEditors.tsx", import.meta.url), "utf8");
    const screenSource = readFileSync(new URL("../screens/WorkspaceScreen.tsx", import.meta.url), "utf8");
    const createMemoSource = editorsSource.slice(
      editorsSource.indexOf("export const CreateMemoModal ="),
      editorsSource.indexOf("export const RichEditorModal ="),
    );

    expect(screenSource).toContain("updateMutation={localUpdateMemoMutation}");
    expect(createMemoSource).toContain("await persistUploadedResources([entry])");
    expect(createMemoSource).toContain("await persistUploadedResources(entries)");
    expect(createMemoSource).toContain("await saveMaterializedMemo()");
    expect(createMemoSource).toContain("if (materializedSavePromiseRef.current)");
    expect(createMemoSource).not.toContain("if (written && !submitStartedRef.current && draftVersionRef.current === draftVersion) {\n          setDirty(false);");
  });

  test("auto-persists non-empty new notes and flushes local-first on background across mobile editors", () => {
    const editorsSource = readFileSync(new URL("../screens/WorkspaceEditors.tsx", import.meta.url), "utf8");
    const richEditorHookSource = readFileSync(new URL("../hooks/useMobileRichEditor.ts", import.meta.url), "utf8");
    const screenSource = readFileSync(new URL("../screens/WorkspaceScreen.tsx", import.meta.url), "utf8");
    const tiptapSource = readFileSync(new URL("../components/LocalTiptapEditor.tsx", import.meta.url), "utf8");
    const createMemoSource = editorsSource.slice(
      editorsSource.indexOf("export const CreateMemoModal ="),
      editorsSource.indexOf("export const RichEditorModal ="),
    );
    const richEditorModalSource = editorsSource.slice(
      editorsSource.indexOf("export const RichEditorModal ="),
    );

    // CreateMemoModal: auto-creates local memo on autosave and background without writing legacy new draft.
    expect(createMemoSource).toContain("saveMaterializedMemo({ allowCreateLocal: true })");
    expect(createMemoSource).toContain("saveMaterializedMemo({ allowCreateLocal: true, localOnly: true })");
    expect(createMemoSource).toContain("hasPersistableMobileNewMemoContent");
    expect(createMemoSource).not.toContain("writeMobileNewMemoDraft");
    // Image materialization reuses / remaps already-persisted local: memos instead of creating duplicates.
    expect(createMemoSource).toContain("resolveLocalMemo(dataScope,");
    expect(createMemoSource).toContain("replaceLocalMemoId(dataScope, existing.id, response.memo)");

    // Existing-note editors flush local-first on AppState change even within WebView debounce.
    expect(richEditorHookSource).toContain("save({ localOnly: true })");
    expect(richEditorHookSource).toContain("flushMobileEditor(editorRef, flushResolverRef, 300)");
    expect(richEditorModalSource).toContain("AppState.addEventListener(\"change\"");
    expect(richEditorModalSource).toContain("save({ localOnly: true })");

    // WorkspaceScreen localOnly path persists to SQLite + outbox without waiting for online HTTP.
    expect(screenSource).toContain("localOnly = false");
    expect(screenSource).toContain("if (!localOnly && client && !syncBaseMemo.id.startsWith(\"local:\"))");

    // WebView flushes pending debounced edits on blur in addition to pagehide / visibilitychange.
    expect(tiptapSource).toContain("window.addEventListener(\"blur\", handleBlur)");
  });
});
