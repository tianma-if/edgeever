import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";
import type { Editor } from "@tiptap/react";
import {
  CLOSED_NOTE_SEARCH_STATE,
  compileNoteSearchRegex,
  createNoteSearchHighlightPlugin,
  expandSearchReplacement,
  formatNoteSearchMatchLabel,
  getNextSearchMatchIndex,
  getSearchMatchesFromDocument,
  getSearchNavigationIdentity,
  NOTE_SEARCH_HIGHLIGHT_PLUGIN_KEY,
  shouldResetNoteSearchForMemoChange,
  type NoteSearchMatch,
  type NoteSearchOptions,
} from "./note-search";

import type { MarkdownSourceEditorRef } from "./MarkdownSourceEditor";
import { getMarkdownSearchMatches } from "./markdown-source-search";

type EditorNoteSearchControllerOptions = {
  markdownMode: boolean;
  markdownSource: string;
  markdownSourceEditorRef: RefObject<MarkdownSourceEditorRef | null>;
  contentSearchQuery: string;
  dirtyVersion: number;
  editor: Editor | null;
  editorInstanceKey: string | null;
  editorScrollContainerRef: RefObject<HTMLDivElement | null>;
  readOnly: boolean;
  replaceFocusToken: number;
  searchFocusToken: number;
  memoId: string | null;
};

const isEditorReady = (editor: Editor | null | undefined): editor is Editor =>
  Boolean(editor && !editor.isDestroyed && (editor as { extensionManager?: unknown }).extensionManager);

const getEditorView = (editor: Editor): Editor["view"] | null => {
  try {
    return editor.view ?? null;
  } catch {
    return null;
  }
};

const getEditorSearchMatches = (
  editor: Editor | null,
  query: string,
  options?: NoteSearchOptions,
): NoteSearchMatch[] => {
  if (!isEditorReady(editor)) {
    return [];
  }

  return getSearchMatchesFromDocument(editor.state.doc, query, options);
};

export const useEditorNoteSearchController = ({
  markdownMode,
  markdownSource,
  markdownSourceEditorRef,
  contentSearchQuery,
  dirtyVersion,
  editor,
  editorInstanceKey,
  editorScrollContainerRef,
  memoId,
  readOnly,
  replaceFocusToken,
  searchFocusToken,
}: EditorNoteSearchControllerOptions) => {
  const [noteSearchOpen, setNoteSearchOpen] = useState(false);
  const [noteSearchQuery, setNoteSearchQuery] = useState("");
  const [noteSearchReplaceOpen, setNoteSearchReplaceOpen] = useState(false);
  const [noteSearchReplacement, setNoteSearchReplacement] = useState("");
  const [noteSearchRegex, setNoteSearchRegex] = useState(false);
  const [noteSearchIndex, setNoteSearchIndex] = useState(0);
  const [focusRequestToken, setFocusRequestToken] = useState(0);
  const noteSearchInputRef = useRef<HTMLInputElement | null>(null);
  const handledSearchFocusTokenRef = useRef(searchFocusToken);
  const handledReplaceFocusTokenRef = useRef(replaceFocusToken);
  const automaticSelectionRef = useRef<{ editor: Editor; identity: string } | null>(null);
  const previousEditorInstanceKeyRef = useRef(editorInstanceKey);
  // Reset on a real note switch, not when desktop sync remaps a local id.
  // The editor instance key stays stable across that handoff.
  if (shouldResetNoteSearchForMemoChange(previousEditorInstanceKeyRef.current, editorInstanceKey)) {
    previousEditorInstanceKeyRef.current = editorInstanceKey;
    setNoteSearchOpen(CLOSED_NOTE_SEARCH_STATE.open);
    setNoteSearchQuery(CLOSED_NOTE_SEARCH_STATE.query);
    setNoteSearchReplaceOpen(CLOSED_NOTE_SEARCH_STATE.replaceOpen);
    setNoteSearchReplacement(CLOSED_NOTE_SEARCH_STATE.replacement);
    setNoteSearchRegex(false);
    setNoteSearchIndex(CLOSED_NOTE_SEARCH_STATE.index);
    setFocusRequestToken(0);
  }

  const regexValidation = useMemo(
    () => (noteSearchOpen && noteSearchRegex ? compileNoteSearchRegex(noteSearchQuery) : { regex: null, error: null }),
    [noteSearchOpen, noteSearchQuery, noteSearchRegex],
  );
  const noteSearchRegexInvalid = Boolean(noteSearchOpen && noteSearchRegex && noteSearchQuery.length > 0 && regexValidation.error);

  const noteSearchMatches = useMemo(
    () => markdownMode
      ? getMarkdownSearchMatches(markdownSource, noteSearchQuery, { regex: noteSearchRegex })
      : getEditorSearchMatches(editor, noteSearchQuery, { regex: noteSearchRegex }),
    [dirtyVersion, editor, markdownMode, markdownSource, memoId, noteSearchQuery, noteSearchRegex],
  );
  const contentSearchMatches = useMemo(
    () => noteSearchOpen
      ? []
      : markdownMode
        ? getMarkdownSearchMatches(markdownSource, contentSearchQuery)
        : getEditorSearchMatches(editor, contentSearchQuery),
    [contentSearchQuery, dirtyVersion, editor, markdownMode, markdownSource, memoId, noteSearchOpen],
  );

  const selectMatch = useCallback(
    (index: number, matches: NoteSearchMatch[]) => {
      const match = matches[index];

      if (markdownMode) {
        if (match) markdownSourceEditorRef.current?.setSelection(match.from, match.to);
        return;
      }
      if (!isEditorReady(editor) || !match) {
        return;
      }

      editor.chain().setTextSelection({ from: match.from, to: match.to }).scrollIntoView().run();

      window.requestAnimationFrame(() => {
        const scrollContainer = editorScrollContainerRef.current;
        const domPosition = editor.view.domAtPos(match.from);
        const node = domPosition.node.nodeType === Node.TEXT_NODE
          ? domPosition.node.parentElement
          : domPosition.node instanceof Element
            ? domPosition.node
            : domPosition.node.parentElement;

        if (!scrollContainer || !node) {
          return;
        }

        const containerRect = scrollContainer.getBoundingClientRect();
        const nodeRect = node.getBoundingClientRect();
        const padding = 24;
        const isAbove = nodeRect.top < containerRect.top + padding;
        const isBelow = nodeRect.bottom > containerRect.bottom - padding;

        if (isAbove || isBelow) {
          const targetTop = scrollContainer.scrollTop + nodeRect.top - containerRect.top
            - (scrollContainer.clientHeight - nodeRect.height) / 2;
          scrollContainer.scrollTo({ top: Math.max(0, targetTop), behavior: "smooth" });
        }
      });
    },
    [editor, editorScrollContainerRef, markdownMode, markdownSourceEditorRef],
  );

  const highlightQuery = noteSearchOpen ? noteSearchQuery : contentSearchQuery;
  const highlightIndex = noteSearchOpen ? noteSearchIndex : 0;
  const highlightRegex = noteSearchOpen && noteSearchRegex;
  const highlightOptionsRef = useRef({
    query: highlightQuery,
    activeIndex: highlightIndex,
    regexEnabled: highlightRegex,
  });
  highlightOptionsRef.current = {
    query: highlightQuery,
    activeIndex: highlightIndex,
    regexEnabled: highlightRegex,
  };

  useEffect(() => {
    if (markdownMode || !isEditorReady(editor)) {
      return;
    }

    const searchHighlightPlugin = createNoteSearchHighlightPlugin({
      getQuery: () => highlightOptionsRef.current.query,
      getActiveIndex: () => highlightOptionsRef.current.activeIndex,
      getRegexEnabled: () => highlightOptionsRef.current.regexEnabled,
    });

    editor.registerPlugin(searchHighlightPlugin);

    return () => {
      if (isEditorReady(editor)) {
        editor.unregisterPlugin(NOTE_SEARCH_HIGHLIGHT_PLUGIN_KEY);
      }
    };
  }, [editor, markdownMode]);

  useEffect(() => {
    if (markdownMode || !isEditorReady(editor)) {
      return;
    }
    const pluginState = NOTE_SEARCH_HIGHLIGHT_PLUGIN_KEY.getState(editor.state);
    if (
      pluginState
      && pluginState.query === highlightQuery
      && pluginState.activeIndex === highlightIndex
      && pluginState.regexEnabled === highlightRegex
    ) {
      return;
    }
    const view = getEditorView(editor);
    if (!view) {
      return;
    }
    view.dispatch(
      editor.state.tr
        .setMeta(NOTE_SEARCH_HIGHLIGHT_PLUGIN_KEY, {
          query: highlightQuery,
          activeIndex: highlightIndex,
          regexEnabled: highlightRegex,
        })
        .setMeta("addToHistory", false),
    );
  }, [editor, highlightIndex, highlightQuery, highlightRegex, markdownMode]);

  const focusSearchInput = useCallback(() => {
    setFocusRequestToken((current) => current + 1);
    window.requestAnimationFrame(() => {
      noteSearchInputRef.current?.focus();
      noteSearchInputRef.current?.select();
    });
  }, []);

  const openSearch = useCallback((showReplace = false) => {
    setNoteSearchOpen(true);
    setNoteSearchReplaceOpen(showReplace);
    focusSearchInput();
  }, [focusSearchInput]);

  const openFromSelection = useCallback((text: string, showReplace = false) => {
    setNoteSearchQuery(text);
    setNoteSearchOpen(true);
    setNoteSearchReplaceOpen(showReplace);
    focusSearchInput();
  }, [focusSearchInput]);

  const openWithQuery = useCallback((query: string) => {
    setNoteSearchQuery(query);
    setNoteSearchIndex(0);
    setNoteSearchReplaceOpen(false);
    setNoteSearchOpen(true);
    focusSearchInput();
  }, [focusSearchInput]);

  const closeReplace = useCallback(() => {
    setNoteSearchReplaceOpen(false);
  }, []);

  const openReplace = useCallback(() => {
    if (readOnly) return;
    openSearch(true);
  }, [openSearch, readOnly]);

  const closeSearch = useCallback(() => {
    setNoteSearchOpen(false);
    if (markdownMode) {
      markdownSourceEditorRef.current?.focus();
    } else if (isEditorReady(editor)) {
      editor.commands.focus();
    }
  }, [editor, markdownMode, markdownSourceEditorRef, setNoteSearchOpen]);

  useEffect(() => {
    if (!noteSearchOpen) {
      return;
    }

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || document.querySelector("[data-note-reader]")) {
        return;
      }

      event.preventDefault();
      event.stopPropagation();
      closeSearch();
    };

    window.addEventListener("keydown", handleEscape, true);
    return () => window.removeEventListener("keydown", handleEscape, true);
  }, [closeSearch, noteSearchOpen]);

  const moveMatch = useCallback((direction: 1 | -1) => {
    if (noteSearchMatches.length === 0) {
      return;
    }

    setNoteSearchIndex((current) => {
      const next = getNextSearchMatchIndex(current, direction, noteSearchMatches.length);
      selectMatch(next, noteSearchMatches);
      return next;
    });
  }, [noteSearchMatches, selectMatch, setNoteSearchIndex]);

  useEffect(() => {
    if (handledSearchFocusTokenRef.current === searchFocusToken) {
      return;
    }
    handledSearchFocusTokenRef.current = searchFocusToken;
    openSearch();
  }, [openSearch, searchFocusToken]);

  useEffect(() => {
    if (handledReplaceFocusTokenRef.current === replaceFocusToken) {
      return;
    }
    handledReplaceFocusTokenRef.current = replaceFocusToken;
    openReplace();
  }, [openReplace, replaceFocusToken]);

  useEffect(() => {
    if (!isEditorReady(editor)) {
      return;
    }

    const source = noteSearchOpen ? "note" : "content";
    const query = noteSearchOpen ? noteSearchQuery : contentSearchQuery;
    const matches = noteSearchOpen ? noteSearchMatches : contentSearchMatches;
    const identity = JSON.stringify([markdownMode, noteSearchOpen && noteSearchRegex, getSearchNavigationIdentity(memoId, source, query)]);
    const previousSelection = automaticSelectionRef.current;

    if (previousSelection?.editor === editor && previousSelection.identity === identity) {
      return;
    }

    automaticSelectionRef.current = { editor, identity };
    setNoteSearchIndex(0);

    if (matches[0]) {
      selectMatch(0, matches);
    }
  }, [
    contentSearchMatches,
    contentSearchQuery,
    markdownMode,
    editor,
    memoId,
    noteSearchMatches,
    noteSearchOpen,
    noteSearchQuery,
    noteSearchRegex,
    selectMatch,
    setNoteSearchIndex,
  ]);

  useEffect(() => {
    setNoteSearchIndex((current) => noteSearchMatches.length === 0
      ? 0
      : Math.min(current, noteSearchMatches.length - 1));
  }, [noteSearchMatches.length, setNoteSearchIndex]);

  const replaceAllMatches = useCallback(() => {
    if (readOnly || noteSearchMatches.length === 0) return;
    if (markdownMode) {
      markdownSourceEditorRef.current?.replaceSearchMatches(noteSearchQuery, noteSearchReplacement, { regex: noteSearchRegex });
      setNoteSearchIndex(0);
      return;
    }
    if (!isEditorReady(editor)) {
      return;
    }

    editor
      .chain()
      .command(({ tr, dispatch }) => {
        for (const match of [...noteSearchMatches].reverse()) {
          const insertText = noteSearchRegex
            ? expandSearchReplacement(match, noteSearchReplacement)
            : noteSearchReplacement;
          tr.insertText(insertText, match.from, match.to);
        }

        dispatch?.(tr);
        return true;
      })
      .run();

    setNoteSearchIndex(0);
  }, [
    editor,
    markdownMode,
    markdownSourceEditorRef,
    noteSearchQuery,
    noteSearchMatches,
    noteSearchRegex,
    noteSearchReplacement,
    readOnly,
    setNoteSearchIndex,
  ]);

  const toggleRegex = useCallback(() => {
    setNoteSearchRegex((current) => !current);
    setNoteSearchIndex(0);
  }, []);

  return {
    highlightQuery,
    highlightIndex,
    highlightRegex,
    regexEnabled: noteSearchRegex,
    regexInvalid: noteSearchRegexInvalid,
    toggleRegex,
    closeReplace,
    closeSearch,
    focusRequestToken,
    inputRef: noteSearchInputRef,
    matchLabel: formatNoteSearchMatchLabel(
      noteSearchQuery,
      noteSearchIndex,
      noteSearchMatches.length,
    ),
    matches: noteSearchMatches,
    moveMatch,
    openFromSelection,
    openReplace,
    openSearch,
    openWithQuery,
    query: noteSearchQuery,
    replaceAllMatches,
    replaceOpen: noteSearchReplaceOpen,
    replacement: noteSearchReplacement,
    searchOpen: noteSearchOpen,
    setQuery: setNoteSearchQuery,
    setReplacement: setNoteSearchReplacement,
  };
};
