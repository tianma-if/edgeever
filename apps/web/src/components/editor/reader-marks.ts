import { Extension, type Editor } from "@tiptap/core";
import type { Node } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import type { ReaderHighlight } from "@/lib/reader-memory";

const marks = new PluginKey<DecorationSet>("readerMarks");

// Keep a few ideographs with the closing punctuation, even in browsers where
// text-wrap: pretty only handles word boundaries. No characters enter the note.
function paragraphEndings(doc: Node) {
  const endings: Decoration[] = [];
  doc.forEach((node, offset) => {
    if (node.type.name !== "paragraph" || node.content.size < 15) return;
    const tail = node.lastChild?.text?.match(/\p{Script=Han}{6}[。！？…」』”）]{1,3}$/u)?.[0];
    if (!tail) return;
    const end = offset + 1 + node.content.size;
    endings.push(Decoration.inline(end - tail.length, end, { class: "reader-ending" }));
  });
  return endings;
}

function decorate(doc: Node, endings: Decoration[], highlights: ReaderHighlight[]) {
  return DecorationSet.create(doc, [
    ...endings,
    ...highlights.filter(({ to }) => to <= doc.content.size).map(({ from, to }) =>
      Decoration.inline(from, to, { "data-reader-highlight": String(from) })),
  ]);
}

export const createReaderMarks = (initial: ReaderHighlight[]) => Extension.create({
  name: "readerMarks",
  addProseMirrorPlugins() {
    let endings: Decoration[];
    return [new Plugin({
      key: marks,
      state: {
        init: (_, { doc }) => {
          endings = paragraphEndings(doc);
          return decorate(doc, endings, initial);
        },
        apply: (tr, previous) => {
          const next = tr.getMeta(marks) as ReaderHighlight[] | undefined;
          return next ? decorate(tr.doc, endings, next) : previous;
        },
      },
      props: { decorations: (state) => marks.getState(state) },
    })];
  },
});

export function displayHighlights(editor: Editor, ranges: ReaderHighlight[]) {
  editor.view.dispatch(editor.state.tr.setMeta(marks, ranges).setMeta("addToHistory", false));
}
