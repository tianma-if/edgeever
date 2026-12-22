import { clipMemoTitle } from "./clip-title";

export function bookmarkMemo(tab: { url?: string; title?: string }) {
  const url = tab.url;
  if (!url || !/^https?:\/\//i.test(url) || !URL.canParse(url)) return null;
  return {
    title: clipMemoTitle(tab.title ?? "", url),
    contentMarkdown: `<${url}>`,
    tags: ["web-clip", "bookmark"],
  };
}
