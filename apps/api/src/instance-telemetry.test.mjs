import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { createSelfHostedStorageAdapter } from "./self-hosted-storage-adapter.ts";
import { getHealthTelemetryDescriptor, resolveInstanceRuntime } from "./instance-telemetry.ts";

describe("self-hosted zero-outbound health telemetry descriptor", () => {
  test("persists a stable anonymous instanceId locally, caches in memory, and omits it in demo mode", async () => {
    const sqlite = new Database(":memory:");
    try {
      const storage = createSelfHostedStorageAdapter(sqlite, { resourcesDir: "/tmp" });
      const env = {
        EDGE_EVER_RUNTIME: "self-hosted-bun",
        EDGE_EVER_DEPLOYMENT_RUNTIME: "docker",
        EDGE_EVER_APP_VERSION: "2.73.0",
        storage,
      };

      const first = await getHealthTelemetryDescriptor(env);
      expect(first.deploymentRuntime).toBe("docker");
      expect(first.serverVersion).toBe("2.73.0");
      expect(first.telemetryInstanceId).toMatch(/^srv_[a-z0-9]+$/i);

      // Second call returns the exact same persisted/cached anonymous ID.
      const second = await getHealthTelemetryDescriptor(env);
      expect(second.telemetryInstanceId).toBe(first.telemetryInstanceId);

      // Demo mode omits telemetryInstanceId so clients never relay demo instances.
      const demo = await getHealthTelemetryDescriptor({
        ...env,
        EDGE_EVER_DEMO_MODE: "true",
      });
      expect(demo.telemetryInstanceId).toBeUndefined();

      expect(resolveInstanceRuntime({})).toBe("cloudflare");
      expect(resolveInstanceRuntime({ EDGE_EVER_RUNTIME: "self-hosted-bun" })).toBe("bun");
      expect(resolveInstanceRuntime({ EDGE_EVER_DEPLOYMENT_RUNTIME: "docker" })).toBe("docker");
    } finally {
      sqlite.close();
    }
  });
});
