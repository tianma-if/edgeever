import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
  hasPersistableMobileNewMemoContent,
  isMobileEditorDocEmpty,
  resolveEditorCloseAction,
  shouldDiscardBlankMobileNewMemo,
} from "./mobile-editor-close";

describe("resolveEditorCloseAction", () => {
  test("runs close immediately when idle", () => {
    expect(resolveEditorCloseAction({ closeInFlight: false, saving: false, uploading: false })).toBe("run");
  });

  test("remembers a back tap while a save is already in flight", () => {
    expect(resolveEditorCloseAction({ closeInFlight: false, saving: true, uploading: false })).toBe("defer");
  });

  test("ignores duplicate taps while close is already running", () => {
    expect(resolveEditorCloseAction({ closeInFlight: true, saving: false, uploading: false })).toBe("defer");
    expect(resolveEditorCloseAction({ closeInFlight: true, saving: true, uploading: false })).toBe("defer");
  });

  test("does not leave while an upload is in progress", () => {
    expect(resolveEditorCloseAction({ closeInFlight: false, saving: false, uploading: true })).toBe("block");
  });
});

describe("shouldDiscardBlankMobileNewMemo", () => {
  const emptyDoc = { type: "doc", content: [{ type: "paragraph" }] };

  test("discards a brand-new blank note with empty or whitespace-only fields", () => {
    expect(
      shouldDiscardBlankMobileNewMemo({
        title: "",
        defaultTitle: "无标题笔记",
        contentMarkdown: "",
        contentJson: emptyDoc,
        tags: [],
        hasMaterializedMemo: false,
        importingSharedImages: false,
      }),
    ).toBe(true);

    expect(
      shouldDiscardBlankMobileNewMemo({
        title: "   \n ",
        defaultTitle: "无标题笔记",
        contentMarkdown: "   ",
        contentJson: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "  \n" }] }] },
        tags: [],
        hasMaterializedMemo: false,
        importingSharedImages: false,
      }),
    ).toBe(true);

    expect(
      shouldDiscardBlankMobileNewMemo({
        title: "无标题笔记",
        defaultTitle: "无标题笔记",
        contentMarkdown: "",
        contentJson: emptyDoc,
        tags: [],
        hasMaterializedMemo: false,
        importingSharedImages: false,
      }),
    ).toBe(true);
  });

  test("keeps notes with title, body text, tags, media/block nodes, materialized memo, or active share imports", () => {
    expect(
      shouldDiscardBlankMobileNewMemo({
        title: "Meeting",
        defaultTitle: "无标题笔记",
        contentMarkdown: "",
        contentJson: emptyDoc,
        tags: [],
        hasMaterializedMemo: false,
        importingSharedImages: false,
      }),
    ).toBe(false);

    expect(
      shouldDiscardBlankMobileNewMemo({
        title: "",
        defaultTitle: "无标题笔记",
        contentMarkdown: "hello",
        contentJson: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "hello" }] }] },
        tags: [],
        hasMaterializedMemo: false,
        importingSharedImages: false,
      }),
    ).toBe(false);

    expect(
      shouldDiscardBlankMobileNewMemo({
        title: "",
        defaultTitle: "无标题笔记",
        contentMarkdown: "",
        contentJson: emptyDoc,
        tags: ["inbox"],
        hasMaterializedMemo: false,
        importingSharedImages: false,
      }),
    ).toBe(false);

    expect(isMobileEditorDocEmpty({ type: "doc", content: [{ type: "image", attrs: { src: "x" } }] })).toBe(false);
    expect(isMobileEditorDocEmpty({ type: "doc", content: [{ type: "horizontalRule" }] })).toBe(false);

    expect(
      shouldDiscardBlankMobileNewMemo({
        title: "",
        defaultTitle: "无标题笔记",
        contentMarkdown: "",
        contentJson: emptyDoc,
        tags: [],
        hasMaterializedMemo: true,
        importingSharedImages: false,
      }),
    ).toBe(false);

    expect(
      shouldDiscardBlankMobileNewMemo({
        title: "",
        defaultTitle: "无标题笔记",
        contentMarkdown: "",
        contentJson: emptyDoc,
        tags: [],
        hasMaterializedMemo: false,
        importingSharedImages: true,
      }),
    ).toBe(false);
  });

  test("wires blank-create discard into CreateMemoModal back & hardwareBackPress paths", () => {
    const editorsSource = readFileSync(new URL("../screens/WorkspaceEditors.tsx", import.meta.url), "utf8");
    const createMemoSource = editorsSource.slice(
      editorsSource.indexOf("export const CreateMemoModal ="),
      editorsSource.indexOf("export const RichEditorModal ="),
    );

    expect(createMemoSource).toContain("shouldDiscardBlankMobileNewMemo");
    expect(createMemoSource).toContain("onDismissRef.current()");
    expect(createMemoSource).toContain("void requestCloseRef.current()");
  });

  test("identifies persistable content for auto-saving non-empty new notes", () => {
    expect(
      hasPersistableMobileNewMemoContent({
        title: "",
        defaultTitle: "无标题笔记",
        contentMarkdown: "",
        contentJson: emptyDoc,
        tags: [],
      }),
    ).toBe(false);

    expect(
      hasPersistableMobileNewMemoContent({
        title: "无标题笔记",
        defaultTitle: "无标题笔记",
        contentMarkdown: "   ",
        contentJson: emptyDoc,
        tags: [],
      }),
    ).toBe(false);

    expect(
      hasPersistableMobileNewMemoContent({
        title: "Quick thought",
        defaultTitle: "无标题笔记",
        contentMarkdown: "",
        contentJson: emptyDoc,
        tags: [],
      }),
    ).toBe(true);

    expect(
      hasPersistableMobileNewMemoContent({
        title: "",
        defaultTitle: "无标题笔记",
        contentMarkdown: "Buy milk",
        contentJson: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Buy milk" }] }] },
        tags: [],
      }),
    ).toBe(true);

    expect(
      hasPersistableMobileNewMemoContent({
        title: "",
        defaultTitle: "无标题笔记",
        contentMarkdown: "",
        contentJson: { type: "doc", content: [{ type: "image", attrs: { src: "/api/v1/resources/1/blob" } }] },
        tags: [],
      }),
    ).toBe(true);
  });
});
