const ignored = [
  "script", "style", "template", "noscript", "link", "meta", "svg", "iframe", "canvas",
  "button", "input", "textarea", "select", "form", "[role=button]", "[role=tab]",
  "[hidden]", "[aria-hidden=true]", "#edgeever-region-picker", "#edgeever-clipper-toast",
].join(",");

const visible = (element: Element) => {
  if (element.matches(ignored)) return false;
  const style = getComputedStyle(element);
  return style.display !== "none" && style.visibility === "visible" &&
    style.opacity !== "0" && style.contentVisibility !== "hidden";
};

const visibleParents = (element: Element) => {
  for (let parent = element.parentElement; parent; parent = parent.parentElement) {
    if (!visible(parent)) return false;
  }
  return true;
};

const children = (element: Element) => element instanceof HTMLSlotElement
  ? element.assignedNodes({ flatten: true })
  : (element.shadowRoot ?? element).childNodes;

const codeLanguage = (element: Element) =>
  /(?:^|\s)(?:language-|lang-|brush:\s*)([a-zA-Z0-9_+-]+)(?=\s|$)/.exec(element.className)?.[1];

const readCode = (pre: Element) => {
  let language: string | undefined;
  let text = "";
  const append = (element: Element) => {
    for (const node of children(element)) {
      if (node.nodeType === Node.TEXT_NODE) text += node.nodeValue;
      if (!(node instanceof Element) || !visible(node)) continue;
      if (node.localName === "br") {
        text += "\n";
        continue;
      }
      if (node.localName === "code") language ??= codeLanguage(node);
      const block = getComputedStyle(node).display === "block";
      if (block && text && !text.endsWith("\n")) text += "\n";
      append(node);
      if (block && !text.endsWith("\n")) text += "\n";
    }
  };
  append(pre);
  return { text, language: language ?? codeLanguage(pre) };
};

const codeHosts = (source: Element, descendants: NodeListOf<Element>) => {
  const hosts = new Set<Element>();
  const visit = (element: Element) => {
    const root = element.shadowRoot;
    if (!root) return;
    for (const pre of root.querySelectorAll("pre")) {
      if (!pre.getClientRects().length || pre.closest("table")) continue;
      let current: Element | null = pre;
      const path: Element[] = [];
      while (current && current !== source && visible(current)) {
        if (current.assignedSlot || current.parentElement) {
          current = current.assignedSlot ?? current.parentElement;
          continue;
        }
        const tree = current.getRootNode();
        if (!(tree instanceof ShadowRoot)) break;
        path.push(tree.host);
        current = tree.host;
      }
      if (current === source) for (const host of path) hosts.add(host);
    }
    for (const child of root.querySelectorAll("*")) visit(child);
  };
  visit(source);
  for (const child of descendants) visit(child);
  return hosts;
};

const projectCodeHost = (host: Element, doc: Document, hosts: Set<Element>) => {
  let added = false;
  const append = (parent: Node, node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) parent.appendChild(doc.importNode(node, false));
    if (!(node instanceof Element) || !visible(node)) return;
    if (node.localName === "pre" && node instanceof HTMLElement) {
      if (!node.getClientRects().length) return;
      const { text, language } = readCode(node);
      if (!text.trim()) return;
      const pre = doc.createElement("pre");
      const code = doc.createElement("code");
      if (node.getRootNode() instanceof ShadowRoot) {
        added = true;
        if (language) code.dataset.edgeeverShadowLanguage = language;
      }
      code.textContent = text;
      pre.appendChild(code);
      parent.appendChild(pre);
      return;
    }
    if (node.localName === "table" && node.getRootNode() instanceof ShadowRoot) return;
    if (node.shadowRoot && !hosts.has(node)) {
      for (const slot of node.shadowRoot.querySelectorAll("slot")) {
        if (!slot.parentElement?.closest("slot") && visibleParents(slot)) append(parent, slot);
      }
      return;
    }
    const target = node.shadowRoot || node instanceof HTMLSlotElement
      ? parent : parent.appendChild(doc.importNode(node, false));
    for (const child of children(node)) append(target, child);
  };
  const fragment = doc.createDocumentFragment();
  append(fragment, host);
  return added ? fragment : null;
};

export const includeShadowCode = (source: Element, copy: Element) => {
  const doc = copy.ownerDocument;
  const originals = source.querySelectorAll("*");
  const hosts = codeHosts(source, originals);
  if (!hosts.size || !visible(source) || !visibleParents(source)) return;
  const copies = copy.querySelectorAll("*");
  const project = (host: Element, target: Element) => {
    const content = projectCodeHost(host, doc, hosts);
    if (!content) return;
    if (target.localName.includes("-") || target.localName === "span") {
      const block = doc.createElement("div");
      if (target.id) block.id = target.id;
      block.appendChild(content);
      target.replaceWith(block);
      return;
    }
    target.replaceChildren(content);
  };
  if (hosts.has(source)) project(source, copy);
  for (let index = 0; index < originals.length; index++) {
    if (hosts.has(originals[index]) && doc.contains(copies[index])) project(originals[index], copies[index]);
  }
  return (article: Node) => {
    const body = article as Element;
    for (const code of body.querySelectorAll<HTMLElement>("pre > code[data-edgeever-shadow-language]")) {
      code.className = "language-" + code.dataset.edgeeverShadowLanguage;
      delete code.dataset.edgeeverShadowLanguage;
    }
    return body.innerHTML;
  };
};
