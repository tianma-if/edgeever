import type { JSONContent, MarkdownRendererHelpers, RenderContext } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";

const FENCE_LINE = /^[ \t]*(`{3,})/gm;

/** A fence must be longer than every backtick fence inside the code it wraps. */
const outerFence = (node: JSONContent): string => {
  const code = node.content?.map((child) => child.text ?? "").join("") ?? "";
  let length = 3;
  for (const match of code.matchAll(FENCE_LINE)) length = Math.max(length, match[1]!.length + 1);
  return "`".repeat(length);
};

export const EdgeEverStarterKit = StarterKit.extend({
  addExtensions() {
    return (this.parent?.() ?? []).map((extension) => {
      if (extension.name !== "codeBlock") return extension;
      const parentRenderMarkdown = extension.config.renderMarkdown!;
      return extension.extend({
        renderMarkdown(node: JSONContent, helpers: MarkdownRendererHelpers, context: RenderContext): string {
          const markdown = parentRenderMarkdown.call(this as never, node, helpers, context);
          const fence = outerFence(node);
          if (fence.length === 3 || !markdown.startsWith("```") || !markdown.endsWith("```")) return markdown;
          return `${fence}${markdown.slice(3, -3)}${fence}`;
        },
      });
    });
  },
});
