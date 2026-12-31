import {
  mindMapSummaryMembers,
  mindMapSummarySiblings,
  normalizeMindMapSummaries,
  supportsMindMapSummaries,
  type DiagramDocument,
  type DiagramSummary,
} from "@edgeever/shared";

type Range = Pick<DiagramSummary, "parentId" | "startNodeId" | "endNodeId">;

/** Exclude other summaries and split at occupied topics so editing can't steal a range. */
export function summarySelection(document: DiagramDocument, ids: readonly string[]) {
  const { nodes, summaries = [], structure } = document;
  if (document.kind !== "mind-map" || !supportsMindMapSummaries(structure) || !ids.length) return null;
  const summary = ids.length === 1 ? summaries.find(item => item.summaryNodeId === ids[0]) : undefined;
  const anchor = summary?.startNodeId ?? ids[0];
  const parentId = nodes.find(node => node.id === anchor)?.parentId;
  if (!parentId) return null;
  const siblings = mindMapSummarySiblings(nodes, summaries, anchor, structure);
  const occupied = new Set(summaries.flatMap(item => item.parentId === parentId && item !== summary
    ? mindMapSummaryMembers(nodes, summaries, item, structure) : []));
  const index = siblings.indexOf(anchor);
  if (index < 0 || occupied.has(anchor)) return null;
  let first = index;
  let last = index;
  while (first > 0 && !occupied.has(siblings[first - 1]!)) first--;
  while (last + 1 < siblings.length && !occupied.has(siblings[last + 1]!)) last++;
  const available = siblings.slice(first, last + 1);
  const selected = new Set(summary ? [summary.startNodeId, summary.endNodeId] : ids);
  const ordered = available.filter(id => selected.has(id));
  if (!ordered.length || ordered.length !== selected.size) return null;
  const startNodeId = ordered[0]!;
  const endNodeId = ordered[ordered.length - 1]!;
  if (!summary && available.indexOf(endNodeId) - available.indexOf(startNodeId) + 1 !== ordered.length) return null;
  const range: Range = { parentId, startNodeId, endNodeId };
  return { summary, range, available };
}

/** Recover the nearest surviving endpoints from the pre-edit order. Never remove user-authored
 * text or child topics when the final member disappears. */
export function reconcileSummaries(before: DiagramDocument, after: DiagramDocument) {
  const { summaries = [], nodes, structure } = before;
  const current = new Map(after.nodes.map(node => [node.id, node]));
  const moved = new Set(nodes.filter(node => {
    const next = current.get(node.id);
    return !next || node.x !== next.x || node.y !== next.y || node.parentId !== next.parentId;
  }).map(node => node.id));
  const repaired = summaries.flatMap(summary => {
    const members = mindMapSummaryMembers(nodes, summaries, summary, structure);
    const survivors = members.filter(id => current.get(id)?.parentId === summary.parentId);
    if (!survivors.length) return [];
    const stable = survivors.filter(id => !moved.has(id));
    const anchor = stable[0] ?? survivors[0]!;
    const siblings = mindMapSummarySiblings(after.nodes, summaries, anchor, after.structure);
    const covered = new Set(survivors);
    // A moved endpoint beyond an unrelated sibling leaves the range. Interior insertions
    // remain covered when neither endpoint moved.
    let first = siblings.indexOf(anchor);
    if (first === -1) return [];
    let last = Math.max(first, siblings.indexOf(stable.at(-1) ?? anchor));
    while (first > 0 && covered.has(siblings[first - 1]!)) first--;
    while (last + 1 < siblings.length && covered.has(siblings[last + 1]!)) last++;
    return [{ ...summary, startNodeId: siblings[first]!, endNodeId: siblings[last]! }];
  });
  return normalizeMindMapSummaries(after.nodes, repaired, after.structure);
}
