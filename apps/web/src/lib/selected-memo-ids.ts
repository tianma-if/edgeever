import { getMemoDisplayTitle, type MemoSummary } from "@edgeever/shared";
import { isLocalMemoId } from "./local-mirror";

export function selectedMemoIdText(
  memosInListOrder: ReadonlyArray<Pick<MemoSummary, "title" | "id">>,
  selectedCount: number,
  untitled: string,
) {
  // A partial result would look like a successful copy of the entire selection.
  if (!selectedCount || memosInListOrder.length !== selectedCount) return null;
  const lines: string[] = [];
  for (const { id, title } of memosInListOrder) {
    if (isLocalMemoId(id)) return null;
    const name = getMemoDisplayTitle(title, untitled).replace(/[\r\n\t\u2028\u2029]+/gu, " ");
    lines.push(`${name}\t${id}`);
  }
  return lines.join("\n");
}
