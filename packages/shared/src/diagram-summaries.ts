import type { DiagramNode, DiagramStructure, DiagramSummary } from "./diagram";

export type MindMapSummaryBracket = { top: number; bottom: number; x: number; direction: 1 | -1 };

const fields = ["id", "parentId", "startNodeId", "endNodeId", "summaryNodeId"] as const;

export const supportsMindMapSummaries = (structure?: DiagramStructure) =>
  structure !== "org" && structure !== "timeline" && structure !== "fishbone";

const twoSided = (structure?: DiagramStructure) =>
  supportsMindMapSummaries(structure) && structure !== "logic" && structure !== "tree" && structure !== "brace";

/** A newly compiled IR has identical x coordinates; keep its ranges together until first layout. */
export function mindMapSummarySiblings(
  nodes: readonly DiagramNode[], summaries: readonly DiagramSummary[], nodeId: string, structure?: DiagramStructure,
): string[] {
  const node = nodes.find(n => n.id === nodeId);
  const parent = node?.parentId && nodes.find(n => n.id === node.parentId);
  if (!node || !parent) return [];
  const excluded = new Set(summaries.map(summary => summary.summaryNodeId));
  return nodes.filter(n => n.parentId === parent.id && n.shape === "topic" && !excluded.has(n.id)
      && (!twoSided(structure) || (n.x < parent.x) === (node.x < parent.x)))
    .sort((a, b) => a.y - b.y || a.x - b.x || a.id.localeCompare(b.id))
    .map(n => n.id);
}

export function mindMapSummaryMembers(
  nodes: readonly DiagramNode[], summaries: readonly DiagramSummary[], summary: DiagramSummary, structure?: DiagramStructure,
): string[] {
  const ids = mindMapSummarySiblings(nodes, summaries, summary.startNodeId, structure);
  const start = ids.indexOf(summary.startNodeId);
  const end = ids.indexOf(summary.endNodeId);
  return start < 0 || end < 0 ? [] : ids.slice(Math.min(start, end), Math.max(start, end) + 1);
}

/** Drop broken relations, never the underlying topics. Each sibling participates in at most one
 * range; nested summaries belong to a different parent and remain independent. */
export function normalizeMindMapSummaries(
  nodes: readonly DiagramNode[], summaries: unknown, structure?: DiagramStructure,
): DiagramSummary[] {
  if (!Array.isArray(summaries) || !summaries.length) return [];
  const byId = new Map(nodes.map(n => [n.id, n]));
  const usedIds = new Set<string>();
  const roots = new Set<string>();
  const candidates: DiagramSummary[] = [];
  for (const value of summaries) {
    if (!value || !fields.every(key => typeof value[key] === "string" && value[key].trim())) continue;
    const { id, parentId, startNodeId, endNodeId, summaryNodeId } = value;
    if (usedIds.has(id) || roots.has(summaryNodeId) || byId.get(parentId)?.shape !== "topic"
      || startNodeId === summaryNodeId || endNodeId === summaryNodeId) continue;
    if (![startNodeId, endNodeId, summaryNodeId].every(key => {
      const node = byId.get(key);
      return node?.shape === "topic" && node.parentId === parentId;
    })) continue;
    if (twoSided(structure)) {
      const x = byId.get(parentId)!.x;
      if ((byId.get(startNodeId)!.x < x) !== (byId.get(endNodeId)!.x < x)) continue;
    }
    roots.add(summaryNodeId);
    usedIds.add(id);
    candidates.push({ id, parentId, startNodeId, endNodeId, summaryNodeId });
  }
  const claimed = new Set<string>();
  return candidates.filter(summary => {
    const members = mindMapSummaryMembers(nodes, candidates, summary, structure);
    if (!members.length || members.some(id => claimed.has(id))) return false;
    for (const id of members) claimed.add(id);
    return true;
  });
}

/** Use the outer bounds of the whole covered forest, including nested summaries and images. */
export function mindMapSummaryBrackets(
  nodes: readonly DiagramNode[], summaries: readonly DiagramSummary[], structure?: DiagramStructure,
): Map<string, MindMapSummaryBracket> {
  const brackets = new Map<string, MindMapSummaryBracket>();
  if (!summaries.length || !supportsMindMapSummaries(structure)) return brackets;
  const byId = new Map(nodes.map(n => [n.id, n]));
  const children = new Map<string, string[]>();
  for (const node of nodes) {
    if (!node.parentId) continue;
    if (!children.has(node.parentId)) children.set(node.parentId, []);
    children.get(node.parentId)!.push(node.id);
  }
  for (const summary of summaries) {
    const root = byId.get(summary.summaryNodeId);
    const parent = byId.get(summary.parentId);
    if (!root || !parent) continue;
    const direction = root.x < parent.x ? -1 : 1;
    const visiting = new Set(mindMapSummaryMembers(nodes, summaries, summary, structure));
    if (!visiting.size) continue;
    let top = Infinity;
    let bottom = -Infinity;
    let outside = -Infinity;
    for (const id of visiting) {
      const node = byId.get(id)!;
      top = Math.min(top, node.y);
      bottom = Math.max(bottom, node.y + node.height);
      outside = Math.max(outside, direction === 1 ? node.x + node.width : -node.x);
      for (const child of children.get(id) ?? []) visiting.add(child);
    }
    brackets.set(root.id, { top, bottom, direction, x: (outside + 24) * direction });
  }
  return brackets;
}

/** IR has no coordinates. On incremental updates retain the visual sibling order and use
 * a known opposite endpoint to place a newly added boundary on the intended branch. */
export function mindMapSummarySeedPosition(
  node: { id: string; parentId?: string }, index: number,
  existingNodes: ReadonlyMap<string, DiagramNode> | undefined, summaries: readonly DiagramSummary[],
) {
  const previous = existingNodes?.get(node.id);
  if (previous) return { x: previous.x, y: previous.y };
  if (!existingNodes?.size || !node.parentId) return { x: 72, y: 64 + index * 80 };
  const parent = existingNodes.get(node.parentId);
  const range = summaries.find(s => s?.parentId === node.parentId && (s.startNodeId === node.id || s.endNodeId === node.id));
  const other = range && existingNodes.get(range.startNodeId === node.id ? range.endNodeId : range.startNodeId);
  let bottom = 64;
  for (const sibling of existingNodes.values()) {
    if (sibling.parentId === node.parentId) bottom = Math.max(bottom, sibling.y);
  }
  return { x: other?.x ?? parent?.x ?? 72, y: bottom + (index + 1) * 80 };
}
