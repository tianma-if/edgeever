import { clearTableHistory, type TableDocument } from "@edgeever/shared";

export const TABLE_UNDO_STACK_LIMIT = 20;

export type TableUndoState = {
  past: TableDocument[];
  future: TableDocument[];
};

export const EMPTY_TABLE_UNDO_STATE: TableUndoState = { past: [], future: [] };

export function pushTableUndo(state: TableUndoState, snapshot: TableDocument): TableUndoState {
  const nextPast = [...state.past, snapshot];
  if (nextPast.length > TABLE_UNDO_STACK_LIMIT) {
    nextPast.splice(0, nextPast.length - TABLE_UNDO_STACK_LIMIT);
  }
  return { past: nextPast, future: [] };
}

/** Restore a prior table snapshot while preserving v4 history cleanup semantics. */
export function restoreHistorySafeSnapshot(current: TableDocument, target: TableDocument): TableDocument {
  if (!current.history) return target;
  const retained = new Set(target.history?.events.map((event) => event.id));
  const added = current.history.events.filter((event) => !retained.has(event.id)).map((event) => event.id);
  if (added.length === 0) return target;
  return { ...target, history: clearTableHistory(current.history, added) };
}

export function stepTableUndo(
  state: TableUndoState,
  current: TableDocument,
): { nextDocument: TableDocument; nextState: TableUndoState } | null {
  if (state.past.length === 0) return null;
  const previous = state.past[state.past.length - 1]!;
  const nextDocument = restoreHistorySafeSnapshot(current, previous);
  const nextFuture = [current, ...state.future].slice(0, TABLE_UNDO_STACK_LIMIT);
  return {
    nextDocument,
    nextState: { past: state.past.slice(0, -1), future: nextFuture },
  };
}

export function stepTableRedo(
  state: TableUndoState,
  current: TableDocument,
): { nextDocument: TableDocument; nextState: TableUndoState } | null {
  if (state.future.length === 0) return null;
  const nextTarget = state.future[0]!;
  const nextDocument = restoreHistorySafeSnapshot(current, nextTarget);
  const nextPast = [...state.past, current].slice(-TABLE_UNDO_STACK_LIMIT);
  return {
    nextDocument,
    nextState: { past: nextPast, future: state.future.slice(1) },
  };
}
