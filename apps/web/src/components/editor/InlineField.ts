import { Extension } from "@tiptap/core";
import { Plugin, PluginKey, TextSelection, type EditorState } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import type { PluginEditorActionIcon } from "@edgeever/plugin-api";
import {
  findInlineFields,
  formatInlineFieldChip,
  rangesOverlap,
  type InlineFieldTranslate,
} from "@/lib/inline-fields";
import type { EdgeEverPluginHost } from "@/lib/plugins/plugin-host";

const INLINE_FIELD_PLUGIN_KEY = new PluginKey("edgeever-inline-field");

export type CreateInlineFieldOptions = {
  pluginHost?: EdgeEverPluginHost;
  getNoteId?: () => string | null;
};

const createActionIconSvg = (icon: PluginEditorActionIcon) => {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("class", "ee-task-schedule-trigger-icon");

  if (icon === "bell") {
    const body = document.createElementNS("http://www.w3.org/2000/svg", "path");
    body.setAttribute("d", "M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9");
    const clapper = document.createElementNS("http://www.w3.org/2000/svg", "path");
    clapper.setAttribute("d", "M10.3 21a1.94 1.94 0 0 0 3.4 0");
    svg.appendChild(body);
    svg.appendChild(clapper);
    return svg;
  }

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
  const pluginHost = options?.pluginHost;
  const taskItemActions = editable && pluginHost
    ? pluginHost.getSnapshot().editorActions.filter((action) => action.scope === "task-item")
    : [];

  state.doc.descendants((node, pos) => {
    if (node.type.spec.code) return false;

    if (
      editable
      && pluginHost
      && taskItemActions.length > 0
      && node.type.name === "taskItem"
      && node.firstChild?.type.name === "paragraph"
    ) {
      const paragraphEnd = pos + 1 + 1 + node.firstChild.content.size;
      for (const action of taskItemActions) {
        decorations.push(
          Decoration.widget(
            paragraphEnd,
            (view) => {
              const button = document.createElement("button");
              button.type = "button";
              button.className = "ee-task-schedule-trigger";
              button.contentEditable = "false";
              button.setAttribute("aria-label", action.title);
              button.appendChild(createActionIconSvg(action.icon));
              button.addEventListener("mousedown", (event) => {
                event.preventDefault();
                event.stopPropagation();
              });
              button.addEventListener("click", (event) => {
                event.preventDefault();
                event.stopPropagation();
                const targetPos = Math.max(0, Math.min(paragraphEnd, view.state.doc.content.size));
                view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, targetPos)));
                void pluginHost.runEditorAction(action.pluginId, action.id).catch((error) => {
                  console.error("Plugin editor action failed", error);
                });
              });
              return button;
            },
            {
              side: 1,
              key: `task-action:${pos}:${action.pluginId}:${action.id}`,
              ignoreSelection: true,
              stopEvent: (event) => event.type === "mousedown" || event.type === "click",
            },
          ),
        );
      }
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
          const targetPos = Math.max(0, Math.min(from + 1, view.state.doc.content.size));
          if (view.editable && pluginHost?.hasInlineFieldAction(lowerKey) && !event.altKey) {
            view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, targetPos)));
            void pluginHost.triggerInlineFieldAction({
              key: lowerKey,
              value: field.value,
              noteId: options?.getNoteId?.() ?? null,
            }).catch((error) => {
              console.error("Plugin inline field action failed", error);
            });
            return;
          }
          view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, targetPos)));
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
          const unsubscribe = options?.pluginHost?.subscribe(() => {
            if (editorView.isDestroyed) return;
            editorView.dispatch(editorView.state.tr.setMeta(INLINE_FIELD_PLUGIN_KEY, { refresh: true }));
          });
          return {
            destroy: () => {
              unsubscribe?.();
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
