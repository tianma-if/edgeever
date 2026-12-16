import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { Extension, type Editor, type Range } from "@tiptap/core";
import { ReactRenderer } from "@tiptap/react";
import { PluginKey } from "@tiptap/pm/state";
import Suggestion, { type SuggestionProps } from "@tiptap/suggestion";
import { ChevronRight, FilePlus2, Link2, Loader2 } from "lucide-react";
import { createMemoLinkHref, getMemoDisplayTitleWithCreatedAt, type MemoSummary } from "@edgeever/shared";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandList,
  COMMAND_ITEM_STRONG_SELECTED_CLASS_NAME,
} from "@/components/ui/command";
import {
  useCommandSuggestionMenu,
  type CommandSuggestionMenuHandle,
} from "./command-menu-scroll";
import {
  formatNoteHeadingLinkText,
  NoteLinkHeadingList,
  splitNoteLinkQuery,
  useHeadingOptionMenu,
  useTargetMemoHeadingsLoader,
  type HeadingOptionItem,
  type LoadTargetMemoHeadings,
  type NoteLinkHeadingLabels,
} from "./note-link-headings";

export type NoteLinkSuggestionLabels = NoteLinkHeadingLabels & {
  menu: string;
  empty: string;
  close: string;
  untitled: string;
  locale: string;
  createNote: string;
  createNotePlaceholder: string;
  createNoteHint: string;
  createNoteCreating: string;
  createNoteFailed: string;
};

export type NoteLinkSuggestionSelection = MemoSummary & {
  __headingAnchor?: string | null;
};

type NoteLinkSuggestionProps = SuggestionProps<MemoSummary, NoteLinkSuggestionSelection> & {
  labels: NoteLinkSuggestionLabels;
  onLoadHeadings?: LoadTargetMemoHeadings;
  createMemo?: (title: string) => Promise<MemoSummary>;
  onClose?: () => void;
};

export type NoteLinkSuggestionHandle = CommandSuggestionMenuHandle & {
  createNewNote: () => Promise<void>;
};

const noteLinkSuggestionPluginKey = new PluginKey("edgeever-note-link-suggestion");

export const filterNoteLinkSuggestions = (items: MemoSummary[], currentMemoId: string | null) =>
  items.filter((memo) => memo.id !== currentMemoId && !memo.isDeleted);

export const NoteLinkSuggestion = forwardRef<NoteLinkSuggestionHandle, NoteLinkSuggestionProps>(
  ({ command, editor, items, labels, onLoadHeadings, query = "", createMemo, onClose }, ref) => {
    const [headingMemo, setHeadingMemo] = useState<MemoSummary | null>(null);
    const [headingMode, setHeadingMode] = useState<"inline" | "input">("input");
    const [headingFilter, setHeadingFilter] = useState("");
    const [newNoteName, setNewNoteName] = useState(query);
    const [creatingNote, setCreatingNote] = useState(false);
    const [createError, setCreateError] = useState(false);
    const suppressRowSelectRef = useRef(false);
    const prevHasDelimiterRef = useRef(false);
    const noteMenuRef = useRef<CommandSuggestionMenuHandle | null>(null);
    const mountedRef = useRef(true);

    useEffect(() => {
      mountedRef.current = true;
      return () => {
        mountedRef.current = false;
      };
    }, []);

    const { headingQuery, hasHeadingDelimiter } = splitNoteLinkQuery(query);
    const chooseSectionLabel = labels.chooseSection ?? "Choose section";

    const noteMenu = useCommandSuggestionMenu({
      items,
      command: (item) => command(item),
      ref: noteMenuRef,
    });

    const enterHeadingStep = useCallback((memo: MemoSummary, mode: "inline" | "input") => {
      setHeadingMemo(memo);
      setHeadingMode(mode);
      setHeadingFilter("");
    }, []);

    const exitHeadingStep = useCallback((restoreFocus = false) => {
      setHeadingMemo(null);
      setHeadingFilter("");
      if (restoreFocus) {
        editor?.commands.focus();
      }
    }, [editor]);

    useEffect(() => {
      const justTypedDelimiter = hasHeadingDelimiter && !prevHasDelimiterRef.current;
      prevHasDelimiterRef.current = hasHeadingDelimiter;
      if (justTypedDelimiter && !headingMemo && onLoadHeadings && noteMenu.selectedItem) {
        enterHeadingStep(noteMenu.selectedItem, "inline");
        return;
      }
      if (!hasHeadingDelimiter && headingMemo && headingMode === "inline") {
        setHeadingMemo(null);
      }
    }, [enterHeadingStep, hasHeadingDelimiter, headingMemo, headingMode, noteMenu.selectedItem, onLoadHeadings]);

    const headingsState = useTargetMemoHeadingsLoader(headingMemo, onLoadHeadings);
    const activeHeadingFilter = headingMode === "inline" ? headingQuery : headingFilter;

    const selectHeadingOption = useCallback((option: HeadingOptionItem) => {
      if (!headingMemo) return;
      if (option.heading) {
        command({ ...headingMemo, __headingAnchor: option.heading });
      } else {
        command(headingMemo);
      }
    }, [command, headingMemo]);

    const createNewNote = useCallback(async () => {
      if (!createMemo || creatingNote) return;
      const title = newNoteName.trim();
      if (!title) return;
      setCreatingNote(true);
      setCreateError(false);
      try {
        const created = await createMemo(title);
        if (mountedRef.current) command(created);
      } catch {
        if (mountedRef.current) setCreateError(true);
      } finally {
        if (mountedRef.current) setCreatingNote(false);
      }
    }, [command, createMemo, creatingNote, newNoteName]);

    const handleNewNoteKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
      if (event.key === "Enter") {
        event.preventDefault();
        event.stopPropagation();
        void createNewNote();
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onClose?.();
      }
    };

    const headingMenu = useHeadingOptionMenu({
      memo: headingMemo,
      headings: headingsState.headings,
      filterQuery: activeHeadingFilter,
      loading: headingsState.loading,
      onSelect: selectHeadingOption,
    });

    const handleHeadingStepKey = useCallback((event: Pick<KeyboardEvent, "key">) => {
      if (!headingMemo) return false;
      if (event.key === "Escape") {
        exitHeadingStep(headingMode === "input");
        return true;
      }
      if (event.key === "ArrowLeft" && headingMode === "inline" && !headingQuery) {
        exitHeadingStep(false);
        return true;
      }
      return headingMenu.handleNavigationKey(event);
    }, [exitHeadingStep, headingMemo, headingMenu, headingMode, headingQuery]);

    useImperativeHandle(ref, () => ({
      createNewNote,
      onKeyDown: (props) => {
        const { event } = props;
        if (headingMemo) {
          return handleHeadingStepKey(event);
        }
        if ((event.key === "ArrowRight" || event.key === "Tab") && onLoadHeadings && noteMenu.selectedItem) {
          enterHeadingStep(noteMenu.selectedItem, "input");
          return true;
        }
        if (event.key === "Enter" && hasHeadingDelimiter && onLoadHeadings && noteMenu.selectedItem) {
          enterHeadingStep(noteMenu.selectedItem, "inline");
          return true;
        }
        return noteMenuRef.current?.onKeyDown(props) ?? false;
      },
    }), [createNewNote, enterHeadingStep, handleHeadingStepKey, hasHeadingDelimiter, headingMemo, noteMenu.selectedItem, onLoadHeadings]);

    if (headingMemo) {
      const memoTitle = getMemoDisplayTitleWithCreatedAt(
        headingMemo.title,
        headingMemo.createdAt,
        labels.untitled,
        labels.locale,
      );
      return (
        <div className="w-[min(28rem,calc(100vw-1.5rem))] rounded-xl border border-slate-200 bg-popover shadow-2xl ring-1 ring-slate-950/5">
          <NoteLinkHeadingList
            memoTitle={memoTitle}
            options={headingMenu.options}
            selectedId={headingMenu.selectedOption?.id}
            disablePointerSelection={headingMenu.pointerSelectionDisabled}
            loading={headingsState.loading}
            error={headingsState.error}
            hasAnyHeadings={headingsState.headings.length > 0}
            filterValue={activeHeadingFilter}
            showFilterInput={headingMode === "input"}
            labels={labels}
            listRef={headingMenu.listRef}
            onFilterChange={setHeadingFilter}
            onFilterKeyDown={(event) => {
              if (handleHeadingStepKey(event)) {
                event.preventDefault();
                event.stopPropagation();
              }
            }}
            onPointerMove={headingMenu.handlePointerMove}
            onValueChange={headingMenu.handleValueChange}
            onBack={() => exitHeadingStep(headingMode === "input")}
            onSelect={selectHeadingOption}
          />
          <div className="flex items-center justify-between border-t border-slate-100 px-3 py-2 text-xs text-slate-400">
            <span>↑↓ · Enter</span>
            <span>{labels.backToNotes ?? "Back"} · Esc</span>
          </div>
        </div>
      );
    }

    return (
      <Command
        aria-label={labels.menu}
        className="w-[min(28rem,calc(100vw-1.5rem))] rounded-xl border border-slate-200 shadow-2xl ring-1 ring-slate-950/5"
        disablePointerSelection={noteMenu.pointerSelectionDisabled}
        shouldFilter={false}
        value={noteMenu.selectedItem?.id}
        onPointerMove={noteMenu.handlePointerMove}
        onValueChange={noteMenu.handleValueChange}
      >
        {createMemo ? (
          <div className="border-b border-slate-100 p-2">
            <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 focus-within:border-slate-400">
              <FilePlus2 className="h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
              <input
                type="text"
                value={newNoteName}
                onChange={(event) => {
                  setNewNoteName(event.target.value);
                  setCreateError(false);
                }}
                onKeyDown={handleNewNoteKeyDown}
                placeholder={labels.createNotePlaceholder}
                aria-label={labels.createNote}
                disabled={creatingNote}
                maxLength={200}
                className="min-w-0 flex-1 bg-transparent text-sm text-slate-800 outline-none placeholder:text-slate-400 disabled:opacity-60"
              />
              {creatingNote ? (
                <span className="flex shrink-0 items-center gap-1 text-[11px] text-slate-400">
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  {labels.createNoteCreating}
                </span>
              ) : (
                <span className="shrink-0 text-[11px] text-slate-400">{labels.createNoteHint}</span>
              )}
            </div>
            {createError ? (
              <p role="alert" className="mt-1.5 px-1 text-xs text-red-600">{labels.createNoteFailed}</p>
            ) : null}
          </div>
        ) : null}
        <CommandList ref={noteMenu.listRef} className="max-h-[min(22rem,55dvh)] p-1.5">
          <CommandEmpty>{labels.empty}</CommandEmpty>
          <CommandGroup>
            {items.map((item) => (
              <CommandItem
                key={item.id}
                value={item.id}
                className={COMMAND_ITEM_STRONG_SELECTED_CLASS_NAME}
                onMouseDown={(event) => event.preventDefault()}
                onSelect={() => {
                  if (suppressRowSelectRef.current) {
                    suppressRowSelectRef.current = false;
                    return;
                  }
                  if (hasHeadingDelimiter && onLoadHeadings) {
                    enterHeadingStep(item, "inline");
                    return;
                  }
                  command(item);
                }}
              >
                <Link2 className="h-4 w-4 shrink-0 text-slate-600" />
                <span className="min-w-0 flex-1 truncate">{getMemoDisplayTitleWithCreatedAt(item.title, item.createdAt, labels.untitled, labels.locale)}</span>
                <span className="max-w-36 truncate text-xs text-slate-400">{item.excerpt}</span>
                {onLoadHeadings ? (
                  <button
                    type="button"
                    aria-label={chooseSectionLabel}
                    className="ml-1 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-slate-400 transition-colors hover:bg-slate-200/70 hover:text-slate-700"
                    onMouseDown={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      suppressRowSelectRef.current = true;
                    }}
                    onClick={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      suppressRowSelectRef.current = false;
                      enterHeadingStep(item, "input");
                    }}
                  >
                    <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                ) : null}
              </CommandItem>
            ))}
          </CommandGroup>
        </CommandList>
        <div className="flex items-center justify-between border-t border-slate-100 px-3 py-2 text-xs text-slate-400">
          <span>↑↓ · Enter{onLoadHeadings ? ` · # / → ${chooseSectionLabel}` : ""}</span>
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
  heading = null,
  labels,
  range,
}: {
  editor: Editor;
  item: MemoSummary;
  heading?: string | null;
  labels: NoteLinkSuggestionLabels;
  range: Range;
}) => {
  const noteTitle = item.title || labels.untitled;
  editor
    .chain()
    .focus()
    .deleteRange(range)
    .insertContent({
      type: "text",
      text: formatNoteHeadingLinkText(noteTitle, heading),
      marks: [{
        type: "link",
        attrs: { href: createMemoLinkHref(item.id, heading), class: "edgeever-note-link" },
      }],
    })
    .run();
};

export const createNoteLinkSuggestionExtension = ({
  getCurrentMemoId,
  getLabels,
  searchMemos,
  validateTarget,
  loadTargetHeadings,
  createMemo,
}: {
  getCurrentMemoId: () => string | null;
  getLabels: () => NoteLinkSuggestionLabels;
  searchMemos: (query: string) => Promise<MemoSummary[]>;
  validateTarget?: (item: MemoSummary) => Promise<boolean>;
  loadTargetHeadings?: LoadTargetMemoHeadings;
  createMemo?: (title: string) => Promise<MemoSummary>;
}) => Extension.create({
  name: "edgeeverNoteLinkSuggestion",
  addProseMirrorPlugins() {
    return [Suggestion<MemoSummary, NoteLinkSuggestionSelection>({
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
        const { noteQuery } = splitNoteLinkQuery(query);
        const memos = await searchMemos(noteQuery);
        return filterNoteLinkSuggestions(memos, currentMemoId);
      },
      command: ({ editor, range, props }) => {
        const heading = props.__headingAnchor ?? null;
        if (!validateTarget) {
          insertSuggestedNoteLink({
            editor,
            item: props,
            heading,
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
            heading,
            labels: getLabels(),
            range,
          });
        });
      },
      render: () => {
        let renderer: ReactRenderer<NoteLinkSuggestionHandle, NoteLinkSuggestionProps> | null = null;
        let unmount: (() => void) | null = null;
        const close = (editor: Editor) => {
          const view = editor.view;
          if (view) view.dispatch(view.state.tr.setMeta(noteLinkSuggestionPluginKey, { exit: true }));
          editor.commands.focus();
        };
        return {
          onStart: (props) => {
            renderer = new ReactRenderer(NoteLinkSuggestion, {
              editor: props.editor,
              props: {
                ...props,
                labels: getLabels(),
                onLoadHeadings: loadTargetHeadings,
                createMemo,
                onClose: () => close(props.editor),
              },
            });
            unmount = props.mount(renderer.element);
          },
          onUpdate: (props) => renderer?.updateProps({
            ...props,
            labels: getLabels(),
            onLoadHeadings: loadTargetHeadings,
            createMemo,
            onClose: () => close(props.editor),
          }),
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
