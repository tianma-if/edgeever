import {
  createAnonymousTelemetryId,
  isValidTelemetryId,
  normalizeTelemetryAppVersion,
  type TelemetryRuntimeType,
} from "@edgeever/shared/telemetry";
import { isDemoModeEnabled } from "./demo-mode";
import { INSTANCE_APP_VERSION } from "./instance-build";
import type { DatabaseAdapter } from "./storage-contract";

interface InstanceTelemetryRow {
  instance_id: string;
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

export interface HealthTelemetryDescriptor {
  deploymentRuntime: TelemetryRuntimeType;
  serverVersion: string;
  telemetryInstanceId?: string;
}

// Per-DB-instance memory cache so /api/health never hits the DB repeatedly.
// Self-hosted servers make ZERO outbound telemetry requests; clients relay
// this anonymous descriptor when online.
const cachedInstanceIdByDb = new WeakMap<object, string>();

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

export const getOrCreateAnonymousInstanceId = async (
  db: DatabaseAdapter,
): Promise<string | null> => {
  const cached = cachedInstanceIdByDb.get(db);
  if (cached) return cached;

  try {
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

    const row = await db
      .prepare("SELECT instance_id FROM instance_telemetry_state WHERE id = 1")
      .first<InstanceTelemetryRow>();

    let instanceId = isValidTelemetryId(row?.instance_id) ? row!.instance_id : "";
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
    }

    cachedInstanceIdByDb.set(db, instanceId);
    return instanceId;
  } catch {
    return null;
  }
};

export const getHealthTelemetryDescriptor = async (
  env: InstanceTelemetryEnv,
): Promise<HealthTelemetryDescriptor> => {
  const deploymentRuntime = resolveInstanceRuntime(env);
  const serverVersion = normalizeTelemetryAppVersion(
    env.EDGE_EVER_APP_VERSION?.trim() || INSTANCE_APP_VERSION,
  );

  if (isDemoModeEnabled(env.EDGE_EVER_DEMO_MODE) || env.EDGE_EVER_LOCAL_DEMO_SEED === "true") {
    return { deploymentRuntime, serverVersion };
  }

  const db = env.storage?.db;
  const telemetryInstanceId = db ? await getOrCreateAnonymousInstanceId(db) : null;
  return {
    deploymentRuntime,
    serverVersion,
    ...(telemetryInstanceId ? { telemetryInstanceId } : {}),
  };
};
