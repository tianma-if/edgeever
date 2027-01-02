import { expect, setSystemTime, test } from "bun:test";
import { checkCalculationTypes, parseTableDocument, serializeTableDocument, tableDisplayRecord, updateTableCell } from "@edgeever/shared";
import { api, ApiRequestError } from "./api";
import { applyTableRowChanges, queuedTableMutation, materializeTableChanges } from "./table-sync";

test("four offline transitions coalesce into one replayable row without losing rework time", async () => {
  const instant = clock => new Date(`2026-12-12T${clock}:00+08:00`);
  const time = { triggerTime: true };
  const fields = [
    { id: "status", name: "Status", type: "select", options: ["new", "active", "test", "done"] },
    ...["first", "last", "end"].map(id => ({ id, name: id, type: "datetime" })),
    ...["work", "rework", "duration"].map(id => ({ id, name: id, type: "number" })),
  ];
  const computed = { duration: { op: "if", condition: { op: "empty", value: { field: "end" } }, yes: null,
    no: { op: "minutesBetween", left: { field: "end" }, right: { field: "first" } } } };
  const rules = [
    { condition: { op: "eq", left: { field: "status" }, right: "active" }, actions: [
      { field: "first", value: { op: "if", condition: { op: "empty", value: { field: "first" } }, yes: time, no: { field: "first" } } },
      { field: "last", value: time },
      { field: "rework", value: { op: "if", condition: { op: "eq", left: { field: "status", previous: true }, right: "test" },
        yes: { op: "add", left: { field: "rework" }, right: 1 }, no: { field: "rework" } } },
    ] },
    { condition: { op: "eq", left: { field: "status", previous: true }, right: "active" }, actions: [
      { variable: "minutes", value: { op: "minutesBetween", left: time, right: { field: "last" } } },
      { field: "work", value: { op: "add", left: { field: "work" }, right: { variable: "minutes" } } },
    ] },
    { condition: { op: "eq", left: { field: "status" }, right: "done" }, actions: [{ field: "end", value: time }] },
  ].map(rule => ({ ...rule, trigger: { field: "status" } }));
  checkCalculationTypes(fields, computed, rules);
  const base = { schemaVersion: 3, fields, computed, rules,
    views: [{ id: "board", name: "Board", match: "all", filters: [], sorts: [], layout: { type: "board", fieldId: "status" } }],
    records: [{ id: "task", cells: { status: "new", first: "", last: "", end: "", work: 0, rework: 0, duration: null } }],
  };
  const original = serializeTableDocument(base);
  let contentMarkdown = original;
  try {
    for (const [clock, status, work, rework] of [["09:00", "active", 0, 0], ["10:00", "test", 60, 0], ["10:30", "active", 60, 1], ["11:00", "done", 90, 1]]) {
      setSystemTime(instant(clock));
      const edited = updateTableCell(parseTableDocument(contentMarkdown), "task", "status", status);
      expect(edited.records[0].cells).toMatchObject({ status, work, rework, first: instant("09:00").toISOString() });
      contentMarkdown = serializeTableDocument(edited);
    }
    setSystemTime(instant("12:00"));
    const draft = { title: "Tasks", tags: [], expectedRevision: 1, expectedContentHash: "original",
      tableBase: { title: "Tasks", tags: [], contentMarkdown: original }, contentMarkdown };
    const mutation = await queuedTableMutation(draft, "reconnect");
    expect(mutation.puts).toHaveLength(1);
    expect((await queuedTableMutation(draft, "retry")).mutationId).toBe(mutation.mutationId);
    const changes = [{ ...mutation.puts[0], position: 1, revision: 2, deleted: false }];
    const peer = parseTableDocument(original);
    peer.records = applyTableRowChanges(peer, changes);
    peer.records = applyTableRowChanges(peer, changes);
    expect(peer).toEqual(parseTableDocument(contentMarkdown));
    expect(tableDisplayRecord(peer, peer.records[0]).cells).toEqual({ status: "done", work: 90, duration: 120, rework: 1,
      first: instant("09:00").toISOString(), last: instant("10:30").toISOString(), end: instant("11:00").toISOString() });
  } finally {
    setSystemTime();
  }
});

const old = {
  schemaVersion: 1, fields: [{ id: "text", name: "Text", type: "text" }],
  view: { filters: [], sort: null },
  records: [{ id: "a", cells: { text: "original" } }, { id: "b", cells: { text: "remove" } }],
};
test("a persisted table draft sends changed rows, deletions and a stable replay key", async () => {
  const payload = {
    title: "Table", tags: [], expectedRevision: 5, expectedContentHash: "hash",
    tableBase: { title: "Table", tags: [], contentMarkdown: serializeTableDocument(old) },
    contentMarkdown: serializeTableDocument({ ...old, records: [{ id: "a", cells: { text: "edited" } }] }),
  };
  const first = await queuedTableMutation(payload, "session-1");
  expect(first.puts).toEqual([{ id: "a", cells: { text: "edited" } }]);
  expect(first.deletes).toEqual(["b"]);
  expect((await queuedTableMutation(payload, "session-after-reconnect")).mutationId).toBe(first.mutationId);
  expect(await queuedTableMutation({ ...payload, title: "Renamed" }, "session-1")).toBeNull();
  expect(await queuedTableMutation({ ...payload, contentMarkdown: serializeTableDocument({ ...old, records: [...old.records].reverse() }) }, "session-1")).toBeNull();
});


test("offline status and timestamp changes travel together without upgrading old tables", async () => {
  const fields = [
    { id: "status", name: "Status", type: "select", options: ["Open", "Done"] },
    { id: "finished", name: "Finished", type: "text" },
  ];
  const records = ["a", "b"].map(id => ({ id, cells: { status: "Open", finished: "" } }));
  const done = { id: "a", cells: { status: "Done", finished: "2026-12-12T03:00:00.000Z" } };
  const views = [{ id: "tasks", name: "Tasks", match: "all", filters: [], sorts: [] }];
  const board = { ...views[0], layout: { type: "board", fieldId: "status" } };
  for (const base of [{ ...old, fields, records }, { schemaVersion: 2, fields, records, views },
    { schemaVersion: 3, fields, records, views: [board] }]) {
    const contentMarkdown = serializeTableDocument(base);
    expect(parseTableDocument(contentMarkdown)).toEqual(base);
    const draft = {
      title: "Tasks", tags: [], expectedRevision: 5, expectedContentHash: "hash",
      tableBase: { title: "Tasks", tags: [], contentMarkdown },
      contentMarkdown: serializeTableDocument({ ...base, records: [done, records[1]] }),
    };
    const mutation = await queuedTableMutation(draft, "offline");
    expect(mutation.tableSchemaVersion).toBe(base.schemaVersion);
    expect(mutation.puts).toEqual([done]);
    expect(mutation.deletes).toEqual([]);
    expect((await queuedTableMutation(draft, "reconnected")).mutationId).toBe(mutation.mutationId);
    expect(applyTableRowChanges(base, [{ ...mutation.puts[0], revision: 6, position: 0, deleted: false }]))
      .toEqual([done, records[1]]);
  }
});

test("a row edit cannot hide a view change or an unsupported document version in a row delta", async () => {
  const view = { id: "tasks", name: "Tasks", match: "all", filters: [], sorts: [] };
  const base = { schemaVersion: 2, fields: old.fields, records: old.records, views: [view] };
  const edited = { ...base, records: [{ id: "a", cells: { text: "changed" } }, old.records[1]] };
  for (const next of [
    { ...edited, views: [{ ...view, name: "Renamed" }] },
    { ...edited, schemaVersion: 4 },
  ]) {
    const draft = {
      title: "Tasks", tags: [], expectedRevision: 5, expectedContentHash: "hash",
      tableBase: { title: "Tasks", tags: [], contentMarkdown: serializeTableDocument(base) },
      contentMarkdown: serializeTableDocument(next),
    };
    expect(await queuedTableMutation(draft, "editing")).toBeNull();
  }
});

test("incremental pulls preserve surviving order and apply explicit reorder snapshots", () => {
  const base = { ...old, records: [...old.records, { id: "c", cells: { text: "unchanged" } }] };
  const merged = applyTableRowChanges(base, [
    { revision: 2, id: "b", deleted: true },
    { revision: 2, id: "c", position: 5, deleted: false, cells: { text: "updated" } },
    { revision: 2, id: "d", position: 8, deleted: false, cells: { text: "added" } },
  ]);
  expect(merged.map((row) => row.id)).toEqual(["a", "c", "d"]);
  expect(merged[1].cells.text).toBe("updated");
  const reordered = applyTableRowChanges({ ...base, records: merged }, [...merged].reverse().map((row, i) => ({
    revision: 3, id: row.id, position: i + 1, deleted: false, cells: row.cells,
  })));
  expect(reordered.map((row) => row.id)).toEqual(["d", "c", "a"]);
});

test("v4 sync resumes at the acknowledged revision and recovers an interrupted history cursor", async () => {
  const base = { schemaVersion: 4, fields: [{ id: "status", name: "Status", type: "text", trackHistory: true }],
    views: [{ id: "grid", name: "Grid", match: "all", filters: [], sorts: [] }],
    records: [{ id: "row", cells: { status: "open" } }], historyRef: 1, history: { events: [], deleted: [] } };
  const local = updateTableCell(base, "row", "status", "working");
  const remote = updateTableCell(local, "row", "status", "done");
  const memo = { id: "table", sharedTableRevision: 3, contentMarkdown: serializeTableDocument(remote) };
  const change = { tableRecords: true, memo };
  const read = async () => ({ ...memo, sharedTableRevision: 2, contentMarkdown: serializeTableDocument(local) });
  const original = { tableRecordChanges: api.tableRecordChanges, tablePropertyHistory: api.tablePropertyHistory, getMemo: api.getMemo };
  const cursor = { revision: 3, kind: 0, eventId: "cursor" };
  let interrupted = false;
  let snapshots = 0;
  try {
    api.tableRecordChanges = async () => ({
      header: { ...base, history: undefined, historyRef: 3, records: [] }, recordCount: 1, next: null,
      changes: [{ ...remote.records[0], position: 1, revision: 3, deleted: false }],
    });
    api.tablePropertyHistory = async (_, { since, through, after }) => {
      expect([since, through]).toEqual([2, 3]);
      if (!after) return { history: { events: remote.history.events.filter(e => e.newValue === "done"), deleted: [] }, next: cursor };
      expect(after).toEqual(cursor);
      if (interrupted) throw new ApiRequestError("reset", 409, "revision_conflict");
      return { history: { events: [], deleted: [local.history.events[0].id] }, next: null };
    };
    api.getMemo = async () => { snapshots++; return { memo }; };
    const [merged] = await materializeTableChanges([change], read);
    const document = parseTableDocument(merged.memo.contentMarkdown);
    expect(document.history.events.map(event => event.newValue)).toEqual(["done"]);
    expect(document.history.deleted).toEqual([local.history.events[0].id]);
    expect(document.records).toEqual(remote.records);
    expect(snapshots).toBe(0);
    interrupted = true;
    const [reset] = await materializeTableChanges([change], read);
    expect(reset.memo).toEqual(memo);
    expect(snapshots).toBe(1);
  } finally {
    Object.assign(api, original);
  }
});

test("v4 sync replaces stale local history when a restored table establishes a new boundary", async () => {
  const stale = {
    id: "stale", recordId: "row", fieldId: "status", fieldName: "Status", oldValue: "open", newValue: "local",
    occurredAt: "2026-12-15T10:00:00Z", operationId: "old", source: "user", parents: [],
  };
  const restored = { ...stale, id: "restored", newValue: "restored", operationId: "restore" };
  const base = {
    schemaVersion: 4, fields: [{ id: "status", name: "Status", type: "text", trackHistory: true }],
    views: [{ id: "grid", name: "Grid", match: "all", filters: [], sorts: [] }],
    records: [{ id: "row", cells: { status: "local" } }], historyRef: 2, history: { events: [stale], deleted: [] },
  };
  const remote = {
    ...base, records: [{ id: "row", cells: { status: "restored" } }],
    historyRef: 4, historySince: 2, history: { events: [restored], deleted: [] },
  };
  const memo = { id: "table", sharedTableRevision: 4, contentMarkdown: serializeTableDocument(remote) };
  const change = { tableRecords: true, memo };
  const read = async () => ({ ...memo, sharedTableRevision: 2, contentMarkdown: serializeTableDocument(base) });
  const original = { tableRecordChanges: api.tableRecordChanges, tablePropertyHistory: api.tablePropertyHistory, getMemo: api.getMemo };
  try {
    api.tableRecordChanges = async () => ({
      header: { ...base, records: [], history: undefined, historyRef: 4, historySince: 2 }, recordCount: 1, next: null,
      changes: [{ ...remote.records[0], position: 1, revision: 4, deleted: false }],
    });
    api.tablePropertyHistory = async (_, { since, through }) => {
      expect([since, through]).toEqual([2, 4]);
      return { history: { events: [restored], deleted: [] }, next: null };
    };
    api.getMemo = async () => { throw new Error("must keep the incremental response"); };
    const [merged] = await materializeTableChanges([change], read);
    const document = parseTableDocument(merged.memo.contentMarkdown);
    expect(document.history.events.map(event => event.newValue)).toEqual(["restored"]);
    expect(document.history.deleted).toEqual([]);
    expect(document.records).toEqual(remote.records);
  } finally {
    Object.assign(api, original);
  }
});

test("oversized history deltas fall back from incremental PATCH to full save", async () => {
  const base = {
    schemaVersion: 4,
    fields: [{ id: "status", name: "Status", type: "text", trackHistory: true }],
    views: [{ id: "grid", name: "Grid", match: "all", filters: [], sorts: [] }],
    records: [{ id: "row", cells: { status: "s0" } }],
    historyRef: 1,
    history: { events: [], deleted: [] },
  };
  const events = Array.from({ length: 501 }, (_, index) => ({
    id: `evt_${index}`,
    recordId: "row",
    fieldId: "status",
    fieldName: "Status",
    oldValue: `s${index}`,
    newValue: `s${index + 1}`,
    occurredAt: `2026-12-15T10:00:${String(index % 60).padStart(2, "0")}Z`,
    operationId: `op_${index}`,
    source: "user",
    parents: index ? [`evt_${index - 1}`] : [],
  }));
  const next = { ...base, records: [{ id: "row", cells: { status: "s501" } }], history: { events, deleted: [] } };
  const draft = {
    expectedRevision: 1,
    expectedContentHash: "hash",
    title: "Table",
    tags: [],
    contentMarkdown: serializeTableDocument(next),
    tableBase: { title: "Table", tags: [], contentMarkdown: serializeTableDocument(base) },
  };
  expect(await queuedTableMutation(draft, "session")).toBeNull();
});

test("materializeTableChanges falls back to paged snapshot reload when delta window expires", async () => {
  const original = {
    tableRecordChanges: api.tableRecordChanges,
    getMemo: api.getMemo,
    queryTableRecords: api.queryTableRecords,
  };
  const baseDoc = {
    schemaVersion: 2,
    fields: [{ id: "name", name: "Name", type: "text" }],
    views: [{ id: "grid", name: "Grid", match: "all", filters: [], sorts: [] }],
    records: [{ id: "r1", cells: { name: "old" } }],
  };
  const compactHeader = { ...baseDoc, records: [] };
  const serverDoc = {
    ...baseDoc,
    records: [
      { id: "r1", cells: { name: "updated" } },
      { id: "r2", cells: { name: "added" } },
    ],
  };
  try {
    let queryCalls = 0;
    api.tableRecordChanges = async () => {
      throw new ApiRequestError("Window expired", 409, "table_sync_window_expired");
    };
    api.getMemo = async (_id, options) => {
      if (!options?.compactTable) {
        throw new ApiRequestError("Upgrade required", 409, "table_upgrade_required");
      }
      return {
        memo: {
          id: "memo_1",
          notebookId: "nb_1",
          title: "Table",
          excerpt: "",
          tags: [],
          isPinned: false,
          isArchived: false,
          isDeleted: false,
          revision: 3,
          sharedTableRevision: 5500,
          createdAt: "2026-12-01T00:00:00.000Z",
          updatedAt: "2026-12-30T00:00:00.000Z",
          deletedAt: null,
          contentJson: { type: "doc", content: [] },
          contentMarkdown: serializeTableDocument(compactHeader),
          contentText: "",
          contentHash: "h_new",
          tableRecordCount: 2,
          tableTruncated: true,
          sourceMemoIds: [],
          mergeSourceCount: 0,
          mergedIntoMemoId: null,
        },
      };
    };
    api.queryTableRecords = async () => {
      queryCalls += 1;
      return {
        revision: 5500,
        schemaRevision: 1,
        header: baseDoc,
        sourceRowCount: 2,
        records: queryCalls === 1 ? [serverDoc.records[0]] : [serverDoc.records[1]],
        next: queryCalls === 1 ? "cur_2" : null,
      };
    };

    const hydrated = await materializeTableChanges([
      {
        entityType: "memo",
        entityId: "memo_1",
        operation: "upsert",
        cursor: 10,
        changedAt: "2026-12-30T00:00:00.000Z",
        tableRecords: true,
        memo: {
          id: "memo_1",
          notebookId: "nb_1",
          title: "Table",
          excerpt: "",
          tags: [],
          isPinned: false,
          isArchived: false,
          isDeleted: false,
          revision: 3,
          sharedTableRevision: 5500,
          createdAt: "2026-12-01T00:00:00.000Z",
          updatedAt: "2026-12-30T00:00:00.000Z",
          deletedAt: null,
          contentJson: { type: "doc", content: [] },
          contentMarkdown: serializeTableDocument(compactHeader),
          contentText: "",
          contentHash: "h_new",
          sourceMemoIds: [],
          mergeSourceCount: 0,
          mergedIntoMemoId: null,
        },
      },
    ], async () => ({
      id: "memo_1",
      notebookId: "nb_1",
      title: "Table",
      excerpt: "",
      tags: [],
      isPinned: false,
      isArchived: false,
      isDeleted: false,
      revision: 1,
      sharedTableRevision: 1,
      createdAt: "2026-12-01T00:00:00.000Z",
      updatedAt: "2026-12-01T00:00:00.000Z",
      deletedAt: null,
      contentJson: { type: "doc", content: [] },
      contentMarkdown: serializeTableDocument(baseDoc),
      contentText: "",
      contentHash: "h_old",
      sourceMemoIds: [],
      mergeSourceCount: 0,
      mergedIntoMemoId: null,
    }));

    expect(queryCalls).toBe(2);
    expect(parseTableDocument(hydrated[0].memo.contentMarkdown).records).toEqual(serverDoc.records);
  } finally {
    Object.assign(api, original);
  }
});

test("materializeTableChanges hydrates compact local header bases instead of failing incremental row counts", async () => {
  const original = {
    tableRecordChanges: api.tableRecordChanges,
    getMemo: api.getMemo,
    queryTableRecords: api.queryTableRecords,
  };
  const header = {
    schemaVersion: 2,
    fields: [{ id: "name", name: "Name", type: "text" }],
    views: [{ id: "grid", name: "Grid", match: "all", filters: [], sorts: [] }],
    records: [],
  };
  const makeRecords = (count, prefix = "v1") =>
    Array.from({ length: count }, (_, idx) => ({ id: `r_${idx}`, cells: { name: `${prefix}_${idx}` } }));
  const largeRecords = makeRecords(2001);
  const smallRecords = makeRecords(3);
  const makeMemo = (id, rev, doc, extra = {}) => ({
    id,
    notebookId: "nb_1",
    title: `Table ${id}`,
    excerpt: "",
    tags: [],
    isPinned: false,
    isArchived: false,
    isDeleted: false,
    revision: rev,
    sharedTableRevision: rev,
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2027-01-02T00:00:00.000Z",
    deletedAt: null,
    contentJson: { type: "doc", content: [] },
    contentMarkdown: serializeTableDocument(doc),
    contentText: "",
    contentHash: `h_${id}_${rev}`,
    sourceMemoIds: [],
    mergeSourceCount: 0,
    mergedIntoMemoId: null,
    ...extra,
  });

  try {
    let deltaCalls = 0;
    api.tableRecordChanges = async () => {
      deltaCalls += 1;
      return {
        header,
        recordCount: 2001,
        next: null,
        changes: [{ id: "r_0", cells: { name: "v2_0" }, position: 0, revision: 3, deleted: false }],
      };
    };
    api.getMemo = async (memoId, options) => {
      if (memoId === "large") {
        if (!options?.compactTable) {
          throw new ApiRequestError("Upgrade required", 409, "table_upgrade_required");
        }
        return { memo: makeMemo("large", 2, header, { tableRecordCount: 2001, tableTruncated: true }) };
      }
      return { memo: makeMemo("small", 2, { ...header, records: smallRecords }, { tableRecordCount: 3 }) };
    };
    api.queryTableRecords = async () => ({
      revision: 2,
      schemaRevision: 1,
      header,
      sourceRowCount: 2001,
      records: largeRecords,
      next: null,
    });

    const compactLarge = makeMemo("large", 1, header, { tableRecordCount: 2001, tableTruncated: true });
    const compactSmall = makeMemo("small", 1, header, { tableRecordCount: 3, tableTruncated: true });
    const localMap = new Map([
      ["large", compactLarge],
      ["small", compactSmall],
    ]);

    const hydrated = await materializeTableChanges(
      [
        {
          entityType: "memo",
          entityId: "large",
          operation: "upsert",
          cursor: 10,
          changedAt: "2027-01-02T00:00:00.000Z",
          tableRecords: true,
          memo: makeMemo("large", 2, header, { tableRecordCount: 2001, tableTruncated: true }),
        },
        {
          entityType: "memo",
          entityId: "small",
          operation: "upsert",
          cursor: 11,
          changedAt: "2027-01-02T00:00:00.000Z",
          tableRecords: true,
          memo: makeMemo("small", 2, header, { tableRecordCount: 3, tableTruncated: true }),
        },
      ],
      async (id) => localMap.get(id),
    );

    expect(deltaCalls).toBe(0);
    expect(parseTableDocument(hydrated[0].memo.contentMarkdown).records).toHaveLength(2001);
    expect(hydrated[0].memo.tableTruncated).toBe(false);
    expect(parseTableDocument(hydrated[1].memo.contentMarkdown).records).toHaveLength(3);

    localMap.set("large", hydrated[0].memo);
    const [incremental] = await materializeTableChanges(
      [
        {
          entityType: "memo",
          entityId: "large",
          operation: "upsert",
          cursor: 12,
          changedAt: "2027-01-02T00:01:00.000Z",
          tableRecords: true,
          memo: makeMemo("large", 3, header, { tableRecordCount: 2001, tableTruncated: true }),
        },
      ],
      async (id) => localMap.get(id),
    );

    expect(deltaCalls).toBe(1);
    expect(incremental.memo.tableTruncated).toBe(false);
    expect(parseTableDocument(incremental.memo.contentMarkdown).records[0]).toEqual({
      id: "r_0",
      cells: { name: "v2_0" },
    });
  } finally {
    Object.assign(api, original);
  }
});
