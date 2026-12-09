import { Extension } from "@tiptap/core";
import { Plugin, PluginKey, TextSelection, type EditorState } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import {
  findInlineFields,
  formatInlineFieldChip,
  rangesOverlap,
  type InlineFieldTranslate,
} from "@/lib/inline-fields";
import { findTaskItemAtPos } from "@/components/editor/todo-schedule-editor";

const INLINE_FIELD_PLUGIN_KEY = new PluginKey("edgeever-inline-field");

export type TodoScheduleEditTarget = {
  taskPos: number;
  rect: DOMRect;
  focusRawPos?: number;
};

export type CreateInlineFieldOptions = {
  onEditTodoSchedule?: (target: TodoScheduleEditTarget) => void;
  scheduleTriggerLabel?: string;
};

const createClockIconSvg = () => {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("class", "ee-task-schedule-trigger-icon");

  const circle = document.createElementNS("http://www.w3.org/2000/svg", "circle");
  circle.setAttribute("cx", "12");
  circle.setAttribute("cy", "12");
  circle.setAttribute("r", "9");
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", "M12 7v5l3 2");
  svg.appendChild(circle);
  svg.appendChild(path);
  return svg;
};

const collectInlineFieldDecorations = (
  state: EditorState,
  translate: InlineFieldTranslate,
  options?: CreateInlineFieldOptions,
  editable = false,
) => {
  const decorations: Decoration[] = [];
  const cursor = state.selection.from;
  state.doc.descendants((node, pos) => {
    if (node.type.spec.code) return false;

    if (
      editable
      && options?.onEditTodoSchedule
      && node.type.name === "taskItem"
      && node.firstChild?.type.name === "paragraph"
    ) {
      const paragraphEnd = pos + 1 + 1 + node.firstChild.content.size;
      const taskPos = pos;
      decorations.push(
        Decoration.widget(
          paragraphEnd,
          () => {
            const button = document.createElement("button");
            button.type = "button";
            button.className = "ee-task-schedule-trigger";
            button.contentEditable = "false";
            const label = options.scheduleTriggerLabel || translate("todoReminders.inlineTriggerLabel");
            button.setAttribute("aria-label", label);
            button.appendChild(createClockIconSvg());
            button.addEventListener("mousedown", (event) => {
              event.preventDefault();
              event.stopPropagation();
            });
            button.addEventListener("click", (event) => {
              event.preventDefault();
              event.stopPropagation();
              options.onEditTodoSchedule?.({
                taskPos,
                rect: button.getBoundingClientRect(),
              });
            });
            return button;
          },
          {
            side: 1,
            key: `task-schedule:${taskPos}`,
            ignoreSelection: true,
            stopEvent: (event) => event.type === "mousedown" || event.type === "click",
          },
        ),
      );
    }

    if (!node.isText || !node.text) return;
    if (node.marks.some((mark) => mark.type.spec.code)) return;

    for (const field of findInlineFields(node.text)) {
      const from = pos + field.from;
      const to = pos + field.to;
      if (rangesOverlap(from, to, cursor) || rangesOverlap(from, to, state.selection.to)) continue;
      const lowerKey = field.key.toLowerCase();
      decorations.push(Decoration.inline(from, to, { class: "ee-inline-field-source" }));
      decorations.push(Decoration.widget(from, (view) => {
        const chip = document.createElement("button");
        chip.type = "button";
        chip.className = "ee-inline-field";
        chip.dataset.fieldKey = lowerKey;
        chip.textContent = formatInlineFieldChip(field.key, field.value, translate);
        chip.addEventListener("mousedown", (event) => {
          event.preventDefault();
          event.stopPropagation();
          const taskTarget = (lowerKey === "due" || lowerKey === "remind") && view.editable && options?.onEditTodoSchedule && !event.altKey
            ? findTaskItemAtPos(view.state.doc, from)
            : null;
          if (taskTarget) {
            options?.onEditTodoSchedule?.({
              taskPos: taskTarget.taskPos,
              rect: chip.getBoundingClientRect(),
              focusRawPos: from + 1,
            });
            return;
          }
          view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, from + 1)));
          view.focus();
        });
        return chip;
      }, { side: -1, key: `${from}:${field.key}` }));
    }
  });
  return decorations.length ? DecorationSet.create(state.doc, decorations) : DecorationSet.empty;
};

export const createInlineFieldExtension = (
  translate: InlineFieldTranslate,
  options?: CreateInlineFieldOptions,
) => Extension.create({
  name: "inlineField",
  addProseMirrorPlugins() {
    let viewRef: { editable: boolean } | null = null;
    return [
      new Plugin({
        key: INLINE_FIELD_PLUGIN_KEY,
        view: (editorView) => {
          viewRef = editorView;
          return {
            destroy: () => {
              if (viewRef === editorView) viewRef = null;
            },
          };
        },
        props: {
          decorations: (state) => collectInlineFieldDecorations(state, translate, options, Boolean(viewRef?.editable)),
        },
      }),
    ];
  },
});
