import { forwardRef } from "react";
import { Extension, type Editor, type Range } from "@tiptap/core";
import { ReactRenderer } from "@tiptap/react";
import { PluginKey } from "@tiptap/pm/state";
import Suggestion, { type SuggestionProps } from "@tiptap/suggestion";
import { Link2 } from "lucide-react";
import { createMemoLinkHref, getMemoDisplayTitleWithCreatedAt, type MemoSummary } from "@edgeever/shared";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandList,
  COMMAND_ITEM_STRONG_SELECTED_CLASS_NAME,
} from "@/components/ui/command";
import { useCommandSuggestionMenu, type CommandSuggestionMenuHandle } from "./command-menu-scroll";

export type NoteLinkSuggestionLabels = {
  menu: string;
  empty: string;
  close: string;
  untitled: string;
  locale: string;
};

type NoteLinkSuggestionProps = SuggestionProps<MemoSummary, MemoSummary> & {
  labels: NoteLinkSuggestionLabels;
};

export type NoteLinkSuggestionHandle = CommandSuggestionMenuHandle;

const noteLinkSuggestionPluginKey = new PluginKey("edgeever-note-link-suggestion");

export const filterNoteLinkSuggestions = (items: MemoSummary[], currentMemoId: string | null) =>
  items.filter((memo) => memo.id !== currentMemoId && !memo.isDeleted);

export const NoteLinkSuggestion = forwardRef<NoteLinkSuggestionHandle, NoteLinkSuggestionProps>(
  ({ command, items, labels }, ref) => {
    const { listRef, selectedItem, handleValueChange } = useCommandSuggestionMenu({
      items,
      command,
      ref,
    });

    return (
      <Command
        aria-label={labels.menu}
        className="w-[min(28rem,calc(100vw-1.5rem))] rounded-xl border border-slate-200 shadow-2xl ring-1 ring-slate-950/5"
        shouldFilter={false}
        value={selectedItem?.id}
        onValueChange={handleValueChange}
      >
        <CommandList ref={listRef} className="max-h-[min(22rem,55dvh)] p-1.5">
          <CommandEmpty>{labels.empty}</CommandEmpty>
          <CommandGroup>
            {items.map((item) => (
              <CommandItem
                key={item.id}
                value={item.id}
                className={COMMAND_ITEM_STRONG_SELECTED_CLASS_NAME}
                onMouseDown={(event) => event.preventDefault()}
                onSelect={() => command(item)}
              >
                <Link2 className="h-4 w-4 shrink-0 text-slate-600" />
                <span className="min-w-0 flex-1 truncate">{getMemoDisplayTitleWithCreatedAt(item.title, item.createdAt, labels.untitled, labels.locale)}</span>
                <span className="max-w-40 truncate text-xs text-slate-400">{item.excerpt}</span>
              </CommandItem>
            ))}
          </CommandGroup>
        </CommandList>
        <div className="flex items-center justify-between border-t border-slate-100 px-3 py-2 text-xs text-slate-400">
          <span>↑↓ · Enter</span>
          <span>{labels.close} · Esc</span>
        </div>
      </Command>
    );
  },
);
NoteLinkSuggestion.displayName = "NoteLinkSuggestion";

export const insertSuggestedNoteLink = ({
  editor,
  item,
  labels,
  range,
}: {
  editor: Editor;
  item: MemoSummary;
  labels: NoteLinkSuggestionLabels;
  range: Range;
}) => {
  editor
    .chain()
    .focus()
    .deleteRange(range)
    .insertContent({
      type: "text",
      text: item.title || labels.untitled,
      marks: [{
        type: "link",
        attrs: { href: createMemoLinkHref(item.id), class: "edgeever-note-link" },
      }],
    })
    .run();
};

export const createNoteLinkSuggestionExtension = ({
  getCurrentMemoId,
  getLabels,
  searchMemos,
  validateTarget,
}: {
  getCurrentMemoId: () => string | null;
  getLabels: () => NoteLinkSuggestionLabels;
  searchMemos: (query: string) => Promise<MemoSummary[]>;
  validateTarget?: (item: MemoSummary) => Promise<boolean>;
}) => Extension.create({
  name: "edgeeverNoteLinkSuggestion",
  addProseMirrorPlugins() {
    return [Suggestion<MemoSummary, MemoSummary>({
      editor: this.editor,
      pluginKey: noteLinkSuggestionPluginKey,
      char: "@",
      allowSpaces: true,
      allowedPrefixes: null,
      placement: "bottom-start",
      offset: { mainAxis: 6 },
      decorationClass: "edgeever-note-link-query",
      allow: ({ state, range }) => {
        const position = state.doc.resolve(range.from);
        // Check the paragraph boundary, since formatting can split a word into text nodes.
        const prefix = position.parent.textBetween(
          Math.max(0, position.parentOffset - 1), position.parentOffset, "\n",
          (node) => node.type.name === "hardBreak" ? "\n" : "\ufffc",
        );
        return this.editor.isEditable && position.parent.type.name === "paragraph"
          && (position.parentOffset === 0 || /\s/u.test(prefix));
      },
      items: async ({ query }) => {
        const currentMemoId = getCurrentMemoId();
        const memos = await searchMemos(query);
        return filterNoteLinkSuggestions(memos, currentMemoId);
      },
      command: ({ editor, range, props }) => {
        if (!validateTarget) {
          insertSuggestedNoteLink({
            editor,
            item: props,
            labels: getLabels(),
            range,
          });
          return;
        }
        const memoIdAtSelection = getCurrentMemoId();
        const docAtSelection = editor.state.doc;
        void validateTarget(props).then((allowed) => {
          if (!allowed || editor.isDestroyed || !editor.isEditable) return;
          if (getCurrentMemoId() !== memoIdAtSelection) return;
          if (editor.state.doc !== docAtSelection) return;
          insertSuggestedNoteLink({
            editor,
            item: props,
            labels: getLabels(),
            range,
          });
        });
      },
      render: () => {
        let renderer: ReactRenderer<NoteLinkSuggestionHandle, NoteLinkSuggestionProps> | null = null;
        let unmount: (() => void) | null = null;
        return {
          onStart: (props) => {
            renderer = new ReactRenderer(NoteLinkSuggestion, {
              editor: props.editor,
              props: { ...props, labels: getLabels() },
            });
            unmount = props.mount(renderer.element);
          },
          onUpdate: (props) => renderer?.updateProps({ ...props, labels: getLabels() }),
          onKeyDown: (props) => renderer?.ref?.onKeyDown(props) ?? false,
          onExit: () => {
            unmount?.();
            renderer?.destroy();
            unmount = null;
            renderer = null;
          },
        };
      },
    })];
  },
});
