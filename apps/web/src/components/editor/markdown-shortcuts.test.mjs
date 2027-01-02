import { describe, expect, test } from "bun:test";
import { Editor } from "@tiptap/core";
import { createEdgeEverDocumentExtensions, docToMarkdown } from "@edgeever/shared";
import { createEdgeEverMathematics } from "@edgeever/shared/mathematics";
import { ensureTestWindowDom } from "../../lib/restore-test-global.mjs";

const createEditor = (content = { type: "doc", content: [{ type: "paragraph" }] }, mathOptions) => {
  ensureTestWindowDom();
  const editor = new Editor({
    extensions: createEdgeEverDocumentExtensions({
      mathematics: createEdgeEverMathematics(mathOptions),
    }),
    content,
  });
  editor.view.updateState(editor.state.reconfigure({
    plugins: editor.extensionManager.plugins,
  }));
  return editor;
};

const typeText = (editor, text) => {
  // Headless Bun never mounts an EditorView, so call the input-rule plugins
  // with the same state and dispatch the real view proxy already exposes.
  const plugins = editor.extensionManager.plugins;
  for (const char of text) {
    const { from, to } = editor.state.selection;
    const view = {
      composing: false,
      state: editor.state,
      dispatch: (transaction) => editor.view.dispatch(transaction),
    };
    let handled = false;
    for (const plugin of plugins) {
      const handleTextInput = plugin.props?.handleTextInput;
      if (handleTextInput?.call(plugin, view, from, to, char)) {
        handled = true;
        break;
      }
    }
    if (!handled) editor.view.dispatch(editor.state.tr.insertText(char, from, to));
  }
};

const pastePlainText = (editor, text) => {
  const { schema } = editor;
  const nodes = text.split("\n").map((line) => (
    line ? schema.nodes.paragraph.create(null, schema.text(line)) : schema.nodes.paragraph.create()
  ));
  editor.view.dispatch(
    editor.state.tr
      .replaceWith(0, editor.state.doc.content.size, nodes)
      .setMeta("uiEvent", "paste"),
  );
};

const paragraphText = (node) => node.content?.filter((child) => child.type === "text").map((child) => child.text).join("") ?? "";

describe("checklist typing", () => {
  test("turns - [ ] into an empty task and keeps the following words in that task", () => {
    const editor = createEditor();
    typeText(editor, "- [ ] buy milk");

    expect(editor.getJSON().content[0]).toEqual({
      type: "taskList",
      content: [{
        type: "taskItem",
        attrs: { checked: false },
        content: [{ type: "paragraph", content: [{ type: "text", text: "buy milk" }] }],
      }],
    });
    expect(docToMarkdown(editor.getJSON())).toContain("- [ ] buy milk");
    editor.destroy();
  });

  test("turns * [x] and + [X] into checked tasks", () => {
    const star = createEditor();
    typeText(star, "* [x] ");
    expect(star.getJSON().content[0].content[0].attrs.checked).toBe(true);

    const plus = createEditor();
    typeText(plus, "+ [X] ");
    expect(plus.getJSON().content[0].content[0].attrs.checked).toBe(true);
    star.destroy();
    plus.destroy();
  });

  test("splits only the marked bullet out of a list and keeps the surrounding items", () => {
    const editor = createEditor({
      type: "doc",
      content: [{
        type: "bulletList",
        content: [
          { type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "a" }] }] },
          { type: "listItem", content: [{ type: "paragraph" }] },
          { type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "c" }] }] },
        ],
      }],
    });
    let cursor = null;
    editor.state.doc.descendants((node, pos) => {
      if (cursor !== null) return false;
      if (node.type.name === "paragraph" && node.content.size === 0) {
        cursor = pos + 1;
        return false;
      }
    });
    editor.commands.setTextSelection(cursor);
    typeText(editor, "[ ] ");

    expect(editor.getJSON().content.map((node) => node.type)).toEqual(["bulletList", "taskList", "bulletList", "paragraph"]);
    expect(paragraphText(editor.getJSON().content[0].content[0].content[0])).toBe("a");
    expect(editor.getJSON().content[1].content[0].attrs.checked).toBe(false);
    expect(paragraphText(editor.getJSON().content[2].content[0].content[0])).toBe("c");
    editor.destroy();
  });

  test("converts a bullet that already has text when the marker is typed at its start", () => {
    const editor = createEditor({
      type: "doc",
      content: [{
        type: "bulletList",
        content: [{
          type: "listItem",
          content: [{ type: "paragraph", content: [{ type: "text", text: "beta" }] }],
        }],
      }],
    });
    let cursor = null;
    editor.state.doc.descendants((node, pos) => {
      if (cursor !== null) return false;
      if (node.type.name === "paragraph") {
        cursor = pos + 1;
        return false;
      }
    });
    editor.commands.setTextSelection(cursor);
    typeText(editor, "[ ] ");

    expect(editor.getJSON().content[0].type).toBe("taskList");
    expect(paragraphText(editor.getJSON().content[0].content[0].content[0])).toBe("beta");
    editor.destroy();
  });

  test("still turns a plain [ ] into a task and leaves ordered lists unchanged", () => {
    const plain = createEditor();
    typeText(plain, "[ ] ");
    expect(plain.getJSON().content[0].type).toBe("taskList");

    const ordered = createEditor();
    typeText(ordered, "1. [ ] ");
    expect(ordered.getJSON().content[0].type).toBe("orderedList");
    expect(paragraphText(ordered.getJSON().content[0].content[0].content[0])).toBe("[ ] ");
    plain.destroy();
    ordered.destroy();
  });

  test("joins the converted item with a task list on either side", () => {
    const editor = createEditor({
      type: "doc",
      content: [
        {
          type: "taskList",
          content: [{
            type: "taskItem",
            attrs: { checked: false },
            content: [{ type: "paragraph", content: [{ type: "text", text: "a" }] }],
          }],
        },
        {
          type: "bulletList",
          content: [{ type: "listItem", content: [{ type: "paragraph" }] }],
        },
        {
          type: "taskList",
          content: [{
            type: "taskItem",
            attrs: { checked: true },
            content: [{ type: "paragraph", content: [{ type: "text", text: "c" }] }],
          }],
        },
      ],
    });
    let cursor = null;
    editor.state.doc.descendants((node, pos) => {
      if (cursor !== null) return false;
      if (node.type.name === "paragraph" && node.content.size === 0) {
        cursor = pos + 1;
        return false;
      }
    });
    editor.commands.setTextSelection(cursor);
    typeText(editor, "[x] ");

    const taskList = editor.getJSON().content[0];
    expect(taskList.type).toBe("taskList");
    expect(taskList.content.map((item) => item.attrs.checked)).toEqual([false, true, true]);
    expect(taskList.content.map((item) => paragraphText(item.content[0]))).toEqual(["a", "", "c"]);
    editor.destroy();
  });

  test("undoes the checklist conversion", () => {
    const editor = createEditor();
    typeText(editor, "- [ ] ");
    expect(editor.getJSON().content[0].type).toBe("taskList");
    expect(editor.commands.undo()).toBe(true);
    expect(docToMarkdown(editor.getJSON())).not.toContain("- [ ]");
    editor.destroy();
  });
});

describe("formula typing and pasting", () => {
  test("reads the latest numeric preference without remounting the editor", () => {
    let enabled = false;
    const editor = createEditor(undefined, { numericInlineMath: () => enabled });
    typeText(editor, "Price $20$ ");
    enabled = true;
    typeText(editor, "then $2$");
    expect(editor.getJSON().content[0].content).toEqual([
      { type: "text", text: "Price $20$ then " },
      { type: "inlineMath", attrs: { latex: "2" } },
    ]);
    typeText(editor, " Fee $20, $3$");
    expect(editor.getJSON().content[0].content.slice(-2)).toEqual([
      { type: "text", text: " Fee $20, " },
      { type: "inlineMath", attrs: { latex: "3" } },
    ]);
    pastePlainText(editor, "Price $20, then $2$ and $0.5$");
    expect(editor.getJSON().content[0].content.filter((n) => n.type === "inlineMath").map((n) => n.attrs.latex))
      .toEqual(["2", "0.5"]);
    enabled = false;
    pastePlainText(editor, "Price $20$");
    expect(editor.getJSON().content[0].content).toEqual([{ type: "text", text: "Price $20$" }]);
    editor.destroy();
  });

  test("turns $latex$ into inline math and leaves currency as text", () => {
    const editor = createEditor();
    typeText(editor, "Euler $e=mc^2$ and $100$.");

    const content = editor.getJSON().content[0].content;
    expect(content).toEqual([
      { type: "text", text: "Euler " },
      { type: "inlineMath", attrs: { latex: "e=mc^2" } },
      { type: "text", text: " and $100$." },
    ]);
    expect(docToMarkdown(editor.getJSON())).toBe("Euler $e=mc^2$ and \\$100\\$.");
    editor.destroy();
  });

  test("turns a paragraph of $$latex$$ into display math and ignores $$ inside a sentence", () => {
    const block = createEditor();
    typeText(block, "$$c+d$$next");
    expect(block.getJSON().content[0]).toMatchObject({
      type: "blockMath",
      attrs: { latex: "c+d" },
    });
    expect(block.getJSON().content[1]).toEqual({
      type: "paragraph",
      content: [{ type: "text", text: "next" }],
    });

    const inline = createEditor();
    typeText(inline, "hello $$x$$");
    expect(inline.getJSON().content[0].content).toEqual([{ type: "text", text: "hello $$x$$" }]);
    block.destroy();
    inline.destroy();
  });

  test("does not convert dollars typed in a code block", () => {
    const editor = createEditor({
      type: "doc",
      content: [{ type: "codeBlock", content: [{ type: "text", text: "before " }] }],
    });
    let cursor = null;
    editor.state.doc.descendants((node, pos) => {
      if (cursor !== null) return false;
      if (node.isText) {
        cursor = pos + node.text.length;
        return false;
      }
    });
    editor.commands.setTextSelection(cursor);
    typeText(editor, "$x$");
    expect(editor.getJSON().content[0].type).toBe("codeBlock");
    expect(editor.getJSON().content[0].content[0].text).toBe("before $x$");
    editor.destroy();
  });

  test("converts only math delimiters when plain text is pasted", () => {
    const editor = createEditor();
    pastePlainText(editor, [
      "See $a+b$ and $100$.",
      "$$c+d$$",
      "- not a list",
      "# not a heading",
    ].join("\n"));

    const content = editor.getJSON().content;
    expect(content[0].content).toEqual([
      { type: "text", text: "See " },
      { type: "inlineMath", attrs: { latex: "a+b" } },
      { type: "text", text: " and $100$." },
    ]);
    expect(content[1]).toMatchObject({ type: "blockMath", attrs: { latex: "c+d" } });
    expect(content[2]).toEqual({
      type: "paragraph",
      content: [{ type: "text", text: "- not a list" }],
    });
    expect(content[3]).toEqual({
      type: "paragraph",
      content: [{ type: "text", text: "# not a heading" }],
    });
    editor.destroy();
  });

  test("leaves the caret after a pasted display formula", () => {
    const editor = createEditor();
    pastePlainText(editor, "$$c+d$$");
    expect(editor.getJSON().content[0]).toMatchObject({
      type: "blockMath",
      attrs: { latex: "c+d" },
    });
    expect(editor.state.selection.$from.parent.type.name).toBe("paragraph");
    typeText(editor, "next");
    expect(editor.getJSON().content[0].type).toBe("blockMath");
    expect(editor.getJSON().content[1].content).toEqual([{ type: "text", text: "next" }]);
    editor.destroy();
  });

  test("leaves dollars inside a pasted code block as text", () => {
    const editor = createEditor();
    const { schema } = editor;
    const nodes = [
      schema.nodes.paragraph.create(null, schema.text("See $a$")),
      schema.nodes.codeBlock.create(null, schema.text("const value = $a$;")),
    ];
    editor.view.dispatch(
      editor.state.tr
        .replaceWith(0, editor.state.doc.content.size, nodes)
        .setMeta("uiEvent", "paste"),
    );

    const content = editor.getJSON().content;
    expect(content[0].content[1]).toMatchObject({ type: "inlineMath", attrs: { latex: "a" } });
    expect(content[1]).toMatchObject({
      type: "codeBlock",
      content: [{ type: "text", text: "const value = $a$;" }],
    });
    editor.destroy();
  });
});

const dispatchKeyDown = (editor, key) => {
  const plugins = editor.extensionManager.plugins;
  const view = {
    state: editor.state,
    dispatch: (transaction) => editor.view.dispatch(transaction),
  };
  let prevented = false;
  const event = {
    key,
    shiftKey: false,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    isComposing: false,
    preventDefault: () => { prevented = true; },
  };
  for (const plugin of plugins) {
    if (plugin.props?.handleKeyDown?.call(plugin, view, event)) {
      return { handled: true, prevented };
    }
  }
  return { handled: false, prevented };
};

describe("inline markdown delimiter typing and mark boundary cursor", () => {
  test("converts inline code typed between pre-inserted backticks when cursor moves out", () => {
    const editor = createEditor();
    typeText(editor, "``");
    expect(editor.state.selection.from).toBe(3);

    // Move caret between the two backticks and type multi-word code.
    editor.commands.setTextSelection(2);
    typeText(editor, "git status");
    expect(editor.state.selection.from).toBe(12);
    // Still literal while cursor remains between the backticks.
    expect(docToMarkdown(editor.getJSON())).toBe("\\`git status\\`");

    // Move cursor past closing backtick -> converts to inline code and clears stored code mark.
    editor.commands.setTextSelection(13);
    expect(editor.getJSON().content[0].content).toEqual([
      { type: "text", text: "git status", marks: [{ type: "code" }] },
    ]);
    expect(docToMarkdown(editor.getJSON())).toBe("`git status`");

    typeText(editor, " next");
    expect(editor.getJSON().content[0].content).toEqual([
      { type: "text", text: "git status", marks: [{ type: "code" }] },
      { type: "text", text: " next" },
    ]);
    editor.destroy();
  });

  test("converts bold, italic, and strike typed between delimiters and supports undo", () => {
    const editor = createEditor();
    typeText(editor, "****");
    editor.commands.setTextSelection(3);
    typeText(editor, "你好世界");
    editor.commands.setTextSelection(9);
    expect(editor.getJSON().content[0].content).toEqual([
      { type: "text", text: "你好世界", marks: [{ type: "bold" }] },
    ]);

    // Undo restores the raw delimiters and moving away does not re-convert them.
    expect(editor.commands.undo()).toBe(true);
    expect(editor.getJSON().content[0].content).toEqual([
      { type: "text", text: "**你好世界**" },
    ]);
    editor.commands.setTextSelection(1);
    expect(editor.getJSON().content[0].content).toEqual([
      { type: "text", text: "**你好世界**" },
    ]);

    const italic = createEditor();
    typeText(italic, "**");
    italic.commands.setTextSelection(2);
    typeText(italic, "hello");
    italic.commands.setTextSelection(8);
    expect(italic.getJSON().content[0].content).toEqual([
      { type: "text", text: "hello", marks: [{ type: "italic" }] },
    ]);

    const strike = createEditor();
    typeText(strike, "~~~~");
    strike.commands.setTextSelection(3);
    typeText(strike, "gone");
    strike.commands.setTextSelection(9);
    expect(strike.getJSON().content[0].content).toEqual([
      { type: "text", text: "gone", marks: [{ type: "strike" }] },
    ]);

    editor.destroy();
    italic.destroy();
    strike.destroy();
  });

  test("leaves double backticks, code blocks, and spaced math asterisks as plain text", () => {
    const editor = createEditor();
    typeText(editor, "````");
    editor.commands.setTextSelection(3);
    typeText(editor, "code");
    editor.commands.setTextSelection(9);
    expect(editor.getJSON().content[0].content).toEqual([
      { type: "text", text: "``code``" },
    ]);

    const spaced = createEditor();
    typeText(spaced, "2 **");
    spaced.commands.setTextSelection(4);
    typeText(spaced, " 3 ");
    spaced.commands.setTextSelection(8);
    expect(spaced.getJSON().content[0].content).toEqual([
      { type: "text", text: "2 * 3 *" },
    ]);

    const codeBlock = createEditor({
      type: "doc",
      content: [{ type: "codeBlock", content: [{ type: "text", text: "``" }] }],
    });
    codeBlock.commands.setTextSelection(2);
    typeText(codeBlock, "x");
    codeBlock.commands.setTextSelection(4);
    expect(codeBlock.getJSON().content[0].content).toEqual([
      { type: "text", text: "`x`" },
    ]);

    editor.destroy();
    spaced.destroy();
    codeBlock.destroy();
  });

  test("exits inline code, bold, and italic boundaries cleanly via ArrowRight, ArrowLeft, and pointer clicks", () => {
    const doc = {
      type: "doc",
      content: [{
        type: "paragraph",
        content: [
          { type: "text", text: "defineProperty", marks: [{ type: "code" }] },
          { type: "text", text: "函数特性：" },
        ],
      }],
    };

    // 1. ArrowRight from right edge of inline code before normal text exits without inserting space or jumping over '函'.
    const rightEditor = createEditor(doc);
    rightEditor.commands.setTextSelection(15);
    expect(dispatchKeyDown(rightEditor, "ArrowRight")).toEqual({ handled: true, prevented: true });
    expect(rightEditor.state.selection.from).toBe(15);
    typeText(rightEditor, " ");
    expect(rightEditor.getJSON().content[0].content).toEqual([
      { type: "text", text: "defineProperty", marks: [{ type: "code" }] },
      { type: "text", text: " 函数特性：" },
    ]);

    // 2. ArrowLeft from following plain text onto boundary stays outside code mark.
    const leftEditor = createEditor(doc);
    leftEditor.commands.setTextSelection(16);
    leftEditor.commands.setTextSelection(15);
    typeText(leftEditor, " ");
    expect(leftEditor.getJSON().content[0].content).toEqual([
      { type: "text", text: "defineProperty", marks: [{ type: "code" }] },
      { type: "text", text: " 函数特性：" },
    ]);

    // 3. Pointer click on boundary between inline code/bold and plain text exits the mark.
    const clickEditor = createEditor({
      type: "doc",
      content: [{
        type: "paragraph",
        content: [
          { type: "text", text: "bold", marks: [{ type: "bold" }] },
          { type: "text", text: "plain" },
        ],
      }],
    });
    const SelectionClass = clickEditor.state.selection.constructor;
    clickEditor.view.dispatch(
      clickEditor.state.tr
        .setSelection(SelectionClass.create(clickEditor.state.doc, 5))
        .setMeta("pointer", true),
    );
    typeText(clickEditor, " ");
    expect(clickEditor.getJSON().content[0].content).toEqual([
      { type: "text", text: "bold", marks: [{ type: "bold" }] },
      { type: "text", text: " plain" },
    ]);

    // 4. Toggling bold on empty cursor continues applying bold across multiple characters.
    const toggleEditor = createEditor();
    toggleEditor.commands.toggleBold();
    typeText(toggleEditor, "hello");
    expect(toggleEditor.getJSON().content[0].content).toEqual([
      { type: "text", text: "hello", marks: [{ type: "bold" }] },
    ]);

    rightEditor.destroy();
    leftEditor.destroy();
    clickEditor.destroy();
    toggleEditor.destroy();
  });
});
