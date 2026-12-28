import type { PluginProgressOptions, PluginProgressUpdate } from "@edgeever/plugin-api";
import { createClientUuid } from "@/lib/client-id";

export type PluginProgressStatus = "running" | "succeeded" | "failed" | "cancelled";

export interface ActivePluginProgress {
  id: string;
  pluginId: string;
  pluginName: string;
  title: string;
  message: string | null;
  percent: number | null;
  cancellable: boolean;
  cancelling: boolean;
  status: PluginProgressStatus;
  errorMessage: string | null;
  startedAt: string;
  finishedAt: string | null;
  implicit?: boolean;
}

export const MAX_CONCURRENT_PROGRESS_PER_PLUGIN = 3;
export const IMPLICIT_COMMAND_PROGRESS_DELAY_MS = 600;
const SUCCEEDED_AUTO_DISMISS_MS = 1800;
const CANCELLED_AUTO_DISMISS_MS = 2200;
const FAILED_AUTO_DISMISS_MS = 12000;

const normalizeTitle = (value: unknown): string => {
  if (typeof value !== "string") throw new Error("Plugin progress title must be a string.");
  const trimmed = value.trim().slice(0, 100);
  if (!trimmed) throw new Error("Plugin progress title is required.");
  return trimmed;
};

const normalizeMessage = (value: unknown): string | null => {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") return null;
  const trimmed = value.trim().slice(0, 200);
  return trimmed || null;
};

const normalizePercent = (value: unknown): number | null => {
  if (value === undefined || value === null) return null;
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return Math.max(0, Math.min(100, Math.round(value)));
};

interface InternalProgressEntry {
  state: ActivePluginProgress;
  controller: AbortController | null;
  dismissTimer: ReturnType<typeof setTimeout> | null;
  detachLifetime?: () => void;
}

export interface ExplicitProgressHandle {
  id: string;
  signal: AbortSignal;
  report(update: PluginProgressUpdate): void;
  succeed(): void;
  fail(errorMessage: string): void;
  markCancelled(): void;
}

export class PluginProgressManager {
  private readonly entries = new Map<string, InternalProgressEntry>();
  private readonly implicitTimers = new Map<string, { pluginId: string; timer: ReturnType<typeof setTimeout> }>();
  private readonly onChange: () => void;
  private readonly implicitDelayMs: number;
  private readonly dismissDelays: { succeeded: number; cancelled: number; failed: number };

  constructor(options: {
    onChange: () => void;
    implicitDelayMs?: number;
    dismissDelays?: Partial<{ succeeded: number; cancelled: number; failed: number }>;
  }) {
    this.onChange = options.onChange;
    this.implicitDelayMs = options.implicitDelayMs ?? IMPLICIT_COMMAND_PROGRESS_DELAY_MS;
    this.dismissDelays = {
      succeeded: options.dismissDelays?.succeeded ?? SUCCEEDED_AUTO_DISMISS_MS,
      cancelled: options.dismissDelays?.cancelled ?? CANCELLED_AUTO_DISMISS_MS,
      failed: options.dismissDelays?.failed ?? FAILED_AUTO_DISMISS_MS,
    };
  }

  getSnapshot(): ActivePluginProgress[] {
    return [...this.entries.values()].map((entry) => ({ ...entry.state }));
  }

  hasExplicitRunningForPlugin(pluginId: string): boolean {
    for (const entry of this.entries.values()) {
      if (entry.state.pluginId === pluginId && entry.state.status === "running" && !entry.state.implicit) {
        return true;
      }
    }
    return false;
  }

  startExplicit(input: {
    pluginId: string;
    pluginName: string;
    options: PluginProgressOptions;
    lifetimeSignal: AbortSignal;
    onMessageChange?: (message: string, percent: number | null) => void;
  }): ExplicitProgressHandle {
    const title = normalizeTitle(input.options?.title);
    const initialMessage = normalizeMessage(input.options?.message);
    const initialPercent = normalizePercent(input.options?.percent);
    const cancellable = input.options?.cancellable === true;

    let runningCount = 0;
    for (const entry of this.entries.values()) {
      if (entry.state.pluginId === input.pluginId && entry.state.status === "running" && !entry.state.implicit) {
        runningCount += 1;
      }
    }
    if (runningCount >= MAX_CONCURRENT_PROGRESS_PER_PLUGIN) {
      throw new Error(`Plugins can run at most ${MAX_CONCURRENT_PROGRESS_PER_PLUGIN} concurrent progress tasks.`);
    }

    // Explicit progress supersedes any implicit running-command fallback for this plugin.
    this.removeImplicitRunningForPlugin(input.pluginId);

    const id = `prog_${createClientUuid().replace(/-/g, "")}`;
    const controller = new AbortController();
    const onLifetimeAbort = () => {
      if (!controller.signal.aborted) {
        controller.abort(input.lifetimeSignal.reason ?? new DOMException("Plugin deactivated.", "AbortError"));
      }
      this.removeEntry(id);
    };
    if (input.lifetimeSignal.aborted) {
      controller.abort(input.lifetimeSignal.reason ?? new DOMException("Plugin deactivated.", "AbortError"));
    } else {
      input.lifetimeSignal.addEventListener("abort", onLifetimeAbort, { once: true });
    }

    const entry: InternalProgressEntry = {
      state: {
        id,
        pluginId: input.pluginId,
        pluginName: input.pluginName,
        title,
        message: initialMessage,
        percent: initialPercent,
        cancellable,
        cancelling: false,
        status: "running",
        errorMessage: null,
        startedAt: new Date().toISOString(),
        finishedAt: null,
      },
      controller,
      dismissTimer: null,
      detachLifetime: () => input.lifetimeSignal.removeEventListener("abort", onLifetimeAbort),
    };
    this.entries.set(id, entry);
    this.onChange();

    let lastLoggedMessage = initialMessage;

    const finalize = (status: Exclude<PluginProgressStatus, "running">, errorMessage: string | null) => {
      const current = this.entries.get(id);
      if (!current || current.state.status !== "running") return;
      current.detachLifetime?.();
      current.detachLifetime = undefined;
      current.state = {
        ...current.state,
        status,
        cancelling: false,
        errorMessage,
        percent: status === "succeeded" && current.state.percent !== null ? 100 : current.state.percent,
        finishedAt: new Date().toISOString(),
      };
      this.scheduleDismiss(id, this.dismissDelays[status]);
      this.onChange();
    };

    return {
      id,
      signal: controller.signal,
      report: (update) => {
        const current = this.entries.get(id);
        if (!current || current.state.status !== "running" || !update || typeof update !== "object") return;
        let changed = false;
        let nextMessage = current.state.message;
        let nextPercent = current.state.percent;
        if ("message" in update) {
          const normalized = normalizeMessage(update.message);
          if (normalized !== nextMessage) {
            nextMessage = normalized;
            changed = true;
          }
        }
        if ("percent" in update) {
          const normalized = normalizePercent(update.percent);
          if (normalized !== nextPercent) {
            nextPercent = normalized;
            changed = true;
          }
        }
        if (!changed) return;
        current.state = {
          ...current.state,
          message: nextMessage,
          percent: nextPercent,
        };
        if (nextMessage && nextMessage !== lastLoggedMessage) {
          lastLoggedMessage = nextMessage;
          input.onMessageChange?.(nextMessage, nextPercent);
        }
        this.onChange();
      },
      succeed: () => finalize("succeeded", null),
      fail: (errorMessage) => finalize("failed", errorMessage.trim().slice(0, 240) || "Plugin task failed."),
      markCancelled: () => finalize("cancelled", null),
    };
  }

  scheduleImplicitCommand(input: {
    pluginId: string;
    pluginName: string;
    title: string;
  }): { finish: (errorMessage?: string | null) => void } {
    const token = `implicit_${createClientUuid().replace(/-/g, "")}`;
    let entryId: string | null = null;
    let finished = false;

    const timer = setTimeout(() => {
      this.implicitTimers.delete(token);
      if (finished || this.hasExplicitRunningForPlugin(input.pluginId)) return;
      entryId = `prog_${createClientUuid().replace(/-/g, "")}`;
      this.entries.set(entryId, {
        state: {
          id: entryId,
          pluginId: input.pluginId,
          pluginName: input.pluginName,
          title: input.title.trim().slice(0, 100) || input.pluginName,
          message: null,
          percent: null,
          cancellable: false,
          cancelling: false,
          status: "running",
          errorMessage: null,
          startedAt: new Date().toISOString(),
          finishedAt: null,
          implicit: true,
        },
        controller: null,
        dismissTimer: null,
      });
      this.onChange();
    }, this.implicitDelayMs);

    this.implicitTimers.set(token, { pluginId: input.pluginId, timer });

    return {
      finish: (errorMessage?: string | null) => {
        if (finished) return;
        finished = true;
        const pending = this.implicitTimers.get(token);
        if (pending) {
          clearTimeout(pending.timer);
          this.implicitTimers.delete(token);
        }
        if (entryId) {
          const current = this.entries.get(entryId);
          if (!current) return;
          if (errorMessage) {
            current.state = {
              ...current.state,
              status: "failed",
              errorMessage: errorMessage.trim().slice(0, 240),
              finishedAt: new Date().toISOString(),
            };
            this.scheduleDismiss(entryId, this.dismissDelays.failed);
            this.onChange();
          } else {
            this.removeEntry(entryId);
          }
        }
      },
    };
  }

  cancel(id: string): boolean {
    const entry = this.entries.get(id);
    if (!entry || entry.state.status !== "running" || !entry.state.cancellable || !entry.controller) {
      return false;
    }
    if (entry.state.cancelling) return true;
    entry.state = { ...entry.state, cancelling: true };
    entry.controller.abort(new DOMException("Cancelled by user.", "AbortError"));
    this.onChange();
    return true;
  }

  dismiss(id: string): void {
    const entry = this.entries.get(id);
    if (!entry) return;
    if (entry.state.status === "running") {
      if (entry.state.cancellable) this.cancel(id);
      return;
    }
    this.removeEntry(id);
  }

  clearForPlugin(pluginId: string): void {
    let changed = false;
    for (const [token, pending] of Array.from(this.implicitTimers)) {
      if (pending.pluginId !== pluginId) continue;
      clearTimeout(pending.timer);
      this.implicitTimers.delete(token);
    }
    for (const [id, entry] of Array.from(this.entries)) {
      if (entry.state.pluginId !== pluginId) continue;
      if (entry.dismissTimer !== null) clearTimeout(entry.dismissTimer);
      entry.detachLifetime?.();
      if (entry.controller && !entry.controller.signal.aborted) {
        entry.controller.abort(new DOMException("Plugin deactivated.", "AbortError"));
      }
      this.entries.delete(id);
      changed = true;
    }
    if (changed) this.onChange();
  }

  dispose(): void {
    for (const pending of this.implicitTimers.values()) clearTimeout(pending.timer);
    this.implicitTimers.clear();
    for (const entry of this.entries.values()) {
      if (entry.dismissTimer !== null) clearTimeout(entry.dismissTimer);
      entry.detachLifetime?.();
    }
    this.entries.clear();
  }

  private removeImplicitRunningForPlugin(pluginId: string) {
    let changed = false;
    for (const [id, entry] of Array.from(this.entries)) {
      if (entry.state.pluginId === pluginId && entry.state.implicit && entry.state.status === "running") {
        if (entry.dismissTimer !== null) clearTimeout(entry.dismissTimer);
        this.entries.delete(id);
        changed = true;
      }
    }
    if (changed) this.onChange();
  }

  private scheduleDismiss(id: string, delayMs: number) {
    const entry = this.entries.get(id);
    if (!entry) return;
    if (entry.dismissTimer !== null) clearTimeout(entry.dismissTimer);
    if (delayMs <= 0) {
      this.removeEntry(id);
      return;
    }
    entry.dismissTimer = setTimeout(() => {
      this.removeEntry(id);
    }, delayMs);
  }

  private removeEntry(id: string) {
    const entry = this.entries.get(id);
    if (!entry) return;
    if (entry.dismissTimer !== null) clearTimeout(entry.dismissTimer);
    entry.detachLifetime?.();
    this.entries.delete(id);
    this.onChange();
  }
}

export const formatPluginCommandDuration = (durationMs: number): string => (
  durationMs < 1000 ? `${durationMs} ms` : `${(durationMs / 1000).toFixed(1)} s`
);

export const executeTrackedPluginCommand = async (input: {
  pluginId: string;
  pluginName: string;
  commandId: string;
  title: string;
  run: () => void | Promise<void>;
  runningCommands: Map<string, { pluginId: string; commandId: string; title: string; startedAt: string }>;
  progressManager: PluginProgressManager;
  onRefresh: () => void;
  onLogInfo: (message: string) => void;
  onLogError: (message: string, error: unknown) => void;
  getErrorMessage: (error: unknown) => string;
}): Promise<void> => {
  const key = `${input.pluginId}:${input.commandId}`;
  const runEntry = {
    pluginId: input.pluginId,
    commandId: input.commandId,
    title: input.title,
    startedAt: new Date().toISOString(),
  };
  const startedMs = Date.now();
  input.runningCommands.set(key, runEntry);
  input.onRefresh();
  input.onLogInfo(`Command started: ${input.title} (${input.commandId})`);
  const implicitProgress = input.progressManager.scheduleImplicitCommand({
    pluginId: input.pluginId,
    pluginName: input.pluginName,
    title: input.title,
  });
  try {
    await input.run();
    implicitProgress.finish(null);
    input.onLogInfo(`Command completed: ${input.title} (${formatPluginCommandDuration(Date.now() - startedMs)})`);
  } catch (error) {
    const errorMessage = input.getErrorMessage(error);
    implicitProgress.finish(errorMessage);
    input.onLogError(`Command failed: ${input.title} — ${errorMessage}`, error);
    throw error;
  } finally {
    if (input.runningCommands.get(key) === runEntry) {
      input.runningCommands.delete(key);
      input.onRefresh();
    }
  }
};
