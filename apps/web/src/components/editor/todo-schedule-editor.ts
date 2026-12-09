import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import type { EditorState, Transaction } from "@tiptap/pm/state";
import { extractInlineTodoSchedule } from "@edgeever/shared/todo-reminders";

const FIELD_RE = /\[(due|remind)::\s*([^\]]*?)\]/gi;

export type TaskItemTarget = {
  taskPos: number;
  taskNode: ProseMirrorNode;
  paragraphPos: number;
  paragraphNode: ProseMirrorNode;
};

export const findTaskItemAtPos = (doc: ProseMirrorNode, pos: number): TaskItemTarget | null => {
  const clamped = Math.max(0, Math.min(pos, doc.content.size));
  const direct = doc.nodeAt(clamped);
  if (direct?.type.name === "taskItem") {
    const firstChild = direct.firstChild;
    if (!firstChild || firstChild.type.name !== "paragraph") return null;
    return {
      taskPos: clamped,
      taskNode: direct,
      paragraphPos: clamped + 1,
      paragraphNode: firstChild,
    };
  }

  const $pos = doc.resolve(clamped);
  for (let depth = $pos.depth; depth >= 1; depth--) {
    const node = $pos.node(depth);
    if (node.type.name === "taskItem") {
      const taskPos = $pos.before(depth);
      const firstChild = node.firstChild;
      if (!firstChild || firstChild.type.name !== "paragraph") return null;
      return {
        taskPos,
        taskNode: node,
        paragraphPos: taskPos + 1,
        paragraphNode: firstChild,
      };
    }
  }
  return null;
};

const collectParagraphNonCodeText = (paragraph: ProseMirrorNode): string => {
  let text = "";
  paragraph.forEach((child) => {
    if (!child.isText || !child.text) return;
    if (child.marks.some((mark) => mark.type.spec.code)) return;
    text += child.text;
  });
  return text;
};

export const readTaskScheduleFromDoc = (
  doc: ProseMirrorNode,
  pos: number,
): { due: string | null; remind: string | null } => {
  const target = findTaskItemAtPos(doc, pos);
  if (!target) return { due: null, remind: null };
  const text = collectParagraphNonCodeText(target.paragraphNode);
  const { due, remind } = extractInlineTodoSchedule(text);
  return {
    due: due?.raw ?? null,
    remind: remind?.raw ?? null,
  };
};

export const buildTaskScheduleTransaction = (
  state: EditorState,
  pos: number,
  schedule: { due?: string | null; remind?: string | null },
): Transaction | null => {
  const target = findTaskItemAtPos(state.doc, pos);
  if (!target) return null;

  const updateDue = schedule.due !== undefined;
  const updateRemind = schedule.remind !== undefined;
  if (!updateDue && !updateRemind) return null;

  const deleteRanges: Array<{ from: number; to: number }> = [];
  let offset = target.paragraphPos + 1;

  target.paragraphNode.forEach((child) => {
    const childLen = child.nodeSize;
    if (child.isText && child.text && !child.marks.some((mark) => mark.type.spec.code)) {
      const re = new RegExp(FIELD_RE.source, "gi");
      for (const match of child.text.matchAll(re)) {
        if (match.index === undefined) continue;
        const key = match[1].toLowerCase();
        if ((key === "due" && updateDue) || (key === "remind" && updateRemind)) {
          let from = offset + match.index;
          let to = from + match[0].length;
          if (from > offset && child.text[match.index - 1] === " ") {
            from -= 1;
          } else if (to < offset + childLen && child.text[match.index + match[0].length] === " ") {
            to += 1;
          }
          deleteRanges.push({ from, to });
        }
      }
    }
    offset += childLen;
  });

  const tr = state.tr;
  const merged = deleteRanges
    .sort((a, b) => a.from - b.from)
    .reduce<Array<{ from: number; to: number }>>((acc, range) => {
      const prev = acc.at(-1);
      if (prev && range.from <= prev.to) {
        prev.to = Math.max(prev.to, range.to);
      } else {
        acc.push({ ...range });
      }
      return acc;
    }, []);

  for (let i = merged.length - 1; i >= 0; i--) {
    tr.delete(merged[i].from, merged[i].to);
  }

  const mappedParagraph = tr.doc.nodeAt(target.paragraphPos);
  if (!mappedParagraph) return tr;

  // Trim trailing whitespace in the last text node before appending tokens.
  const lastChild = mappedParagraph.lastChild;
  const paragraphEnd = target.paragraphPos + 1 + mappedParagraph.content.size;
  if (lastChild?.isText && lastChild.text) {
    const trimmedLen = lastChild.text.replace(/\s+$/, "").length;
    if (trimmedLen < lastChild.text.length) {
      const trailingCount = lastChild.text.length - trimmedLen;
      tr.delete(paragraphEnd - trailingCount, paragraphEnd);
    }
  }

  const additions: string[] = [];
  if (updateDue && schedule.due?.trim()) {
    additions.push(`[due:: ${schedule.due.trim()}]`);
  }
  if (updateRemind && schedule.remind?.trim()) {
    additions.push(`[remind:: ${schedule.remind.trim()}]`);
  }

  if (additions.length > 0) {
    const updatedParagraph = tr.doc.nodeAt(target.paragraphPos);
    const insertPos = updatedParagraph
      ? target.paragraphPos + 1 + updatedParagraph.content.size
      : paragraphEnd;
    const needsLeadingSpace = Boolean(updatedParagraph && updatedParagraph.content.size > 0);
    const tokenText = `${needsLeadingSpace ? " " : ""}${additions.join(" ")}`;
    tr.insertText(tokenText, insertPos);
  }

  return tr;
};
