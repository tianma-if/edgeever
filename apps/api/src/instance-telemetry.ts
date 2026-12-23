import {
  buildInstancePingPayload,
  computeTelemetryFingerprint,
  createAnonymousTelemetryId,
  isValidTelemetryId,
  sendTelemetryPing,
  shouldSendDailyTelemetry,
  utcTelemetryDay,
  type TelemetryRuntimeType,
} from "@edgeever/shared/telemetry";
import { isDemoModeEnabled } from "./demo-mode";
import { INSTANCE_APP_VERSION } from "./instance-build";
import type { DatabaseAdapter } from "./storage-contract";

interface InstanceTelemetryRow {
  instance_id: string;
  last_sent_day: string;
  last_fingerprint: string;
}

export interface InstanceTelemetryEnv {
  EDGE_EVER_RUNTIME?: string;
  EDGE_EVER_DEPLOYMENT_RUNTIME?: string;
  EDGE_EVER_CONTAINER_IMAGE?: string;
  EDGE_EVER_DEMO_MODE?: string;
  EDGE_EVER_LOCAL_DEMO_SEED?: string;
  EDGE_EVER_APP_VERSION?: string;
  storage?: {
    db: DatabaseAdapter;
  };
}

// Per-DB-instance in-isolate memoization so 5-minute Worker crons do 0 DB reads after today's ping.
const lastReportedDayByDb = new WeakMap<object, string>();

export const resolveInstanceRuntime = (env: {
  EDGE_EVER_RUNTIME?: string;
  EDGE_EVER_DEPLOYMENT_RUNTIME?: string;
  EDGE_EVER_CONTAINER_IMAGE?: string;
}): TelemetryRuntimeType => {
  const explicit = (env.EDGE_EVER_DEPLOYMENT_RUNTIME ?? "").trim().toLowerCase();
  if (explicit === "docker") return "docker";
  if (explicit === "cloudflare" || explicit === "cloudflare-workers") return "cloudflare";
  if (explicit === "kubernetes" || explicit === "k8s") return "kubernetes";
  if (explicit === "node") return "node";
  if (explicit === "bun") return "bun";
  if (explicit === "binary") return "binary";

  const raw = (env.EDGE_EVER_RUNTIME ?? "").trim().toLowerCase();
  if (raw === "self-hosted-bun") {
    return env.EDGE_EVER_CONTAINER_IMAGE?.trim() ? "docker" : "bun";
  }
  if (raw === "docker") return "docker";
  if (raw === "kubernetes" || raw === "k8s") return "kubernetes";
  if (raw === "node") return "node";
  if (raw === "bun") return "bun";
  if (raw === "binary") return "binary";
  return "cloudflare";
};

const ensureStateTable = async (db: DatabaseAdapter) => {
  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS instance_telemetry_state (
         id INTEGER PRIMARY KEY CHECK (id = 1),
         instance_id TEXT NOT NULL,
         last_sent_day TEXT NOT NULL DEFAULT '',
         last_fingerprint TEXT NOT NULL DEFAULT ''
       )`,
    )
    .run();
};

const queryUserCounts = async (
  db: DatabaseAdapter,
  now: Date,
): Promise<{ activeUsers30d: number; totalUsers: number }> => {
  const cutoffIso = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString();
  let totalUsers = 0;
  let activeFromSessions = 0;
  let activeFromLogins = 0;

  try {
    const row = await db
      .prepare("SELECT COUNT(*) AS count FROM users WHERE is_disabled = 0")
      .first<{ count: number }>();
    totalUsers = Number(row?.count ?? 0);
  } catch {
    totalUsers = 0;
  }

  try {
    const row = await db
      .prepare(
        `SELECT COUNT(DISTINCT user_id) AS count
         FROM sessions
         WHERE revoked_at IS NULL
           AND COALESCE(last_seen_at, created_at) >= ?`,
      )
      .bind(cutoffIso)
      .first<{ count: number }>();
    activeFromSessions = Number(row?.count ?? 0);
  } catch {
    activeFromSessions = 0;
  }

  try {
    const row = await db
      .prepare(
        `SELECT COUNT(*) AS count
         FROM users
         WHERE is_disabled = 0
           AND last_login_at IS NOT NULL
           AND last_login_at >= ?`,
      )
      .bind(cutoffIso)
      .first<{ count: number }>();
    activeFromLogins = Number(row?.count ?? 0);
  } catch {
    activeFromLogins = 0;
  }

  const activeUsers30d = Math.max(activeFromSessions, activeFromLogins);
  return {
    activeUsers30d,
    totalUsers: Math.max(totalUsers, activeUsers30d),
  };
};

export async function reportSelfHostedInstanceTelemetry(
  env: InstanceTelemetryEnv,
  options?: {
    serverVersion?: string;
    runtimeOverride?: TelemetryRuntimeType;
    fetchImpl?: typeof fetch;
    endpoint?: string;
    now?: Date;
  },
): Promise<boolean> {
  if (isDemoModeEnabled(env.EDGE_EVER_DEMO_MODE) || env.EDGE_EVER_LOCAL_DEMO_SEED === "true") {
    return false;
  }

  const db = env.storage?.db;
  if (!db) return false;

  const now = options?.now ?? new Date();
  const today = utcTelemetryDay(now);

  if (!options?.fetchImpl && lastReportedDayByDb.get(db) === today) {
    return false;
  }

  try {
    await ensureStateTable(db);
    let state = await db
      .prepare(
        "SELECT instance_id, last_sent_day, last_fingerprint FROM instance_telemetry_state WHERE id = 1",
      )
      .first<InstanceTelemetryRow>();

    let instanceId = isValidTelemetryId(state?.instance_id) ? state!.instance_id : "";
    if (!instanceId) {
      instanceId = createAnonymousTelemetryId("srv");
      await db
        .prepare(
          `INSERT INTO instance_telemetry_state (id, instance_id, last_sent_day, last_fingerprint)
           VALUES (1, ?, '', '')
           ON CONFLICT(id) DO UPDATE SET instance_id = excluded.instance_id`,
        )
        .bind(instanceId)
        .run();
      state = { instance_id: instanceId, last_sent_day: "", last_fingerprint: "" };
    }

    const counts = await queryUserCounts(db, now);
    const serverVersion =
      options?.serverVersion ||
      env.EDGE_EVER_APP_VERSION?.trim() ||
      INSTANCE_APP_VERSION;
    const payload = buildInstancePingPayload({
      instanceId,
      runtime: options?.runtimeOverride ?? resolveInstanceRuntime(env),
      serverVersion,
      activeUsers30d: counts.activeUsers30d,
      totalUsers: counts.totalUsers,
    });

    const fingerprint = computeTelemetryFingerprint(payload);
    if (
      !shouldSendDailyTelemetry(
        {
          lastSentDay: state?.last_sent_day ?? "",
          lastFingerprint: state?.last_fingerprint ?? "",
        },
        fingerprint,
        today,
      )
    ) {
      lastReportedDayByDb.set(db, today);
      return false;
    }

    const ok = await sendTelemetryPing(payload, {
      endpoint: options?.endpoint,
      fetchImpl: options?.fetchImpl,
    });
    if (ok) {
      await db
        .prepare(
          `UPDATE instance_telemetry_state
           SET last_sent_day = ?, last_fingerprint = ?
           WHERE id = 1`,
        )
        .bind(today, fingerprint)
        .run();
      lastReportedDayByDb.set(db, today);
    }
    return ok;
  } catch {
    return false;
  }
}
