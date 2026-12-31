import type { DiagramDocument } from "@edgeever/shared";
import { createClientUuid } from "@/lib/client-id";

export const DIAGRAM_CLIPBOARD_TYPE = "application/x-edgeever-diagram-selection";

export function copyDiagramSelection(document: DiagramDocument, selectedIds: string[]) {
  const ids = new Set(selectedIds);
  // Include nested topics and boundary contents, even when the child precedes its parent.
  const children = new Map<string, string[]>();
  for (const node of document.nodes) {
    if (!node.parentId) continue;
    const siblings = children.get(node.parentId) ?? [];
    siblings.push(node.id);
    children.set(node.parentId, siblings);
  }
  for (const id of ids) {
    for (const child of children.get(id) ?? []) ids.add(child);
  }
  const nodes = document.nodes.filter(node => ids.has(node.id));
  if (!nodes.length) return null;
  return {
    token: createClientUuid(),
    kind: document.kind,
    nodes,
    edges: document.edges.filter(edge => ids.has(edge.source) && ids.has(edge.target)),
  };
}

export function pasteDiagramSelection(
  snapshot: NonNullable<ReturnType<typeof copyDiagramSelection>>,
  current: DiagramDocument,
  offset: number,
  destinationId?: string,
) {
  const ids = new Map(snapshot.nodes.map(node => [node.id, `node-${createClientUuid()}`]));
  const groups = new Map<string, string>();
  const liveIds = new Set(current.nodes.map(node => node.id));
  const root = current.nodes.find(node => !node.parentId);
  const edges = snapshot.edges.map(edge => ({
    ...edge,
    id: `edge-${createClientUuid()}`,
    source: ids.get(edge.source)!,
    target: ids.get(edge.target)!,
  }));
  const roots: string[] = [];
  const nodes = snapshot.nodes.map(node => {
    const id = ids.get(node.id)!;
    const { parentId, groupId, ...rest } = node;
    const parent = parentId && liveIds.has(parentId) ? parentId : undefined;
    let nextParent = parentId ? ids.get(parentId) : undefined;
    if (!nextParent) {
      roots.push(id);
      nextParent = parent;
      if (snapshot.kind === "mind-map") {
        // A copied root becomes a branch. Never introduce a second root.
        nextParent = destinationId ?? parent ?? root?.id;
        if (nextParent) edges.push({ id: `branch-${createClientUuid()}`, source: nextParent, target: id });
      }
    }
    if (groupId && !groups.has(groupId)) groups.set(groupId, `group-${createClientUuid()}`);
    return {
      ...rest, id, x: node.x + offset, y: node.y + offset,
      ...(nextParent ? { parentId: nextParent } : {}),
      ...(groupId ? { groupId: groups.get(groupId) } : {}),
    };
  });
  return { nodes, edges, roots };
}

type DiagramClipboardSnapshot = NonNullable<ReturnType<typeof copyDiagramSelection>>;

/** The OS clipboard carries labels and an opaque token. Only this live canvas can resolve that token. */
export function bindDiagramClipboard(
  container: HTMLElement,
  enabled: () => boolean,
  copy: () => DiagramClipboardSnapshot | null,
  paste: (snapshot: DiagramClipboardSnapshot, offset: number) => void,
) {
  let snapshot: DiagramClipboardSnapshot | null = null;
  let count = 0;
  const accepts = (event: ClipboardEvent) => !event.defaultPrevented && enabled()
    && !(event.target as Element | null)?.closest?.("input, textarea, select, [contenteditable]");
  const handleCopy = (event: ClipboardEvent) => {
    if (!accepts(event) || !event.clipboardData || container.ownerDocument.getSelection?.()?.isCollapsed === false) return;
    const selection = copy();
    if (!selection) return;
    event.clipboardData.setData(DIAGRAM_CLIPBOARD_TYPE, selection.token);
    event.clipboardData.setData("text/plain", selection.nodes.map(node => node.label).join("\n"));
    event.preventDefault();
    snapshot = selection;
    count = 0;
  };
  const handlePaste = (event: ClipboardEvent) => {
    if (!accepts(event) || !snapshot || event.clipboardData?.getData(DIAGRAM_CLIPBOARD_TYPE) !== snapshot.token) return;
    event.preventDefault();
    paste(snapshot, 24 * ++count);
  };
  container.addEventListener("copy", handleCopy);
  container.addEventListener("paste", handlePaste);
  return () => {
    container.removeEventListener("copy", handleCopy);
    container.removeEventListener("paste", handlePaste);
  };
}
