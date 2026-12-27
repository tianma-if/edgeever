import { getStyleProperty, type AnyExtension, type CommandProps } from "@tiptap/core";
import { BackgroundColor, Color, FontSize, TextStyle } from "@tiptap/extension-text-style";
import type { EditorState } from "@tiptap/pm/state";

export const TEXT_STYLE_MARK_TYPE = "textStyle" as const;

/** Steps stay relative so they follow the body-size preference, heading scale and print cards. */
export const FONT_SIZE_STEPS = ["0.75em", "0.875em", "1em", "1.25em", "1.5em", "1.75em", "2em"] as const;
const DEFAULT_FONT_SIZE_STEP = "1em";

export type FontSizeStepDirection = 1 | -1;

/** `null` restores the inherited size; `undefined` means the step is already at its limit. */
export const stepFontSizeValue = (
  current: string | null | undefined,
  direction: FontSizeStepDirection,
): string | null | undefined => {
  const steps: readonly string[] = FONT_SIZE_STEPS;
  // Values written elsewhere (imports, other editors) step from the default size.
  const index = current ? steps.indexOf(current) : -1;
  const next = (index === -1 ? steps.indexOf(DEFAULT_FONT_SIZE_STEP) : index) + direction;
  if (next < 0 || next >= steps.length) return undefined;
  return steps[next] === DEFAULT_FONT_SIZE_STEP ? null : steps[next];
};

const hasInlineTextStyle = (element: HTMLElement): boolean => Boolean(
  getStyleProperty(element, "font-size")
  || getStyleProperty(element, "color")
  || getStyleProperty(element, "background-color"),
);

// The upstream rule claims every styled span, so layout-only spans pasted from
// web pages or Word would add empty marks to the document.
const EdgeEverTextStyle = TextStyle.extend({
  parseHTML() {
    return [{
      tag: "span",
      consuming: false,
      getAttrs: (element) => (hasInlineTextStyle(element) ? {} : false),
    }];
  },
});

/** Font size, text color and background color, all stored on the shared `textStyle` mark. */
export const createEdgeEverTextStyleExtensions = (): AnyExtension[] => [
  EdgeEverTextStyle,
  FontSize,
  Color,
  BackgroundColor,
];

type FontSizeTarget = { start: number; end: number; attrs: Record<string, unknown> | null };

const hasStyleValue = (attrs: Record<string, unknown>): boolean =>
  Object.values(attrs).some((value) => value !== null && value !== undefined && value !== "");

const collectFontSizeTargets = (
  state: EditorState,
  direction: FontSizeStepDirection,
): FontSizeTarget[] => {
  const type = state.schema.marks[TEXT_STYLE_MARK_TYPE];
  if (!type) return [];
  const targets: FontSizeTarget[] = [];
  for (const { $from, $to } of state.selection.ranges) {
    if ($from.pos === $to.pos) continue;
    state.doc.nodesBetween($from.pos, $to.pos, (node, pos, parent) => {
      if (!node.isText || !parent?.type.allowsMarkType(type)) return;
      const start = Math.max(pos, $from.pos);
      const end = Math.min(pos + node.nodeSize, $to.pos);
      if (start >= end) return;
      const existing = node.marks.find((mark) => mark.type === type);
      // Inline code excludes every other mark, so it can never carry a text style.
      if (!existing && node.marks.some((mark) => mark.type.excludes(type))) return;
      const fontSize = stepFontSizeValue(existing?.attrs.fontSize, direction);
      if (fontSize === undefined) return;
      if (fontSize !== null) {
        targets.push({ start, end, attrs: { ...existing?.attrs, fontSize } });
        return;
      }
      const rest = { ...existing?.attrs, fontSize: null };
      targets.push({ start, end, attrs: hasStyleValue(rest) ? rest : null });
    });
  }
  return targets;
};

/** Steps every selected text node from its own current size; returns false when nothing changes. */
export const stepFontSize = (direction: FontSizeStepDirection) => ({ state, tr }: CommandProps): boolean => {
  const targets = collectFontSizeTargets(state, direction);
  if (!targets.length) return false;
  const type = state.schema.marks[TEXT_STYLE_MARK_TYPE];
  for (const { start, end, attrs } of targets) {
    tr.removeMark(start, end, type);
    if (attrs) tr.addMark(start, end, type.create(attrs));
  }
  return true;
};

export const canStepFontSize = (state: EditorState, direction: FontSizeStepDirection): boolean =>
  collectFontSizeTargets(state, direction).length > 0;

/** True when at least one selected text node can take a text style; inline code and code blocks cannot. */
export const canApplyTextStyle = (state: EditorState): boolean => {
  const type = state.schema.marks[TEXT_STYLE_MARK_TYPE];
  if (!type) return false;
  let found = false;
  for (const { $from, $to } of state.selection.ranges) {
    if ($from.pos === $to.pos) continue;
    state.doc.nodesBetween($from.pos, $to.pos, (node, _pos, parent) => {
      if (found) return false;
      if (!node.isText || !parent?.type.allowsMarkType(type)) return;
      if (type.isInSet(node.marks) || !node.marks.some((mark) => mark.type.excludes(type))) found = true;
    });
    if (found) break;
  }
  return found;
};

const INTERNAL_CLIPBOARD_MARKER = "data-pm-slice";
const TEXT_STYLE_DECLARATION = /^\s*(?:font-size|color|background-color)\s*:/i;
// Quoted and unquoted values stop at their attribute boundary and never reach
// into the next tag, so an unclosed quote cannot swallow the content after it.
const STYLE_ATTRIBUTE = /\sstyle\s*=\s*(?:(["'])([^<]*?)\1|([^\s"'<>]+))(?=[\s/>])/gi;

/**
 * ProseMirror stamps its own clipboard HTML with `data-pm-slice`; everything
 * else was copied from outside. External text styles are dropped so pasting keeps
 * its pre-textStyle behaviour (themes, body-size preference), while copying within
 * or between EdgeEver editors keeps them.
 */
export const stripExternalTextStyleHtml = (html: string): string => {
  if (!html || html.includes(INTERNAL_CLIPBOARD_MARKER)) return html;
  return html.replace(STYLE_ATTRIBUTE, (_attribute, quote: string | undefined, quoted: string | undefined, unquoted: string | undefined) => {
    const kept = (quoted ?? unquoted ?? "")
      .split(";")
      .map((declaration) => declaration.trim())
      .filter((declaration) => declaration && !TEXT_STYLE_DECLARATION.test(declaration));
    if (!kept.length) return "";
    const wrapper = quote ?? '"';
    return ` style=${wrapper}${kept.join("; ")}${wrapper}`;
  });
};
