import { Extension } from "@tiptap/core";
import type { Mark, MarkType, Node as ProseMirrorNode, ResolvedPos } from "@tiptap/pm/model";
import { Plugin, PluginKey, TextSelection, type Transaction } from "@tiptap/pm/state";
import { closeHistory } from "@tiptap/pm/history";

export const INLINE_MARKDOWN_EDIT_PLUGIN_KEY = new PluginKey<TrackedEditBlock | null>("edgeever-inline-markdown-edit");
const INLINE_MARKDOWN_EDIT_META = "edgeeverInlineMarkdownEdit";

const BOUNDARY_MANAGED_MARKS = new Set(["code", "bold", "italic", "strike"]);

type TrackedEditBlock = {
  from: number;
  to: number;
};

type DelimiterRule = {
  markName: "code" | "bold" | "italic" | "strike";
  delimiter: string;
  regex: RegExp;
  allowFlankingWhitespace: boolean;
  rejectIntrawordUnderscore?: boolean;
};

const DELIMITER_RULES: readonly DelimiterRule[] = [
  {
    markName: "code",
    delimiter: "`",
    regex: /`([^`\n]+)`/g,
    allowFlankingWhitespace: true,
  },
  {
    markName: "bold",
    delimiter: "**",
    regex: /\*\*([^*]+)\*\*/g,
    allowFlankingWhitespace: false,
  },
  {
    markName: "bold",
    delimiter: "__",
    regex: /__([^_]+)__/g,
    allowFlankingWhitespace: false,
    rejectIntrawordUnderscore: true,
  },
  {
    markName: "strike",
    delimiter: "~~",
    regex: /~~([^~]+)~~/g,
    allowFlankingWhitespace: false,
  },
  {
    markName: "italic",
    delimiter: "*",
    regex: /\*([^*]+)\*/g,
    allowFlankingWhitespace: false,
  },
  {
    markName: "italic",
    delimiter: "_",
    regex: /_([^_]+)_/g,
    allowFlankingWhitespace: false,
    rejectIntrawordUnderscore: true,
  },
];

type DelimiterSpanMatch = {
  markName: DelimiterRule["markName"];
  delimiterLength: number;
  start: number;
  end: number;
};

const isWordChar = (char: string | undefined) => Boolean(char && /\w/.test(char));

const findMatchingDelimiterSpan = (
  runText: string,
  oldRunOffset: number,
  newRunOffset: number | null,
  availableMarks: ReadonlyMap<string, MarkType>,
): DelimiterSpanMatch | null => {
  for (const rule of DELIMITER_RULES) {
    if (!availableMarks.has(rule.markName)) continue;
    const delimChar = rule.delimiter[0]!;
    const delimLen = rule.delimiter.length;
    rule.regex.lastIndex = 0;

    let match: RegExpExecArray | null;
    while ((match = rule.regex.exec(runText)) !== null) {
      const start = match.index;
      const end = start + match[0].length;
      const content = match[1] ?? "";
      if (!content.length) continue;

      // Reject longer delimiter runs (e.g. ``foo`` or ***bar***).
      if (runText[start - 1] === delimChar || runText[end] === delimChar) continue;
      if (!rule.allowFlankingWhitespace && (/^\s|\s$/.test(content))) continue;
      if (rule.rejectIntrawordUnderscore && (isWordChar(runText[start - 1]) || isWordChar(runText[end]))) continue;

      const wasStrictlyInside = oldRunOffset > start && oldRunOffset < end;
      const movedOutside = newRunOffset === null || newRunOffset <= start || newRunOffset >= end;
      if (wasStrictlyInside && movedOutside) {
        return {
          markName: rule.markName,
          delimiterLength: delimLen,
          start,
          end,
        };
      }
    }
  }
  return null;
};

const findPlainTextRunAtOffset = (
  block: ProseMirrorNode,
  offsetInBlock: number,
): { text: string; startOffset: number; endOffset: number; marks: readonly Mark[] } | null => {
  type TextRun = { text: string; startOffset: number; endOffset: number; marks: readonly Mark[] };
  let activeRun: TextRun | null = null;
  let offset = 0;

  for (let index = 0; index < block.childCount; index += 1) {
    const child = block.child(index);
    const end = offset + child.nodeSize;
    const isEligibleText = child.isText && child.text && !child.marks.some((mark) => BOUNDARY_MANAGED_MARKS.has(mark.type.name));
    if (!isEligibleText) {
      if (activeRun && offsetInBlock >= activeRun.startOffset && offsetInBlock <= activeRun.endOffset) {
        return activeRun;
      }
      activeRun = null;
      offset = end;
      continue;
    }

    if (activeRun && activeRun.endOffset === offset && activeRun.marks.length === child.marks.length
      && activeRun.marks.every((mark, markIndex) => mark.eq(child.marks[markIndex]!))) {
      activeRun.text += child.text!;
      activeRun.endOffset = end;
    } else {
      if (activeRun && offsetInBlock >= activeRun.startOffset && offsetInBlock <= activeRun.endOffset) {
        return activeRun;
      }
      activeRun = {
        text: child.text!,
        startOffset: offset,
        endOffset: end,
        marks: child.marks,
      };
    }
    offset = end;
  }

  if (activeRun && offsetInBlock >= activeRun.startOffset && offsetInBlock <= activeRun.endOffset) {
    return activeRun;
  }
  return null;
};

const inspectRightMarkBoundary = ($pos: ResolvedPos) => {
  if ($pos.textOffset !== 0 || !$pos.parent.isTextblock || $pos.parent.type.spec.code) {
    return null;
  }
  const beforeMarks = $pos.nodeBefore?.marks ?? [];
  const afterMarks = $pos.nodeAfter?.marks ?? [];
  const exitingMarks = beforeMarks.filter(
    (mark) => BOUNDARY_MANAGED_MARKS.has(mark.type.name) && !mark.isInSet(afterMarks),
  );
  if (exitingMarks.length === 0) {
    return null;
  }
  return {
    exitingMarks,
    afterMarks,
    hasFollowingNode: $pos.nodeAfter !== null,
  };
};

const tryConvertExitedDelimiterSpan = (
  tr: Transaction,
  oldFrom: number,
  newFrom: number,
  oldDoc: ProseMirrorNode,
  trackedBlock: TrackedEditBlock | null,
): Transaction | null => {
  if (!trackedBlock || oldFrom < trackedBlock.from || oldFrom > trackedBlock.to) {
    return null;
  }

  const $old = oldDoc.resolve(oldFrom);
  const block = $old.parent;
  if (!block.isTextblock || block.type.spec.code) return null;

  const blockContentStart = $old.start();
  const blockContentEnd = $old.end();
  const oldOffsetInBlock = oldFrom - blockContentStart;
  const run = findPlainTextRunAtOffset(block, oldOffsetInBlock);
  if (!run) return null;

  const newOffsetInBlock = newFrom >= blockContentStart && newFrom <= blockContentEnd
    ? newFrom - blockContentStart
    : null;
  const oldRunOffset = oldOffsetInBlock - run.startOffset;
  const newRunOffset = newOffsetInBlock !== null && newOffsetInBlock >= run.startOffset && newOffsetInBlock <= run.endOffset
    ? newOffsetInBlock - run.startOffset
    : null;

  const availableMarks = new Map<string, MarkType>();
  for (const name of BOUNDARY_MANAGED_MARKS) {
    const type = oldDoc.type.schema.marks[name];
    if (type) availableMarks.set(name, type);
  }

  const match = findMatchingDelimiterSpan(run.text, oldRunOffset, newRunOffset, availableMarks);
  if (!match) return null;

  const markType = availableMarks.get(match.markName);
  if (!markType) return null;

  const absRunStart = blockContentStart + run.startOffset;
  const absSpanStart = absRunStart + match.start;
  const absContentStart = absSpanStart + match.delimiterLength;
  const absContentEnd = absRunStart + match.end - match.delimiterLength;
  const absSpanEnd = absRunStart + match.end;

  tr.delete(absContentEnd, absSpanEnd);
  tr.addMark(absContentStart, absContentEnd, markType.create());
  tr.delete(absSpanStart, absContentStart);

  const mappedSelectionPos = tr.mapping.map(newFrom);
  tr.setSelection(TextSelection.create(tr.doc, mappedSelectionPos));
  // Keep boundary clean so typing immediately after conversion stays unmarked.
  const resolved = tr.doc.resolve(mappedSelectionPos);
  const cleanMarks = resolved.marks().filter((mark) => mark.type !== markType);
  tr.setStoredMarks(cleanMarks);
  closeHistory(tr);
  tr.setMeta(INLINE_MARKDOWN_EDIT_META, true);
  return tr;
};

/**
 * Improves inline Markdown editing ergonomics across Web, Desktop, Android, and iOS:
 * 1. Converts delimiter pairs typed before content (` `` `, `****`, `**`, `~~~~`) once the
 *    cursor types inside and moves out of the delimiters.
 * 2. Lets users exit inline marks (`code`, `bold`, `italic`, `strike`) cleanly at boundaries
 *    even when normal text immediately follows (`ArrowRight`, `ArrowLeft`, or pointer clicks).
 */
export const EdgeEverInlineMarkdownEdit = Extension.create({
  name: "edgeeverInlineMarkdownEdit",

  addProseMirrorPlugins() {
    return [
      new Plugin<TrackedEditBlock | null>({
        key: INLINE_MARKDOWN_EDIT_PLUGIN_KEY,
        state: {
          init: () => null,
          apply(tr, value, _oldState, newState) {
            if (tr.getMeta("history$") || tr.getMeta(INLINE_MARKDOWN_EDIT_META) || tr.getMeta("uiEvent") === "paste") {
              return null;
            }
            if (tr.docChanged) {
              const $from = newState.selection.$from;
              if (newState.selection.empty && $from.parent.isTextblock && !$from.parent.type.spec.code) {
                return { from: $from.start(), to: $from.end() };
              }
              return null;
            }
            if (value && tr.selectionSet) {
              const pos = newState.selection.from;
              return pos >= value.from && pos <= value.to ? value : null;
            }
            return value;
          },
        },
        props: {
          handleKeyDown(view, event) {
            if (
              event.key !== "ArrowRight" ||
              event.shiftKey ||
              event.ctrlKey ||
              event.metaKey ||
              event.altKey ||
              event.isComposing
            ) {
              return false;
            }
            const { state } = view;
            if (!state.selection.empty) return false;
            const boundary = inspectRightMarkBoundary(state.selection.$from);
            if (!boundary) return false;

            const activeMarks = state.storedMarks ?? state.selection.$from.marks();
            const hasExitingMarkActive = boundary.exitingMarks.some((mark) => mark.isInSet(activeMarks));
            if (!hasExitingMarkActive) return false;

            event.preventDefault?.();
            const nextMarks = activeMarks.filter(
              (mark) => !boundary.exitingMarks.some((exiting) => exiting.type === mark.type),
            );
            view.dispatch(state.tr.setStoredMarks(nextMarks));
            return true;
          },
        },
        appendTransaction(transactions, oldState, newState) {
          if (transactions.some((tr) => tr.getMeta("history$") || tr.getMeta(INLINE_MARKDOWN_EDIT_META))) {
            return null;
          }
          const anyDocChanged = transactions.some((tr) => tr.docChanged);
          if (anyDocChanged) return null;
          if (!oldState.selection.empty || !newState.selection.empty || oldState.selection.eq(newState.selection)) {
            return null;
          }

          const tracked = INLINE_MARKDOWN_EDIT_PLUGIN_KEY.getState(oldState) ?? null;
          const converted = tryConvertExitedDelimiterSpan(
            newState.tr,
            oldState.selection.from,
            newState.selection.from,
            oldState.doc,
            tracked,
          );
          if (converted) return converted;

          const boundary = inspectRightMarkBoundary(newState.selection.$from);
          if (!boundary) return null;

          const movedLeftFromOutside = oldState.selection.from > newState.selection.from;
          const isPointerMove = transactions.some((tr) => Boolean(tr.getMeta("pointer")));
          const oldActiveMarks = oldState.storedMarks ?? oldState.selection.$from.marks();
          const newActiveMarks = newState.storedMarks ?? newState.selection.$from.marks();

          if (isPointerMove) {
            const marksToExit = boundary.hasFollowingNode
              ? boundary.exitingMarks
              : boundary.exitingMarks.filter((mark) => mark.type.name === "code");
            if (marksToExit.some((mark) => mark.isInSet(newActiveMarks))) {
              const nextMarks = newActiveMarks.filter(
                (mark) => !marksToExit.some((exiting) => exiting.type === mark.type),
              );
              return newState.tr.setStoredMarks(nextMarks);
            }
          }

          if (movedLeftFromOutside) {
            const marksAbsentBefore = boundary.exitingMarks.filter((mark) => !mark.isInSet(oldActiveMarks));
            if (marksAbsentBefore.some((mark) => mark.isInSet(newActiveMarks))) {
              const nextMarks = newActiveMarks.filter(
                (mark) => !marksAbsentBefore.some((exiting) => exiting.type === mark.type),
              );
              return newState.tr.setStoredMarks(nextMarks);
            }
          }

          return null;
        },
      }),
    ];
  },
});
