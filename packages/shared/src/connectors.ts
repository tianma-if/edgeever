import { z } from "zod";
import type {
  ConnectorBrowseItem,
  ConnectorCategory,
  ConnectorDocument,
  ConnectorManifest,
  ConnectorRuntime,
} from "@edgeever/connectors";

export type ConnectorStatus = "idle" | "connected" | "error";
export type ConnectorBindingDirection = "pull" | "push";
export type ConnectorRunTriggerType = "manual" | "scheduled" | "push";
export type ConnectorRunStatus = "running" | "succeeded" | "failed";
export type ConnectorMissedRunPolicy = "run-once" | "skip";

export interface ConnectorRunSummary {
  id: string;
  connectorId: string;
  bindingId: string | null;
  triggerType: ConnectorRunTriggerType;
  scheduledFor: string | null;
  executorDeviceId: string | null;
  status: ConnectorRunStatus;
  itemsFetched: number;
  itemsCreated: number;
  itemsUpdated: number;
  itemsSkipped: number;
  errorMessage: string | null;
  startedAt: string;
  finishedAt: string | null;
}

export interface ConnectorBindingSummary {
  id: string;
  connectorId: string;
  name: string;
  direction: ConnectorBindingDirection;
  notebookId: string;
  config: Record<string, unknown>;
  defaultTags: string[];
  syncCursor: string | null;
  scheduleCron: string | null;
  scheduleTimezone: string;
  executorDeviceId: string | null;
  missedRunPolicy: ConnectorMissedRunPolicy;
  isEnabled: boolean;
  lastSyncedAt: string | null;
  lastRun: ConnectorRunSummary | null;
  createdAt: string;
  updatedAt: string;
}

export interface ConnectorRecordSummary {
  id: string;
  providerId: string;
  category: ConnectorCategory;
  name: string;
  config: Record<string, unknown>;
  configuredSecretKeys: string[];
  credentialsUnavailable: boolean;
  isEnabled: boolean;
  status: ConnectorStatus;
  accountLabel: string | null;
  lastCheckedAt: string | null;
  lastError: string | null;
  bindings: ConnectorBindingSummary[];
  createdAt: string;
  updatedAt: string;
}

export interface ConnectorMemoLinkSummary {
  connectorId: string;
  providerId: string;
  connectorName: string;
  externalId: string;
  memoId: string;
  bindingId: string | null;
  externalUrl: string | null;
  remoteRevision: string | null;
  remoteUpdatedAt: string | null;
  direction: ConnectorBindingDirection;
  lastSyncedAt: string;
}

export interface ConnectorDesktopCredentials {
  connectorId: string;
  providerId: string;
  config: Record<string, unknown>;
  secrets: Record<string, string>;
}

export interface ConnectorProvidersResponse {
  runtime: ConnectorRuntime;
  encryptionConfigured: boolean;
  providers: ConnectorManifest[];
}

export interface ConnectorsListResponse {
  connectors: ConnectorRecordSummary[];
  recentRuns: ConnectorRunSummary[];
}

export interface ConnectorBrowseResponse {
  items: ConnectorBrowseItem[];
  nextCursor: string | null;
}

export interface ConnectorIngestResponse {
  run: ConnectorRunSummary;
  createdMemoIds: string[];
  updatedMemoIds: string[];
  skippedCount: number;
  syncCursor: string | null;
}

export interface ConnectorPushResponse {
  link: ConnectorMemoLinkSummary;
  created: boolean;
  run: ConnectorRunSummary;
}

export const ConnectorCreateSchema = z.object({
  providerId: z.string().trim().min(1).max(64),
  name: z.string().trim().min(1).max(120),
  config: z.record(z.string(), z.unknown()).default({}),
  secrets: z.record(z.string(), z.string()).default({}),
  isEnabled: z.boolean().default(true),
});

export const ConnectorUpdateSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  config: z.record(z.string(), z.unknown()).optional(),
  secrets: z.record(z.string(), z.string()).optional(),
  isEnabled: z.boolean().optional(),
});

export const ConnectorStatusReportSchema = z.object({
  ok: z.boolean(),
  accountLabel: z.string().trim().max(240).nullable().optional(),
  errorMessage: z.string().trim().max(1000).nullable().optional(),
});

export const ConnectorBrowseRequestSchema = z.object({
  query: z.string().trim().max(200).optional(),
  parentId: z.string().trim().max(512).optional(),
  cursor: z.string().trim().max(512).optional(),
  limit: z.number().int().min(1).max(50).optional(),
});

export const ConnectorBindingCreateSchema = z.object({
  name: z.string().trim().min(1).max(120),
  direction: z.enum(["pull", "push"]).default("pull"),
  notebookId: z.string().trim().min(1),
  config: z.record(z.string(), z.unknown()).default({}),
  defaultTags: z.array(z.string().trim().min(1).max(64)).max(20).default([]),
  scheduleCron: z.string().trim().max(160).nullable().optional(),
  scheduleTimezone: z.string().trim().min(1).max(80).default("UTC"),
  executorDeviceId: z.string().trim().min(16).max(160).nullable().optional(),
  missedRunPolicy: z.enum(["run-once", "skip"]).default("run-once"),
  isEnabled: z.boolean().default(true),
});

export const ConnectorBindingUpdateSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  notebookId: z.string().trim().min(1).optional(),
  config: z.record(z.string(), z.unknown()).optional(),
  defaultTags: z.array(z.string().trim().min(1).max(64)).max(20).optional(),
  syncCursor: z.string().max(512).nullable().optional(),
  scheduleCron: z.string().trim().max(160).nullable().optional(),
  scheduleTimezone: z.string().trim().min(1).max(80).optional(),
  executorDeviceId: z.string().trim().min(16).max(160).nullable().optional(),
  missedRunPolicy: z.enum(["run-once", "skip"]).optional(),
  isEnabled: z.boolean().optional(),
});

export const ConnectorBindingRunRequestSchema = z.object({
  selectedExternalIds: z.array(z.string().trim().min(1).max(512)).max(50).optional(),
  limit: z.number().int().min(1).max(50).optional(),
});

export const ConnectorBindingClaimSchema = z.object({
  scheduledFor: z.string().datetime(),
  executorDeviceId: z.string().trim().min(16).max(160),
});

export const ConnectorDocumentPayloadSchema: z.ZodType<ConnectorDocument> = z.object({
  externalId: z.string().trim().min(1).max(512),
  title: z.string().trim().min(1).max(300),
  markdown: z.string().max(1_000_000),
  tags: z.array(z.string().trim().min(1).max(64)).max(20).optional(),
  sourceUrl: z.string().trim().max(2048).optional(),
  sourceCreatedAt: z.string().trim().max(64).optional(),
  sourceUpdatedAt: z.string().trim().max(64).optional(),
  revision: z.string().trim().max(256).optional(),
  metadata: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])).optional(),
});

export const ConnectorBindingIngestSchema = z.object({
  runId: z.string().trim().min(1).max(120).optional(),
  triggerType: z.enum(["manual", "scheduled"]).default("manual"),
  executorDeviceId: z.string().trim().min(16).max(160).nullable().optional(),
  documents: z.array(ConnectorDocumentPayloadSchema).max(50),
  nextCursor: z.string().max(512).nullable().optional(),
});

export const ConnectorRunFinishSchema = z.object({
  status: z.enum(["succeeded", "failed"]),
  executorDeviceId: z.string().trim().min(16).max(160).nullable().optional(),
  itemsFetched: z.number().int().min(0).optional(),
  itemsCreated: z.number().int().min(0).optional(),
  itemsUpdated: z.number().int().min(0).optional(),
  itemsSkipped: z.number().int().min(0).optional(),
  nextCursor: z.string().max(512).nullable().optional(),
  errorMessage: z.string().trim().max(1000).nullable().optional(),
});

export const ConnectorMemoPushSchema = z.object({
  targetExternalId: z.string().trim().max(512).optional(),
  force: z.boolean().default(false),
  targetConfig: z.record(z.string(), z.unknown()).optional(),
});

export const ConnectorMemoLinkRecordSchema = z.object({
  externalId: z.string().trim().min(1).max(512),
  externalUrl: z.string().trim().max(2048).nullable().optional(),
  revision: z.string().trim().max(256).nullable().optional(),
  updatedAt: z.string().trim().max(64).nullable().optional(),
  created: z.boolean().default(false),
  executorDeviceId: z.string().trim().min(16).max(160).nullable().optional(),
});
