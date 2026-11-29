import { runOnlineTableMigration, D1_MIGRATION_DAILY_ALLOWANCE } from "../table-storage-migration";
import { SharedTableStore } from "../shared-table-store";

export const meterD1 = (database) => {
  const samples = [];
  const capture = (result) => {
    samples.push(result.meta);
    return result;
  };
  const wrap = (raw) => ({
    raw,
    bind: (...values) => wrap(raw.bind(...values)),
    all: async () => capture(await raw.all()),
    run: async () => capture(await raw.run()),
    first: async (column) => {
      const row = capture(await raw.all()).results[0] ?? null;
      return column === undefined ? row : row?.[column] ?? null;
    },
  });
  return {
    db: {
      prepare: (sql) => wrap(database.prepare(sql)),
      batch: async (statements) => (await database.batch(statements.map(({ raw }) => raw))).map(capture),
    },
    report: () => ({
      readRows: samples.reduce((sum, meta) => sum + meta.rows_read, 0),
      writeRows: samples.reduce((sum, meta) => sum + meta.rows_written, 0),
      maxBytes: Math.max(0, ...samples.map((meta) => meta.size_after)),
    }),
    reset: () => samples.splice(0),
  };
};

// Use the native Worker binding for every prepare/bind/batch. On Linux ARM
// the synchronous Miniflare host proxy can wake before its reply is on the port.
export default {
  async fetch(request, env) {
    const small = new URL(request.url).pathname === "/small";
    const raw = small ? env.SMALL : env.LARGE;
    const size = small ? 100 : 400;
    const apply = statements => raw.batch(statements.map(statement => raw.prepare(statement)));
    for (const statements of env.BEFORE) await apply(statements);
    await raw.batch([
      raw.prepare(`WITH RECURSIVE ids(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM ids WHERE i<?)
        INSERT INTO memos(id,workspace_id,notebook_id,title) SELECT printf('note_%06d',i),'ws_default','nb_inbox','Plain' FROM ids`).bind(size),
      raw.prepare("INSERT INTO memo_contents(memo_id,content_json,content_markdown,content_hash) SELECT id,'{}','plain','fixture-hash' FROM memos WHERE id LIKE 'note_%'"),
      raw.prepare("INSERT INTO memos(id,workspace_id,notebook_id,title) VALUES('z-missed','ws_default','nb_inbox','Fixture')"),
      raw.prepare("INSERT INTO memo_contents(memo_id,content_json,content_markdown,content_hash) VALUES('z-missed','{}',?,'table-fixture')").bind(env.MARKDOWN),
      raw.prepare("INSERT INTO ee_table_activation VALUES(1,'original',0,0)"),
    ]);
    for (const statements of env.AFTER) await apply(statements);
    const {db, report, reset} = meterD1(raw);
    const tick = () => runOnlineTableMigration(db, 4, D1_MIGRATION_DAILY_ALLOWANCE);
    let state = await tick();
    for (let i = 0; state.backfillPending && i < 20; i++) state = await tick();
    const backfill = report();
    const revision = await raw.prepare("SELECT shared_table_revision FROM memo_contents_for_read WHERE memo_id='z-missed'").first("shared_table_revision");
    const document = await new SharedTableStore(raw).snapshot("ws_default", "z-missed");
    reset();
    await tick();
    await tick();
    return Response.json({ state, revision, records: document.records, backfill, idle: report() });
  },
};
