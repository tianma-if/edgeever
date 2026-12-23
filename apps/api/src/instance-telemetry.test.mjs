import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { createSelfHostedStorageAdapter } from "./self-hosted-storage-adapter.ts";
import { reportSelfHostedInstanceTelemetry } from "./instance-telemetry.ts";

describe("self-hosted instance telemetry", () => {
  test("persists instance_id, reports aggregate counts once per UTC day, and skips demo mode", async () => {
    const sqlite = new Database(":memory:");
    try {
      sqlite.exec(`
        CREATE TABLE users (
          id TEXT PRIMARY KEY,
          is_disabled INTEGER NOT NULL DEFAULT 0,
          last_login_at TEXT
        );
        CREATE TABLE sessions (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          revoked_at TEXT,
          created_at TEXT NOT NULL,
          last_seen_at TEXT
        );
        INSERT INTO users (id, is_disabled, last_login_at) VALUES
          ('u1', 0, '2026-12-20T00:00:00.000Z'),
          ('u2', 0, '2026-10-01T00:00:00.000Z'),
          ('u3', 1, '2026-12-22T00:00:00.000Z');
        INSERT INTO sessions (id, user_id, revoked_at, created_at, last_seen_at) VALUES
          ('s1', 'u1', NULL, '2026-12-01T00:00:00.000Z', '2026-12-22T12:00:00.000Z');
      `);

      const storage = createSelfHostedStorageAdapter(sqlite, { resourcesDir: "/tmp" });
      const sent = [];
      const fetchImpl = async (_url, init) => {
        sent.push(JSON.parse(String(init?.body ?? "{}")));
        return new Response(JSON.stringify({ ok: true }), { status: 202 });
      };

      const env = {
        EDGE_EVER_RUNTIME: "self-hosted-bun",
        EDGE_EVER_CONTAINER_IMAGE: "ghcr.io/tianma-if/edgeever:latest",
        storage,
      };

      const ok = await reportSelfHostedInstanceTelemetry(env, {
        serverVersion: "2.73.0",
        fetchImpl,
        now: new Date("2026-12-23T08:00:00Z"),
      });
      expect(ok).toBe(true);
      expect(sent).toHaveLength(1);
      expect(sent[0]).toMatchObject({
        kind: "instance",
        app_id: "edgeever",
        runtime: "docker",
        server_version: "2.73.0",
        active_users_30d: 1,
        total_users: 2,
      });

      // Same day, unchanged counts -> deduped
      const dup = await reportSelfHostedInstanceTelemetry(env, {
        serverVersion: "2.73.0",
        fetchImpl,
        now: new Date("2026-12-23T16:00:00Z"),
      });
      expect(dup).toBe(false);
      expect(sent).toHaveLength(1);

      // Demo mode is skipped
      const demo = await reportSelfHostedInstanceTelemetry(
        { ...env, EDGE_EVER_DEMO_MODE: "true" },
        { serverVersion: "2.73.0", fetchImpl, now: new Date("2026-12-24T08:00:00Z") },
      );
      expect(demo).toBe(false);
      expect(sent).toHaveLength(1);
    } finally {
      sqlite.close();
    }
  });
});
