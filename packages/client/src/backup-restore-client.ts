import type {
  BackupTableRestoreSnapshot,
  BackupTableRestoreStart,
  BackupTableRow,
  JsonBackupAiPrompt,
  JsonBackupMemo,
  JsonBackupNotebook,
  JsonBackupResourceFolder,
} from "@edgeever/shared/backup";
import type { EdgeEverClientOptions } from "./index";
import { ApiRequestError, createRequestTransport } from "./request-transport";
import { createResourceTransfer } from "./resource-transfer";

export const createBackupRestoreEndpoints = (
  transport: ReturnType<typeof createRequestTransport>,
  resources = createResourceTransfer(transport),
) => {
  const { request } = transport;
  const tableRestoreAction = (id: string, action: Record<string, unknown>) =>
    request<{ ok: true }>(`/api/v1/restores/json/tables/${encodeURIComponent(id)}`, {
      method: "POST",
      body: JSON.stringify(action),
    });

  return {
    jsonTableRestore: {
      async check() {
        const { active } = await request<{ active: boolean }>("/api/v1/restores/json/tables").catch((error) => {
          if (error instanceof ApiRequestError && error.status === 404) {
            throw new ApiRequestError(
              "Update the destination server to restore a chunked backup.",
              409,
              "backup_server_upgrade_required",
            );
          }
          throw error;
        });
        if (!active) {
          throw new ApiRequestError(
            "Activate shared table storage before restoring this backup.",
            409,
            "backup_table_storage_inactive",
          );
        }
      },
      start: ({ restoreId, ...input }: BackupTableRestoreStart) =>
        tableRestoreAction(restoreId, { action: "start", ...input }),
      snapshot: (id: string, input: BackupTableRestoreSnapshot) =>
        tableRestoreAction(id, { action: "snapshot", ...input }),
      propertyHistory: (id: string, ordinal: number, history: import("@edgeever/shared").TableHistory) =>
        tableRestoreAction(id, { action: "propertyHistory", ordinal, history }),
      rows: (id: string, ordinal: number, rows: BackupTableRow[]) =>
        tableRestoreAction(id, { action: "rows", ordinal, rows }),
      publish: (id: string) => tableRestoreAction(id, { action: "publish" }),
      cancel: (id: string) => tableRestoreAction(id, { action: "cancel" }),
    },

    restoreJsonNotebooks: (notebooks: JsonBackupNotebook[]) =>
      request<{ ok: true }>("/api/v1/restores/json/notebooks", {
        method: "POST",
        body: JSON.stringify({ notebooks }),
      }),

    restoreJsonResourceFolders: (folders: JsonBackupResourceFolder[]) =>
      request<{ ok: true }>("/api/v1/restores/json/resource-folders", {
        method: "POST",
        body: JSON.stringify({ folders }),
      }),

    restoreJsonMemos: (memos: JsonBackupMemo[]) =>
      request<{ ok: true }>("/api/v1/restores/json/memos", {
        method: "POST",
        body: JSON.stringify({ memos }),
      }),

    restoreJsonAiPrompts: (prompts: JsonBackupAiPrompt[]) =>
      request<{ ok: true }>("/api/v1/restores/json/ai-prompts", {
        method: "POST",
        body: JSON.stringify({ prompts }),
      }),

    createJsonResourceRestoreSink: resources.createJsonResourceRestoreSink,
    restoreJsonResource: resources.restoreJsonResource,
  };
};

export const createBackupRestoreClient = (options: EdgeEverClientOptions = {}) => {
  const transport = createRequestTransport(options);
  return createBackupRestoreEndpoints(transport);
};
