import type { MatchRange, SearchRequest, SearchResult } from "./pinyin-search";

/** Single initials are too broad. Multi-word queries retain the normal segmentation rules. */
export const isPinyinQuery = (query: string) => /^[a-z]{2,}$/u.test(query);

export function titlePinyinTier(text: string, ranges?: MatchRange[]) {
  const first = ranges?.[0];
  if (!first) return 0;
  if (first[0] !== 0) return 1;
  // Keep exact and prefix literals ahead of phonetic matches.
  return first[1] === text.length ? 2.5 : 1.5;
}

let worker: Worker | undefined;
let serial = 0;
let pending = 0;
let idleTimer: ReturnType<typeof setTimeout> | undefined;

/** Reuse the worker index while typing without retaining workspace titles indefinitely. */
export async function searchTitlePinyin(titles: string[], query: string) {
  const terms = [query];
  const texts = [...new Set(titles.filter(text => /\p{Script=Han}/u.test(text)))];
  const tiers = new Map<string, number>();
  if (!texts.length) return tiers;
  const fallback = async () => {
    const { indexText, matchPinyin } = await import("./pinyin-search");
    for (const text of texts) {
      const tier = titlePinyinTier(text, matchPinyin(indexText(text), query));
      if (tier) tiers.set(text, tier);
    }
    return tiers;
  };
  if (typeof Worker === "undefined" || typeof window === "undefined") return fallback();

  try {
    worker ??= new Worker(new URL("./pinyin-search.worker.ts", import.meta.url), { type: "module" });
  } catch {
    return fallback();
  }
  const client = worker;
  const id = ++serial;
  clearTimeout(idleTimer);
  pending++;
  return new Promise<Map<string, number>>((resolve) => {
    const finish = (error?: Event) => {
      client.removeEventListener("message", onResult);
      client.removeEventListener("error", finish);
      pending--;
      if (error) {
        client.terminate();
        worker = undefined;
      } else if (pending === 0) {
        idleTimer = setTimeout(() => {
          client.terminate();
          worker = undefined;
        }, 30_000);
      }
      resolve(error ? fallback() : tiers);
    };
    const onResult = ({ data }: MessageEvent<SearchResult>) => {
      if (data.id !== id) return;
      for (const [text, matches] of data.matches) {
        tiers.set(text, titlePinyinTier(text, matches.get(query)));
      }
      finish();
    };
    client.addEventListener("error", finish);
    client.addEventListener("message", onResult);
    client.postMessage({ id, terms, texts } satisfies SearchRequest);
  });
}
