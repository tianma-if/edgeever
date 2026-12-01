import { markdownText, platformHtmlMarkdown, platformReadableCopy, platformText } from "./platform-clip";

export const discourseContent = (doc: Document, pageUrl: string, scopeLabel: string) => {
  const title = platformText(doc.querySelector("#topic-title h1 .fancy-title") || doc.querySelector("#topic-title h1")) || doc.title.trim();
  const posts = new Map<number, string>();
  // Discourse virtualizes the stream. Use the persistent floor number even
  // when the opening post is unmounted or a post is rendered more than once.
  for (const post of Array.from(doc.querySelectorAll('.post-stream .topic-post > article[id^="post_"]'))) {
    const match = /^post_([1-9]\d*)$/.exec(post.id);
    if (!match) continue;
    const number = Number(match[1]);
    const body = post.querySelector(".cooked");
    if (!body || posts.has(number)) continue;
    const copy = platformReadableCopy(body);
    for (const avatar of Array.from(copy.querySelectorAll("img.avatar"))) avatar.remove();
    for (const emoji of Array.from(copy.querySelectorAll("img.emoji"))) {
      const label = emoji.getAttribute("alt")?.trim() || emoji.getAttribute("title")?.trim() || "";
      const text = /^[\w+-]+$/.test(label) ? `:${label}:` : label;
      emoji.replaceWith(doc.createTextNode(text));
    }
    const markdown = platformHtmlMarkdown(copy, pageUrl);
    if (!markdown) continue;
    const author = post.querySelector(".names [data-user-card]")?.getAttribute("data-user-card");
    const heading = author ? `#${number} · ${markdownText(author)}` : `#${number}`;
    posts.set(number, `### ${heading}\n\n${markdown}`);
  }
  if (!posts.size) return null;
  const sections = [...posts].sort(([a], [b]) => a - b).map(([, section]) => section);
  return { title, markdown: [scopeLabel, ...sections].join("\n\n") };
};
