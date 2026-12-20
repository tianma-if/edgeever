import type {
  PluginPublicFetchRequest,
  PluginPublicFetchResponse,
  WorkspaceExtensionUpsertInput,
} from "@edgeever/shared";
import type {
  ListScheduledTasksResponse,
  ListWorkspaceExtensionsResponse,
  ScheduledTaskResponse,
  ScheduledTaskRunHistoryResponse,
  ScheduledTaskRunResponse,
  ScheduledTaskRunsResponse,
  WorkspaceExtensionResponse,
} from "./client-types";
import type { createRequestTransport } from "./request-transport";

export const createPluginAndTaskEndpoints = (transport: ReturnType<typeof createRequestTransport>) => {
  const { send, request, throwRequestError } = transport;

  const requestPluginPublic = async (input: PluginPublicFetchRequest, signal?: AbortSignal): Promise<PluginPublicFetchResponse> => {
    const { context, response } = await send("/api/v1/plugins/network/fetch", {
      method: "POST",
      body: JSON.stringify(input),
      signal,
    });
    const upstreamStatus = response.headers.get("x-edgeever-upstream-status");
    if (!response.ok || !upstreamStatus) await throwRequestError(context, response, "Public network request failed");
    const status = Number(upstreamStatus);
    if (!Number.isInteger(status) || status < 100 || status > 599) throw new Error("Invalid public network response status");
    const headers: Record<string, string> = {};
    for (const [key, value] of response.headers) {
      const prefix = "x-edgeever-upstream-header-";
      if (key.startsWith(prefix)) headers[key.slice(prefix.length)] = value;
    }
    return {
      url: input.url,
      status,
      statusText: decodeURIComponent(response.headers.get("x-edgeever-upstream-status-text") ?? ""),
      headers,
      body: await response.arrayBuffer(),
    };
  };

  const requestArrayBuffer = async (path: string) => {
    const { context, response } = await send(path, undefined, { setJsonContentType: false });
    if (!response.ok) await throwRequestError(context, response, "Binary download failed");
    return response.arrayBuffer();
  };

  const endpoints = {
    listScheduledTasks: (executorDeviceId?: string) => {
      const search = new URLSearchParams();
      if (executorDeviceId) search.set("executorDeviceId", executorDeviceId);
      const suffix = search.size > 0 ? `?${search.toString()}` : "";
      return request<ListScheduledTasksResponse>(`/api/v1/scheduled-tasks${suffix}`);
    },

    listWorkspaceExtensions: () => request<ListWorkspaceExtensionsResponse>("/api/v1/workspace-extensions"),

    upsertWorkspaceExtension: (extensionId: string, payload: WorkspaceExtensionUpsertInput) =>
      request<WorkspaceExtensionResponse>(
        `/api/v1/workspace-extensions/${encodeURIComponent(extensionId)}`,
        { method: "PUT", body: JSON.stringify(payload) },
      ),

    deleteWorkspaceExtension: (extensionId: string) =>
      request<WorkspaceExtensionResponse>(
        `/api/v1/workspace-extensions/${encodeURIComponent(extensionId)}`,
        { method: "DELETE" },
      ),

    listScheduledTaskRunHistory: (offset = 0, limit = 50) => {
      const search = new URLSearchParams({ offset: String(offset), limit: String(limit) });
      return request<ScheduledTaskRunHistoryResponse>(`/api/v1/scheduled-task-runs?${search.toString()}`);
    },

    listPluginScheduledTasks: (pluginId: string) => request<ListScheduledTasksResponse>(
      `/api/v1/scheduled-tasks/plugin/${encodeURIComponent(pluginId)}`,
    ),

    upsertPluginScheduledTask: (payload: {
      pluginId: string;
      scheduleKey: string;
      name: string;
      commandId: string;
      cronExpression: string;
      timezone: string;
      executorDeviceId: string;
      missedRunPolicy?: "run-once" | "skip";
      isEnabled?: boolean;
    }) => request<ScheduledTaskResponse>("/api/v1/scheduled-tasks/plugin-upsert", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

    deletePluginScheduledTask: (pluginId: string, scheduleKey: string) => request<{ ok: true }>(
      `/api/v1/scheduled-tasks/plugin/${encodeURIComponent(pluginId)}/${encodeURIComponent(scheduleKey)}`,
      { method: "DELETE" },
    ),

    createScheduledTask: (payload: {
      name: string;
      taskType: "plugin-command";
      taskPayload: { pluginId: string; commandId: string };
      cronExpression: string;
      timezone: string;
      executorDeviceId: string;
      missedRunPolicy?: "run-once" | "skip";
      isEnabled?: boolean;
    }) => request<ScheduledTaskResponse>("/api/v1/scheduled-tasks", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

    updateScheduledTask: (taskId: string, payload: {
      name?: string;
      taskPayload?: { pluginId: string; commandId: string };
      cronExpression?: string;
      timezone?: string;
      executorDeviceId?: string;
      missedRunPolicy?: "run-once" | "skip";
      isEnabled?: boolean;
    }) => request<ScheduledTaskResponse>(`/api/v1/scheduled-tasks/${encodeURIComponent(taskId)}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),

    deleteScheduledTask: (taskId: string) => request<{ ok: true }>(
      `/api/v1/scheduled-tasks/${encodeURIComponent(taskId)}`,
      { method: "DELETE" },
    ),

    listScheduledTaskRuns: (taskId: string, offset = 0, limit = 50) => {
      const search = new URLSearchParams({ offset: String(offset), limit: String(limit) });
      return request<ScheduledTaskRunsResponse>(
        `/api/v1/scheduled-tasks/${encodeURIComponent(taskId)}/runs?${search.toString()}`,
      );
    },

    claimScheduledTaskRun: (taskId: string, payload: {
      scheduledFor: string;
      executorDeviceId: string;
    }) => request<ScheduledTaskRunResponse>(
      `/api/v1/scheduled-tasks/${encodeURIComponent(taskId)}/runs/claim`,
      { method: "POST", body: JSON.stringify(payload) },
    ),

    finishScheduledTaskRun: (taskId: string, runId: string, payload: {
      executorDeviceId: string;
      status: "succeeded" | "failed";
      errorMessage?: string | null;
    }) => request<ScheduledTaskRunResponse>(
      `/api/v1/scheduled-tasks/${encodeURIComponent(taskId)}/runs/${encodeURIComponent(runId)}/finish`,
      { method: "POST", body: JSON.stringify(payload) },
    ),

    downloadGithubPluginAsset: (
      owner: string,
      repository: string,
      releaseTag: string,
      assetName: "manifest.json" | "main.js" | "styles.css",
    ) => requestArrayBuffer(
      `/api/v1/plugins/github/${encodeURIComponent(owner)}/${encodeURIComponent(repository)}/releases/${encodeURIComponent(releaseTag)}/assets/${encodeURIComponent(assetName)}`,
    ),

    downloadGithubPluginAssetById: (
      owner: string,
      repository: string,
      assetId: string,
      assetName: "manifest.json" | "main.js" | "styles.css",
    ) => requestArrayBuffer(
      `/api/v1/plugins/github/${encodeURIComponent(owner)}/${encodeURIComponent(repository)}/assets/${encodeURIComponent(assetId)}/${encodeURIComponent(assetName)}`,
    ),

    getGithubPluginRepositoryManifest: async (owner: string, repository: string) => {
      const path = `/api/v1/plugins/github/${encodeURIComponent(owner)}/${encodeURIComponent(repository)}/manifest`;
      const { context, response } = await send(path, undefined, { setJsonContentType: false });
      if (!response.ok) await throwRequestError(context, response, "GitHub plugin manifest request failed");
      return response.text();
    },

    getGithubPluginLatestManifest: async (owner: string, repository: string) => {
      const path = `/api/v1/plugins/github/${encodeURIComponent(owner)}/${encodeURIComponent(repository)}/latest-manifest`;
      const { context, response } = await send(path, undefined, { setJsonContentType: false });
      if (!response.ok) await throwRequestError(context, response, "GitHub plugin latest-release manifest request failed");
      return response.text();
    },

    getCommunityPluginRegistry: async () => {
      const { context, response } = await send("/api/v1/plugins/community-registry", undefined, { setJsonContentType: false });
      if (response.status === 404) return null;
      if (!response.ok) await throwRequestError(context, response, "Community registry request failed");
      return {
        bytes: await response.arrayBuffer(),
        signatureBase64: response.headers.get("x-edgeever-community-registry-signature") ?? "",
      };
    },

    getCommunityPluginStats: async () => {
      const { context, response } = await send("/api/v1/plugins/community-stats", undefined, { setJsonContentType: false });
      if (response.status === 404) return null;
      if (!response.ok) await throwRequestError(context, response, "Community plugin stats request failed");
      return response.json() as Promise<unknown>;
    },

    getGithubPluginSubmissionMetadata: async (owner: string, repository: string, releaseTag: string) => {
      const path = `/api/v1/plugins/github/${encodeURIComponent(owner)}/${encodeURIComponent(repository)}/releases/tags/${encodeURIComponent(releaseTag)}/submission-metadata`;
      const { context, response } = await send(path, undefined, { setJsonContentType: false });
      if (response.status === 404) return null;
      if (!response.ok) await throwRequestError(context, response, "GitHub plugin submission metadata request failed");
      return response.json() as Promise<{
        licenseSpdx: string | null;
        sourceRevision: string | null;
      }>;
    },

    getGithubPluginRelease: async (owner: string, repository: string, releaseTag: string) => {
      const path = `/api/v1/plugins/github/${encodeURIComponent(owner)}/${encodeURIComponent(repository)}/releases/tags/${encodeURIComponent(releaseTag)}`;
      const { context, response } = await send(path, undefined, { setJsonContentType: false });
      if (response.status === 404) return null;
      if (!response.ok) await throwRequestError(context, response, "GitHub plugin release request failed");
      return response.json() as Promise<{
        tag_name: string;
        draft: boolean;
        assets: Array<{
          id: number;
          name: string;
          size: number;
          url: string;
          browser_download_url: string;
          digest?: string;
        }>;
      }>;
    },
  };

  return { requestPluginPublic, endpoints };
};
