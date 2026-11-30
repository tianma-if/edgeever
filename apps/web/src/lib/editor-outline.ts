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
