import { platformHtmlMarkdown, platformText } from "./platform-clip";

const articleBody = (body: Element, statusUrl: string) => {
  const copy = body.cloneNode(true) as Element;
  for (const nested of Array.from(copy.querySelectorAll("b strong, strong b"))) {
    nested.replaceWith(...Array.from(nested.childNodes));
  }
  // CommonMark cannot open or close emphasis at punctuation touching a word.
  for (const bold of Array.from(copy.querySelectorAll("b, strong"))) {
    if (bold.children.length) continue;
    const text = bold.textContent || "";
    const start = /[\p{L}\p{N}]$/u.test(bold.previousSibling?.textContent || "") ? text.match(/^\p{P}+/u)?.[0] : "";
    const end = /^[\p{L}\p{N}]/u.test(bold.nextSibling?.textContent || "") ? text.match(/\p{P}+$/u)?.[0] : "";
    if (!start && !end) continue;
    if (start) bold.before(start);
    if (end && start !== text) bold.after(end);
    bold.textContent = text.slice(start?.length || 0, end ? -end.length : undefined);
  }
  for (const wrapper of Array.from(copy.querySelectorAll(".x-article-code[data-language]"))) {
    const pre = wrapper.querySelector("pre");
    if (!pre) continue;
    const language = wrapper.getAttribute("data-language") || "";
    if (/^[a-zA-Z0-9_+-]+$/.test(language)) pre.classList.add(`language-${language}`);
    wrapper.replaceWith(pre);
  }
  for (const link of Array.from(copy.querySelectorAll("figure a"))) {
    const href = link.getAttribute("href") || "";
    if (/^\/[^/]+\/article\/\d+\/media\/\d+$/.test(href) && link.querySelector("img")) {
      link.replaceWith(...Array.from(link.childNodes));
    }
  }
  return platformHtmlMarkdown(copy, statusUrl);
};

export const readXArticle = (post: Element, statusUrl: string, permalink: Element | null) => {
  const own = (selector: string) => Array.from(post.querySelectorAll(selector))
    .find(node => node.closest("article") === post && !node.closest('[role="link"], form, [data-composer]'));
  const part = (name: string) => own(`[data-article-part="${name}"]`);
  const heading = part("title");
  const body = part("body");
  const cover = part("cover");
  if (!heading && !body && !cover && !own('[aria-hidden="true"] [class~="aspect-5/2"][class*="x-skeleton-shimmer"]')) return null;

  const title = platformText(heading);
  if (!title || !body || !statusUrl) throw new Error("article-unreadable");
  const markdown = articleBody(body, statusUrl);
  if (!markdown) throw new Error("article-unreadable");
  const image = cover?.querySelector("img");
  const banner = image ? platformHtmlMarkdown(image, statusUrl) : "";
  return {
    articleTitle: title,
    text: [banner, markdown].filter(Boolean).join("\n\n"),
    datetime: permalink?.querySelector("time")?.getAttribute("datetime") || platformText(permalink),
  };
};
