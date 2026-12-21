import { mergeTableHistory, createClientUuid, type TableDocument } from "@edgeever/shared";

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
  const history = target.history ?? { events: [], deleted: [] };
  return { ...target, history: mergeTableHistory(history, { events: [], deleted: [...current.history.deleted, ...added] }) };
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
  // A saved undo permanently retires event IDs. Replay with fresh IDs and
  // carry the mapping through later snapshots so causal parents still match.
  const deleted = new Set(current.history?.deleted);
  const replacements = new Map<string, string>();
  for (const event of state.future[0]!.history?.events ?? []) {
    if (deleted.has(event.id)) replacements.set(event.id, createClientUuid());
  }
  const remap = (id: string) => replacements.get(id) ?? id;
  const future = replacements.size ? state.future.map(snapshot => {
    if (!snapshot.history) return snapshot;
    const events = snapshot.history.events.map(event => ({
      ...event, id: remap(event.id), parents: event.parents.map(remap),
    }));
    return { ...snapshot, history: { events, deleted: snapshot.history.deleted.map(remap) } };
  }) : state.future;
  const nextTarget = future[0]!;
  const nextDocument = restoreHistorySafeSnapshot(current, nextTarget);
  const nextPast = [...state.past, current].slice(-TABLE_UNDO_STACK_LIMIT);
  return {
    nextDocument,
    nextState: { past: nextPast, future: future.slice(1) },
  };
}
