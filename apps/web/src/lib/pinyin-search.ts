import { pinyin } from "pinyin-pro";

export type MatchRange = [start: number, end: number];
export type PinyinMatches = Map<string, Map<string, MatchRange[]>>;
export type SearchRequest = { id: number; terms: string[]; texts?: string[] };
export type SearchResult = { id: number; matches: PinyinMatches };

export function indexText(text: string) {
  const tokens: { choices: string[]; start: number }[] = [];
  let start = 0;
  for (const [part] of text.matchAll(/\p{Script=Han}+|[^\p{Script=Han}]+/gu)) {
    const sounds = /\p{Script=Han}/u.test(part)
      ? pinyin(part, { type: "array", toneType: "none", v: true }) : [];
    let i = 0;
    for (const char of part) {
      const sound = sounds[i++];
      const choices = [char.toLowerCase()];
      if (sound && sound !== char) choices.push(sound, sound[0]);
      tokens.push({ choices, start });
      start += char.length;
    }
  }
  return tokens;
}

export function matchPinyin(tokens: ReturnType<typeof indexText>, term: string): MatchRange[] {
  const ranges: MatchRange[] = [];
  // Keep only the earliest start for each query offset. Every transition
  // consumes exactly one source character, even for a full syllable.
  let active = new Map<number, number>();
  let next = new Map<number, number>();
  for (let i = 0; i < tokens.length; i++) {
    const { start, choices } = tokens[i];
    active.set(0, start);
    for (const [offset, from] of active) {
      for (const choice of choices) {
        if (!term.startsWith(choice, offset)) continue;
        const end = offset + choice.length;
        if (from < (next.get(end) ?? Infinity)) next.set(end, from);
      }
    }
    const found = next.get(term.length);
    if (found !== undefined) {
      ranges.push([found, tokens[i + 1]?.start ?? start + choices[0].length]);
      next.clear();
    }
    active.clear();
    [active, next] = [next, active];
  }
  return ranges;
}
