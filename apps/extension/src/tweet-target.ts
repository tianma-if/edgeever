// Content script for x.com and twitter.com. It only remembers which tweet was
// under the pointer so a later menu click can save that post. No imports:
// content scripts are classic scripts, and this file is also injected again
// after the user grants access.
(() => {
  const root = globalThis as typeof globalThis & { __edgeeverTweetTarget?: boolean };
  if (root.__edgeeverTweetTarget) return;
  root.__edgeeverTweetTarget = true;

  document.addEventListener("contextmenu", (event) => {
    const rawTarget = event.target;
    const element = rawTarget instanceof Element
      ? rawTarget
      : rawTarget instanceof Node
        ? rawTarget.parentElement
        : null;
    if (!element) return;
    let article: Element | null = element.closest("article");
    if (!article && element.matches("a.absolute.inset-0")) {
      const path = element.getAttribute("href") || "";
      if (/^\/[A-Za-z0-9_]{1,15}\/status\/\d+$/.test(path)) {
        article = Array.from(element.parentElement!.children).find((child) =>
          child.matches("article") && Array.from(child.querySelectorAll("a[href]")).some((link) =>
            link.getAttribute("href") === path && link.closest("article") === child &&
            !link.closest('[role="link"], form, [data-composer], div[lang]'))) ?? null;
      }
    }
    for (const node of document.querySelectorAll("[data-edgeever-tweet-target]")) {
      node.removeAttribute("data-edgeever-tweet-target");
    }
    if (!article || element.closest("form, [data-composer]")) return;
    if (article.matches('[data-testid="tweet"]') || article.querySelector("[data-post-avatar]")) article.setAttribute("data-edgeever-tweet-target", "1");
  }, true);
})();
