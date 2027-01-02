import type { Node } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { isNotebookColor } from "@edgeever/shared";

export const inlineTagKey = new PluginKey<DecorationSet>("edgeever-inline-tags");
export const tagColorKey = (scope: string) => "edgeever.inline-tag-colors." + encodeURIComponent(scope);

export function readTagColors(scope: string) {
  const colors = new Map<string, string>();
  try {
    const data: unknown = JSON.parse(window.localStorage.getItem(tagColorKey(scope)) ?? "[]");
    if (Array.isArray(data)) {
      for (const entry of data) {
        if (Array.isArray(entry) && typeof entry[0] === "string" && isNotebookColor(entry[1])) {
          colors.set(entry[0], entry[1]);
        }
      }
    }
  } catch {
    // Invalid or unavailable storage must not prevent a note from opening.
  }
  return colors;
}

export function saveTagColor(scope: string, tag: string, value: string) {
  if (!scope || !tag || (value && !isNotebookColor(value))) return false;
  const colors = readTagColors(scope);
  if (value) colors.set(tag, value);
  else colors.delete(tag);
  try {
    if (colors.size) window.localStorage.setItem(tagColorKey(scope), JSON.stringify([...colors]));
    else window.localStorage.removeItem(tagColorKey(scope));
    return true;
  } catch {
    return false;
  }
}

// Keep URL fragments, numbered issue references and CSS color literals as ordinary text.
const tagPattern = /(?:^|[\s（(「【，。、；！？])#([\p{L}\p{N}_][\p{L}\p{M}\p{N}_-]{0,63})(?![\p{L}\p{M}\p{N}_/#-])/gu;

function decorateBlock(node: Node, pos: number, colors: ReadonlyMap<string, string>, output: Decoration[]) {
  if (node.type.spec.code) return;
  const text = node.textBetween(0, node.content.size, "", leaf => leaf.type.name === "hardBreak" ? "\n" : "\uFFFC");
  for (const match of text.matchAll(tagPattern)) {
    const tag = match[1];
    if (/^\d+$|^[\da-f]{6}([\da-f]{2})?$/i.test(tag)) continue;
    const end = match.index + match[0].length;
    const start = end - tag.length - 1;
    let excluded = false;
    node.nodesBetween(start, end, child => {
      if (child.marks.some(mark => mark.type.spec.code || mark.type.name === "link")) excluded = true;
    });
    if (excluded) continue;
    const color = colors.get(tag);
    output.push(Decoration.inline(pos + 1 + start, pos + 1 + end, {
      class: "edgeever-inline-tag",
      "data-inline-tag": tag,
      ...(isNotebookColor(color) ? { style: `--inline-tag-color: ${color}` } : {}),
    }));
  }
}

/** Decorations never enter the note schema, exported Markdown or undo history. */
export function createInlineTagPlugin(getColors: () => ReadonlyMap<string, string>) {
  const collect = (doc: Node, from = 0, to = doc.content.size, mapped = DecorationSet.empty) => {
    const output: Decoration[] = [];
    const colors = getColors();
    doc.nodesBetween(from, to, (node, pos) => {
      if (!node.isTextblock) return;
      mapped = mapped.remove(mapped.find(pos, pos + node.nodeSize));
      decorateBlock(node, pos, colors, output);
      return false;
    });
    return mapped.add(doc, output);
  };
  return new Plugin<DecorationSet>({
    key: inlineTagKey,
    state: {
      init: (_, state) => collect(state.doc),
      apply(tr, previous) {
        if (tr.getMeta(inlineTagKey)) return collect(tr.doc);
        if (!tr.docChanged) return previous;
        // Re-evaluate complete changed paragraphs, including mark-only edits and joins.
        const start = tr.before.content.findDiffStart(tr.doc.content);
        const end = tr.before.content.findDiffEnd(tr.doc.content);
        if (start === null || !end) return previous;
        return collect(tr.doc, Math.max(0, start - 1), Math.min(tr.doc.content.size, Math.max(start, end.b) + 1), previous.map(tr.mapping, tr.doc));
      },
    },
    props: { decorations: state => inlineTagKey.getState(state) },
  });
}
