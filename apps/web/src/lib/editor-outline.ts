export type OutlineItem = {
  level: number;
  pos: number;
  text: string;
};

export type OutlineTreeItem = OutlineItem & {
  children: OutlineTreeItem[];
};

export type OutlineRailBar = {
  key: string;
  depth: number;
  active: boolean;
};

export type OutlineHoverBounds = {
  top: number;
  right: number;
  bottom: number;
  left: number;
};

export type OutlineHoverPadding = {
  top?: number;
  right?: number;
  bottom?: number;
  left?: number;
};

export const isPointWithinHoverSafeZone = (
  point: { x: number; y: number },
  bounds: OutlineHoverBounds,
  padding: OutlineHoverPadding = {},
): boolean => {
  const top = padding.top ?? 0;
  const right = padding.right ?? 0;
  const bottom = padding.bottom ?? 0;
  const left = padding.left ?? 0;
  return (
    point.x >= bounds.left - left
    && point.x <= bounds.right + right
    && point.y >= bounds.top - top
    && point.y <= bounds.bottom + bottom
  );
};

export const MAX_OUTLINE_RAIL_BARS = 24;
const WHEEL_LINE_HEIGHT_PX = 40;

export const normalizeWheelDelta = (
  delta: number,
  deltaMode: number,
  pageSize: number,
): number => {
  if (!Number.isFinite(delta) || delta === 0) return 0;
  if (deltaMode === 1) return delta * WHEEL_LINE_HEIGHT_PX;
  if (deltaMode === 2) return delta * Math.max(pageSize, 1);
  return delta;
};

/**
 * Find the last outline heading at or above `threshold` using binary search.
 * Skips detached or hidden headings (`getTop` returning `null`) without scanning
 * the entire document on every scroll frame.
 */
export const findActiveOutlineItem = (
  items: readonly OutlineItem[],
  getTop: (item: OutlineItem, index: number) => number | null,
  threshold: number,
): OutlineItem | null => {
  let low = 0;
  let high = items.length - 1;
  let active: OutlineItem | null = null;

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

export const buildOutlineTree = (items: OutlineItem[]): OutlineTreeItem[] => {
  const roots: OutlineTreeItem[] = [];
  const ancestors: OutlineTreeItem[] = [];

  for (const item of items) {
    const treeItem: OutlineTreeItem = { ...item, children: [] };

    while (ancestors.length > 0 && ancestors[ancestors.length - 1]!.level >= item.level) {
      ancestors.pop();
    }

    const parent = ancestors[ancestors.length - 1];
    if (parent) {
      parent.children.push(treeItem);
    } else {
      roots.push(treeItem);
    }

    ancestors.push(treeItem);
  }

  return roots;
};

export const buildOutlineRailBars = (
  tree: OutlineTreeItem[],
  activePos: number | null,
  maxBars = MAX_OUTLINE_RAIL_BARS,
): OutlineRailBar[] => {
  const flat: Array<{ pos: number; depth: number }> = [];
  const visit = (nodes: OutlineTreeItem[], depth: number) => {
    for (const node of nodes) {
      flat.push({ pos: node.pos, depth: Math.min(depth, 2) });
      visit(node.children, depth + 1);
    }
  };
  visit(tree, 0);

  if (flat.length === 0 || maxBars <= 0) {
    return [];
  }

  if (flat.length <= maxBars) {
    return flat.map((item) => ({
      key: String(item.pos),
      depth: item.depth,
      active: activePos === item.pos,
    }));
  }

  const bars: OutlineRailBar[] = [];
  for (let index = 0; index < maxBars; index += 1) {
    const start = Math.floor((index * flat.length) / maxBars);
    const end = Math.max(start + 1, Math.floor(((index + 1) * flat.length) / maxBars));
    const slice = flat.slice(start, end);
    const minDepth = slice.reduce((min, item) => Math.min(min, item.depth), 2);
    const active = activePos !== null && slice.some((item) => item.pos === activePos);
    bars.push({
      key: `${slice[0]!.pos}-${slice[slice.length - 1]!.pos}`,
      depth: minDepth,
      active,
    });
  }

  return bars;
};
