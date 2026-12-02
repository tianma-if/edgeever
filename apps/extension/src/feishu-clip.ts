import { platformElementHidden, platformHtmlMarkdown, markdownUrl, safePlatformUrl } from "./platform-clip";

const BLOCK = "[data-block-id][data-block-type]";
const MEDIA = ".is-in-video-v2,[data-block-type=video],[data-block-type=embed],[data-block-type=iframe]";
const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

function mediaBlock(block: Element) {
  return block.matches(MEDIA) || Array.from(block.querySelectorAll("video,audio,iframe")).some(node => node.closest(BLOCK) === block);
}

function imageSource(img: HTMLImageElement, url: string) {
  return ["data-original", "data-origin-src", "data-src"].map(name => img.getAttribute(name))
    .concat(img.currentSrc, img.getAttribute("src")).map(value => safePlatformUrl(value || "", url)).find(Boolean);
}

function blockMarkdown(node: Element, url: string, mediaLabel: string) {
  const block = node.closest(BLOCK);
  if (block && mediaBlock(block)) {
    const link = new URL(url);
    const record = block.getAttribute("data-record-id");
    if (record) link.hash = record;
    return `[${mediaLabel}](${markdownUrl(link.href)})`;
  }
  const type = node.getAttribute("data-block-type");
  const editor = node.querySelector(".text-editor");
  const source = editor && editor.closest(BLOCK) === node ? editor : node;
  // Import into an inert document before adjusting sources on the copy.
  const copy = node.ownerDocument.implementation.createHTMLDocument("").createElement("div");
  const append = (original: Node, parent: Node) => {
    const element = original.nodeType === 1 ? original as Element : null;
    if (element && ((element !== source && element.matches(BLOCK))
      || element.matches(".docx-block-zero-space,[data-enter],.layer-popup,script,style,svg")
      || platformElementHidden(element))) return;
    const cloned = copy.ownerDocument.importNode(original, false);
    parent.appendChild(cloned);
    if (element?.tagName === "IMG") {
      const src = imageSource(element as HTMLImageElement, url);
      if (src) (cloned as Element).setAttribute("data-original", src);
    }
    for (const child of Array.from(original.childNodes)) append(child, cloned);
  };
  append(source, copy);
  let markdown = platformHtmlMarkdown(copy, url).replace(/\u200b/g, "").trim();
  if (type === "divider") return "---";
  if (!markdown) return "";
  if (type && /^heading[1-6]$/.test(type)) markdown = "#".repeat(Number(type.slice(-1))) + " " + markdown;
  if (type === "bullet") markdown = "- " + markdown;
  if (type === "quote") markdown = markdown.replace(/^/gm, "> ");
  return markdown;
}

// null delegates regions outside the editor and older layouts to the generic reader.
export async function readFeishuDocument(doc: Document, url: string, mediaLabel: string, region?: Element): Promise<string | null> {
  const root = doc.querySelector(".page-block-children");
  if (!root) return null;
  const content = root.querySelector(".root-render-unit-container") || root;
  const entire = !region || region.contains(content);
  if (!entire && !content.contains(region)) return null;
  const scope = entire ? content : region;
  if (!scope.isConnected || platformElementHidden(scope)) return "";
  const saved = new Map<string, string>();
  const order: string[] = [];
  const collect = () => {
    const blocks = Array.from(scope.querySelectorAll(BLOCK));
    if (scope.matches(BLOCK)) blocks.unshift(scope);
    if (!blocks.length && !entire) return blockMarkdown(scope, url, mediaLabel);
    // A nested block may first appear between two blocks from the previous viewport.
    let insertAt = order.length;
    for (const block of blocks.reverse()) {
      const id = block.getAttribute("data-block-id")!;
      if (saved.has(id)) insertAt = order.indexOf(id);
      else {
        order.splice(insertAt, 0, id);
        saved.set(id, "");
      }
      if ((!saved.get(id) || block.getAttribute("data-block-type") === "image") && !platformElementHidden(block)) {
        const markdown = blockMarkdown(block, url, mediaLabel);
        if (markdown && (!saved.get(id) || block.querySelector("img"))) saved.set(id, markdown);
      }
    }
    return "";
  };
  const result = () => order.map(id => saved.get(id)).filter(Boolean).join("\n\n");
  const waitForImages = async () => {
    const selector = '[data-block-type="image"]';
    for (let attempt = 0; attempt < 4; attempt++) {
      const blocks = scope.matches(selector) ? [scope] : Array.from(scope.querySelectorAll(selector));
      if (blocks.every(block => {
        const img = block.querySelector("img");
        return img && imageSource(img, url);
      })) break;
      await pause(75);
    }
  };
  if (!entire) {
    await waitForImages();
    return collect() || result();
  }
  let scroll = content;
  while (scroll.parentElement && scroll !== doc.scrollingElement) {
    const overflow = doc.defaultView?.getComputedStyle?.(scroll).overflowY || (scroll as HTMLElement).style.overflowY;
    if (/^(auto|scroll|overlay)$/.test(overflow) && scroll.scrollHeight > scroll.clientHeight) break;
    scroll = scroll.parentElement;
  }
  const start = scroll.scrollTop;
  const deadline = Date.now() + 50_000;
  try {
    scroll.scrollTop = 0;
    for (let step = 0; step < 180 && Date.now() < deadline; step++) {
      await pause(150);
      await waitForImages();
      if (doc.URL !== url || !content.isConnected) throw new Error("Document changed");
      collect();
      const bottom = scroll.scrollHeight - scroll.clientHeight;
      if (scroll.scrollTop >= bottom - 1) return result();
      const previous = scroll.scrollTop;
      scroll.scrollTop = Math.min(bottom, previous + Math.max(1, Math.floor(scroll.clientHeight * 0.8)));
      if (scroll.scrollTop <= previous) break;
    }
    throw new Error("Document capture limit reached");
  } finally {
    scroll.scrollTop = start;
  }
}
