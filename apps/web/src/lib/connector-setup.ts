import type { ConnectorManifest } from "@edgeever/connectors";
import type {
  ConnectorBindingDirection,
  ConnectorIngestResponse,
} from "@edgeever/shared";
import { canExecuteConnectorHere, isDesktopOnlyConnector } from "./connector-runner";

export type InitialSyncPolicyReason =
  | "ready"
  | "safe-pull-only"
  | "push-only"
  | "desktop-required"
  | "disabled"
  | "pull-unsupported";

export interface InitialSyncPolicy {
  canAutoSync: boolean;
  pullOnly: boolean;
  reason: InitialSyncPolicyReason;
}

export const getInitialSyncPolicy = (
  manifest: ConnectorManifest | null | undefined,
  direction: ConnectorBindingDirection,
  options: {
    bindingEnabled?: boolean;
    executableHere?: boolean;
  } = {},
): InitialSyncPolicy => {
  const bindingEnabled = options.bindingEnabled ?? true;
  if (!bindingEnabled) {
    return { canAutoSync: false, pullOnly: true, reason: "disabled" };
  }
  if (!manifest) {
    return { canAutoSync: false, pullOnly: true, reason: "pull-unsupported" };
  }
  if (direction === "push") {
    return { canAutoSync: false, pullOnly: false, reason: "push-only" };
  }
  if (!manifest.capabilities.includes("pull")) {
    return { canAutoSync: false, pullOnly: false, reason: "pull-unsupported" };
  }
  const executableHere = options.executableHere ?? canExecuteConnectorHere(manifest);
  if (!executableHere) {
    return {
      canAutoSync: false,
      pullOnly: true,
      reason: isDesktopOnlyConnector(manifest) ? "desktop-required" : "pull-unsupported",
    };
  }
  return {
    canAutoSync: true,
    pullOnly: true,
    reason: direction === "bidirectional" ? "safe-pull-only" : "ready",
  };
};

const hasNonEmptyString = (value: unknown): boolean =>
  typeof value === "string" && value.trim().length > 0;

export const hasFeishuPullScope = (config: Record<string, unknown> | undefined | null): boolean => {
  if (!config) return false;
  return (
    hasNonEmptyString(config.folderToken)
    || hasNonEmptyString(config.wikiSpaceId)
    || hasNonEmptyString(config.documentIds)
  );
};

export type ConnectorSyncOutcomeKind =
  | "imported"
  | "empty"
  | "unchanged"
  | "pushed"
  | "conflict";

export interface ConnectorSyncOutcome {
  kind: ConnectorSyncOutcomeKind;
  emptyKind: "initial-empty" | "no-new-items" | null;
  primaryMemoId: string | null;
  fetchedCount: number;
  createdCount: number;
  updatedCount: number;
  importedCount: number;
  pushedCount: number;
  skippedCount: number;
  conflictedCount: number;
}

export const classifySyncOutcome = (
  result: ConnectorIngestResponse,
  options: {
    isInitialSync?: boolean;
    hadSyncedBefore?: boolean;
  } = {},
): ConnectorSyncOutcome => {
  const createdCount = result.createdMemoIds.length;
  const updatedCount = result.updatedMemoIds.length;
  const importedCount = createdCount + updatedCount;
  const pushedCount = result.pushedMemoIds.length;
  const conflictedCount = result.conflictedMemoIds.length;
  const skippedCount = result.skippedCount;
  const fetchedCount = result.run.itemsFetched;
  const primaryMemoId = result.createdMemoIds[0] ?? result.updatedMemoIds[0] ?? null;

  if (conflictedCount > 0) {
    return {
      kind: "conflict",
      emptyKind: null,
      primaryMemoId: primaryMemoId ?? result.conflictedMemoIds[0] ?? null,
      fetchedCount,
      createdCount,
      updatedCount,
      importedCount,
      pushedCount,
      skippedCount,
      conflictedCount,
    };
  }

  if (importedCount > 0) {
    return {
      kind: "imported",
      emptyKind: null,
      primaryMemoId,
      fetchedCount,
      createdCount,
      updatedCount,
      importedCount,
      pushedCount,
      skippedCount,
      conflictedCount,
    };
  }

  if (pushedCount > 0) {
    return {
      kind: "pushed",
      emptyKind: null,
      primaryMemoId: result.pushedMemoIds[0] ?? null,
      fetchedCount,
      createdCount,
      updatedCount,
      importedCount,
      pushedCount,
      skippedCount,
      conflictedCount,
    };
  }

  if (skippedCount > 0) {
    return {
      kind: "unchanged",
      emptyKind: null,
      primaryMemoId: null,
      fetchedCount,
      createdCount,
      updatedCount,
      importedCount,
      pushedCount,
      skippedCount,
      conflictedCount,
    };
  }

  const isInitialEmpty = Boolean(options.isInitialSync) || !options.hadSyncedBefore;
  return {
    kind: "empty",
    emptyKind: isInitialEmpty ? "initial-empty" : "no-new-items",
    primaryMemoId: null,
    fetchedCount,
    createdCount,
    updatedCount,
    importedCount,
    pushedCount,
    skippedCount,
    conflictedCount,
  };
};

export const getZeroResultTroubleshootingKeys = (
  providerId: string,
  bindingConfig: Record<string, unknown> | undefined | null,
): string[] => {
  const config = bindingConfig ?? {};
  if (providerId === "notion") {
    const keys = ["connectors.troubleshooting.notion.sharePages"];
    if (hasNonEmptyString(config.query) || hasNonEmptyString(config.parentPageId)) {
      keys.push("connectors.troubleshooting.notion.checkFilters");
    }
    keys.push("connectors.troubleshooting.notion.archivedIgnored");
    return keys;
  }

  if (providerId === "feishu-docs") {
    const keys: string[] = [];
    if (!hasFeishuPullScope(config)) {
      keys.push("connectors.troubleshooting.feishu.missingScope");
    }
    keys.push("connectors.troubleshooting.feishu.addCollaborator");
    keys.push("connectors.troubleshooting.feishu.checkPermissions");
    return keys;
  }

  if (providerId === "email-imap") {
    const keys = ["connectors.troubleshooting.imap.checkFolder"];
    if (hasNonEmptyString(config.senderFilter) || hasNonEmptyString(config.subjectFilter)) {
      keys.push("connectors.troubleshooting.imap.checkFilters");
    }
    keys.push("connectors.troubleshooting.imap.checkImapRange");
    return keys;
  }

  return [
    "connectors.troubleshooting.generic.checkPermissions",
    "connectors.troubleshooting.generic.checkFilters",
  ];
};
