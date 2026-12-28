export type PaginationBounds = {
  left: number;
  right: number;
  top: number;
  bottom: number;
  width: number;
  height: number;
};

export type RectLike = {
  left: number;
  right: number;
  top: number;
  bottom: number;
  width: number;
  height: number;
};

const TEXT_NODE = 3;
const ELEMENT_NODE = 1;

/**
 * Check whether any fragment of an element overflows the current Paged.js
 * page column bounds. In Chromium's CSS multi-column layout, a fragmented
 * `<tr>` produces two `getClientRects()` boxes whose union
 * `getBoundingClientRect()` still starts inside column 1 (`left < end` and
 * `top < vEnd`), hiding the overflow from Paged.js 0.4.3's `findOverflow`.
 */
export const hasFragmentRectOverflow = (
  rects: Iterable<RectLike>,
  bounds: PaginationBounds,
  gap: number,
) => {
  const end = Math.round(bounds.right + gap);
  const vEnd = Math.round(bounds.bottom);
  for (const rect of rects) {
    if (rect.width <= 0 && rect.height <= 0) continue;
    if (Math.round(rect.left) >= end || Math.round(rect.top) >= vEnd) {
      return true;
    }
  }
  return false;
};

const elementOrCellsOverflow = (
  row: HTMLTableRowElement,
  bounds: PaginationBounds,
  gap: number,
) => {
  if (hasFragmentRectOverflow(row.getClientRects(), bounds, gap)) {
    return true;
  }
  const cells = row.cells ? Array.from(row.cells) : Array.from(row.children);
  for (const cell of cells) {
    if (hasFragmentRectOverflow(cell.getClientRects(), bounds, gap)) {
      return true;
    }
    for (const child of Array.from(cell.children)) {
      if (hasFragmentRectOverflow(child.getClientRects(), bounds, gap)) {
        return true;
      }
    }
  }
  return false;
};

const hasPrecedingContent = (target: Element, root: Element): boolean => {
  let current: Node | null = target;
  while (current && current !== root) {
    let sibling = current.previousSibling;
    while (sibling) {
      if (sibling.nodeType === TEXT_NODE) {
        if ((sibling.textContent ?? "").trim().length > 0) return true;
      } else if (sibling.nodeType === ELEMENT_NODE) {
        const el = sibling as Element;
        if (el.tagName !== "THEAD" && (el.textContent?.trim().length || el.querySelector("img, svg, hr, table"))) {
          return true;
        }
      }
      sibling = sibling.previousSibling;
    }
    current = current.parentNode;
  }
  return false;
};

const resolveBreakElementForOverflowingRow = (
  row: HTMLTableRowElement,
  rendered: Element,
): Element | null => {
  const table = row.closest("table");
  if (!table) return null;

  const section = row.parentElement;
  const isHeaderRow = section?.tagName === "THEAD";
  const isFirstBodyRow = section?.tagName === "TBODY" && row.previousElementSibling === null;
  const hasHeader = Boolean(table.tHead ?? table.querySelector("thead"));

  // Moving the whole table when the header or first body row overflows avoids
  // leaving an orphaned <thead> at the bottom of the current page.
  const candidate = isHeaderRow || (isFirstBodyRow && hasHeader) ? table : row;
  const breakTarget = candidate === table && table.parentElement?.classList.contains("tableWrapper")
    && !table.previousElementSibling && !table.nextElementSibling
    ? table.parentElement
    : candidate;

  if (!hasPrecedingContent(breakTarget, rendered)) {
    return null;
  }
  return breakTarget;
};

const getNodeOrder = (root: Element, target: Node): number => {
  let index = 0;
  const visit = (node: Node): number => {
    if (node === target) return index;
    index += 1;
    for (let child = node.firstChild; child; child = child.nextSibling) {
      const found = visit(child);
      if (found >= 0) return found;
    }
    return -1;
  };
  return visit(root);
};

const isBreakTargetBeforeOverflow = (
  rendered: Element,
  breakTarget: Element,
  existingOverflow: Range,
) => {
  const existingContainer = existingOverflow.startContainer;
  if (!existingContainer) return true;
  const existingTarget = existingContainer.nodeType === ELEMENT_NODE
    ? existingContainer.childNodes[existingOverflow.startOffset] ?? existingContainer
    : existingContainer;
  if (breakTarget === existingTarget) return false;
  const breakOrder = getNodeOrder(rendered, breakTarget);
  const existingOrder = getNodeOrder(rendered, existingTarget);
  if (breakOrder < 0 || existingOrder < 0) return true;
  return breakOrder < existingOrder;
};

/**
 * Return the DOM element before which pagination should break when a table row
 * fragments across columns or overflows the page bounds.
 */
export const findTableRowOverflowTarget = (
  rendered: Element,
  bounds: PaginationBounds,
  gap: number,
): Element | null => {
  const rows = Array.from(rendered.querySelectorAll("tr"));
  for (const row of rows) {
    if (!elementOrCellsOverflow(row, bounds, gap)) continue;
    const breakTarget = resolveBreakElementForOverflowingRow(row, rendered);
    if (breakTarget) return breakTarget;
  }
  return null;
};

/**
 * Find the earliest overflowing table row inside `rendered` whose page break
 * was missed by Paged.js or placed after the clipped row.
 */
export const findTableRowOverflowRange = (
  existingOverflow: Range | undefined,
  rendered: Element,
  bounds: PaginationBounds,
  gap: number,
): Range | undefined => {
  const breakTarget = findTableRowOverflowTarget(rendered, bounds, gap);
  if (!breakTarget || !rendered.lastChild) return existingOverflow;
  if (existingOverflow && !isBreakTargetBeforeOverflow(rendered, breakTarget, existingOverflow)) {
    return existingOverflow;
  }

  const range = rendered.ownerDocument.createRange();
  range.selectNode(breakTarget);
  range.setEndAfter(rendered.lastChild);
  return range;
};
