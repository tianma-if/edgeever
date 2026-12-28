import { createDocument } from "@mixmark-io/domino";
import { convertImportHtml } from "./html";

export function lakeMarkdown(html: string, resolve: (href: string, media: boolean) => string | undefined) {
  const document = createDocument(html);
  let unsupported = 0;
  for (const node of Array.from(document.body.querySelectorAll("card"))) {
    const kind = node.getAttribute("name");
    try {
      const raw = node.getAttribute("value") ?? "";
      const card = JSON.parse(decodeURIComponent(raw.replace(/^data:/, "")));
      if (kind === "codeblock" && typeof card.code === "string") {
        const pre = document.createElement("pre"), code = document.createElement("code");
        code.textContent = card.code;
        if (typeof card.mode === "string" && /^[\w+-]+$/.test(card.mode)) code.className = "language-" + card.mode;
        pre.appendChild(code);
        node.parentNode!.replaceChild(pre, node);
        continue;
      }
      if (kind === "table" && typeof card.html === "string") {
        const div = document.createElement("div");
        div.innerHTML = card.html;
        if (div.querySelector("table")) {
          node.parentNode!.replaceChild(div, node);
          continue;
        }
      }
      const image = kind === "image";
      const href = image ? card.src : card.url ?? card.src;
      if ((image || kind === "file" || kind === "attachment" || kind === "link") && typeof href === "string" && href) {
        const link = document.createElement(image ? "img" : "a");
        link.setAttribute(image ? "src" : "href", href);
        if (image) link.setAttribute("alt", card.alt ?? "");
        else link.textContent = card.name || card.title || href;
        if (kind === "file" || kind === "attachment") link.setAttribute("data-attachment", "");
        node.parentNode!.replaceChild(link, node);
        continue;
      }
    } catch {
      // Preserve readable fallback text below, never the encoded payload.
    }
    unsupported++;
    node.parentNode!.replaceChild(document.createTextNode(node.textContent ?? ""), node);
  }
  for (const node of Array.from(document.body.querySelectorAll("script,style,iframe,object,embed,video,audio,card"))) {
    unsupported++;
    node.remove();
  }
  for (const table of Array.from(document.body.querySelectorAll("table"))) {
    if (table.querySelector("[rowspan],[colspan]")) unsupported++;
    const row = table.querySelector("tr");
    if (row && !table.querySelector("thead")) {
      const head = document.createElement("thead");
      table.insertBefore(head, table.firstChild);
      head.appendChild(row);
    }
  }
  for (const node of Array.from(document.body.querySelectorAll("a[href],img[src]"))) {
    const image = node.nodeName === "IMG";
    const key = image ? "src" : "href";
    const href = node.getAttribute(key)!.trim();
    if (/^(?:javascript|data|vbscript|file):/i.test(href.replace(/[\s\0]/g, ""))) {
      unsupported++;
      node.removeAttribute(key);
      continue;
    }
    const next = resolve(href, image || node.hasAttribute("data-attachment"));
    if (next) node.setAttribute(key, next);
  }
  return { markdown: convertImportHtml(document.body.innerHTML), unsupported };
}
