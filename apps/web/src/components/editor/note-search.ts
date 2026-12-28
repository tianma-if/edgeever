import type { Editor } from "@tiptap/react";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

export type NoteSearchMatch = {
  from: number;
  to: number;
  matchText?: string;
  captures?: Array<string | undefined>;
  groups?: Record<string, string>;
};

export type NoteSearchOptions = {
  regex?: boolean;
};

export const compileNoteSearchRegex = (query: string): { regex: RegExp | null; error: string | null } => {
  if (!query.length) return { regex: null, error: null };
  try {
    return { regex: new RegExp(query, "gi"), error: null };
  } catch (error) {
    return {
      regex: null,
      error: error instanceof Error ? error.message : "Invalid regular expression",
    };
  }
};

export const expandSearchReplacement = (
  match: RegExpExecArray | Pick<NoteSearchMatch, "matchText" | "captures" | "groups"> | null | undefined,
  replacement: string,
): string => {
  if (!match) return replacement;
  const fullMatch = Array.isArray(match) ? (match[0] ?? "") : (match.matchText ?? "");
  const captures = Array.isArray(match) ? match.slice(1) : (match.captures ?? []);
  const groups = match.groups;

  return replacement.replace(/\$(?:\$|&|<([^>]+)>|(\d{1,2}))/g, (token, groupName: string | undefined, digits: string | undefined) => {
    if (token === "$$") return "$";
    if (token === "$&") return fullMatch;
    if (groupName !== undefined) {
      return groups && Object.hasOwn(groups, groupName) ? (groups[groupName] ?? "") : "";
    }
    if (digits !== undefined) {
      const index = Number.parseInt(digits, 10);
      if (index >= 1 && index <= captures.length) {
        return captures[index - 1] ?? "";
      }
      if (digits.length === 2) {
        const first = Number.parseInt(digits[0]!, 10);
        if (first >= 1 && first <= captures.length) {
          return `${captures[first - 1] ?? ""}${digits[1]}`;
        }
      }
      return token;
    }
    return token;
  });
};

export const getSearchNavigationIdentity = (
  memoId: string | null,
  source: "note" | "content",
  query: string,
) => JSON.stringify([memoId, source, query]);

export const CLOSED_NOTE_SEARCH_STATE = {
  open: false,
  query: "",
  replaceOpen: false,
  replacement: "",
  index: 0,
} as const;

export const shouldResetNoteSearchForMemoChange = (
  previousMemoId: string | null,
  nextMemoId: string | null,
) => previousMemoId !== nextMemoId;

export const shouldDiscardPluginNoteSearchRequest = (
  request: { noteId: string } | null | undefined,
  selectedMemoId: string | null | undefined,
) => request != null && request.noteId !== selectedMemoId;

export const NOTE_SEARCH_HIGHLIGHT_PLUGIN_KEY = new PluginKey<NoteSearchHighlightState>("edgeever-note-search-highlight");

export type NoteSearchHighlightMeta = {
  query?: string;
  activeIndex?: number;
  regexEnabled?: boolean;
};

export type NoteSearchHighlightState = {
  query: string;
  activeIndex: number;
  regexEnabled: boolean;
  matches: NoteSearchMatch[];
  decorations: DecorationSet;
};

const EMPTY_HIGHLIGHT_STATE: NoteSearchHighlightState = {
  query: "",
  activeIndex: 0,
  regexEnabled: false,
  matches: [],
  decorations: DecorationSet.empty,
};

const buildNoteSearchDecorations = (
  doc: Editor["state"]["doc"],
  matches: NoteSearchMatch[],
  activeIndex: number,
): DecorationSet => {
  if (matches.length === 0) return DecorationSet.empty;
  return DecorationSet.create(
    doc,
    matches.map((match, index) => Decoration.inline(match.from, match.to, {
      class: index === activeIndex
        ? "edgeever-search-match edgeever-search-match-active"
        : "edgeever-search-match",
    })),
  );
};

const computeNoteSearchHighlightState = (
  doc: Editor["state"]["doc"],
  query: string,
  activeIndex: number,
  regexEnabled: boolean,
): NoteSearchHighlightState => {
  if (!query) {
    return {
      query: "",
      activeIndex,
      regexEnabled,
      matches: [],
      decorations: DecorationSet.empty,
    };
  }
  const matches = getSearchMatchesFromDocument(doc, query, { regex: regexEnabled });
  return {
    query,
    activeIndex,
    regexEnabled,
    matches,
    decorations: buildNoteSearchDecorations(doc, matches, activeIndex),
  };
};

export const getSearchMatchesFromDocument = (
  doc: Editor["state"]["doc"],
  query: string,
  options?: NoteSearchOptions,
): NoteSearchMatch[] => {
  if (!query.length) return [];

  const characters: Array<{ char: string; pos: number }> = [];
  let previousTextEnd: number | null = null;
  doc.descendants((node, pos) => {
    if (!node.isText || !node.text) return;
    if (previousTextEnd !== null && pos > previousTextEnd) {
      characters.push({ char: "\u0000", pos: -1 });
    }
    for (let index = 0; index < node.text.length; index += 1) {
      characters.push({ char: node.text[index] ?? "", pos: pos + index });
    }
    previousTextEnd = pos + node.text.length;
  });

  if (options?.regex) {
    const { regex } = compileNoteSearchRegex(query);
    if (!regex) return [];
    const matches: NoteSearchMatch[] = [];
    let segmentStart = 0;
    while (segmentStart <= characters.length) {
      let segmentEnd = segmentStart;
      while (segmentEnd < characters.length && characters[segmentEnd]!.pos >= 0) {
        segmentEnd += 1;
      }
      if (segmentEnd > segmentStart) {
        const segment = characters.slice(segmentStart, segmentEnd);
        const segmentText = segment.map((item) => item.char).join("");
        regex.lastIndex = 0;
        let exec: RegExpExecArray | null;
        while ((exec = regex.exec(segmentText)) !== null) {
          if (exec[0].length === 0) {
            regex.lastIndex = exec.index + 1;
            continue;
          }
          const start = segment[exec.index];
          const end = segment[exec.index + exec[0].length - 1];
          if (start && end) {
            matches.push({
              from: start.pos,
              to: end.pos + 1,
              matchText: exec[0],
              captures: exec.slice(1),
              groups: exec.groups,
            });
          }
        }
      }
      segmentStart = segmentEnd + 1;
    }
    return matches;
  }

  const needle = query.toLocaleLowerCase();
  const haystack = characters.map((item) => item.char).join("").toLocaleLowerCase();
  const matches: NoteSearchMatch[] = [];
  let index = haystack.indexOf(needle);
  while (index !== -1) {
    const start = characters[index];
    const end = characters[index + needle.length - 1];
    if (start && end && start.pos >= 0 && end.pos >= 0) {
      matches.push({ from: start.pos, to: end.pos + 1 });
    }
    index = haystack.indexOf(needle, index + needle.length);
  }
  return matches;
};

export const createNoteSearchHighlightPlugin = (options?: {
  getQuery?: () => string;
  getActiveIndex?: () => number;
  getRegexEnabled?: () => boolean;
}) => new Plugin<NoteSearchHighlightState>({
  key: NOTE_SEARCH_HIGHLIGHT_PLUGIN_KEY,
  state: {
    init: (_config, state) => {
      const query = options?.getQuery?.() ?? "";
      const activeIndex = options?.getActiveIndex?.() ?? 0;
      const regexEnabled = options?.getRegexEnabled?.() ?? false;
      if (!query && activeIndex === 0 && !regexEnabled) {
        return EMPTY_HIGHLIGHT_STATE;
      }
      return computeNoteSearchHighlightState(state.doc, query, activeIndex, regexEnabled);
    },
    apply: (tr, previous, _oldState, newState) => {
      const meta = tr.getMeta(NOTE_SEARCH_HIGHLIGHT_PLUGIN_KEY) as NoteSearchHighlightMeta | undefined;
      if (!meta && !tr.docChanged) {
        return previous;
      }

      const nextQuery = meta?.query !== undefined ? meta.query : previous.query;
      const nextActiveIndex = meta?.activeIndex !== undefined ? meta.activeIndex : previous.activeIndex;
      const nextRegexEnabled = meta?.regexEnabled !== undefined ? meta.regexEnabled : previous.regexEnabled;

      if (!nextQuery) {
        if (!previous.query && previous.activeIndex === nextActiveIndex && previous.regexEnabled === nextRegexEnabled) {
          return previous;
        }
        return {
          query: "",
          activeIndex: nextActiveIndex,
          regexEnabled: nextRegexEnabled,
          matches: [],
          decorations: DecorationSet.empty,
        };
      }

      const queryChanged = nextQuery !== previous.query || nextRegexEnabled !== previous.regexEnabled;
      if (tr.docChanged || queryChanged) {
        return computeNoteSearchHighlightState(newState.doc, nextQuery, nextActiveIndex, nextRegexEnabled);
      }

      if (nextActiveIndex !== previous.activeIndex) {
        return {
          ...previous,
          activeIndex: nextActiveIndex,
          decorations: buildNoteSearchDecorations(newState.doc, previous.matches, nextActiveIndex),
        };
      }

      return previous;
    },
  },
  props: {
    decorations: (state) => NOTE_SEARCH_HIGHLIGHT_PLUGIN_KEY.getState(state)?.decorations ?? DecorationSet.empty,
  },
});

export const getNextSearchMatchIndex = (
  current: number,
  direction: 1 | -1,
  matchCount: number,
) => matchCount > 0 ? (current + direction + matchCount) % matchCount : 0;

export const formatNoteSearchMatchLabel = (
  query: string,
  activeIndex: number,
  matchCount: number,
) => query.length > 0
  ? `${matchCount > 0 ? activeIndex + 1 : 0}/${matchCount}`
  : "0/0";
