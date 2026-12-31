import { useEffect, useMemo, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { runConnectorBindingNow } from "@/lib/connector-runner";
import { guardedPollInterval } from "@/lib/poll-guard";

export const useDesktopConnectorScheduler = ({
  enabled,
  deviceId,
}: {
  enabled: boolean;
  deviceId: string | null;
}) => {
  const queryClient = useQueryClient();
  const runningBindingIdsRef = useRef<Set<string>>(new Set());

  const providersQuery = useQuery({
    queryKey: ["connector-providers"],
    queryFn: () => api.listConnectorProviders(),
    enabled: enabled && Boolean(deviceId),
    staleTime: 5 * 60 * 1_000,
    retry: false,
  });

  const connectorsQuery = useQuery({
    queryKey: ["connectors"],
    queryFn: () => api.listConnectors(),
    enabled: enabled && Boolean(deviceId),
    staleTime: 60 * 1_000,
    refetchInterval: (query) => guardedPollInterval(5 * 60 * 1_000, query.state.error),
    retry: false,
  });

  const runnableSchedules = useMemo(() => {
    if (!deviceId || !connectorsQuery.data?.connectors) return [];
    const items: Array<{
      id: string;
      connectorId: string;
      bindingId: string;
      cronExpression: string;
      timezone: string;
      missedRunPolicy: "run-once" | "skip";
      isEnabled: boolean;
      createdAt: string;
      updatedAt: string;
      lastRun?: { scheduledFor: string | null } | null;
    }> = [];

    for (const connector of connectorsQuery.data.connectors) {
      if (!connector.isEnabled) continue;
      for (const binding of connector.bindings) {
        if (!binding.isEnabled || !binding.scheduleCron) continue;
        // Run schedules bound to this desktop device, plus unbound schedules (e.g. created via MCP or Web).
        // Server-side atomic claim (UNIQUE(binding_id, scheduled_for)) prevents duplicate runs across devices.
        if (binding.executorDeviceId && binding.executorDeviceId !== deviceId) continue;
        items.push({
          id: binding.id,
          connectorId: connector.id,
          bindingId: binding.id,
          cronExpression: binding.scheduleCron,
          timezone: binding.scheduleTimezone || "UTC",
          missedRunPolicy: binding.missedRunPolicy,
          isEnabled: true,
          createdAt: binding.createdAt,
          updatedAt: binding.updatedAt,
          lastRun: binding.lastRun ? { scheduledFor: binding.lastRun.scheduledFor } : null,
        });
      }
    }
    return items;
  }, [connectorsQuery.data?.connectors, deviceId]);

  useEffect(() => {
    const bridge = window.edgeeverDesktop;
    if (!enabled || !bridge?.isAvailable || !bridge.syncConnectorSchedules || !deviceId) return;
    void bridge.syncConnectorSchedules(runnableSchedules).catch(() => {});
  }, [deviceId, enabled, runnableSchedules]);

  useEffect(() => () => {
    void window.edgeeverDesktop?.syncConnectorSchedules?.([]).catch(() => {});
  }, []);

  useEffect(() => {
    const bridge = window.edgeeverDesktop;
    if (!enabled || !bridge?.isAvailable || !bridge.onConnectorScheduleRun || !deviceId) return;

    return bridge.onConnectorScheduleRun(async ({ task, scheduledFor }) => {
      if (!task?.bindingId || !task.connectorId || runningBindingIdsRef.current.has(task.bindingId)) return;
      const latestConnectors = queryClient.getQueryData<{ connectors: import("@edgeever/shared").ConnectorRecordSummary[] }>(["connectors"])
        ?? connectorsQuery.data;
      const connector = latestConnectors?.connectors.find((item) => item.id === task.connectorId);
      const binding = connector?.bindings.find((item) => item.id === task.bindingId);
      const manifest = providersQuery.data?.providers.find((item) => item.id === connector?.providerId);
      if (!connector || !binding || !manifest) return;

      runningBindingIdsRef.current.add(binding.id);
      let runId: string | null = null;
      try {
        const claimed = await api.claimConnectorBindingRun(connector.id, binding.id, {
          scheduledFor,
          executorDeviceId: deviceId,
        });
        runId = claimed.run.id;
        const result = await runConnectorBindingNow(connector, binding, manifest, {
          deviceId,
          triggerType: "scheduled",
          runId,
        });
        if (
          result.createdMemoIds.length > 0
          || result.updatedMemoIds.length > 0
          || result.pushedMemoIds.length > 0
          || result.conflictedMemoIds.length > 0
        ) {
          void Promise.all([
            queryClient.invalidateQueries({ queryKey: ["memos"] }),
            queryClient.invalidateQueries({ queryKey: ["notebooks"] }),
            queryClient.invalidateQueries({ queryKey: ["memo-connector-links"] }),
          ]);
        }
      } catch (error) {
        if (runId) {
          await api.finishConnectorBindingRun(connector.id, binding.id, runId, {
            status: "failed",
            executorDeviceId: deviceId,
            errorMessage: error instanceof Error ? error.message : String(error),
          }).catch(() => {});
        }
      } finally {
        runningBindingIdsRef.current.delete(binding.id);
        void queryClient.invalidateQueries({ queryKey: ["connectors"] });
      }
    });
  }, [connectorsQuery.data, deviceId, enabled, providersQuery.data?.providers, queryClient]);
};
