import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
  resetEditorDocument,
  handleResourceFileDrop,
  shouldInsertDroppedResourceFiles,
  shouldRetryCreatedMemoFocus,
} from "./editor-pane-helpers.ts";

describe("created memo focus retry", () => {
  test("keeps retrying until the editor is hydrated, editable, and focused", () => {
    expect(shouldRetryCreatedMemoFocus({
      attempt: 0,
      editorReady: false,
      editorEditable: false,
      editorFocused: false,
      hydratedForMemo: false,
    })).toBe(true);
    expect(shouldRetryCreatedMemoFocus({
      attempt: 3,
      editorReady: true,
      editorEditable: false,
      editorFocused: false,
      hydratedForMemo: true,
    })).toBe(true);
    expect(shouldRetryCreatedMemoFocus({
      attempt: 4,
      editorReady: true,
      editorEditable: true,
      editorFocused: false,
      hydratedForMemo: true,
    })).toBe(true);
    expect(shouldRetryCreatedMemoFocus({
      attempt: 5,
      editorReady: true,
      editorEditable: true,
      editorFocused: true,
      hydratedForMemo: true,
    })).toBe(false);
  });

  test("stops retrying after the attempt budget", () => {
    expect(shouldRetryCreatedMemoFocus({
      attempt: 120,
      editorReady: true,
      editorEditable: false,
      editorFocused: false,
      hydratedForMemo: true,
    })).toBe(false);
  });
});

describe("dropped resource files", () => {
  const fileTransfer = {
    items: [{ kind: "file", getAsFile: () => new File(["png"], "preview.png", { type: "image/png" }) }],
    files: [],
  };

  test("inserts clipboard or OS files", () => {
    expect(shouldInsertDroppedResourceFiles({
      dataTransfer: fileTransfer,
      isInternalNodeDrag: false,
    })).toBe(true);
  });

  test("does not steal a block-handle drop that Chrome tagged with a preview file", () => {
    expect(shouldInsertDroppedResourceFiles({
      dataTransfer: fileTransfer,
      isInternalNodeDrag: true,
    })).toBe(false);
  });
});

describe("resource drops across the editor canvas", () => {
  const files = [new File(["pdf"], "document.pdf", { type: "application/pdf" })];
  const setup = ({ position = null, editable = true, dragging = null } = {}) => {
    const event = {
      dataTransfer: { files }, clientX: 24, clientY: 800,
      defaultPrevented: false,
      preventDefault() { this.defaultPrevented = true; },
    };
    const view = { editable, dragging, state: { doc: { content: { size: 17 } } },
      posAtCoords: () => position === null ? null : { pos: position } };
    const inserted = [];
    const insert = (files, position) => { inserted.push({ files, position }); return true; };
    return { event, view, inserted, insert };
  };

  test("appends a PDF dropped in blank canvas without replacing selected text", () => {
    const { event, view, inserted, insert } = setup();
    expect(handleResourceFileDrop(view, event, insert)).toBe(true);
    expect(event.defaultPrevented).toBe(true);
    expect(inserted).toEqual([{ files, position: 17 }]);
  });

  test("uses the document drop position and inserts only once when bubbling", () => {
    const { event, view, inserted, insert } = setup({ position: 4 });
    expect(handleResourceFileDrop(view, event, insert)).toBe(true);
    expect(handleResourceFileDrop(view, event, insert)).toBe(false);
    expect(inserted).toEqual([{ files, position: 4 }]);
  });

  test("preserves internal node drags and read-only notes", () => {
    for (const options of [{ dragging: {} }, { editable: false }]) {
      const { event, view, inserted, insert } = setup(options);
      expect(handleResourceFileDrop(view, event, insert)).toBe(false);
      expect(event.defaultPrevented).toBe(false);
      expect(inserted).toEqual([]);
    }
  });

  test("leaves text and empty file drops alone", () => {
    const { event, view, inserted, insert } = setup();
    event.dataTransfer = { files: [] };
    expect(handleResourceFileDrop(view, event, insert)).toBe(false);
    expect(event.defaultPrevented).toBe(false);
    expect(inserted).toEqual([]);
  });
});

describe("editor outline demo preference wiring", () => {
  test("defaults outline to expanded in demo mode when unset and resets on demo restore", () => {
    const editorSource = [
      readFileSync(new URL("../EditorPane.tsx", import.meta.url), "utf8"),
      readFileSync(new URL("./EditorPaneHeader.tsx", import.meta.url), "utf8"),
      readFileSync(new URL("./useEditorPanePreferences.ts", import.meta.url), "utf8"),
    ].join("\n");
    const workspaceSource = [
      readFileSync(new URL("../WorkspaceApp.tsx", import.meta.url), "utf8"),
      readFileSync(new URL("../../hooks/useWorkspaceRuntimeEffects.ts", import.meta.url), "utf8"),
    ].join("\n");

    expect(editorSource).toContain("readEditorOutlineCollapsedPreference({ defaultCollapsed: !demoMode })");
    expect(workspaceSource).toContain("demoMode={demoMode}");
    expect(workspaceSource).toContain("window.localStorage.removeItem(EDITOR_OUTLINE_COLLAPSED_STORAGE_KEY)");
  });
});

const readOutlineSource = () => [
  readFileSync(new URL("../EditorOutline.tsx", import.meta.url), "utf8"),
  readFileSync(new URL("./useEditorOutlineState.ts", import.meta.url), "utf8"),
  readFileSync(new URL("./useOutlineHoverPreview.ts", import.meta.url), "utf8"),
  readFileSync(new URL("./EditorOutlineDrawer.tsx", import.meta.url), "utf8"),
].join("\n");

describe("collapsed outline entry", () => {
  test("pins the collapsed mini-rail and hover preview to the editor pane instead of the scrolling note", () => {
    const editorSource = [
      readFileSync(new URL("../EditorPane.tsx", import.meta.url), "utf8"),
      readFileSync(new URL("./EditorPaneHeader.tsx", import.meta.url), "utf8"),
      readFileSync(new URL("./EditorPaneCanvas.tsx", import.meta.url), "utf8"),
    ].join("\n");
    const outlineSource = readOutlineSource();

    expect(editorSource).toContain('data-editor-outline-anchor="collapsed"');
    expect(editorSource).toContain("collapsedAnchor={collapsedOutlineAnchor}");
    expect(outlineSource).toContain("createPortal(outline, collapsedAnchor)");
    expect(outlineSource).toContain("data-editor-outline-rail");
    expect(outlineSource).toContain("data-editor-outline-popover");
    expect(outlineSource).not.toContain("absolute right-0 top-6");
  });

  test("keeps airy rail bar spacing and a right-edge hover bridge for scrollbar overshoots", () => {
    const outlineSource = readOutlineSource();

    expect(outlineSource).toContain("max-h-full min-h-48 flex-col items-end justify-center gap-3");
    expect(outlineSource).toContain("RAIL_SAFE_ZONE_PADDING");
  });

  test("keeps the collapsed rail footprint clear of code-block actions inside the compact reading gutter", () => {
    const outlineSource = readOutlineSource();

    expect(outlineSource).toContain("py-4 pl-0.5 pr-2.5");
    expect(outlineSource).not.toContain("lg:pl-8");
    expect(outlineSource).toContain("const RAIL_SAFE_ZONE_PADDING = { top: 8, right: 16, bottom: 8, left: 0 }");
  });

  test("throttles scroll tracking with requestAnimationFrame and avoids per-frame launcher polling", () => {
    const editorSource = [
      readFileSync(new URL("../EditorPane.tsx", import.meta.url), "utf8"),
      readFileSync(new URL("./EditorPaneHeader.tsx", import.meta.url), "utf8"),
      readFileSync(new URL("./EditorPaneCanvas.tsx", import.meta.url), "utf8"),
      readFileSync(new URL("./useEditorFocusZoomAndLayout.ts", import.meta.url), "utf8"),
    ].join("\n");
    const outlineSource = readOutlineSource();

    expect(outlineSource).toContain("requestAnimationFrame(updateFromScroll)");
    expect(outlineSource).toContain("findActiveOutlineItem");
    expect(outlineSource).toContain("normalizeWheelDelta");
    expect(editorSource).not.toContain("animationFrame: true");
    expect(editorSource).toContain("overscroll-y-contain overflow-y-auto lg:[scrollbar-gutter:stable_both-edges]");
  });

  test("exposes a compact drawer outline trigger when the sidebar outline is hidden on mobile or narrow panes", () => {
    const editorSource = [
      readFileSync(new URL("../EditorPane.tsx", import.meta.url), "utf8"),
      readFileSync(new URL("./EditorPaneHeader.tsx", import.meta.url), "utf8"),
    ].join("\n");
    const outlineSource = readOutlineSource();

    expect(editorSource).toContain("showCompactDocumentOutline");
    expect(editorSource).toContain("<EditorOutlineDrawer");
    expect(outlineSource).toContain('data-editor-outline-trigger="drawer"');
    expect(outlineSource).toContain('data-editor-outline="drawer"');
    expect(outlineSource).toContain("expandClosedDetailsAncestors");
  });
});


test('document reset keeps reused image sources, releases removed media and clears undo history',async()=>{
 const {parseHTML}=await import('linkedom'),{Schema}=await import('@tiptap/pm/model'),{EditorView}=await import('@tiptap/pm/view'),{EditorState}=await import('@tiptap/pm/state'),{history,undoDepth}=await import('@tiptap/pm/history');
 const {window}=parseHTML('<html><body><div id="editor"></div></body></html>');
 const values={window,document:window.document,Node:window.Node,HTMLElement:window.HTMLElement,Element:window.Element,MutationObserver:window.MutationObserver,getComputedStyle:()=>({whiteSpace:'pre-wrap'}),navigator:{userAgent:'test'}};
 const originals=new Map(Object.keys(values).map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
 for(const [key,value] of Object.entries(values))Object.defineProperty(globalThis,key,{value,writable:true,configurable:true});
 let view;
 try {
  const schema=new Schema({nodes:{doc:{content:'block*'},paragraph:{content:'text*',group:'block',toDOM:()=>['p',0]},text:{group:'inline'},image:{group:'block',attrs:{src:{}},toDOM:node=>['img',{src:node.attrs.src}]}}});
  const content={type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'One'}]},{type:'image',attrs:{src:'/api/v1/resources/test/blob'}}]};
  view=new EditorView(window.document.getElementById('editor'),{state:EditorState.create({schema,doc:schema.nodeFromJSON(content),plugins:[history()]})});
  const editor={view,schema,get state(){return view.state;}};
  view.dispatch(view.state.tr.insertText(' edit',4));expect(undoDepth(view.state)).toBe(1);
  const image=view.dom.querySelector('img');resetEditorDocument(editor,content);
  expect(view.dom.querySelector('img')).toBe(image);expect(image.getAttribute('src')).toBe('/api/v1/resources/test/blob');expect(undoDepth(view.state)).toBe(0);
  resetEditorDocument(editor,{type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'Another memo'}]}]});
  expect(view.dom.querySelector('img')).toBeNull();expect(image.getAttribute('src')).toBe('');
 } finally {
  view?.destroy();for(const [key,descriptor] of originals){if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];}
 }
});

test('toggling editable without emitUpdate and disabling trailingNode avoids appending empty paragraphs or dirtying notes', async () => {
 const { Editor } = await import('@tiptap/core');
 const { undoDepth } = await import('@tiptap/pm/history');
 const { createEdgeEverDocumentExtensions } = await import('@edgeever/shared');
 const { createEdgeEverMarkdownMathematics } = await import('../../../../../packages/shared/src/mathematics-markdown.ts');
 const initialDoc = {
  type: 'doc',
  content: [{ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Section Title' }] }],
 };
 const editor = new Editor({
  extensions: createEdgeEverDocumentExtensions({
   mathematics: createEdgeEverMarkdownMathematics(),
   starterKit: { codeBlock: false, link: false, trailingNode: false },
  }),
  content: initialDoc,
 });
 try {
  let updates = 0;
  let transactions = 0;
  editor.on('update', () => { updates += 1; });
  editor.on('transaction', () => { transactions += 1; });

  for (const doc of [
   { type: 'doc', content: [{ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Heading end' }] }] },
   { type: 'doc', content: [{ type: 'codeBlock', attrs: { language: 'plaintext', title: null }, content: [{ type: 'text', text: 'const x = 1;' }] }] },
   { type: 'doc', content: [{ type: 'blockquote', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Quote end' }] }] }] },
   { type: 'doc', content: [{ type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'List end' }] }] }] }] },
   { type: 'doc', content: [{ type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableHeader', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Col' }] }] }] }] }] },
  ]) {
   editor.commands.setContent(doc, { emitUpdate: false });
   editor.view.dispatch(editor.state.tr.setMeta('addToHistory', false).setMeta('preventUpdate', true));
   expect(editor.state.doc.lastChild?.type.name).toBe(doc.content[0].type);
   expect(editor.state.doc.childCount).toBe(1);

   updates = 0;
   transactions = 0;
   editor.setEditable(false, false);
   editor.view.dispatch(editor.state.tr.setMeta('addToHistory', false).setMeta('preventUpdate', true));
   expect(editor.isEditable).toBe(false);
   expect(updates).toBe(0);
   expect(transactions).toBe(1);

   editor.setEditable(true, false);
   editor.view.dispatch(editor.state.tr.setMeta('addToHistory', false).setMeta('preventUpdate', true));
   expect(editor.isEditable).toBe(true);
   expect(updates).toBe(0);
   expect(transactions).toBe(2);
   expect(editor.state.doc.childCount).toBe(1);
   expect(undoDepth(editor.state)).toBe(0);
  }
 } finally {
  editor.destroy();
 }
});
