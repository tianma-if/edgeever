import { describe, expect, test } from "bun:test";
import { getSchema } from "@tiptap/core";
import { EditorState, TextSelection } from "@tiptap/pm/state";
import {
  MOBILE_EDITOR_ACTIVE_FLAGS,
  MOBILE_EDITOR_TOOLBAR_ACTIONS,
  executeMobileBlockAction,
  filterMobileSlashCommands,
  findEditorPosForTextOffset,
  getMobileEditorCopy,
  getMobileEditorInputAttributes,
  getMobileEditorImageScaleLabel,
  getMobileEditorImageWidthPresetLabel,
  getMobileEditorPlaceholder,
  getMobileEditorToolbarActionLabel,
  getMobileEditorToolbarLabel,
  getMobileSlashTrigger,
  isInteractiveViewerBodyTarget,
  isViewerTapWithinThreshold,
  resolveEditorFocusPosition,
  resolveViewerBodyCursorTarget,
  snapEditorTextPosition,
} from "./mobile-editor.ts";
import { createEdgeEverDocumentExtensions, markdownToDoc } from "./index.ts";
import { createEdgeEverMarkdownMathematics } from "./mathematics-markdown.ts";

describe("mobile editor contract", () => {
  test("keeps undo and redo at the start of the mobile toolbar", () => {
    expect(MOBILE_EDITOR_TOOLBAR_ACTIONS.map(({ id }) => id)).toEqual([
      "undo",
      "redo",
      "image",
      "bold",
      "heading1",
      "heading2",
      "heading3",
      "bulletList",
      "orderedList",
      "taskList",
      "increaseListIndent",
      "decreaseListIndent",
      "blockquote",
      "codeBlock",
      "table",
      "details",
      "horizontalRule",
    ]);
    expect(MOBILE_EDITOR_TOOLBAR_ACTIONS.find(({ id }) => id === "bold")?.activeFlag).toBe(
      MOBILE_EDITOR_ACTIVE_FLAGS.bold
    );
  });

  test("provides the same localized copy to both mobile clients", () => {
    expect(getMobileEditorPlaceholder("zh-CN")).toBe("开始记录...");
    expect(getMobileEditorPlaceholder("en-US")).toBe("Start writing...");
    expect(getMobileEditorToolbarLabel("zh-CN")).toBe("编辑器工具栏");
    expect(getMobileEditorToolbarActionLabel("undo", "zh-CN")).toBe("撤销");
    expect(getMobileEditorToolbarActionLabel("redo", "en-US")).toBe("Redo");
    expect(getMobileEditorToolbarActionLabel("undo", "ja")).toBe("元に戻す");
    expect(getMobileEditorToolbarActionLabel("bulletList", "en-US")).toBe("Bullet list");
    expect(getMobileEditorToolbarActionLabel("taskList", "zh-CN")).toBe("任务清单");
    expect(getMobileEditorToolbarActionLabel("increaseListIndent", "zh-CN")).toBe("增加列表层级（Tab）");
    expect(getMobileEditorToolbarActionLabel("decreaseListIndent", "en-US")).toBe("Decrease list level (Shift + Tab)");
    expect(getMobileEditorImageScaleLabel("zh-CN")).toBe("图片显示尺寸");
    expect(getMobileEditorImageWidthPresetLabel("medium", "en-US")).toBe("Medium");
  });

  test("keeps mobile typing assistance enabled", () => {
    expect(getMobileEditorInputAttributes("editor-content")).toEqual({
      autocapitalize: "sentences",
      autocomplete: "on",
      autocorrect: "on",
      class: "editor-content",
      inputmode: "text",
      spellcheck: "true",
    });
  });
});

const collectCopyKeys = (value, prefix = "") =>
  typeof value === "string"
    ? [prefix]
    : Object.entries(value).flatMap(([key, child]) => collectCopyKeys(child, prefix ? `${prefix}.${key}` : key));

describe("mobile editor copy", () => {
  test("ships the same keys for every locale", () => {
    const englishKeys = collectCopyKeys(getMobileEditorCopy("en-US"));
    for (const locale of ["zh-CN", "ja", "pl", "ru"]) {
      expect({ locale, keys: collectCopyKeys(getMobileEditorCopy(locale)) }).toEqual({ locale, keys: englishKeys });
    }
  });

  test("localizes editor overlays instead of falling back to English", () => {
    expect(getMobileEditorCopy("pl").codeBlock.copy).toBe("Kopiuj kod");
    expect(getMobileEditorCopy("ja").codeBlock.copy).toBe("コードをコピー");
    expect(getMobileEditorCopy("zh-CN").codeBlock.copy).toBe("复制代码");
    expect(getMobileEditorCopy("ru").codeBlock.copy).toBe("Копировать код");
  });
});

describe("viewer body tap-to-edit helpers", () => {
  const schema = getSchema(
    createEdgeEverDocumentExtensions({
      mathematics: createEdgeEverMarkdownMathematics(),
      markdown: true,
    })
  );

  const buildDoc = (markdown) => schema.nodeFromJSON(markdownToDoc(markdown));

  test("snaps out-of-bounds and boundary positions to valid inline cursor positions", () => {
    const doc = buildDoc("First paragraph\n\nSecond paragraph");
    expect(snapEditorTextPosition(doc, -5)).toBe(1);
    expect(snapEditorTextPosition(doc, 9999)).toBe(doc.content.size - 1);
    const secondStart = findEditorPosForTextOffset(doc, "First paragraph\n".length);
    expect(doc.resolve(secondStart).parent.textContent).toBe("Second paragraph");
  });

  test("resolves viewer click coordinates via posAtCoords and falls back to textOffset when doc structure shifts", () => {
    const viewerDoc = buildDoc("Alpha\n\nBeta gamma\n\nDelta");
    const targetPos = findEditorPosForTextOffset(viewerDoc, "Alpha\nBeta ".length);
    const fakeViewerEditor = {
      state: { doc: viewerDoc },
      view: {
        posAtCoords: () => ({ pos: targetPos, inside: -1 }),
        dom: { getBoundingClientRect: () => ({ top: 0, bottom: 300 }) },
      },
    };
    const fakeScroll = {
      scrollTop: 120,
      getBoundingClientRect: () => ({ top: 40 }),
    };

    const captured = resolveViewerBodyCursorTarget(fakeViewerEditor, {
      clientX: 90,
      clientY: 180,
      scrollContainer: fakeScroll,
    });
    expect(captured).toEqual({
      pos: targetPos,
      textOffset: "Alpha\nBeta ".length,
      viewportOffsetY: 140,
      scrollTop: 120,
    });

    const sameDocEditor = { state: { doc: viewerDoc } };
    expect(resolveEditorFocusPosition(sameDocEditor, captured)).toBe(targetPos);

    // Simulate slightly different node wrapping before the tapped paragraph.
    const shiftedDoc = buildDoc("> Alpha\n\nBeta gamma\n\nDelta");
    const shiftedEditor = { state: { doc: shiftedDoc } };
    const fallbackPos = resolveEditorFocusPosition(shiftedEditor, {
      pos: 1,
      textOffset: captured.textOffset,
    });
    const textBefore = shiftedDoc.textBetween(0, fallbackPos, "\n", "\n");
    expect(textBefore).toBe("Alpha\nBeta ");
  });

  test("falls back to start or end when posAtCoords misses outside document text", () => {
    const doc = buildDoc("Top line\n\nBottom line");
    const fakeEditor = {
      state: { doc },
      view: {
        posAtCoords: () => null,
        dom: { getBoundingClientRect: () => ({ top: 100, bottom: 260 }) },
      },
    };
    const topTarget = resolveViewerBodyCursorTarget(fakeEditor, { clientX: 20, clientY: 90 });
    expect(topTarget.pos).toBe(1);
    const bottomTarget = resolveViewerBodyCursorTarget(fakeEditor, { clientX: 20, clientY: 420 });
    expect(bottomTarget.pos).toBe(doc.content.size - 1);
  });

  test("filters interactive viewer targets and enforces tap move/duration thresholds", () => {
    const matchingTarget = (selectorMatch) => ({
      closest: (selector) => (selector.includes(selectorMatch) ? {} : null),
    });
    expect(isInteractiveViewerBodyTarget(matchingTarget("a"))).toBe(true);
    expect(isInteractiveViewerBodyTarget(matchingTarget(".edgeever-image-node"))).toBe(true);
    expect(isInteractiveViewerBodyTarget(null)).toBe(false);
    expect(isInteractiveViewerBodyTarget({ closest: () => null })).toBe(false);

    expect(
      isViewerTapWithinThreshold({ startX: 10, startY: 20, endX: 14, endY: 25, durationMs: 120 })
    ).toBe(true);
    expect(
      isViewerTapWithinThreshold({ startX: 10, startY: 20, endX: 30, endY: 20, durationMs: 120 })
    ).toBe(false);
    expect(
      isViewerTapWithinThreshold({ startX: 10, startY: 20, endX: 10, endY: 20, durationMs: 520 })
    ).toBe(false);
  });
});

describe("mobile slash command and block execution helpers", () => {
  const schema = getSchema(
    createEdgeEverDocumentExtensions({
      mathematics: createEdgeEverMarkdownMathematics(),
      markdown: true,
    })
  );

  test("detects slash triggers at start of paragraph or after whitespace", () => {
    const startDoc = schema.nodeFromJSON(markdownToDoc("/hea"));
    const s1 = EditorState.create({ doc: startDoc, selection: TextSelection.create(startDoc, 5) });
    expect(getMobileSlashTrigger(s1)).toEqual({ from: 1, to: 5, query: "hea" });

    const midDoc = schema.nodeFromJSON(markdownToDoc("hello /tab"));
    const s2 = EditorState.create({ doc: midDoc, selection: TextSelection.create(midDoc, 11) });
    expect(getMobileSlashTrigger(s2)).toEqual({ from: 7, to: 11, query: "tab" });

    const urlDoc = schema.nodeFromJSON(markdownToDoc("https://edgeever.dev/test"));
    const s3 = EditorState.create({ doc: urlDoc, selection: TextSelection.create(urlDoc, 25) });
    expect(getMobileSlashTrigger(s3)).toBeNull();

    const codeDoc = schema.nodeFromJSON(markdownToDoc("```ts\n/h1\n```"));
    const s4 = EditorState.create({ doc: codeDoc, selection: TextSelection.create(codeDoc, 4) });
    expect(getMobileSlashTrigger(s4)).toBeNull();
  });

  test("filters slash commands across localized labels and aliases", () => {
    expect(filterMobileSlashCommands("", "zh-CN").length).toBeGreaterThanOrEqual(10);
    expect(filterMobileSlashCommands("h2", "en-US").map((item) => item.id)).toContain("heading2");
    expect(filterMobileSlashCommands("表格", "zh-CN").map((item) => item.id)).toEqual(["table"]);
    expect(filterMobileSlashCommands("not-a-command", "en-US")).toEqual([]);
  });

  test("dispatches block action commands cleanly", () => {
    const calls = [];
    const chain = {
      focus: () => chain,
      toggleHeading: (opts) => { calls.push(["heading", opts]); return chain; },
      toggleOrderedList: () => { calls.push(["orderedList"]); return chain; },
      toggleCodeBlock: () => { calls.push(["codeBlock"]); return chain; },
      insertTable: (opts) => { calls.push(["table", opts]); return chain; },
      setDetails: () => { calls.push(["details"]); return chain; },
      run: () => true,
    };
    const fakeEditor = { isActive: () => false, chain: () => chain };
    expect(executeMobileBlockAction(fakeEditor, "heading2")).toBe(true);
    expect(executeMobileBlockAction(fakeEditor, "orderedList")).toBe(true);
    expect(executeMobileBlockAction(fakeEditor, "codeBlock")).toBe(true);
    expect(executeMobileBlockAction(fakeEditor, "table")).toBe(true);
    expect(executeMobileBlockAction(fakeEditor, "details")).toBe(true);
    expect(calls).toEqual([
      ["heading", { level: 2 }],
      ["orderedList"],
      ["codeBlock"],
      ["table", { rows: 3, cols: 3, withHeaderRow: true }],
      ["details"],
    ]);
  });
});
