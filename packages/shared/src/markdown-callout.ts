import { Node } from "@tiptap/core";
import { escapeCalloutBody, readCallout } from "./callout-fence";
import { openBlockSource } from "./markdown-block-start";

export const CALLOUT_NODE_TYPE = "callout";

const isVariant = (value: unknown) => value === "info" || value === "success" || value === "warning" || value === "tip";

export const calloutStart = (source: string) => {
  const match = /\n {0,3}:::(?:info|success|warning|tip)[ \t]*(?=\n|$)/.exec(openBlockSource(source));
  return match ? match.index + 1 : -1;
};

export const Callout = Node.create({
  name: CALLOUT_NODE_TYPE,
  group: "block",
  content: "block+",
  defining: true,
  addAttributes() {
    return {
      variant: {
        default: "info",
        parseHTML: (element) => element.getAttribute("data-edgeever-callout"),
        rendered: false,
      },
      blankAfterOpen: { default: false, rendered: false },
      blankBeforeClose: { default: false, rendered: false },
    };
  },
  parseHTML() {
    return [{
      tag: "div[data-edgeever-callout]",
      getAttrs: (element) => isVariant(element.getAttribute("data-edgeever-callout")) ? {} : false,
    }];
  },
  renderHTML({ node }) {
    const variant = node.attrs.variant;
    return ["div", { "data-edgeever-callout": isVariant(variant) ? variant : "info" }, 0];
  },
  markdownTokenizer: {
    name: CALLOUT_NODE_TYPE,
    level: "block",
    start: calloutStart,
    tokenize(source, _tokens, lexer) {
      const block = readCallout(source);
      if (!block) return;
      return {
        type: CALLOUT_NODE_TYPE,
        raw: block.raw,
        variant: block.variant,
        blankAfterOpen: block.body.startsWith("\n") && Boolean(block.body.trim()),
        blankBeforeClose: block.body.endsWith("\n\n") && Boolean(block.body.trim()),
        tokens: lexer.blockTokens(block.body.slice(0, -1)),
      };
    },
  },
  parseMarkdown(token, helpers) {
    const content = (helpers.parseBlockChildren ?? helpers.parseChildren)(token.tokens ?? []);
    const attrs = { variant: token.variant, blankAfterOpen: token.blankAfterOpen, blankBeforeClose: token.blankBeforeClose };
    return helpers.createNode(CALLOUT_NODE_TYPE, attrs, content.length ? content : [{ type: "paragraph" }]);
  },
  renderMarkdown(node, helpers) {
    const variant = node.attrs?.variant;
    // Each empty paragraph adds one newline, matching the document serializer.
    // Trim only the external newlines added by block serializers such as tables.
    let body = "";
    for (const child of node.content ?? []) {
      if (child.type === "paragraph" && !child.content?.length) {
        if (body) body += "\n";
        continue;
      }
      if (body) body += "\n\n";
      body += helpers.renderChildren([child]).replace(/^\n+|\n+$/g, "");
    }
    const lead = node.attrs?.blankAfterOpen ? "\n" : "";
    const gap = node.attrs?.blankBeforeClose ? "\n" : "";
    return `:::${isVariant(variant) ? variant : "info"}\n${lead}${escapeCalloutBody(body)}${gap}\n:::`;
  },
});
