import { Extension } from "@tiptap/core";
import { Plugin, PluginKey, type EditorState } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

export const ACTIVE_HEADING_INDICATOR_PLUGIN_KEY = new PluginKey("edgeever-active-heading-indicator");

export type ActiveHeadingRange = {
  from: number;
  to: number;
};

/**
 * Resolve the single heading node containing the current caret or single-heading selection.
 * Returns null for multi-block selections so whole-document selections do not light up a heading.
 */
export const findActiveHeadingRange = (
  state: Pick<EditorState, "selection">,
): ActiveHeadingRange | null => {
  const { selection } = state;
  const { $from, $to } = selection;

  if ($from.sameParent($to)) {
    for (let depth = $from.depth; depth >= 1; depth -= 1) {
      if ($from.node(depth).type.name === "heading") {
        return {
          from: $from.before(depth),
          to: $from.after(depth),
        };
      }
    }
    return null;
  }

  // Triple-clicking a heading can land $to at offset 0 of the immediately following block.
  if (
    $from.depth >= 1
    && $to.depth >= 1
    && $from.parent.type.name === "heading"
    && $to.parentOffset === 0
    && $from.after($from.depth) === $to.before($to.depth)
  ) {
    return {
      from: $from.before($from.depth),
      to: $from.after($from.depth),
    };
  }

  return null;
};

export const createActiveHeadingIndicatorPlugin = () => new Plugin({
  key: ACTIVE_HEADING_INDICATOR_PLUGIN_KEY,
  props: {
    decorations: (state) => {
      const range = findActiveHeadingRange(state);
      if (!range) return DecorationSet.empty;
      return DecorationSet.create(state.doc, [
        Decoration.node(range.from, range.to, {
          "data-active-heading": "true",
        }),
      ]);
    },
  },
});

export const ActiveHeadingIndicator = Extension.create({
  name: "activeHeadingIndicator",
  addProseMirrorPlugins() {
    return [createActiveHeadingIndicatorPlugin()];
  },
});
