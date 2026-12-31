import { mindMapSummaryMembers, normalizeMindMapSummaries, supportsMindMapSummaries } from "./diagram-summaries";
import type { DiagramDocument } from "./diagram";
import {
  MIND_MAP_HORIZONTAL_GAP,
  MIND_MAP_VERTICAL_GAP,
  mindMapIsOneSided,
  mindMapLayoutFamily,
} from "./diagram-mindmap-style";
import type { DiagramLayoutOptions, DiagramLayoutPositions } from "./diagram-layout";

const MIND_MAP_TWO_SIDED_THRESHOLD = 5;
const BRACE_HORIZONTAL_GAP = 88;
const TREE_HORIZONTAL_GAP = 64;
const ORG_RANK_GAP = 56;
const ORG_NODE_GAP = 36;
const TIMELINE_COLUMN_GAP = 56;
const TIMELINE_SPINE_GAP = 40;
const TIMELINE_NEST_INDENT = 16;
const FISHBONE_COLUMN_GAP = 28;
const FISHBONE_SPINE_GAP = 56;
const FISHBONE_NEST_INDENT = 20;

export const computeMindMapLayout = (
  document: DiagramDocument,
  options: DiagramLayoutOptions,
): DiagramLayoutPositions => {
  const nodeById = new Map(document.nodes.map((node) => [node.id, node]));
  const childrenByParent = new Map<string, string[]>();
  for (const node of document.nodes) {
    if (!node.parentId || !nodeById.has(node.parentId)) continue;
    const children = childrenByParent.get(node.parentId) ?? [];
    children.push(node.id);
    childrenByParent.set(node.parentId, children);
  }

  for (const children of childrenByParent.values()) {
    children.sort((leftId, rightId) => {
      const left = nodeById.get(leftId)!;
      const right = nodeById.get(rightId)!;
      return left.y - right.y || left.x - right.x || left.id.localeCompare(right.id);
    });
  }

  if (options.insertedNodeId && options.insertAfterNodeId) {
    const inserted = nodeById.get(options.insertedNodeId);
    const target = nodeById.get(options.insertAfterNodeId);
    if (inserted?.parentId && inserted.parentId === target?.parentId) {
      const siblings = childrenByParent.get(inserted.parentId);
      if (siblings) {
        const withoutInserted = siblings.filter((id) => id !== inserted.id);
        const targetIndex = withoutInserted.indexOf(target.id);
        withoutInserted.splice(targetIndex < 0 ? withoutInserted.length : targetIndex + 1, 0, inserted.id);
        childrenByParent.set(inserted.parentId, withoutInserted);
      }
    }
  }

  const childIdsOf = (nodeId: string, ancestors: Set<string>) => (
    (childrenByParent.get(nodeId) ?? []).filter((childId) => !ancestors.has(childId) && childId !== nodeId)
  );

  const subtreeHeights = new Map<string, number>();
  const measureSubtreeHeight = (nodeId: string, ancestors: Set<string>): number => {
    const cached = subtreeHeights.get(nodeId);
    if (cached !== undefined) return cached;
    const node = nodeById.get(nodeId);
    if (!node || ancestors.has(nodeId)) return 0;
    const nextAncestors = new Set(ancestors).add(nodeId);
    const childHeights = childIdsOf(nodeId, nextAncestors)
      .map((childId) => measureSubtreeHeight(childId, nextAncestors))
      .filter((height) => height > 0);
    const childrenHeight = childHeights.reduce((total, height) => total + height, 0)
      + Math.max(0, childHeights.length - 1) * MIND_MAP_VERTICAL_GAP;
    const height = Math.max(node.height, childrenHeight);
    subtreeHeights.set(nodeId, height);
    return height;
  };

  const positions: DiagramLayoutPositions = Object.fromEntries(
    document.nodes.map((node) => [node.id, { x: node.x, y: node.y }]),
  );

  // A summary is a parallel subtree beside a stack of ordinary siblings. Measure
  // both before placing either, so a tall summary expands its ancestors too.
  const layoutSummarizedBranches = (gap: number, alignTop: boolean) => {
    const summaries = normalizeMindMapSummaries(document.nodes, document.summaries, document.structure);
    if (!summaries.length) return false;
    type Slot = { width: number; height: number; place: (x: number, y: number, dir: 1 | -1) => void };
    const memberOf = new Map<string, string>();
    const roots = new Set(summaries.map(s => s.summaryNodeId));
    for (const summary of summaries) {
      for (const id of mindMapSummaryMembers(document.nodes, summaries, summary, document.structure)) {
        memberOf.set(id, summary.summaryNodeId);
      }
    }
    const stack = (slots: Slot[]): Slot => ({
      width: slots.reduce((max, child) => Math.max(max, child.width), 0),
      height: slots.reduce((h, child, i) => h + child.height + (i ? MIND_MAP_VERTICAL_GAP : 0), 0),
      place(x, y, dir) {
        for (const slot of slots) {
          slot.place(x, y, dir);
          y += slot.height + MIND_MAP_VERTICAL_GAP;
        }
      },
    });
    const rowsFor = (parentId: string) => {
      const rows: Array<{ ids: string[]; summaryId?: string }> = [];
      const groups = new Map<string, string[]>();
      for (const id of childrenByParent.get(parentId) ?? []) {
        if (roots.has(id)) continue;
        const summaryId = memberOf.get(id);
        if (!summaryId) rows.push({ ids: [id] });
        else {
          const ids = groups.get(summaryId);
          if (ids) ids.push(id);
          else {
            const members = [id];
            groups.set(summaryId, members);
            rows.push({ ids: members, summaryId });
          }
        }
      }
      return rows;
    };
    const branch = (id: string): Slot => {
      const node = nodeById.get(id)!;
      const children = stack(rowsFor(id).map(rowSlot));
      const height = Math.max(node.height, children.height);
      return {
        width: node.width + (children.width ? gap + children.width : 0),
        height,
        place(x, y, dir) {
          positions[id] = {
            x: dir === 1 ? x : x - node.width,
            y: Math.round(y + (alignTop ? 0 : (height - node.height) / 2)),
          };
          children.place(x + dir * (node.width + gap), y + (alignTop ? 0 : (height - children.height) / 2), dir);
        },
      };
    };
    function rowSlot({ ids, summaryId }: { ids: string[]; summaryId?: string }): Slot {
      if (!summaryId) return branch(ids[0]);
      const members = stack(ids.map(branch));
      const summary = branch(summaryId);
      const height = Math.max(members.height, summary.height);
      return {
        width: members.width + gap + summary.width,
        height,
        place(x, y, dir) {
          members.place(x, y + (height - members.height) / 2, dir);
          summary.place(x + dir * (members.width + gap), y + (height - summary.height) / 2, dir);
        },
      };
    }
    for (const root of document.nodes) {
      if (root.parentId && nodeById.has(root.parentId)) continue;
      const rows = rowsFor(root.id);
      const left: Slot[] = [];
      const right: Slot[] = [];
      let balance = 0;
      const twoSided = !mindMapIsOneSided(document.structure);
      const placed = rows.some(row => nodeById.get(row.ids[0])!.x < root.x);
      const split = rows.reduce((count, row) => count + row.ids.length, 0) >= MIND_MAP_TWO_SIDED_THRESHOLD;
      for (const row of rows) {
        const slot = rowSlot(row);
        // Preserve established sides after editing. Unpositioned IR ranges
        // are balanced as single units so relayout cannot split a bracket.
        const isLeft = twoSided && (placed ? nodeById.get(row.ids[0])!.x < root.x : split && balance > 0);
        (isLeft ? left : right).push(slot);
        balance += (isLeft ? -1 : 1) * (slot.height + MIND_MAP_VERTICAL_GAP);
      }
      for (const dir of [-1, 1] as const) {
        const side = stack(dir === 1 ? right : left);
        side.place(root.x + (dir === 1 ? root.width : 0) + dir * gap,
          alignTop ? root.y : root.y + (root.height - side.height) / 2, dir);
      }
    }
    return true;
  };

  const placeBranchChildren = (
    nodeId: string,
    subtreeTop: number,
    ancestors: Set<string>,
    direction: 1 | -1,
    horizontalGap: number,
    align: "center" | "start",
  ) => {
    const node = nodeById.get(nodeId);
    if (!node || ancestors.has(nodeId)) return;
    const nextAncestors = new Set(ancestors).add(nodeId);
    const childIds = childIdsOf(nodeId, nextAncestors);
    const childHeights = childIds.map((childId) => measureSubtreeHeight(childId, nextAncestors));
    const childrenHeight = childHeights.reduce((total, height) => total + height, 0)
      + Math.max(0, childHeights.length - 1) * MIND_MAP_VERTICAL_GAP;
    let cursor = align === "start"
      ? positions[nodeId].y
      : subtreeTop + (measureSubtreeHeight(nodeId, ancestors) - childrenHeight) / 2;
    for (let index = 0; index < childIds.length; index += 1) {
      const childId = childIds[index];
      const child = nodeById.get(childId)!;
      const childSubtreeHeight = childHeights[index];
      positions[childId] = {
        x: direction === 1
          ? positions[nodeId].x + node.width + horizontalGap
          : positions[nodeId].x - horizontalGap - child.width,
        y: Math.round(align === "start" ? cursor : cursor + (childSubtreeHeight - child.height) / 2),
      };
      placeBranchChildren(childId, cursor, nextAncestors, direction, horizontalGap, align);
      cursor += childSubtreeHeight + MIND_MAP_VERTICAL_GAP;
    }
  };

  const placeRootSide = (
    rootId: string,
    childIds: string[],
    direction: 1 | -1,
    horizontalGap: number,
    align: "center" | "start",
  ) => {
    const root = nodeById.get(rootId);
    if (!root || childIds.length === 0) return;
    const childHeights = childIds.map((childId) => measureSubtreeHeight(childId, new Set([rootId])));
    const sideHeight = childHeights.reduce((total, height) => total + height, 0)
      + Math.max(0, childHeights.length - 1) * MIND_MAP_VERTICAL_GAP;
    let cursor = align === "start"
      ? root.y
      : root.y + root.height / 2 - sideHeight / 2;
    for (let index = 0; index < childIds.length; index += 1) {
      const child = nodeById.get(childIds[index])!;
      const childSubtreeHeight = childHeights[index];
      positions[child.id] = {
        x: direction === 1
          ? root.x + root.width + horizontalGap
          : root.x - horizontalGap - child.width,
        y: Math.round(align === "start" ? cursor : cursor + (childSubtreeHeight - child.height) / 2),
      };
      placeBranchChildren(child.id, cursor, new Set([rootId]), direction, horizontalGap, align);
      cursor += childSubtreeHeight + MIND_MAP_VERTICAL_GAP;
    }
  };

  const layoutBranchMap = (oneSided: boolean, horizontalGap: number, align: "center" | "start") => {
    const roots = document.nodes
      .filter((node) => !node.parentId || !nodeById.has(node.parentId))
      .sort((left, right) => left.y - right.y || left.id.localeCompare(right.id));
    for (const root of roots) {
      const childIds = childIdsOf(root.id, new Set([root.id]));
      if (oneSided || childIds.length < MIND_MAP_TWO_SIDED_THRESHOLD) {
        placeRootSide(root.id, childIds, 1, horizontalGap, align);
        continue;
      }
      const sides: Record<"left" | "right", { ids: string[]; height: number }> = {
        left: { ids: [], height: 0 },
        right: { ids: [], height: 0 },
      };
      for (const childId of childIds) {
        const side = sides.right.height <= sides.left.height ? sides.right : sides.left;
        side.ids.push(childId);
        side.height += measureSubtreeHeight(childId, new Set([root.id])) + MIND_MAP_VERTICAL_GAP;
      }
      placeRootSide(root.id, sides.left.ids, -1, horizontalGap, align);
      placeRootSide(root.id, sides.right.ids, 1, horizontalGap, align);
    }
    return positions;
  };

  const subtreeWidths = new Map<string, number>();
  const measureSubtreeWidth = (nodeId: string, ancestors: Set<string>): number => {
    const cached = subtreeWidths.get(nodeId);
    if (cached !== undefined) return cached;
    const node = nodeById.get(nodeId);
    if (!node || ancestors.has(nodeId)) return 0;
    const nextAncestors = new Set(ancestors).add(nodeId);
    const childWidths = childIdsOf(nodeId, nextAncestors).map((childId) => measureSubtreeWidth(childId, nextAncestors));
    const childrenWidth = childWidths.reduce((total, width) => total + width, 0)
      + Math.max(0, childWidths.length - 1) * ORG_NODE_GAP;
    const width = Math.max(node.width, childrenWidth);
    subtreeWidths.set(nodeId, width);
    return width;
  };

  const layoutOrgChart = () => {
    const placeOrgChildren = (nodeId: string, ancestors: Set<string>) => {
      const node = nodeById.get(nodeId);
      if (!node) return;
      const nextAncestors = new Set(ancestors).add(nodeId);
      const childIds = childIdsOf(nodeId, nextAncestors);
      if (childIds.length === 0) return;
      const childWidths = childIds.map((childId) => measureSubtreeWidth(childId, nextAncestors));
      const totalWidth = childWidths.reduce((total, width) => total + width, 0)
        + Math.max(0, childWidths.length - 1) * ORG_NODE_GAP;
      const parent = positions[nodeId];
      let cursor = parent.x + node.width / 2 - totalWidth / 2;
      const childY = parent.y + node.height + ORG_RANK_GAP;
      for (let index = 0; index < childIds.length; index += 1) {
        const child = nodeById.get(childIds[index])!;
        positions[child.id] = {
          x: Math.round(cursor + (childWidths[index] - child.width) / 2),
          y: Math.round(childY),
        };
        placeOrgChildren(child.id, nextAncestors);
        cursor += childWidths[index] + ORG_NODE_GAP;
      }
    };
    for (const root of document.nodes.filter((node) => !node.parentId || !nodeById.has(node.parentId))) {
      placeOrgChildren(root.id, new Set([root.id]));
    }
    return positions;
  };

  const layoutTimeline = () => {
    const placeAway = (
      parentId: string,
      startY: number,
      direction: 1 | -1,
      x: number,
      ancestors: Set<string>,
    ): number => {
      const nextAncestors = new Set(ancestors).add(parentId);
      const childIds = childIdsOf(parentId, nextAncestors);
      let cursor = startY;
      let far = startY;
      for (const childId of childIds) {
        const child = nodeById.get(childId)!;
        if (direction === 1) {
          positions[childId] = { x: Math.round(x), y: Math.round(cursor) };
          const nestedFar = placeAway(
            childId,
            positions[childId].y + child.height + MIND_MAP_VERTICAL_GAP,
            1,
            x + TIMELINE_NEST_INDENT,
            nextAncestors,
          );
          cursor = Math.max(positions[childId].y + child.height, nestedFar) + MIND_MAP_VERTICAL_GAP;
          far = cursor;
        } else {
          positions[childId] = { x: Math.round(x), y: Math.round(cursor - child.height) };
          const nestedFar = placeAway(
            childId,
            positions[childId].y - MIND_MAP_VERTICAL_GAP,
            -1,
            x + TIMELINE_NEST_INDENT,
            nextAncestors,
          );
          cursor = Math.min(positions[childId].y, nestedFar) - MIND_MAP_VERTICAL_GAP;
          far = cursor;
        }
      }
      return far;
    };
    for (const root of document.nodes.filter((node) => !node.parentId || !nodeById.has(node.parentId))) {
      const spineY = root.y + root.height / 2;
      const childIds = childIdsOf(root.id, new Set([root.id]));
      let cursorX = root.x + root.width + TIMELINE_COLUMN_GAP;
      for (let index = 0; index < childIds.length; index += 1) {
        const child = nodeById.get(childIds[index])!;
        const above = index % 2 === 0;
        positions[child.id] = {
          x: Math.round(cursorX),
          y: Math.round(above ? spineY - TIMELINE_SPINE_GAP - child.height : spineY + TIMELINE_SPINE_GAP),
        };
        if (above) {
          placeAway(child.id, positions[child.id].y - MIND_MAP_VERTICAL_GAP, -1, cursorX + TIMELINE_NEST_INDENT, new Set([root.id, child.id]));
        } else {
          placeAway(child.id, positions[child.id].y + child.height + MIND_MAP_VERTICAL_GAP, 1, cursorX + TIMELINE_NEST_INDENT, new Set([root.id, child.id]));
        }
        const nested = childIdsOf(child.id, new Set([root.id, child.id])).length > 0;
        cursorX += child.width + (nested ? TIMELINE_NEST_INDENT : 0) + TIMELINE_COLUMN_GAP;
      }
    }
    return positions;
  };

  const layoutFishbone = () => {
    const placeBoneChildren = (parentId: string, above: boolean, ancestors: Set<string>): number => {
      const parent = nodeById.get(parentId);
      if (!parent) return positions[parentId]?.y ?? 0;
      const nextAncestors = new Set(ancestors).add(parentId);
      const childIds = childIdsOf(parentId, nextAncestors);
      let cursor = above
        ? positions[parentId].y - MIND_MAP_VERTICAL_GAP
        : positions[parentId].y + parent.height + MIND_MAP_VERTICAL_GAP;
      let far = above ? positions[parentId].y : positions[parentId].y + parent.height;
      for (const childId of childIds) {
        const child = nodeById.get(childId)!;
        positions[childId] = {
          x: Math.round(positions[parentId].x - FISHBONE_NEST_INDENT),
          y: Math.round(above ? cursor - child.height : cursor),
        };
        const childFar = placeBoneChildren(childId, above, nextAncestors);
        if (above) {
          cursor = childFar - MIND_MAP_VERTICAL_GAP;
          far = Math.min(far, childFar);
        } else {
          cursor = childFar + MIND_MAP_VERTICAL_GAP;
          far = Math.max(far, childFar);
        }
      }
      return far;
    };
    for (const root of document.nodes.filter((node) => !node.parentId || !nodeById.has(node.parentId))) {
      const spineY = root.y + root.height / 2;
      const childIds = childIdsOf(root.id, new Set([root.id]));
      let cursorX = root.x - FISHBONE_COLUMN_GAP;
      for (let index = 0; index < childIds.length; index += 2) {
        const aboveNode = nodeById.get(childIds[index])!;
        const belowNode = childIds[index + 1] ? nodeById.get(childIds[index + 1]) : undefined;
        const columnWidth = Math.max(aboveNode.width, belowNode?.width ?? 0) + FISHBONE_NEST_INDENT;
        cursorX -= columnWidth;
        positions[aboveNode.id] = {
          x: Math.round(cursorX + (columnWidth - aboveNode.width) / 2),
          y: Math.round(spineY - FISHBONE_SPINE_GAP - aboveNode.height),
        };
        placeBoneChildren(aboveNode.id, true, new Set([root.id, aboveNode.id]));
        if (belowNode) {
          positions[belowNode.id] = {
            x: Math.round(cursorX + (columnWidth - belowNode.width) / 2),
            y: Math.round(spineY + FISHBONE_SPINE_GAP),
          };
          placeBoneChildren(belowNode.id, false, new Set([root.id, belowNode.id]));
        }
        cursorX -= FISHBONE_COLUMN_GAP;
      }
    }
    return positions;
  };

  const family = mindMapLayoutFamily(document.structure);
  if (document.summaries?.length && supportsMindMapSummaries(document.structure)) {
    const gap = family === "brace" ? BRACE_HORIZONTAL_GAP : family === "tree" ? TREE_HORIZONTAL_GAP : MIND_MAP_HORIZONTAL_GAP;
    if (layoutSummarizedBranches(gap, family === "tree")) return positions;
  }
  if (family === "org") return layoutOrgChart();
  if (family === "timeline") return layoutTimeline();
  if (family === "fishbone") return layoutFishbone();
  if (family === "brace") return layoutBranchMap(true, BRACE_HORIZONTAL_GAP, "center");
  if (family === "tree") return layoutBranchMap(true, TREE_HORIZONTAL_GAP, "start");
  return layoutBranchMap(mindMapIsOneSided(document.structure), MIND_MAP_HORIZONTAL_GAP, "center");
};
