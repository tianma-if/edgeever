export type ConnectorCategory = "docs" | "email" | "storage" | "feed" | "other";

export type ConnectorRuntime = "cloudflare" | "docker" | "desktop";

export type ConnectorCapability = "browse" | "pull" | "push";

export type ConnectorFieldType = "text" | "secret" | "number" | "boolean" | "url" | "select" | "textarea";

export interface ConnectorFieldOption {
  value: string;
  label: string;
  labelZh?: string;
}

export interface ConnectorFieldSchema {
  key: string;
  type: ConnectorFieldType;
  label: string;
  labelZh?: string;
  description?: string;
  descriptionZh?: string;
  placeholder?: string;
  placeholderZh?: string;
  required?: boolean;
  requiredForCreate?: boolean;
  defaultValue?: string | number | boolean;
  options?: ConnectorFieldOption[];
}

export interface ConnectorManifest {
  id: string;
  category: ConnectorCategory;
  name: string;
  nameZh: string;
  description: string;
  descriptionZh: string;
  docsUrl?: string;
  runtimes: ConnectorRuntime[];
  capabilities: ConnectorCapability[];
  credentialFields: ConnectorFieldSchema[];
  bindingFields: ConnectorFieldSchema[];
  pushTargetFields?: ConnectorFieldSchema[];
}

export interface ConnectorAttachment {
  filename: string;
  mimeType: string;
  contentBase64?: string;
  sourceUrl?: string;
  sizeBytes?: number;
}

export interface ConnectorDocument {
  externalId: string;
  title: string;
  markdown: string;
  tags?: string[];
  sourceUrl?: string;
  sourceCreatedAt?: string;
  sourceUpdatedAt?: string;
  revision?: string;
  attachments?: ConnectorAttachment[];
  metadata?: Record<string, string | number | boolean | null>;
}

export interface ConnectorBrowseItem {
  id: string;
  title: string;
  kind: "page" | "document" | "folder" | "mailbox" | "message" | "database";
  url?: string;
  updatedAt?: string;
  description?: string;
  selectable: boolean;
  parentId?: string;
}

export interface ConnectorExecutionContext {
  config: Record<string, unknown>;
  secrets: Record<string, string>;
  fetch?: typeof globalThis.fetch;
  signal?: AbortSignal;
}

export interface ConnectorTestResult {
  ok: boolean;
  accountLabel?: string;
  detail?: string;
}

export interface ConnectorBrowseParams {
  query?: string;
  parentId?: string;
  cursor?: string;
  limit?: number;
}

export interface ConnectorBrowseResult {
  items: ConnectorBrowseItem[];
  nextCursor?: string | null;
}

export interface ConnectorPullParams {
  bindingConfig: Record<string, unknown>;
  cursor?: string | null;
  selectedExternalIds?: string[];
  limit?: number;
}

export interface ConnectorPullResult {
  documents: ConnectorDocument[];
  nextCursor?: string | null;
  hasMore: boolean;
}

export interface ConnectorPushParams {
  memoId: string;
  title: string;
  markdown: string;
  tags?: string[];
  targetExternalId?: string;
  expectedRevision?: string | null;
  force?: boolean;
  targetConfig?: Record<string, unknown>;
}

export interface ConnectorPushResult {
  externalId: string;
  externalUrl?: string | null;
  revision?: string | null;
  updatedAt?: string | null;
  created: boolean;
}

export interface ConnectorProvider {
  manifest: ConnectorManifest;
  testConnection(context: ConnectorExecutionContext): Promise<ConnectorTestResult>;
  browse?(context: ConnectorExecutionContext, params: ConnectorBrowseParams): Promise<ConnectorBrowseResult>;
  pull?(context: ConnectorExecutionContext, params: ConnectorPullParams): Promise<ConnectorPullResult>;
  push?(context: ConnectorExecutionContext, params: ConnectorPushParams): Promise<ConnectorPushResult>;
}

export class ConnectorError extends Error {
  readonly code: string;
  readonly status: number;
  readonly details?: Record<string, unknown>;

  constructor(code: string, message: string, status = 400, details?: Record<string, unknown>) {
    super(message);
    this.name = "ConnectorError";
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

export const isConnectorError = (error: unknown): error is ConnectorError =>
  error instanceof ConnectorError;

const coerceFieldValue = (field: ConnectorFieldSchema, raw: unknown): string | number | boolean | undefined => {
  if (raw === undefined || raw === null) return undefined;
  if (field.type === "boolean") {
    if (typeof raw === "boolean") return raw;
    if (raw === "true" || raw === "1") return true;
    if (raw === "false" || raw === "0") return false;
    throw new ConnectorError("invalid_connector_field", `Field "${field.key}" must be a boolean.`, 400);
  }
  if (field.type === "number") {
    const parsed = typeof raw === "number" ? raw : Number(String(raw).trim());
    if (!Number.isFinite(parsed)) {
      throw new ConnectorError("invalid_connector_field", `Field "${field.key}" must be a number.`, 400);
    }
    return parsed;
  }
  const text = String(raw).trim();
  if (!text) return undefined;
  if (field.type === "url") {
    try {
      const parsed = new URL(text);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        throw new Error("Invalid protocol");
      }
      return text.replace(/\/+$/, "");
    } catch {
      throw new ConnectorError("invalid_connector_field", `Field "${field.key}" must be a valid HTTP(S) URL.`, 400);
    }
  }
  if (field.type === "select" && field.options && field.options.length > 0) {
    if (!field.options.some((option) => option.value === text)) {
      throw new ConnectorError("invalid_connector_field", `Field "${field.key}" has an unsupported option.`, 400);
    }
  }
  return text;
};

export const splitAndValidateCredentialInput = (
  manifest: ConnectorManifest,
  input: {
    config?: Record<string, unknown>;
    secrets?: Record<string, unknown>;
    existingConfig?: Record<string, unknown>;
    existingSecretKeys?: Set<string>;
    requireAll?: boolean;
  },
): {
  config: Record<string, string | number | boolean>;
  secretsToUpdate: Record<string, string>;
  configuredSecretKeys: string[];
} => {
  const config: Record<string, string | number | boolean> = {};
  const secretsToUpdate: Record<string, string> = {};
  const configuredSecretKeys = new Set<string>(input.existingSecretKeys ?? []);

  for (const field of manifest.credentialFields) {
    if (field.type === "secret") {
      const rawSecret = input.secrets?.[field.key];
      const coerced = coerceFieldValue(field, rawSecret);
      if (typeof coerced === "string" && coerced.length > 0) {
        secretsToUpdate[field.key] = coerced;
        configuredSecretKeys.add(field.key);
      } else if (field.required && input.requireAll && !configuredSecretKeys.has(field.key)) {
        throw new ConnectorError(
          "missing_connector_secret",
          `Required secret "${field.label}" (${field.key}) is missing.`,
          400,
        );
      }
      continue;
    }

    const hasExplicitValue = input.config !== undefined && Object.prototype.hasOwnProperty.call(input.config, field.key);
    const rawValue = hasExplicitValue
      ? input.config?.[field.key]
      : (input.existingConfig?.[field.key] ?? field.defaultValue);
    const coerced = coerceFieldValue(field, rawValue);
    if (coerced !== undefined) {
      config[field.key] = coerced;
    } else if (field.required) {
      throw new ConnectorError(
        "missing_connector_field",
        `Required field "${field.label}" (${field.key}) is missing.`,
        400,
      );
    }
  }

  return {
    config,
    secretsToUpdate,
    configuredSecretKeys: Array.from(configuredSecretKeys),
  };
};

export const validateBindingConfig = (
  manifest: ConnectorManifest,
  rawConfig: Record<string, unknown> | undefined,
  options?: { direction?: "pull" | "push" | "bidirectional" },
): Record<string, string | number | boolean> => {
  const result: Record<string, string | number | boolean> = {};
  const seenKeys = new Set<string>();
  for (const field of manifest.bindingFields) {
    seenKeys.add(field.key);
    const rawValue = rawConfig && Object.prototype.hasOwnProperty.call(rawConfig, field.key)
      ? rawConfig[field.key]
      : field.defaultValue;
    const coerced = coerceFieldValue(field, rawValue);
    if (coerced !== undefined) {
      result[field.key] = coerced;
    } else if (field.required) {
      throw new ConnectorError(
        "missing_binding_field",
        `Required binding field "${field.label}" (${field.key}) is missing.`,
        400,
      );
    }
  }

  const direction = options?.direction ?? "pull";
  if (manifest.capabilities.includes("push") && (direction === "push" || direction === "bidirectional")) {
    const pushNewRaw = rawConfig && Object.prototype.hasOwnProperty.call(rawConfig, "pushNewLocalMemos")
      ? rawConfig.pushNewLocalMemos
      : false;
    const pushNewLocalMemos = pushNewRaw === true || pushNewRaw === "true";
    result.pushNewLocalMemos = pushNewLocalMemos;

    for (const field of manifest.pushTargetFields ?? []) {
      if (!seenKeys.has(field.key)) {
        seenKeys.add(field.key);
        const rawValue = rawConfig && Object.prototype.hasOwnProperty.call(rawConfig, field.key)
          ? rawConfig[field.key]
          : field.defaultValue;
        const coerced = coerceFieldValue(field, rawValue);
        if (coerced !== undefined) {
          result[field.key] = coerced;
        }
      }
      if (pushNewLocalMemos && (field.required || field.requiredForCreate) && !result[field.key]) {
        throw new ConnectorError(
          "missing_push_target",
          `Field "${field.label}" (${field.key}) is required when pushing new local notes.`,
          400,
        );
      }
    }
  }

  return result;
};

export const supportsRuntime = (manifest: ConnectorManifest, runtime: ConnectorRuntime) =>
  manifest.runtimes.includes(runtime);

export const supportsCapability = (manifest: ConnectorManifest, capability: ConnectorCapability) =>
  manifest.capabilities.includes(capability);
