import { SearchQuery } from "@codemirror/search";
import { Text } from "@codemirror/state";
import { expandSearchReplacement, type NoteSearchMatch, type NoteSearchOptions } from "./note-search";

const findMarkdownSearchMatches = (
  source: string | Text,
  query: string,
  options?: NoteSearchOptions,
): Array<{ from: number; to: number; regexMatch?: RegExpExecArray }> => {
  if (!query.length) return [];
  const doc = typeof source === "string" ? Text.of(source.split("\n")) : source;
  const searchQuery = new SearchQuery({
    search: query,
    literal: !options?.regex,
    regexp: Boolean(options?.regex),
    caseSensitive: false,
  });
  if (!searchQuery.valid) return [];
  const cursor = searchQuery.getCursor(doc);
  const matches: Array<{ from: number; to: number; regexMatch?: RegExpExecArray }> = [];
  for (let next = cursor.next(); !next.done; next = cursor.next()) {
    if (next.value.from === next.value.to) continue;
    const rawMatch = "match" in next.value ? (next.value.match as RegExpExecArray | undefined) : undefined;
    matches.push(rawMatch ? { from: next.value.from, to: next.value.to, regexMatch: rawMatch } : { from: next.value.from, to: next.value.to });
  }
  return matches;
};

export const getMarkdownSearchMatches = (
  source: string | Text,
  query: string,
  options?: NoteSearchOptions,
): NoteSearchMatch[] =>
  findMarkdownSearchMatches(source, query, options).map(({ from, to }) => ({ from, to }));

export const getMarkdownReplacementChanges = (
  source: string | Text,
  query: string,
  replacement: string,
  options?: NoteSearchOptions,
) =>
  findMarkdownSearchMatches(source, query, options).map((match) => ({
    from: match.from,
    to: match.to,
    insert: options?.regex ? expandSearchReplacement(match.regexMatch, replacement) : replacement,
  }));
