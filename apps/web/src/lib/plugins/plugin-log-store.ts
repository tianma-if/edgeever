import type { PluginLogLevel } from "@edgeever/plugin-api";
import { createClientUuid } from "@/lib/client-id";

export type PluginLogSource = "host" | "plugin";

export interface PluginLogErrorDetail {
  name: string;
  message: string;
  code?: string;
  stack?: string;
  cause?: PluginLogErrorDetail | string;
}

export interface PluginLogEntry {
  id: string;
  pluginId: string;
  timestamp: string;
  level: PluginLogLevel;
  source: PluginLogSource;
  message: string;
  error?: PluginLogErrorDetail;
  data?: string;
}

export interface PluginLogStorage {
  load(scope: string): Promise<Record<string, PluginLogEntry[]>>;
  savePluginLogs(scope: string, pluginId: string, entries: PluginLogEntry[]): Promise<void>;
  removePluginLogs(scope: string, pluginId: string): Promise<void>;
}

export const MAX_PLUGIN_LOG_ENTRIES = 300;
const MAX_LOG_MESSAGE_LENGTH = 500;
const MAX_LOG_ERROR_MESSAGE_LENGTH = 1000;
const MAX_LOG_STACK_LENGTH = 4000;
const MAX_LOG_DATA_LENGTH = 4096;
const MAX_ERROR_CAUSE_DEPTH = 3;
const LOG_FLUSH_DELAY_MS = 250;

const DATABASE_NAME = "edgeever-plugin-logs-v1";
const DATABASE_VERSION = 1;
const LOG_STORE = "pluginLogs";
const SCOPE_INDEX = "scope";

export const EMPTY_PLUGIN_LOG_ENTRIES: readonly PluginLogEntry[] = Object.freeze([]);

export const redactPluginLogText = (text: string): string => {
  if (typeof text !== "string" || !text) return "";
  return text
    .replace(
      /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g,
      "[REDACTED_PRIVATE_KEY]",
    )
    .replace(/\b(?:sk-(?:proj-|ant-|live-|test-)?[A-Za-z0-9_-]{16,})\b/g, "[REDACTED]")
    .replace(/\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g, "[REDACTED]")
    .replace(/\b(?:AIza[0-9A-Za-z_-]{25,}|xox[baprs]-[A-Za-z0-9-]{10,}|AKIA[0-9A-Z]{16})\b/g, "[REDACTED]")
    .replace(/\beyJ[A-Za-z0-9_-]{16,}\.eyJ[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}\b/g, "[REDACTED_JWT]")
    .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{16,}/gi, "$1 [REDACTED]")
    .replace(
      /\b((?:OPENAI|ANTHROPIC|GEMINI|GOOGLE|GITHUB|CLOUDFLARE|AWS|EDGE_EVER|DATABASE|DB|AUTH|JWT|API|ACCESS|REFRESH|CLIENT|WEBHOOK)[A-Z0-9_]*(?:KEY|TOKEN|SECRET|PASSWORD)\s*[:=]\s*["']?)([^\s"'\n,;]{8,})(["']?)/gi,
      "$1[REDACTED]$3",
    );
};

const truncateText = (value: string, maxLength: number): string => (
  value.length <= maxLength ? value : `${value.slice(0, Math.max(0, maxLength - 1))}…`
);

const isErrorLike = (value: unknown): value is {
  name?: unknown;
  message?: unknown;
  code?: unknown;
  stack?: unknown;
  cause?: unknown;
  [key: string]: unknown;
} => {
  if (value instanceof Error) return true;
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const candidate = value as Record<string, unknown>;
  return typeof candidate.message === "string" && (
    typeof candidate.stack === "string"
    || typeof candidate.name === "string"
    || typeof candidate.code === "string"
  );
};

const extractExtraErrorFields = (error: unknown): Record<string, unknown> | null => {
  if (!error || typeof error !== "object") return null;
  const ignored = new Set(["name", "message", "code", "stack", "cause"]);
  const extra: Record<string, unknown> = {};
  let hasKeys = false;
  for (const key of Object.keys(error as Record<string, unknown>)) {
    if (ignored.has(key)) continue;
    extra[key] = (error as Record<string, unknown>)[key];
    hasKeys = true;
  }
  return hasKeys ? extra : null;
};

export const serializePluginLogError = (
  value: unknown,
  depth = 0,
): PluginLogErrorDetail | undefined => {
  if (!isErrorLike(value)) return undefined;
  const rawName = typeof value.name === "string" && value.name.trim() ? value.name.trim() : "Error";
  const rawMessage = typeof value.message === "string" ? value.message : String(value.message ?? "");
  const code = (typeof value.code === "string" || typeof value.code === "number") && String(value.code).trim()
    ? truncateText(redactPluginLogText(String(value.code).trim()), 80)
    : undefined;
  const stack = typeof value.stack === "string" && value.stack.trim()
    ? truncateText(redactPluginLogText(value.stack.trim()), MAX_LOG_STACK_LENGTH)
    : undefined;

  let cause: PluginLogErrorDetail | string | undefined;
  if (value.cause !== undefined && depth < MAX_ERROR_CAUSE_DEPTH) {
    if (isErrorLike(value.cause)) {
      cause = serializePluginLogError(value.cause, depth + 1);
    } else if (typeof value.cause === "string" && value.cause.trim()) {
      cause = truncateText(redactPluginLogText(value.cause.trim()), MAX_LOG_ERROR_MESSAGE_LENGTH);
    } else if (value.cause !== null) {
      const serializedCause = safeSerializeData(value.cause, 500);
      if (serializedCause) cause = serializedCause;
    }
  }

  return {
    name: truncateText(redactPluginLogText(rawName), 120),
    message: truncateText(redactPluginLogText(rawMessage), MAX_LOG_ERROR_MESSAGE_LENGTH),
    ...(code ? { code } : {}),
    ...(stack ? { stack } : {}),
    ...(cause ? { cause } : {}),
  };
};

const safeSerializeData = (value: unknown, maxLength = MAX_LOG_DATA_LENGTH): string | undefined => {
  if (value === undefined) return undefined;
  if (typeof value === "string") {
    const cleaned = redactPluginLogText(value).trim();
    return cleaned ? truncateText(cleaned, maxLength) : undefined;
  }
  const seen = new WeakSet<object>();
  try {
    const serialized = JSON.stringify(
      value,
      (_key, current) => {
        if (typeof current === "bigint") return current.toString();
        if (typeof current === "function") return `[Function ${current.name || "anonymous"}]`;
        if (typeof current === "symbol") return String(current);
        if (current instanceof Error) return serializePluginLogError(current) ?? { name: current.name, message: current.message };
        if (current && typeof current === "object") {
          if (seen.has(current)) return "[Circular]";
          seen.add(current);
        }
        return current;
      },
      2,
    );
    if (!serialized) return undefined;
    return truncateText(redactPluginLogText(serialized), maxLength);
  } catch {
    return truncateText(redactPluginLogText(String(value)), maxLength);
  }
};

export const normalizePluginLogDetail = (
  detail: unknown,
): { error?: PluginLogErrorDetail; data?: string } => {
  if (detail === undefined) return {};
  if (isErrorLike(detail)) {
    const error = serializePluginLogError(detail);
    const extra = extractExtraErrorFields(detail);
    const data = extra ? safeSerializeData(extra) : undefined;
    return {
      ...(error ? { error } : {}),
      ...(data ? { data } : {}),
    };
  }
  if (detail && typeof detail === "object" && !Array.isArray(detail)) {
    const record = detail as Record<string, unknown>;
    if ("error" in record && isErrorLike(record.error)) {
      const error = serializePluginLogError(record.error);
      const rest: Record<string, unknown> = {};
      let hasRest = false;
      for (const [key, val] of Object.entries(record)) {
        if (key === "error") continue;
        rest[key] = val;
        hasRest = true;
      }
      const extraFromError = extractExtraErrorFields(record.error);
      const mergedData = hasRest || extraFromError
        ? safeSerializeData({ ...(extraFromError ?? {}), ...rest })
        : undefined;
      return {
        ...(error ? { error } : {}),
        ...(mergedData ? { data: mergedData } : {}),
      };
    }
  }
  const data = safeSerializeData(detail);
  return data ? { data } : {};
};

const formatErrorDetailLines = (error: PluginLogErrorDetail, indent = "  "): string[] => {
  const header = `${error.name}${error.code ? ` [${error.code}]` : ""}: ${error.message}`;
  const lines = [`${indent}${header}`];
  if (error.stack) {
    for (const line of error.stack.split("\n")) {
      lines.push(`${indent}${line}`);
    }
  }
  if (error.cause) {
    if (typeof error.cause === "string") {
      lines.push(`${indent}Caused by: ${error.cause}`);
    } else {
      lines.push(`${indent}Caused by:`);
      lines.push(...formatErrorDetailLines(error.cause, `${indent}  `));
    }
  }
  return lines;
};

export const formatPluginLogEntryAsText = (entry: PluginLogEntry): string => {
  const lines = [
    `[${entry.timestamp}] [${entry.level.toUpperCase()}] [${entry.source}] ${entry.message}`,
  ];
  if (entry.error) {
    lines.push(...formatErrorDetailLines(entry.error));
  }
  if (entry.data) {
    lines.push("  Data:");
    for (const line of entry.data.split("\n")) {
      lines.push(`    ${line}`);
    }
  }
  return lines.join("\n");
};

export const formatPluginLogsAsText = (
  entries: readonly PluginLogEntry[],
  pluginLabel?: string,
): string => {
  const header = pluginLabel ? `# EdgeEver Plugin Logs — ${pluginLabel}\n\n` : "";
  return `${header}${entries.map(formatPluginLogEntryAsText).join("\n\n")}`;
};

const isValidStoredLogEntry = (value: unknown): value is PluginLogEntry => {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<PluginLogEntry>;
  return typeof candidate.id === "string"
    && typeof candidate.pluginId === "string"
    && typeof candidate.timestamp === "string"
    && (candidate.level === "debug" || candidate.level === "info" || candidate.level === "warn" || candidate.level === "error")
    && (candidate.source === "host" || candidate.source === "plugin")
    && typeof candidate.message === "string";
};

const requestResult = <T>(request: IDBRequest<T>) => new Promise<T>((resolve, reject) => {
  request.addEventListener("success", () => resolve(request.result), { once: true });
  request.addEventListener("error", () => reject(request.error ?? new Error("IndexedDB request failed.")), { once: true });
});

const transactionDone = (transaction: IDBTransaction) => new Promise<void>((resolve, reject) => {
  transaction.addEventListener("complete", () => resolve(), { once: true });
  transaction.addEventListener("abort", () => reject(transaction.error ?? new Error("IndexedDB transaction aborted.")), { once: true });
  transaction.addEventListener("error", () => reject(transaction.error ?? new Error("IndexedDB transaction failed.")), { once: true });
});

const openLogDatabase = () => new Promise<IDBDatabase>((resolve, reject) => {
  if (typeof indexedDB === "undefined") {
    reject(new Error("IndexedDB is unavailable."));
    return;
  }
  const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
  request.addEventListener("upgradeneeded", () => {
    if (!request.result.objectStoreNames.contains(LOG_STORE)) {
      const store = request.result.createObjectStore(LOG_STORE, { keyPath: ["scope", "pluginId"] });
      store.createIndex(SCOPE_INDEX, "scope");
    }
  });
  request.addEventListener("success", () => resolve(request.result), { once: true });
  request.addEventListener("error", () => reject(request.error ?? new Error("Plugin log storage is unavailable.")), { once: true });
});

interface StoredPluginLogRecord {
  scope: string;
  pluginId: string;
  entries: PluginLogEntry[];
  updatedAt: string;
}

export class WebPluginLogStore implements PluginLogStorage {
  private databasePromise: Promise<IDBDatabase> | null = null;

  private database() {
    this.databasePromise ??= openLogDatabase();
    return this.databasePromise;
  }

  async load(scope: string): Promise<Record<string, PluginLogEntry[]>> {
    try {
      const db = await this.database();
      const tx = db.transaction(LOG_STORE, "readonly");
      const records = await requestResult(
        tx.objectStore(LOG_STORE).index(SCOPE_INDEX).getAll(IDBKeyRange.only(scope)),
      ) as StoredPluginLogRecord[];
      await transactionDone(tx);
      const result: Record<string, PluginLogEntry[]> = {};
      for (const record of records) {
        if (!record || typeof record.pluginId !== "string" || !Array.isArray(record.entries)) continue;
        result[record.pluginId] = record.entries.filter(isValidStoredLogEntry).slice(-MAX_PLUGIN_LOG_ENTRIES);
      }
      return result;
    } catch {
      return {};
    }
  }

  async savePluginLogs(scope: string, pluginId: string, entries: PluginLogEntry[]): Promise<void> {
    try {
      const db = await this.database();
      const tx = db.transaction(LOG_STORE, "readwrite");
      const record: StoredPluginLogRecord = {
        scope,
        pluginId,
        entries: entries.slice(-MAX_PLUGIN_LOG_ENTRIES),
        updatedAt: new Date().toISOString(),
      };
      tx.objectStore(LOG_STORE).put(record);
      await transactionDone(tx);
    } catch {
      // Ignore private-mode / quota errors so logging never breaks plugin execution.
    }
  }

  async removePluginLogs(scope: string, pluginId: string): Promise<void> {
    try {
      const db = await this.database();
      const tx = db.transaction(LOG_STORE, "readwrite");
      tx.objectStore(LOG_STORE).delete([scope, pluginId]);
      await transactionDone(tx);
    } catch {
      // Ignore unavailable IndexedDB.
    }
  }
}

export class MemoryPluginLogStore implements PluginLogStorage {
  private readonly records = new Map<string, PluginLogEntry[]>();

  async load(scope: string): Promise<Record<string, PluginLogEntry[]>> {
    const prefix = `${scope}\0`;
    const result: Record<string, PluginLogEntry[]> = {};
    for (const [key, entries] of this.records) {
      if (!key.startsWith(prefix)) continue;
      result[key.slice(prefix.length)] = entries.map((entry) => ({ ...entry }));
    }
    return result;
  }

  async savePluginLogs(scope: string, pluginId: string, entries: PluginLogEntry[]): Promise<void> {
    this.records.set(`${scope}\0${pluginId}`, entries.slice(-MAX_PLUGIN_LOG_ENTRIES));
  }

  async removePluginLogs(scope: string, pluginId: string): Promise<void> {
    this.records.delete(`${scope}\0${pluginId}`);
  }
}

export class PluginLogManager {
  private readonly scope: string;
  private readonly storage: PluginLogStorage;
  private readonly entriesByPlugin = new Map<string, readonly PluginLogEntry[]>();
  private readonly listeners = new Set<() => void>();
  private readonly dirtyPluginIds = new Set<string>();
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private hydrated = false;
  private hydratePromise: Promise<void> | null = null;
  private disposed = false;

  constructor(scope: string, storage?: PluginLogStorage) {
    this.scope = scope;
    this.storage = storage ?? (typeof indexedDB !== "undefined" ? new WebPluginLogStore() : new MemoryPluginLogStore());
  }

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  hydrate(): Promise<void> {
    if (this.hydrated) return Promise.resolve();
    if (this.hydratePromise) return this.hydratePromise;
    this.hydratePromise = this.storage.load(this.scope).then((loaded) => {
      if (this.disposed) return;
      let changed = false;
      for (const [pluginId, storedEntries] of Object.entries(loaded)) {
        if (storedEntries.length === 0) continue;
        const current = this.entriesByPlugin.get(pluginId) ?? [];
        const existingIds = new Set(current.map((entry) => entry.id));
        const merged = [
          ...storedEntries.filter((entry) => !existingIds.has(entry.id)),
          ...current,
        ].slice(-MAX_PLUGIN_LOG_ENTRIES);
        this.entriesByPlugin.set(pluginId, Object.freeze(merged));
        changed = true;
      }
      this.hydrated = true;
      if (changed) this.notify();
    }).catch(() => {
      this.hydrated = true;
    }).finally(() => {
      this.hydratePromise = null;
    });
    return this.hydratePromise;
  }

  record(
    pluginId: string,
    input: {
      level: PluginLogLevel;
      source: PluginLogSource;
      message: unknown;
      detail?: unknown;
    },
  ): PluginLogEntry {
    const rawMessage = typeof input.message === "string"
      ? input.message
      : input.message instanceof Error
        ? input.message.message
        : String(input.message ?? "");
    const message = truncateText(redactPluginLogText(rawMessage.trim()) || "(empty message)", MAX_LOG_MESSAGE_LENGTH);
    const { error, data } = normalizePluginLogDetail(input.detail);
    const entry: PluginLogEntry = {
      id: `plog_${createClientUuid().replace(/-/g, "")}`,
      pluginId,
      timestamp: new Date().toISOString(),
      level: input.level,
      source: input.source,
      message,
      ...(error ? { error } : {}),
      ...(data ? { data } : {}),
    };
    const previous = this.entriesByPlugin.get(pluginId) ?? EMPTY_PLUGIN_LOG_ENTRIES;
    const next = Object.freeze([...previous, entry].slice(-MAX_PLUGIN_LOG_ENTRIES));
    this.entriesByPlugin.set(pluginId, next);
    this.dirtyPluginIds.add(pluginId);
    this.scheduleFlush();
    this.notify();
    return entry;
  }

  getEntries(pluginId: string): readonly PluginLogEntry[] {
    return this.entriesByPlugin.get(pluginId) ?? EMPTY_PLUGIN_LOG_ENTRIES;
  }

  async clear(pluginId: string): Promise<void> {
    this.dirtyPluginIds.delete(pluginId);
    const hadEntries = (this.entriesByPlugin.get(pluginId)?.length ?? 0) > 0;
    this.entriesByPlugin.delete(pluginId);
    await this.storage.removePluginLogs(this.scope, pluginId);
    if (hadEntries) this.notify();
  }

  async removePlugin(pluginId: string): Promise<void> {
    await this.clear(pluginId);
  }

  async flush(): Promise<void> {
    if (this.flushTimer !== null) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
    if (this.dirtyPluginIds.size === 0) return;
    const pluginIds = [...this.dirtyPluginIds];
    this.dirtyPluginIds.clear();
    await Promise.all(pluginIds.map((pluginId) => {
      const entries = this.entriesByPlugin.get(pluginId);
      if (!entries || entries.length === 0) {
        return this.storage.removePluginLogs(this.scope, pluginId);
      }
      return this.storage.savePluginLogs(this.scope, pluginId, [...entries]);
    }));
  }

  dispose(): void {
    this.disposed = true;
    void this.flush();
  }

  private scheduleFlush() {
    if (this.disposed || this.flushTimer !== null) return;
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      void this.flush();
    }, LOG_FLUSH_DELAY_MS);
  }

  private notify() {
    for (const listener of this.listeners) listener();
  }
}
