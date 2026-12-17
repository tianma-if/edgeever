import { indexText, matchPinyin, type PinyinMatches, type SearchRequest, type SearchResult } from "./pinyin-search";

let index = new Map<string, ReturnType<typeof indexText>>();
self.onmessage = ({ data: { id, term, texts } }: MessageEvent<SearchRequest>) => {
  if (texts) {
    const updated = new Map<string, ReturnType<typeof indexText>>();
    for (const text of texts) updated.set(text, index.get(text) ?? indexText(text));
    index = updated;
  }
  const matches: PinyinMatches = new Map();
  for (const [text, tokens] of index) {
    const ranges = matchPinyin(tokens, term);
    if (ranges.length) matches.set(text, ranges);
  }
  self.postMessage({ id, matches } satisfies SearchResult);
};
