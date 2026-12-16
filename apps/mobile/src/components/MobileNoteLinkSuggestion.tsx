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
import { createMemoLinkHref, type MemoSummary } from "@edgeever/shared";

export type MobileNoteLinkLabels = {
  menu: string;
  empty: string;
  close: string;
  untitled: string;
  createNote: string;
  createNotePlaceholder: string;
  createNoteHint: string;
  createNoteCreating: string;
  createNoteFailed: string;
};

type MobileNoteLinkSuggestionProps = SuggestionProps<MemoSummary, MemoSummary> & {
  labels: MobileNoteLinkLabels;
  theme: "light" | "dark";
  createMemo?: (title: string) => Promise<MemoSummary>;
  onClose?: () => void;
};

export type MobileNoteLinkSuggestionHandle = {
  onKeyDown: (props: { event: KeyboardEvent }) => boolean;
  createNewNote: () => Promise<void>;
};

const noteLinkSuggestionPluginKey = new PluginKey("edgeever-mobile-note-link-suggestion");

export const filterNoteLinkSuggestions = (items: MemoSummary[], currentMemoId: string | null) =>
  items.filter((memo) => memo.id !== currentMemoId && !memo.isDeleted);

export const insertSuggestedNoteLink = ({
  editor,
  item,
  labels,
  range,
}: {
  editor: Editor;
  item: MemoSummary;
  labels: MobileNoteLinkLabels;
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

export const MobileNoteLinkSuggestion = forwardRef<MobileNoteLinkSuggestionHandle, MobileNoteLinkSuggestionProps>(
  ({ command, items, labels, query = "", createMemo, onClose, theme }, ref) => {
    const [selectedIndex, setSelectedIndex] = useState(0);
    const [newNoteName, setNewNoteName] = useState(query);
    const [creatingNote, setCreatingNote] = useState(false);
    const [createError, setCreateError] = useState(false);
    const mountedRef = useRef(true);
    const itemCount = items.length;
    const selectedItem = itemCount > 0
      ? items[Math.min(selectedIndex, itemCount - 1)]
      : null;

    useEffect(() => {
      mountedRef.current = true;
      return () => {
        mountedRef.current = false;
      };
    }, []);

    useEffect(() => {
      setSelectedIndex(0);
    }, [items]);

    const createNewNote = useCallback(async () => {
      if (!createMemo || creatingNote) return;
      const title = newNoteName.trim();
      if (!title) return;
      setCreatingNote(true);
      setCreateError(false);
      try {
        const memo = await createMemo(title);
        if (mountedRef.current) command(memo);
      } catch {
        if (mountedRef.current) setCreateError(true);
      } finally {
        if (mountedRef.current) setCreatingNote(false);
      }
    }, [command, createMemo, creatingNote, newNoteName]);

    useImperativeHandle(ref, () => ({
      onKeyDown: ({ event }) => {
        if (event.isComposing || itemCount === 0) return false;
        if (event.key === "ArrowDown") {
          setSelectedIndex((current) => (current + 1) % itemCount);
          return true;
        }
        if (event.key === "ArrowUp") {
          setSelectedIndex((current) => (current - 1 + itemCount) % itemCount);
          return true;
        }
        if (event.key === "Enter" && selectedItem) {
          event.preventDefault();
          command(selectedItem);
          return true;
        }
        return false;
      },
      createNewNote,
    }), [command, createNewNote, itemCount, selectedItem]);

    const handleNewNoteKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
      if (event.nativeEvent.isComposing) return;
      if (event.key === "Enter") {
        event.preventDefault();
        void createNewNote();
      } else if (event.key === "Escape") {
        event.preventDefault();
        onClose?.();
      }
    };

    const palette = theme === "dark"
      ? {
          background: "#0f172a",
          foreground: "#e2e8f0",
          muted: "#94a3b8",
          border: "#334155",
          input: "#111827",
          selected: "#14532d",
          selectedForeground: "#bbf7d0",
          shadow: "0 18px 45px rgba(0,0,0,.45)",
          danger: "#fca5a5",
        }
      : {
          background: "#ffffff",
          foreground: "#0f172a",
          muted: "#64748b",
          border: "#e2e8f0",
          input: "#ffffff",
          selected: "#ecfdf5",
          selectedForeground: "#047857",
          shadow: "0 18px 45px rgba(15,23,42,.18)",
          danger: "#b91c1c",
        };

    return (
      <div
        role="dialog"
        aria-label={labels.menu}
        className="edgeever-mobile-note-link-menu"
        style={{
          width: "min(22rem, calc(100vw - 1rem))",
          maxWidth: "calc(100vw - 1rem)",
          overflow: "hidden",
          zIndex: 1000,
          borderRadius: 14,
          border: `1px solid ${palette.border}`,
          background: palette.background,
          color: palette.foreground,
          boxShadow: palette.shadow,
          padding: 6,
          fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
          fontSize: 15,
          colorScheme: theme,
        }}
      >
        {createMemo ? (
          <div style={{
            padding: "6px 6px 9px",
            marginBottom: 5,
            borderBottom: `1px solid ${palette.border}`,
          }}>
            <div style={{ fontSize: 12, fontWeight: 700, color: palette.muted, marginBottom: 5 }}>
              {labels.createNote}
            </div>
            <input
              autoCapitalize="sentences"
              autoComplete="off"
              autoCorrect="on"
              aria-label={labels.createNotePlaceholder}
              disabled={creatingNote}
              enterKeyHint="done"
              onChange={(event) => {
                setNewNoteName(event.currentTarget.value);
                setCreateError(false);
              }}
              onKeyDown={handleNewNoteKeyDown}
              placeholder={labels.createNotePlaceholder}
              style={{
                boxSizing: "border-box",
                display: "block",
                width: "100%",
                minHeight: 42,
                padding: "8px 10px",
                borderRadius: 9,
                border: `1px solid ${createError ? palette.danger : palette.border}`,
                background: palette.input,
                color: palette.foreground,
                fontSize: 16,
                outline: "none",
              }}
              value={newNoteName}
            />
            <div
              aria-live="polite"
              style={{
                marginTop: 5,
                minHeight: 16,
                fontSize: 12,
                color: createError ? palette.danger : palette.muted,
              }}
            >
              {creatingNote
                ? labels.createNoteCreating
                : createError
                  ? labels.createNoteFailed
                  : labels.createNoteHint}
            </div>
          </div>
        ) : null}

        <div role="listbox" aria-label={labels.menu} style={{ maxHeight: "15rem", overflowY: "auto" }}>
          {items.length > 0 ? items.map((item, index) => {
            const selected = index === Math.min(selectedIndex, items.length - 1);
            return (
              <button
                key={item.id}
                type="button"
                role="option"
                aria-selected={selected}
                onPointerDown={(event) => {
                  if (event.pointerType === "mouse") event.preventDefault();
                }}
                onClick={() => command(item)}
                style={{
                  display: "block",
                  width: "100%",
                  padding: "8px 9px",
                  border: 0,
                  borderRadius: 8,
                  background: selected ? palette.selected : "transparent",
                  color: selected ? palette.selectedForeground : palette.foreground,
                  cursor: "pointer",
                  textAlign: "left",
                  font: "inherit",
                }}
              >
                <span style={{ display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {item.title || labels.untitled}
                </span>
                {item.excerpt ? (
                  <span style={{
                    display: "block",
                    marginTop: 2,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                    fontSize: 12,
                    opacity: 0.72,
                  }}>
                    {item.excerpt}
                  </span>
                ) : null}
              </button>
            );
          }) : (
            <div style={{ padding: "8px 9px", color: palette.muted, fontSize: 13 }}>
              {labels.empty}
            </div>
          )}
        </div>

        <div style={{
          display: "flex",
          justifyContent: "space-between",
          gap: 8,
          padding: "7px 8px 3px",
          borderTop: `1px solid ${palette.border}`,
          marginTop: 5,
          color: palette.muted,
          fontSize: 11,
        }}>
          <span>↑↓ · Enter</span>
          <span>{labels.close} · Esc</span>
        </div>
      </div>
    );
  },
);
MobileNoteLinkSuggestion.displayName = "MobileNoteLinkSuggestion";

export const createNoteLinkSuggestionExtension = ({
  getCurrentMemoId,
  getLabels,
  getTheme,
  searchMemos,
  createMemo,
}: {
  getCurrentMemoId: () => string | null;
  getLabels: () => MobileNoteLinkLabels;
  getTheme: () => "light" | "dark";
  searchMemos: (query: string) => Promise<MemoSummary[]>;
  createMemo?: (title: string) => Promise<MemoSummary>;
}) => Extension.create({
  name: "edgeeverMobileNoteLinkSuggestion",
  addProseMirrorPlugins() {
    const editor = this.editor;
    return [Suggestion<MemoSummary, MemoSummary>({
      editor,
      pluginKey: noteLinkSuggestionPluginKey,
      char: "@",
      allowSpaces: true,
      allowedPrefixes: null,
      placement: "bottom-start",
      offset: { mainAxis: 6 },
      decorationClass: "edgeever-note-link-query",
      allow: ({ state, range }) => {
        if (!editor.isEditable) return false;
        const position = state.doc.resolve(range.from);
        // Check the paragraph boundary, since formatting can split a word into text nodes.
        const prefix = position.parent.textBetween(
          Math.max(0, position.parentOffset - 1), position.parentOffset, "\n",
          (node) => node.type.name === "hardBreak" ? "\n" : "\ufffc",
        );
        return position.parent.type.name === "paragraph"
          && (position.parentOffset === 0 || /\s/u.test(prefix));
      },
      items: async ({ query }) => {
        const currentMemoId = getCurrentMemoId();
        try {
          return filterNoteLinkSuggestions(await searchMemos(query), currentMemoId);
        } catch {
          return [];
        }
      },
      command: ({ editor: activeEditor, range, props }) => {
        insertSuggestedNoteLink({
          editor: activeEditor,
          item: props,
          labels: getLabels(),
          range,
        });
      },
      render: () => {
        let renderer: ReactRenderer<MobileNoteLinkSuggestionHandle, MobileNoteLinkSuggestionProps> | null = null;
        let unmount: (() => void) | null = null;
        const close = (activeEditor: Editor) => {
          const view = activeEditor.view;
          if (view) view.dispatch(view.state.tr.setMeta(noteLinkSuggestionPluginKey, { exit: true }));
          activeEditor.commands.focus();
        };
        const propsFor = (props: Omit<MobileNoteLinkSuggestionProps, "labels" | "theme" | "createMemo" | "onClose">) => ({
          ...props,
          labels: getLabels(),
          theme: getTheme(),
          createMemo,
          onClose: () => close(props.editor),
        });
        return {
          onStart: (props) => {
            renderer = new ReactRenderer(MobileNoteLinkSuggestion, {
              editor: props.editor,
              props: propsFor(props),
            });
            unmount = props.mount(renderer.element);
          },
          onUpdate: (props) => renderer?.updateProps(propsFor(props)),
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
