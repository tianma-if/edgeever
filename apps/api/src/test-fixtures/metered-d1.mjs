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

// The archive client runs in Bun. Send each database operation to the local
// Worker as one request so prepare/bind never use Miniflare's synchronous port.
export function fixtureDatabase(worker, binding) {
  const execute = async (method, statements) => {
    const response = await worker.dispatchFetch("http://fixture/" + binding, {
      method: "POST", body: JSON.stringify({method, statements}),
    });
    if (!response.ok) throw new Error(await response.text());
    return response.json();
  };
  const prepare = (query, values = []) => {
    const statement = {query, values};
    return {
      statement,
      bind: (...args) => prepare(query, args),
      all: () => execute("all", [statement]),
      run: () => execute("run", [statement]),
    };
  };
  return {prepare, batch: statements => execute("batch", statements.map(s => s.statement))};
}

export default {
  async fetch(request, env) {
    const db = env[new URL(request.url).pathname.slice(1)];
    const {method, statements} = await request.json();
    try {
      const prepared = statements.map(({query, values}) => {
        const sql = db.prepare(query);
        return values.length ? sql.bind(...values) : sql;
      });
      if (method === "batch") return Response.json(await db.batch(prepared));
      if (method === "run") return Response.json(await prepared[0].run());
      return Response.json(await prepared[0].all());
    } catch (error) {
      return new Response(error.message, {status: 500});
    }
  },
};
