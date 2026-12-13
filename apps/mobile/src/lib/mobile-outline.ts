export type MobileOutlineItem = {
  level: number;
  pos: number;
  text: string;
};

export type MobileOutlineTreeItem = MobileOutlineItem & {
  children: MobileOutlineTreeItem[];
};

export type MobileOutlineFlatRow = {
  item: MobileOutlineTreeItem;
  depth: number;
  hasChildren: boolean;
  collapsed: boolean;
};

export type MobileOutlinePayload = {
  items: MobileOutlineItem[];
  activePos: number | null;
};

export const stripMobileOutlineLeadingEmoji = (str: string): string => {
  const leadingEmojiRegex = /^(?:(?:[\u0030-\u0039#*]\uFE0F?\u20E3|\p{Extended_Pictographic}|[\u2460-\u24FF\u2600-\u27BF\u2B00-\u2BFF])[\uFE00-\uFE0F\u200D]*\s*)+/u;
  return str.replace(leadingEmojiRegex, "").trim() || str;
};

export const buildMobileOutlineTree = (items: readonly MobileOutlineItem[]): MobileOutlineTreeItem[] => {
  const roots: MobileOutlineTreeItem[] = [];
  const ancestors: MobileOutlineTreeItem[] = [];

  for (const item of items) {
    const node: MobileOutlineTreeItem = { ...item, children: [] };
    while (ancestors.length > 0 && ancestors[ancestors.length - 1]!.level >= node.level) {
      ancestors.pop();
    }
    const parent = ancestors[ancestors.length - 1];
    if (parent) {
      parent.children.push(node);
    } else {
      roots.push(node);
    }
    ancestors.push(node);
  }

  return roots;
};

export const collectOutlineParentPositions = (tree: readonly MobileOutlineTreeItem[]): number[] => {
  const positions: number[] = [];
  const visit = (nodes: readonly MobileOutlineTreeItem[]) => {
    for (const node of nodes) {
      if (node.children.length > 0) {
        positions.push(node.pos);
        visit(node.children);
      }
    }
  };
  visit(tree);
  return positions;
};

export const flattenVisibleOutlineTree = (
  tree: readonly MobileOutlineTreeItem[],
  collapsedPositions: ReadonlySet<number>,
  depth = 0,
): MobileOutlineFlatRow[] => {
  const rows: MobileOutlineFlatRow[] = [];
  for (const item of tree) {
    const hasChildren = item.children.length > 0;
    const collapsed = hasChildren && collapsedPositions.has(item.pos);
    rows.push({ item, depth, hasChildren, collapsed });
    if (hasChildren && !collapsed) {
      rows.push(...flattenVisibleOutlineTree(item.children, collapsedPositions, depth + 1));
    }
  }
  return rows;
};

export const findActiveMobileOutlineItem = (
  items: readonly MobileOutlineItem[],
  getTop: (item: MobileOutlineItem, index: number) => number | null,
  threshold: number,
): MobileOutlineItem | null => {
  let low = 0;
  let high = items.length - 1;
  let active: MobileOutlineItem | null = null;

  while (low <= high) {
    const mid = (low + high) >> 1;
    let probe = mid;
    let top = getTop(items[probe]!, probe);

    if (top === null) {
      let left = mid - 1;
      let right = mid + 1;
      while (left >= low || right <= high) {
        if (right <= high) {
          const rightTop = getTop(items[right]!, right);
          if (rightTop !== null) {
            probe = right;
            top = rightTop;
            break;
          }
          right += 1;
        }
        if (left >= low) {
          const leftTop = getTop(items[left]!, left);
          if (leftTop !== null) {
            probe = left;
            top = leftTop;
            break;
          }
          left -= 1;
        }
      }
      if (top === null) break;
    }

    if (top <= threshold) {
      active = items[probe]!;
      low = probe + 1;
    } else {
      high = probe - 1;
    }
  }

  return active;
};

export const areMobileOutlineItemsEqual = (
  left: readonly MobileOutlineItem[],
  right: readonly MobileOutlineItem[],
): boolean =>
  left.length === right.length &&
  left.every((item, index) => {
    const other = right[index];
    return other?.level === item.level && other.pos === item.pos && other.text === item.text;
  });

export const parseMobileOutlinePayload = (payloadJson: string): MobileOutlinePayload => {
  try {
    const parsed = JSON.parse(payloadJson) as Partial<MobileOutlinePayload> | null;
    if (!parsed || !Array.isArray(parsed.items)) {
      return { items: [], activePos: null };
    }
    const items: MobileOutlineItem[] = [];
    for (const raw of parsed.items) {
      if (!raw || typeof raw !== "object") continue;
      const level = Number(raw.level);
      const pos = Number(raw.pos);
      const text = typeof raw.text === "string" ? raw.text.trim() : "";
      if (!Number.isFinite(level) || !Number.isFinite(pos) || !text) continue;
      items.push({ level: Math.min(6, Math.max(1, Math.trunc(level))), pos: Math.trunc(pos), text });
    }
    const activePos = typeof parsed.activePos === "number" && Number.isFinite(parsed.activePos)
      ? Math.trunc(parsed.activePos)
      : null;
    return { items, activePos };
  } catch {
    return { items: [], activePos: null };
  }
};
